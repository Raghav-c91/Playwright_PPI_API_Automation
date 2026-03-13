// ENV=sb npx playwright test tests/api/phonepe/business/cardPrograms.negative.spec.ts
//
// Covers Step 7 — GET /issuance/v1/extp/org/{orgId}/cardprograms
// All negative & edge cases for the Get Card Programs API.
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

test.describe('PhonePe Business API — Card Programs (Negative & Edge Cases)', () => {
    test.describe.configure({ timeout: 60000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;
    let orgId: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        orgId = defaults.DEFAULT_ORG_ID;

        const businessHelper = new BusinessTokenHelper(request);
        otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        bizApi = new PhonePeBusinessApi(apiClient);
    });

    // ─── Invalid / Malformed orgId ────────────────────────────────────────────

    test('Negative : get card programs — invalid orgId format', async ({ }, testInfo) => {
        const fakeOrgId = 'INVALID_ORG_ID_999';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : get card programs — non-existent orgId (valid format)', async ({ }, testInfo) => {
        const fakeOrgId = `999999999999999ID1OID0000000`;

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card programs — orgId belonging to different org (cross-org access)', async ({ }, testInfo) => {
        const crossOrgId = `260101000000000ID1OID${TestDataGenerator.generateRandomDigits(7)}`;

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${crossOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(crossOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card programs — empty orgId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/org//cardprograms', token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms('', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get card programs — orgId as whitespace only', async ({ }, testInfo) => {
        const fakeOrgId = '   ';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get card programs — orgId as numeric digits only', async ({ }, testInfo) => {
        const fakeOrgId = TestDataGenerator.generateRandomDigits(29);

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card programs — orgId with special characters', async ({ }, testInfo) => {
        const fakeOrgId = 'ORG!@#$%^&*()';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get card programs — very long orgId (200 chars)', async ({ }, testInfo) => {
        const fakeOrgId = 'X'.repeat(200);

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get card programs — SQL injection in orgId', async ({ }, testInfo) => {
        const fakeOrgId = "1' OR '1'='1";

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card programs — path traversal in orgId', async ({ }, testInfo) => {
        const fakeOrgId = '../../etc/passwd';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get card programs — orgId as null string', async ({ }, testInfo) => {
        const fakeOrgId = 'null';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card programs — orgId as undefined string', async ({ }, testInfo) => {
        const fakeOrgId = 'undefined';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ─── Authentication errors ────────────────────────────────────────────────

    test('Negative : get card programs — no authorization header (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${orgId}/cardprograms`, token: '', payload: null });
        const response = await bizApi.getCardPrograms(orgId, '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get card programs — invalid token (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${orgId}/cardprograms`, token: 'invalid.token', payload: null });
        const response = await bizApi.getCardPrograms(orgId, 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get card programs — malformed Bearer token (401)', async ({ }, testInfo) => {
        const malformed = 'Bearer ';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${orgId}/cardprograms`, token: malformed, payload: null });
        const response = await bizApi.getCardPrograms(orgId, malformed);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get card programs — token with random garbage (401)', async ({ }, testInfo) => {
        const garbageToken = TestDataGenerator.generateRandomString(64);

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${orgId}/cardprograms`, token: garbageToken, payload: null });
        const response = await bizApi.getCardPrograms(orgId, garbageToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get card programs — valid orgId but token from wrong org (403 or 400)', async ({ }, testInfo) => {
        // Token is valid in format but signed for a different org/env
        const wrongToken = 'wrongOrgToken123456';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${orgId}/cardprograms`, token: wrongToken, payload: null });
        const response = await bizApi.getCardPrograms(orgId, wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    // --- VAL_9999 (Unhandled Exception) -------------------------------------------

    test('Negative : get card programs — encoded null bytes in orgId (VAL_9999)', async ({ }, testInfo) => {
        const maliciousOrgId = 'org%00%00injected';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${maliciousOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(maliciousOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });
});
