import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { IobGcApi } from '../../../../apis/iobGc';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    buildGiftCardPayload,
    buildGiftCardLoadPayload,
    buildIobGcOtpPayload,
    buildIobGcOtpVerifyPayload,
    extractCardId
} from './payloads';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let cardholderApi: CardholderApi;
let cardLoadApi: CardLoadApi;
let cardsApi: CardsApi;
let cardBackdateApi: CardBackdateApi;
let iobGcApi: IobGcApi;
let tokenDetails: LoginTokenDetails;
let issuerToken: string;
let adminToken: string;

// Gift Card Limits
const MAX_LOAD_AMOUNT = 10000;

test.describe('IOB Gift Card Load Limits', () => {
    test.describe.configure({ mode: 'serial', timeout: 180000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = tokenDetails.token;

        const issuerTokenHelper = new IssuerTokenHelper(request);
        const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('IOB', undefined, undefined, { useCache: true });
        issuerToken = issuerTokenDetails.token;
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardholderApi = new CardholderApi(apiClient);
        cardLoadApi = new CardLoadApi(apiClient);
        cardsApi = new CardsApi(apiClient);
        cardBackdateApi = new CardBackdateApi(apiClient);
        iobGcApi = new IobGcApi(apiClient);
    });

    /**
     * Helper: Create and activate a Gift Card with 0 initial balance
     */
    async function createAndActivateGiftCard(
        testInfo: any
    ): Promise<{ cardId: string; mobile: string; walletId: string }> {
        const iobDefaults = DefaultsManager.getDefaults(ENV, 'iob');
        const orgId = iobDefaults.DEFAULT_ORG_ID;
        const giftCardProgramId = (iobDefaults as any)['GIFT_CARD_DEFAULT_CARD_PROGRAM_ID'];
        const giftCardWalletId = (iobDefaults as any)['GIFT_CARD_DEFAULT_WALLET_ID'];

        if (!orgId || !giftCardProgramId || !giftCardWalletId) {
            throw new Error('Gift Card defaults not found. Run org/program setup first.');
        }

        // Create Gift Card with 0 initial balance
        const createPayload = buildGiftCardPayload(ENV, orgId, giftCardProgramId, giftCardWalletId, '0');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: issuerToken,
            payload: createPayload,
            name: 'create-gift-card-request'
        });

        const createResponse = await cardholderApi.createCardholder(createPayload, issuerToken);
        const createBody = await safeParseBody(createResponse);

        await attachJsonResponse(testInfo, {
            status: createResponse.status(),
            headers: createResponse.headers(),
            body: createBody,
            name: 'create-gift-card-response'
        });

        const cardId = extractCardId(createBody);
        const mobile = createPayload.mobile as string;

        if (!cardId) {
            throw new Error(`Failed to create Gift Card. Status: ${createResponse.status()}. Body: ${JSON.stringify(createBody)}`);
        }

        console.log(`Created Gift Card: ${cardId} with 0 initial balance`);

        // Poll for card readiness
        let cardReady = false;
        for (let i = 0; i < 10; i++) {
            const detailsResponse = await cardsApi.fetchCardDetails(cardId, issuerToken);
            const detailsBody = await safeParseBody(detailsResponse);
            if (detailsBody.status !== 'PENDING' && detailsBody.last4Digit) {
                cardReady = true;
                break;
            }
            await new Promise(resolve => setTimeout(resolve, 2000));
        }

        if (!cardReady) {
            console.warn('Card may not be fully ready, proceeding anyway...');
        }

        // Activate Gift Card (OTP flow)
        const otpPayload = buildIobGcOtpPayload(cardId);
        const otpResponse = await iobGcApi.requestActivationOtp(otpPayload, issuerToken);
        const otpBody = await safeParseBody(otpResponse);

        if (otpResponse.status() !== 200) {
            console.warn(`OTP request failed with status ${otpResponse.status()}. Card might be auto-activated.`);
            return { cardId, mobile, walletId: giftCardWalletId };
        }

        const sessionId = otpBody.sessionId || 'OTPBLOCKED';
        const verifyPayload = buildIobGcOtpVerifyPayload(cardId, '111111', sessionId);
        await iobGcApi.verifyActivationOtp(verifyPayload, issuerToken);

        console.log('Gift Card activated successfully');
        return { cardId, mobile, walletId: giftCardWalletId };
    }

    /**
     * Helper: Load money to a Gift Card using load via account API
     */
    async function loadGiftCard(
        testInfo: any,
        cardId: string,
        walletId: string,
        amount: string,
        attachName: string
    ): Promise<{ status: number; body: any }> {
        const loadPayload = buildGiftCardLoadPayload(cardId, walletId, amount);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: `${attachName}-request`
        });

        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);

        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: `${attachName}-response`
        });

        return { status: loadResponse.status(), body: loadBody };
    }

    // Test 1: Load ₹50 (should succeed - within limit)
    test('should successfully load ₹50 to Gift Card', async ({ }, testInfo) => {
        console.log('\n=== Test: Load ₹50 Success ===');

        const { cardId, walletId } = await createAndActivateGiftCard(testInfo);

        const { status, body } = await loadGiftCard(testInfo, cardId, walletId, '50', 'load-50');

        console.log(`Load ₹50 Status: ${status}`);
        console.log(`Load ₹50 Body: ${JSON.stringify(body, null, 2)}`);

        expect([200, 201, 202]).toContain(status);
        console.log('✅ Load ₹50 successful');
    });

    // Test 2: Load ₹10000 (should succeed - max limit exactly)
    test('should successfully load ₹10000 to Gift Card (max limit)', async ({ }, testInfo) => {
        console.log('\n=== Test: Load ₹10000 (Max Limit) Success ===');

        const { cardId, walletId } = await createAndActivateGiftCard(testInfo);

        const { status, body } = await loadGiftCard(testInfo, cardId, walletId, MAX_LOAD_AMOUNT.toString(), 'load-10000');

        console.log(`Load ₹10000 Status: ${status}`);
        console.log(`Load ₹10000 Body: ${JSON.stringify(body, null, 2)}`);

        expect([200, 201, 202]).toContain(status);
        console.log('✅ Load ₹10000 (max limit) successful');
    });

    // Test 3: Load ₹10001 (should fail - over max limit)
    test('should fail to load ₹10001 to Gift Card (over max limit)', async ({ }, testInfo) => {
        console.log('\n=== Test: Load ₹10001 (Over Max Limit) Failure ===');

        const { cardId, walletId } = await createAndActivateGiftCard(testInfo);

        const { status, body } = await loadGiftCard(testInfo, cardId, walletId, '10001', 'load-10001');

        console.log(`Load ₹10001 Status: ${status}`);
        console.log(`Load ₹10001 Body: ${JSON.stringify(body, null, 2)}`);

        // Expect failure
        const loadFailed = status >= 400 ||
            (body?.message && (
                body.message.toLowerCase().includes('limit') ||
                body.message.toLowerCase().includes('exceed') ||
                body.message.toLowerCase().includes('maximum')
            ));

        expect(loadFailed).toBeTruthy();
        console.log('✅ Load ₹10001 correctly rejected (over max limit)');
    });

    // Test 4: Second load should fail (load count = 1)
    test('should fail second load on Gift Card (load count limit = 1)', async ({ }, testInfo) => {
        console.log('\n=== Test: Second Load Failure ===');

        const { cardId, walletId } = await createAndActivateGiftCard(testInfo);

        // First load - should succeed
        const { status: firstStatus } = await loadGiftCard(testInfo, cardId, walletId, '5000', 'first-load');
        console.log(`First Load Status: ${firstStatus}`);
        expect([200, 201, 202]).toContain(firstStatus);
        console.log('First load of ₹5000 successful');

        await new Promise(resolve => setTimeout(resolve, 2000));

        // Second load - should fail
        const { status: secondStatus, body: secondBody } = await loadGiftCard(testInfo, cardId, walletId, '1000', 'second-load');

        console.log(`Second Load Status: ${secondStatus}`);
        console.log(`Second Load Body: ${JSON.stringify(secondBody, null, 2)}`);

        // Expect failure
        const loadFailed = secondStatus >= 400 ||
            (secondBody?.message && (
                secondBody.message.toLowerCase().includes('limit') ||
                secondBody.message.toLowerCase().includes('count') ||
                secondBody.message.toLowerCase().includes('already')
            ));

        expect(loadFailed).toBeTruthy();
        console.log('✅ Second load correctly rejected (load count limit = 1)');
    });

    // Test 5: Second load after backdating should still fail (lifetime count)
    test('should fail second load even after backdating initial load (lifetime count)', async ({ }, testInfo) => {
        console.log('\n=== Test: Second Load After Backdate Failure ===');

        const { cardId, walletId } = await createAndActivateGiftCard(testInfo);

        // First load
        const { status: firstStatus } = await loadGiftCard(testInfo, cardId, walletId, '5000', 'first-load-backdate');
        expect([200, 201, 202]).toContain(firstStatus);
        console.log('First load of ₹5000 successful');

        await new Promise(resolve => setTimeout(resolve, 2000));

        // Backdate the initial load by 1 day (24 hours)
        const backdatePayload = CardBackdateApi.buildBackdatePayload(24, 'GC Load Backdate Test');

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cardholder/card-load-entries/${cardId}`,
            token: adminToken,
            payload: backdatePayload,
            name: 'backdate-load-request'
        });

        const backdateResponse = await cardBackdateApi.backdateCardLoadEntries(cardId, backdatePayload, adminToken);
        const backdateBody = await safeParseBody(backdateResponse);

        await attachJsonResponse(testInfo, {
            status: backdateResponse.status(),
            headers: backdateResponse.headers(),
            body: backdateBody,
            name: 'backdate-load-response'
        });

        console.log(`Backdate Status: ${backdateResponse.status()}`);
        expect([200, 201, 202]).toContain(backdateResponse.status());
        console.log('Load entries backdated by 1 day');

        await new Promise(resolve => setTimeout(resolve, 2000));

        // Now attempt a second load - should still fail
        const { status: secondStatus, body: secondBody } = await loadGiftCard(testInfo, cardId, walletId, '1000', 'second-load-after-backdate');

        console.log(`Second Load (After Backdate) Status: ${secondStatus}`);
        console.log(`Second Load (After Backdate) Body: ${JSON.stringify(secondBody, null, 2)}`);

        // Expect failure - load count is lifetime, not daily
        const loadFailed = secondStatus >= 400 ||
            (secondBody?.message && (
                secondBody.message.toLowerCase().includes('limit') ||
                secondBody.message.toLowerCase().includes('count') ||
                secondBody.message.toLowerCase().includes('already')
            ));

        expect(loadFailed).toBeTruthy();
        console.log('✅ Second load after backdate correctly rejected (lifetime count = 1)');
    });
});
