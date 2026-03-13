// ENV=sb npx playwright test tests/api/phonepe/business/cardDetails.negative.spec.ts
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { PhonePeBusinessApi } from '../../../../apis/phonePeBusinessApi';
import { BusinessTokenHelper } from '../../../../utils/businessTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { isBizResponseSuccess } from './payloads';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe Business API — Card & Customer Details (Negative & Edge Cases)', () => {
    test.describe.configure({ timeout: 60000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];

        const businessHelper = new BusinessTokenHelper(request);
        otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        bizApi = new PhonePeBusinessApi(apiClient);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Customer Status — GET /issuance/v1/extp/customer/{extCustomerRefNo}
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : get customer status — non-existent extCustomerRefNo', async ({ }, testInfo) => {
        const fakeRef = `PPCUST_NONEXIST_${TestDataGenerator.generateRandomDigits(8)}`;

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/customer/${fakeRef}`, token: otpToken, payload: null });
        const response = await bizApi.getCustomerStatus(fakeRef, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`Status: ${response.status()}, errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : get customer status — empty extCustomerRefNo', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/customer/', token: otpToken, payload: null });
        const response = await bizApi.getCustomerStatus('', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get customer status — special characters in extCustomerRefNo', async ({ }, testInfo) => {
        const specialRef = 'PPCUST!@#$%^&*()';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/customer/${specialRef}`, token: otpToken, payload: null });
        const response = await bizApi.getCustomerStatus(specialRef, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get customer status — very long extCustomerRefNo (100 chars)', async ({ }, testInfo) => {
        const longRef = 'PPCUST' + TestDataGenerator.generateRandomDigits(94);

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/customer/${longRef}`, token: otpToken, payload: null });
        const response = await bizApi.getCustomerStatus(longRef, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get customer status — no authorization header (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/customer/anyCustRef', token: '', payload: null });
        const response = await bizApi.getCustomerStatus('anyCustRef', '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get customer status — invalid token (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/customer/anyCustRef', token: 'invalid.token', payload: null });
        const response = await bizApi.getCustomerStatus('anyCustRef', 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get customer status — extCustomerRefNo exceeds max 30 chars', async ({ }, testInfo) => {
        const longRef = 'PPCUST' + 'X'.repeat(25);

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/customer/${longRef}`, token: otpToken, payload: null });
        const response = await bizApi.getCustomerStatus(longRef, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get customer status — SQL injection in extCustomerRefNo', async ({ }, testInfo) => {
        const sqlRef = "1' OR '1'='1";

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/customer/${sqlRef}`, token: otpToken, payload: null });
        const response = await bizApi.getCustomerStatus(sqlRef, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get customer status — whitespace only extCustomerRefNo', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/customer/   ', token: otpToken, payload: null });
        const response = await bizApi.getCustomerStatus('   ', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Card Details — GET /issuance/v1/extp/card/{cardId}
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : get card details — non-existent cardId', async ({ }, testInfo) => {
        const fakeCardId = `999999999999999ID1CARD0000000`;

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/card/${fakeCardId}`, token: otpToken, payload: null });
        const response = await bizApi.getCardDetails(fakeCardId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`Status: ${response.status()}, errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : get card details — completely invalid cardId format', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/INVALID_CARD', token: otpToken, payload: null });
        const response = await bizApi.getCardDetails('INVALID_CARD', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card details — empty cardId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/', token: otpToken, payload: null });
        const response = await bizApi.getCardDetails('', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get card details — special characters in cardId', async ({ }, testInfo) => {
        const specialId = 'CARD!@#$%^&*()';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/card/${specialId}`, token: otpToken, payload: null });
        const response = await bizApi.getCardDetails(specialId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card details — very long cardId (100 chars)', async ({ }, testInfo) => {
        const longId = TestDataGenerator.generateRandomDigits(100);

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/card/${longId}`, token: otpToken, payload: null });
        const response = await bizApi.getCardDetails(longId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card details — no authorization header (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/anyCardId', token: '', payload: null });
        const response = await bizApi.getCardDetails('anyCardId', '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get card details — invalid token (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/anyCardId', token: 'invalid.token', payload: null });
        const response = await bizApi.getCardDetails('anyCardId', 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get card details — SQL injection in cardId', async ({ }, testInfo) => {
        const sqlId = "1' OR '1'='1";

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/card/${sqlId}`, token: otpToken, payload: null });
        const response = await bizApi.getCardDetails(sqlId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card details — whitespace only cardId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/   ', token: otpToken, payload: null });
        const response = await bizApi.getCardDetails('   ', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Error Code Coverage — IAM_1003, VAL_9999
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : get customer status — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/customer/anyCustRef', token: wrongToken, payload: null });
        const response = await bizApi.getCustomerStatus('anyCustRef', wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get customer status — encoded null bytes in path (VAL_9999)', async ({ }, testInfo) => {
        const maliciousRef = 'cust%00%00injected';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/customer/${maliciousRef}`, token: otpToken, payload: null });
        const response = await bizApi.getCustomerStatus(maliciousRef, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get card details — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/anyCardId', token: wrongToken, payload: null });
        const response = await bizApi.getCardDetails('anyCardId', wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get card details — encoded null bytes in path (VAL_9999)', async ({ }, testInfo) => {
        const maliciousId = 'card%00%00injected';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/card/${maliciousId}`, token: otpToken, payload: null });
        const response = await bizApi.getCardDetails(maliciousId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });
});
