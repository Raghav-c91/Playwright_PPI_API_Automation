// ENV=sb npx playwright test tests/api/phonepe/transactions/demoTransactions.spec.ts
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { NcmcTxnApi } from '../../../../apis/ncmcTxn';
import { CardsApi } from '../../../../apis/cards';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { BusinessTokenHelper } from '../../../../utils/businessTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    PHONEPE_ADMIN_EMAIL,
    PHONEPE_ADMIN_PASSWORD,
} from '../../../../constants/issuer.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { buildNcmcTxnPayload } from '../cards/payloads';
import { extractNcmcBalance } from '../../indianbank/cards/payloads';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe — Demo Transactions', () => {
    test.describe.configure({ timeout: 120000 });

    let tokenDetails: LoginTokenDetails;
    let businessToken: string;
    let apiClient: ApiClient;
    let ncmcTxnApi: NcmcTxnApi;
    let cardsApi: CardsApi;

    test.beforeAll(async ({ request }) => {
        const loginTokenHelper = new LoginTokenHelper(request);
        tokenDetails = await loginTokenHelper.fetchLoginToken(
            { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
            { useCache: true }
        );

        // Business token — generated from apiKey + apiSecretKey stored by orgs.spec.ts
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgId = defaults.DEFAULT_ORG_ID;
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        const existingApiKey = (defaults as any)['DEFAULT_API_KEY'];
        const existingApiSecretKey = (defaults as any)['DEFAULT_API_SECRET_KEY'];

        const businessHelper = new BusinessTokenHelper(request);
        const businessDetails = await businessHelper.fetchBusinessToken({
            orgId,
            orgAdminMobile,
            existingApiKey,
            existingApiSecretKey,
        });
        businessToken = businessDetails.token;
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        ncmcTxnApi = new NcmcTxnApi(apiClient);
        cardsApi = new CardsApi(apiClient);
    });

    test(`should perform offline NCMC transaction via demoNcmcTxn`, async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const cardId = (defaults as any)['DEFAULT_CARD_ID'];
        const txnAmount = '10';

        if (!cardId) {
            throw new Error(`DEFAULT_CARD_ID not found in defaults.json for env "${ENV}". Run card creation first.`);
        }

        console.log(`\n=== Offline NCMC Transaction ===`);
        console.log(`  Card ID : ${cardId}`);
        console.log(`  Amount  : ₹${txnAmount}`);
        console.log(`  API     : /issuance/v1/demoNcmcTxn`);

        // 1. Check Balance Before via card details
        const balanceBeforeResponse = await cardsApi.fetchCardDetails(cardId, businessToken);
        const balanceBeforeBody = await safeParseBody(balanceBeforeResponse);
        await attachJsonResponse(testInfo, {
            status: balanceBeforeResponse.status(),
            headers: balanceBeforeResponse.headers(),
            body: balanceBeforeBody,
            name: 'phonepe-ncmc-balance-before',
        });

        expect(balanceBeforeResponse.status()).toBe(200);
        const balanceBefore = extractNcmcBalance(balanceBeforeBody);
        console.log(`  Balance Before: ₹${balanceBefore}`);

        // 2. Perform Transaction (demoNcmcTxn)
        const payload = buildNcmcTxnPayload(cardId, txnAmount);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoNcmcTxn',
            token: tokenDetails.token,
            payload,
            name: 'phonepe-ncmc-txn-request',
        });

        const txnResponse = await ncmcTxnApi.performTransaction(payload, tokenDetails.token);
        const txnBody = await safeParseBody(txnResponse);
        await attachJsonResponse(testInfo, {
            status: txnResponse.status(),
            headers: txnResponse.headers(),
            body: txnBody,
            name: 'phonepe-ncmc-txn-response',
        });

        expect([200, 201]).toContain(txnResponse.status());
        console.log(`  ✅ NCMC Txn response: ${txnResponse.status()}`);

        // 3. Check Balance After via card details
        const balanceAfterResponse = await cardsApi.fetchCardDetails(cardId, businessToken);
        const balanceAfterBody = await safeParseBody(balanceAfterResponse);
        await attachJsonResponse(testInfo, {
            status: balanceAfterResponse.status(),
            headers: balanceAfterResponse.headers(),
            body: balanceAfterBody,
            name: 'phonepe-ncmc-balance-after',
        });

        expect(balanceAfterResponse.status()).toBe(200);
        const balanceAfter = extractNcmcBalance(balanceAfterBody);
        console.log(`  Balance After : ₹${balanceAfter}`);

        // Expect offline balance to decrease
        expect(balanceAfter).toBeLessThan(balanceBefore);
        console.log(`  ✅ NCMC Transaction successful (₹${balanceBefore} → ₹${balanceAfter})`);
    });
});
