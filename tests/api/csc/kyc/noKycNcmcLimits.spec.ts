//Only load limit of 3k can be checked rest txn checking still rule engine isnot configured
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { ORG_ID } from '../../../../constants/csc/org.constants';
import { CSC_LIMITS } from '../../../../constants/csc/limit.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { buildCustomerPayload, buildCardholderPayload, extractCardId } from '../orgs/payloads';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let cardLoadApi: CardLoadApi;
let tokenDetails: LoginTokenDetails;

test.describe('CSC No KYC NCMC Limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardLoadApi = new CardLoadApi(apiClient);
    });

    async function createFreshNoKycNcmcCard(request: any): Promise<string> {
        console.log(`[Setup] Creating fresh NO_KYC_NCMC card...`);
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        const cardProgramId = defaults.DEFAULT_NO_KYC_NCMC_CARD_PROGRAM_ID;
        const walletId = defaults.DEFAULT_NO_KYC_NCMC_WALLET_ID;

        if (!orgId) throw new Error('ORG_ID not set');
        if (!cardProgramId) throw new Error('DEFAULT_NO_KYC_NCMC_CARD_PROGRAM_ID not set');
        if (!walletId) throw new Error('DEFAULT_NO_KYC_NCMC_WALLET_ID not set');

        const tempClient = new ApiClient(request);
        const customerApi = new CustomerApi(tempClient);
        const cardholderApi = new CardholderApi(tempClient);

        // Create customer with 0 balance
        console.log('[Setup] Creating customer...');
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '0');
        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;

        // Note: Skipping updateKyc for No KYC NCMC

        const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
        expect(customerResponse.status()).toBe(200);

        // Wait for backend propagation
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Create card
        console.log('[Setup] Creating cardholder...');
        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        expect([200, 201, 202]).toContain(cardResponse.status());

        const cardId = extractCardId(cardBody);
        if (!cardId) throw new Error('Failed to extract card ID');

        console.log(`✅ Created fresh NO_KYC_NCMC card: ${cardId}`);

        // Wait for card creation to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Authenticate to set flags
        console.log('[Setup] Authenticating cardholder...');
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const cardholderAuth = await cardholderAuthHelper.authenticateCardholder(
            mobileWithCountryCode,
            '111111',  // MPIN
            '111111',  // OTP
            { useCache: false }
        );

        // Enable Flags (ECOM/ATM/POS) - assuming they might be needed for spending, or just default
        // For NCMC, maybe minimal flags?
        // Code in perTransactionLimits enables custom flags for MIN_KYC.
        // Let's enable ECOM for now to test online limits if needed, or just leave defaults.
        // But usually we need to enable flags to transact.
        // I'll enable ECOM and POS/ATM if possible.
        console.log('[Setup] Updating card flags...');
        const cardFlagsApi = new CardFlagsApi(tempClient);
        const flagsPayload = CardFlagsApi.buildCustomFlagsPayload(cardId, {
            ECOM_ENABLED: true,
            ATM_ENABLED: false, // Usually NCMC No KYC might not have ATM
            POS_ENABLED: true,
            CL_ENABLED: true // Contactless
        });
        await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);
        console.log(`✅ Enabled flags`);

        await new Promise(resolve => setTimeout(resolve, 2000));

        return cardId;
    }

    test(`NO_KYC_NCMC: Wallet Balance Limit (Max ₹${CSC_LIMITS.NO_KYC_NCMC.MAX_BALANCE})`, async ({ request }, testInfo) => {
        const maxBalance = CSC_LIMITS.NO_KYC_NCMC.MAX_BALANCE; // 3000

        const cardId = await createFreshNoKycNcmcCard(request);

        console.log('\n=== NO_KYC_NCMC Wallet Balance Limit Test ===');

        const performNcmcLoad = async (amount: string, tag: string) => {
            const payload = {
                cardId,
                amount,
                merchantName: "TestMerchant",
                merchantZipCode: "560102000"
            };

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoNcmcMoneyLoad',
                token: tokenDetails.token,
                payload: payload,
                name: `ncmc-load-${tag}-request`
            });

            const response = await apiClient.post('/issuance/v1/demoNcmcMoneyLoad', payload, {
                headers: { Authorization: `Bearer ${tokenDetails.token}` }
            });
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body: body,
                name: `ncmc-load-${tag}-response`
            });

            return { response, body };
        };

        // Step 1: Load Max Balance (3000) directly
        await test.step(`Load ₹${maxBalance} (Max Balance)`, async () => {
            const { response, body } = await performNcmcLoad(maxBalance.toString(), 'max-balance');
            console.log(`Max Balance Load (${maxBalance}) Status: ${response.status()}`);
            if (![200, 201, 202].includes(response.status())) {
                console.log(`Max Balance Load Error: ${JSON.stringify(body)}`);
            }
            expect([200, 201, 202]).toContain(response.status());
        });

        // Step 2: Try to load 1 Rupee. Should fail due to Max Balance limit.
        await test.step(`Load additional 1 Rupee (Total ${maxBalance + 1}) - Should Fail`, async () => {
            const { response, body } = await performNcmcLoad('1', 'over-balance');
            console.log(`Over-balance load status: ${response.status()}`);
            if (response.status() < 400) {
                console.log(`UNEXPECTED SUCCESS for Over Balance Load. Body: ${JSON.stringify(body)}`);
            }
            expect(response.status()).toBeGreaterThanOrEqual(400);
        });
    });
});
