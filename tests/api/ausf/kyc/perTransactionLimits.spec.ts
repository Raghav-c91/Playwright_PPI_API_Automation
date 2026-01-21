// ENV=sb npx playwright test tests/api/ausf/kyc/perTransactionLimits.spec.ts --workers=3
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { buildCardholderPayload, buildCardLoadPayload } from '../cardholders/payloadBuilder';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import { ORG_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/ausf/org.constants';
import { DEFAULT_WALLET_ID } from '../../../../constants/ausf/defaults';

const POS_LIMIT = 50000;
const ECOM_LIMIT = 50000;
const TAP_LIMIT = 5000;
const ATM_LIMIT = 50000;

test.describe('KYC Per-Transaction Limits', () => {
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
    });

    async function setupCard(request: any, testInfo: any): Promise<{ cardId: string, mobile: string }> {
        const apiClient = new ApiClient(request);
        const cardholderApi = new CardholderApi(apiClient);
        const cardFlagsApi = new CardFlagsApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const atmPinHelper = new AtmPinHelper();

        // Load Default Client ID
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
        }

        // 1. Create Cardholder
        const payload = buildCardholderPayload(ORG_ID ?? undefined, { clientId: CLIENT_ID ?? defaults.DEFAULT_CLIENT_ID });

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/AUSF/cards',
            token: adminToken,
            payload,
            name: 'create-cardholder-per-txn-limit-request'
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

        // Try multiple fields to extract cardId
        const cardId = (body as any).cardId ||
            (body as any).cardholderId ||
            (body as any).id ||
            (body as any).card?.id;
        const mobile = payload.mobile as string;

        if (!cardId) {
            console.error('Failed to extract Card ID. Response body:', JSON.stringify(body, null, 2));
            throw new Error('Failed to extract Card ID');
        }

        console.log(`Created Cardholder: ${mobile}, Card ID: ${cardId}`);

        // Wait for card propagation
        await new Promise(resolve => setTimeout(resolve, 10000));

        // 2. Enable All Flags (ATM, POS, ECOM, TAP)
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/flags`,
            token: adminToken,
            payload: flagsPayload,
            name: 'enable-flags-request'
        });

        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, adminToken);
        const flagsBody = await safeParseBody(flagsResponse);

        await attachJsonResponse(testInfo, {
            status: flagsResponse.status(),
            headers: flagsResponse.headers(),
            body: flagsBody,
            name: 'enable-flags-response'
        });

        // 3. Set ATM PIN (Required for transactions)
        await atmPinHelper.setAtmPin(mobile, '111111', '111111', '1111');

        // 4. Load Card with sufficient balance (e.g., 100,000)
        const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;
        const loadPayload = buildCardLoadPayload(cardId, walletId, '100000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'load-card-request'
        });

        // Retry load logic
        let retries = 0;
        let loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        while (loadResponse.status() === 500 && retries < 2) {
            await new Promise(resolve => setTimeout(resolve, 5000));
            loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            retries++;
        }

        const loadBody = await safeParseBody(loadResponse);

        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'load-card-response'
        });

        expect(loadResponse.status()).toBe(200);
        console.log(`Loaded 100,000 to card ${cardId}`);

        return { cardId, mobile };
    }

    async function verifyBalance(cardsApi: CardsApi, cardId: string, expectedBalance: number, testInfo: any) {
        // Wait for balance update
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

        console.log(`Current Balance: ${actualBalance}, Expected: ${expectedBalance}`);

        // Allow small margin of error if needed, but for exact amounts should be exact
        expect(actualBalance).toBe(expectedBalance);
    }

    test('should enforce POS per-transaction limit (Max 50,000)', async ({ request }, testInfo) => {
        test.setTimeout(300000); // 5 mins for UI + API steps
        const { cardId } = await setupCard(request, testInfo);
        const apiClient = new ApiClient(request);
        const demoTransactionApi = new DemoTransactionApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const initialBalance = 100000;

        // 1. Try Transaction > Limit (60,000)
        console.log('Attempting POS transaction of 60,000 (Over Limit)...');
        const overLimitPayload = buildDemoTxnPayload(cardId, 'POS', '60000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoTxn',
            token: adminToken,
            payload: overLimitPayload,
            name: 'pos-over-limit-request'
        });

        const responseOver = await demoTransactionApi.performTransaction(overLimitPayload, adminToken);
        const responseOverBody = await safeParseBody(responseOver);

        await attachJsonResponse(testInfo, {
            status: responseOver.status(),
            headers: responseOver.headers(),
            body: responseOverBody,
            name: 'pos-over-limit-response'
        });

        await verifyBalance(cardsApi, cardId, initialBalance, testInfo);
        console.log('✅ Balance unchanged after over-limit transaction');

        // 2. Try Transaction = Limit (50,000)
        console.log('Attempting POS transaction of 50,000 (At Limit)...');
        const atLimitPayload = buildDemoTxnPayload(cardId, 'POS', '50000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoTxn',
            token: adminToken,
            payload: atLimitPayload,
            name: 'pos-at-limit-request'
        });

        const responseAt = await demoTransactionApi.performTransaction(atLimitPayload, adminToken);
        const responseAtBody = await safeParseBody(responseAt);

        await attachJsonResponse(testInfo, {
            status: responseAt.status(),
            headers: responseAt.headers(),
            body: responseAtBody,
            name: 'pos-at-limit-response'
        });

        expect(responseAt.status()).toBe(200);

        await verifyBalance(cardsApi, cardId, initialBalance - 50000, testInfo);
        console.log('✅ Balance deducted correctly for valid transaction');
    });

    test('should enforce ECOM per-transaction limit (Max 50,000)', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await setupCard(request, testInfo);
        const apiClient = new ApiClient(request);
        const demoTransactionApi = new DemoTransactionApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const initialBalance = 100000;

        // 1. Try Transaction > Limit (60,000)
        console.log('Attempting ECOM transaction of 60,000 (Over Limit)...');
        const overLimitPayload = buildDemoTxnPayload(cardId, 'ECOM', '60000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoTxn',
            token: adminToken,
            payload: overLimitPayload,
            name: 'ecom-over-limit-request'
        });

        const responseOver = await demoTransactionApi.performTransaction(overLimitPayload, adminToken);
        const responseOverBody = await safeParseBody(responseOver);

        await attachJsonResponse(testInfo, {
            status: responseOver.status(),
            headers: responseOver.headers(),
            body: responseOverBody,
            name: 'ecom-over-limit-response'
        });

        await verifyBalance(cardsApi, cardId, initialBalance, testInfo);
        console.log('✅ Balance unchanged after over-limit transaction');

        // 2. Try Transaction = Limit (50,000)
        console.log('Attempting ECOM transaction of 50,000 (At Limit)...');
        const atLimitPayload = buildDemoTxnPayload(cardId, 'ECOM', '50000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoTxn',
            token: adminToken,
            payload: atLimitPayload,
            name: 'ecom-at-limit-request'
        });

        const responseAt = await demoTransactionApi.performTransaction(atLimitPayload, adminToken);
        const responseAtBody = await safeParseBody(responseAt);

        await attachJsonResponse(testInfo, {
            status: responseAt.status(),
            headers: responseAt.headers(),
            body: responseAtBody,
            name: 'ecom-at-limit-response'
        });

        expect(responseAt.status()).toBe(200);

        await verifyBalance(cardsApi, cardId, initialBalance - 50000, testInfo);
        console.log('✅ Balance deducted correctly for valid transaction');
    });

    test('should enforce TAP (Contactless) per-transaction limit (Max 5,000)', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await setupCard(request, testInfo);
        const apiClient = new ApiClient(request);
        const demoTransactionApi = new DemoTransactionApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const initialBalance = 100000;

        // 1. Try Transaction > Limit (6,000)
        console.log('Attempting TAP transaction of 6,000 (Over Limit)...');
        const overLimitPayload = buildDemoTxnPayload(cardId, 'TAP', '6000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoTxn',
            token: adminToken,
            payload: overLimitPayload,
            name: 'tap-over-limit-request'
        });

        const responseOver = await demoTransactionApi.performTransaction(overLimitPayload, adminToken);
        const responseOverBody = await safeParseBody(responseOver);

        await attachJsonResponse(testInfo, {
            status: responseOver.status(),
            headers: responseOver.headers(),
            body: responseOverBody,
            name: 'tap-over-limit-response'
        });

        await verifyBalance(cardsApi, cardId, initialBalance, testInfo);
        console.log('✅ Balance unchanged after over-limit transaction');

        // 2. Try Transaction = Limit (5,000)
        console.log('Attempting TAP transaction of 5,000 (At Limit)...');
        const atLimitPayload = buildDemoTxnPayload(cardId, 'TAP', '5000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoTxn',
            token: adminToken,
            payload: atLimitPayload,
            name: 'tap-at-limit-request'
        });

        const responseAt = await demoTransactionApi.performTransaction(atLimitPayload, adminToken);
        const responseAtBody = await safeParseBody(responseAt);

        await attachJsonResponse(testInfo, {
            status: responseAt.status(),
            headers: responseAt.headers(),
            body: responseAtBody,
            name: 'tap-at-limit-response'
        });

        expect(responseAt.status()).toBe(200);

        await verifyBalance(cardsApi, cardId, initialBalance - 5000, testInfo);
        console.log('✅ Balance deducted correctly for valid transaction');
    });

    test('should enforce ATM per-transaction limit (Max 50,000)', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await setupCard(request, testInfo);
        const apiClient = new ApiClient(request);
        const demoTransactionApi = new DemoTransactionApi(apiClient);
        const cardsApi = new CardsApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        const initialBalance = 100000;

        // Backdate card to bypass 6-hour cooldown (BOTH backdates required)
        console.log('Backdating card to bypass ATM cooldown...');
        const backdatePayload = CardBackdateApi.buildBackdatePayload(24, 'ATM Test Backdate');

        // Backdate 1: Card activation date
        console.log('Backdating card activation date...');

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/date`,
            token: adminToken,
            payload: backdatePayload,
            name: 'backdate-card-request'
        });

        const backdateResponse = await cardBackdateApi.backdateCard(cardId, backdatePayload, adminToken);
        const backdateBody = await safeParseBody(backdateResponse);

        await attachJsonResponse(testInfo, {
            status: backdateResponse.status(),
            headers: backdateResponse.headers(),
            body: backdateBody,
            name: 'backdate-card-response'
        });

        if (backdateResponse.status() !== 200) {
            console.log(`⚠️  Card activation backdate returned status ${backdateResponse.status()}`);
        } else {
            console.log('✅ Card activation date backdated successfully');
        }

        // Backdate 2: Card load entries
        console.log('Backdating card load entries...');

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cardholder/card-load-entries/${cardId}`,
            token: adminToken,
            payload: backdatePayload,
            name: 'backdate-load-entries-request'
        });

        const loadEntriesBackdateResponse = await cardBackdateApi.backdateCardLoadEntries(cardId, backdatePayload, adminToken);
        const loadEntriesBody = await safeParseBody(loadEntriesBackdateResponse);

        await attachJsonResponse(testInfo, {
            status: loadEntriesBackdateResponse.status(),
            headers: loadEntriesBackdateResponse.headers(),
            body: loadEntriesBody,
            name: 'backdate-load-entries-response'
        });

        if (loadEntriesBackdateResponse.status() !== 200) {
            console.log(`⚠️  Card load entries backdate returned status ${loadEntriesBackdateResponse.status()}`);
        } else {
            console.log('✅ Card load entries backdated successfully');
        }

        // Wait for backend to process both backdates
        await new Promise(resolve => setTimeout(resolve, 3000));

        // 1. Try Transaction > Limit (60,000)
        console.log('Attempting ATM transaction of 60,000 (Over Limit)...');
        const overLimitPayload = buildDemoTxnPayload(cardId, 'ATM', '60000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoTxn',
            token: adminToken,
            payload: overLimitPayload,
            name: 'atm-over-limit-request'
        });

        const responseOver = await demoTransactionApi.performTransaction(overLimitPayload, adminToken);
        const responseOverBody = await safeParseBody(responseOver);

        await attachJsonResponse(testInfo, {
            status: responseOver.status(),
            headers: responseOver.headers(),
            body: responseOverBody,
            name: 'atm-over-limit-response'
        });

        await verifyBalance(cardsApi, cardId, initialBalance, testInfo);
        console.log('✅ Balance unchanged after over-limit transaction');

        // 2. Try Transaction = Limit (50,000)
        console.log('Attempting ATM transaction of 50,000 (At Limit)...');
        const atLimitPayload = buildDemoTxnPayload(cardId, 'ATM', '50000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoTxn',
            token: adminToken,
            payload: atLimitPayload,
            name: 'atm-at-limit-request'
        });

        const responseAt = await demoTransactionApi.performTransaction(atLimitPayload, adminToken);
        const responseAtBody = await safeParseBody(responseAt);

        await attachJsonResponse(testInfo, {
            status: responseAt.status(),
            headers: responseAt.headers(),
            body: responseAtBody,
            name: 'atm-at-limit-response'
        });

        expect(responseAt.status()).toBe(200);

        await verifyBalance(cardsApi, cardId, initialBalance - 50000, testInfo);
        console.log('✅ Balance deducted correctly for valid transaction');
    });
});
