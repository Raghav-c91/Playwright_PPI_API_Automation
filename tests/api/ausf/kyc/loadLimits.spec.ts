import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardsApi } from '../../../../apis/cards';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { buildCardholderPayload, buildCardLoadPayload } from '../cardholders/payloadBuilder';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import { ORG_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/ausf/org.constants';
import { DEFAULT_WALLET_ID } from '../../../../constants/ausf/defaults';

const MAX_DAILY_LOAD_AMOUNT = 185000;
const MAX_DAILY_LOAD_COUNT = 25;

test.describe('KYC Load Limits', () => {
    test.describe.configure({ mode: 'parallel' });

    let adminToken: string;
    let issuerToken: string;

    test.beforeAll(async ({ request }) => {
        const loginHelper = new LoginTokenHelper(request);
        const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = loginDetails.token;

        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });
        issuerToken = issuerDetails.token;
        // Load Default Client ID
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
        }
    });

    async function createCardholderAndGetId(request: any, testInfo: any): Promise<string> {
        const apiClient = new ApiClient(request);
        const cardholderApi = new CardholderApi(apiClient);

        // Load Default Client ID
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
        }

        const payload = buildCardholderPayload(ORG_ID ?? undefined, { clientId: CLIENT_ID ?? defaults.DEFAULT_CLIENT_ID });

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/AUSF/cards',
            token: adminToken,
            payload,
            name: 'create-cardholder-request'
        });

        const response = await cardholderApi.createAusfCardholder(payload, adminToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'create-cardholder-response'
        });

        expect(response.status()).toBe(200);

        const cardId = (body as any).cardId || (body as any).cardholderId;
        if (!cardId) {
            throw new Error('Failed to extract Card ID from cardholder creation response');
        }

        // Wait for card creation/activation propagation (increased for reliability)
        console.log('Waiting for card to be ready for loading...');
        await new Promise(resolve => setTimeout(resolve, 10000)); // Increased to 10s

        return cardId;
    }

    test('should enforce daily load amount limit (Max 185,000)', async ({ request }, testInfo) => {
        const cardId = await createCardholderAndGetId(request, testInfo);
        const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);

        console.log(`Testing Load Amount Limit for Card ID: ${cardId}`);

        // 1. Try to load 200,000 (Single load > 185,000 Limit) -> Should fail
        const loadAmountOverLimit = '200000';
        const payloadOverLimit = buildCardLoadPayload(cardId, walletId, loadAmountOverLimit);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: payloadOverLimit,
            name: 'load-over-limit-request'
        });

        // Retry logic for the very first load (even if it's expected to fail, we want to ensure it's not a 500 error)
        let retries = 0;
        const maxRetries = 2;
        let responseOverLimit = await cardLoadApi.loadCard(payloadOverLimit, issuerToken);

        while (retries < maxRetries) {
            // If it's a 500, it's likely a system error (card not ready), so retry
            if (responseOverLimit.status() === 500) {
                console.log(`Load attempt ${retries + 1} failed with 500, retrying after 5s...`);
                await new Promise(resolve => setTimeout(resolve, 5000));
                retries++;
                responseOverLimit = await cardLoadApi.loadCard(payloadOverLimit, issuerToken);
            } else {
                // If it's not 500 (e.g., 400, 422, or even 200), stop retrying
                break;
            }
        }

        const bodyOverLimit = await safeParseBody(responseOverLimit);

        await attachJsonResponse(testInfo, {
            status: responseOverLimit.status(),
            headers: responseOverLimit.headers(),
            body: bodyOverLimit,
            name: 'load-over-limit-response'
        });

        console.log(`Attempted to load ${loadAmountOverLimit} (Single > Limit). Status: ${responseOverLimit.status()}`);
        expect(responseOverLimit.status()).not.toBe(200);

        // Add delay after failed attempt before next load
        await new Promise(resolve => setTimeout(resolve, 2000));

        // 2. Load 180,000 (Should succeed) - with retry logic for 500 errors
        const payload1 = buildCardLoadPayload(cardId, walletId, '180000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: payload1,
            name: 'load-180k-request'
        });

        let retries1 = 0;
        let response1 = await cardLoadApi.loadCard(payload1, issuerToken);

        while (response1.status() === 500 && retries1 < maxRetries) {
            console.log(`Load 180000 failed with 500, retrying after 5s... (Attempt ${retries1 + 1}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, 5000));
            retries1++;
            response1 = await cardLoadApi.loadCard(payload1, issuerToken);
        }

        const body1 = await safeParseBody(response1);

        await attachJsonResponse(testInfo, {
            status: response1.status(),
            headers: response1.headers(),
            body: body1,
            name: 'load-180k-response'
        });

        expect(response1.status()).toBe(200);
        console.log('Loaded 180000 successfully.');

        // 3. Try to load 6,000 (Total 186,000 > 185,000) -> Should fail
        const loadAmount2 = '6000';
        const payload2 = buildCardLoadPayload(cardId, walletId, loadAmount2);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: payload2,
            name: 'load-exceed-limit-request'
        });

        const response2 = await cardLoadApi.loadCard(payload2, issuerToken);
        const body2 = await safeParseBody(response2);

        await attachJsonResponse(testInfo, {
            status: response2.status(),
            headers: response2.headers(),
            body: body2,
            name: 'load-exceed-limit-response'
        });

        console.log(`Attempted to load ${loadAmount2} (Total > Limit). Status: ${response2.status()}`);

        // Expect failure (400 Bad Request or 422 Unprocessable Entity)
        expect(response2.status()).not.toBe(200);

        console.log('Error response:', JSON.stringify(body2, null, 2));

        // Verify error message relates to limit (Optional, as backend might return generic error)
        const errorMsg = JSON.stringify(body2).toLowerCase();
        if (errorMsg.includes('Max holding amount exceeded.')) {
            console.log('Error message correctly mentions limit.');
        } else {
            console.log('Warning: Error message does not mention "Max holding amount exceeded." (Generic error returned).');
        }
    });

    test('should enforce daily load count limit (Max 25)', async ({ request }, testInfo) => {
        test.setTimeout(180000); // Increase timeout for 26 API calls

        const cardId = await createCardholderAndGetId(request, testInfo);
        const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        console.log(`Testing Load Count Limit for Card ID: ${cardId}`);

        // 1. Perform 26 loads (Limit is 25)
        const loadAmount = '10'; // Small amount
        const expectedBalance = 250; // 25 * 10
        const payload = buildCardLoadPayload(cardId, walletId, loadAmount);

        for (let i = 1; i <= 26; i++) {
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload,
                name: `load-${i}-request`
            });

            let response = await cardLoadApi.loadCard(payload, issuerToken);

            // Retry logic for the very first load if it fails with 500
            if (i === 1 && response.status() === 500) {
                let retries = 0;
                const maxRetries = 2;
                while (response.status() === 500 && retries < maxRetries) {
                    console.log(`Load 1 failed with 500, retrying after 5s...`);
                    await new Promise(resolve => setTimeout(resolve, 5000));
                    retries++;
                    response = await cardLoadApi.loadCard(payload, issuerToken);
                }
            }

            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: `load-${i}-response`
            });

            if (i <= 25) {
                if (response.status() !== 200) {
                    console.error(`Load ${i} failed:`, body);
                }
                expect(response.status()).toBe(200);
            } else {
                // 26th load
                console.log(`Attempted 26th load. Status: ${response.status()}`);
                // We don't strictly assert status here, as we rely on balance check
                // But typically it should be 400 or 422
            }

            if (i % 5 === 0) console.log(`Performed ${i} loads...`);
        }
        console.log(`Performed 26 loads.`);

        // 2. Verify Balance
        console.log('Waiting for balance update...');
        await new Promise(resolve => setTimeout(resolve, 2000));

        const cardDetails = await cardsApi.fetchCardDetails(cardId, adminToken);
        const body = await safeParseBody(cardDetails);

        await attachJsonResponse(testInfo, {
            status: cardDetails.status(),
            headers: cardDetails.headers(),
            body,
            name: 'verify-balance-response'
        });

        const actualBalance = Number((body as any).wallets?.prepaidBalance ?? 0);

        console.log(`Final Card Balance: ${actualBalance}`);
        console.log(`Expected Balance: ${expectedBalance}`);

        expect(actualBalance).toBe(expectedBalance);
        console.log('✅ Balance validation PASSED - Exactly 250 loaded (26th load ignored/failed)');
    });
});
