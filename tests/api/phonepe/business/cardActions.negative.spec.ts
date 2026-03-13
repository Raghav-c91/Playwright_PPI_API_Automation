// ENV=sb npx playwright test tests/api/phonepe/business/cardActions.negative.spec.ts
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

test.describe('PhonePe Business API — Card Actions (Negative & Edge Cases)', () => {
    test.describe.configure({ timeout: 60000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;
    let orgId: string;
    let cardId: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        orgId = defaults.DEFAULT_ORG_ID;
        cardId = (defaults as any)['DEFAULT_CARD_ID'] || '';

        const businessHelper = new BusinessTokenHelper(request);
        otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        bizApi = new PhonePeBusinessApi(apiClient);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Validate Kit — POST /issuance/v1/extp/instakit/validate
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : validate kit — missing kitNumber', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { last4Digits: '1234' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : validate kit — missing last4Digits', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '240000111911' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : validate kit — empty request body', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {};

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — non-existent kitNumber', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '999999999999', last4Digits: '9999' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — kitNumber exceeds max 12 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '1'.repeat(13), last4Digits: '1234' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — last4Digits exceeds max 4 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '240000111911', last4Digits: '12345' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — last4Digits too short (3 chars)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '240000111911', last4Digits: '123' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — last4Digits non-numeric', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '240000111911', last4Digits: 'ABCD' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — no authorization header (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '240000111911', last4Digits: '1234' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: '', payload });
        const response = await bizApi.validateKit(payload, '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : validate kit — invalid token (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '240000111911', last4Digits: '1234' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: 'invalid.token', payload });
        const response = await bizApi.validateKit(payload, 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : validate kit — kitNumber with special characters', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: 'HY@#$%^&*()', last4Digits: '1234' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — kitNumber as empty string', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '', last4Digits: '1234' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — last4Digits as empty string', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '240000111911', last4Digits: '' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — kitNumber as null', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: null, last4Digits: '1234' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — last4Digits as null', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '240000111911', last4Digits: null };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — last4Digits with special characters', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { kitNumber: '240000111911', last4Digits: '!@#$' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : validate kit — last4Digits mismatch on valid kitNumber', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const kitNumber = (defaults as any)['DEFAULT_KIT_NUMBER'];
        if (!kitNumber) return;

        const payload: Record<string, unknown> = { kitNumber, last4Digits: '0000' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload });
        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Lock / Unlock — POST /issuance/v1/extp/card/lock
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : lock card — missing cardId', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { lock: true };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : lock card — missing lock field', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : lock card — invalid cardId (non-existent)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'INVALID_CARD_ID_999', lock: true };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : lock card — lock field as string instead of boolean', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId', lock: 'true' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : lock card — empty request body', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {};

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : lock card — no authorization header (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'anyCardId', lock: true };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: '', payload });
        const response = await bizApi.lockUnlockCard(payload, '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : lock card — invalid token (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'anyCardId', lock: true };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: 'invalid.token', payload });
        const response = await bizApi.lockUnlockCard(payload, 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : lock card — cardId as null', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: null, lock: true };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : lock card — cardId as empty string', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: '', lock: true };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : lock card — lock field as null', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const cardId = (defaults as any)['DEFAULT_CARD_ID'] || 'someCardId';
        const payload: Record<string, unknown> = { cardId, lock: null };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : lock card — lock field as integer (1)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId', lock: 1 };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : lock card — cardId with special characters', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'CARD!@#$%^&*()', lock: true };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : lock card — very long cardId (100 chars)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: TestDataGenerator.generateRandomDigits(100), lock: true };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload });
        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Block Card — POST /issuance/v1/extp/card/block
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : block card — missing cardId', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { reason: 'LOST' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : block card — missing reason', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — invalid reason value', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId', reason: 'EXPIRED' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — invalid cardId (non-existent)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardId: `999999999999999ID1CARD0000000`,
            reason: 'STOLEN',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — empty request body', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {};

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — no authorization header (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'anyCardId', reason: 'DAMAGED' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: '', payload });
        const response = await bizApi.blockCard(payload, '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : block card — invalid token (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'anyCardId', reason: 'LOST' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: 'invalid.token', payload });
        const response = await bizApi.blockCard(payload, 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : block card — reason as lowercase (lost)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId', reason: 'lost' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — reason as empty string', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId', reason: '' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — reason as null', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId', reason: null };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — cardId as null', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: null, reason: 'STOLEN' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — cardId as empty string', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: '', reason: 'DAMAGED' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — cardId with special characters', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'CARD!@#$%^&*()', reason: 'NOT_REQUIRED' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — very long cardId (100 chars)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: TestDataGenerator.generateRandomDigits(100), reason: 'LOST' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : block card — reason with numeric value', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId', reason: 12345 };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Error Code Coverage — VAL_9999, IAM_1003, VAL_1002
    // ═══════════════════════════════════════════════════════════════════════════

    // --- VAL_9999 (Unhandled Exception) -------------------------------------------

    test('Negative : validate kit — request body as JSON array (VAL_9999)', async ({ request }, testInfo) => {
        const arrayBody = [{ kitNumber: '240000111911', last4Digits: '1234' }];

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: otpToken, payload: arrayBody });
        const response = await request.post('/issuance/v1/extp/instakit/validate', {
            data: arrayBody,
            headers: { Authorization: `Bearer ${otpToken}`, 'Content-Type': 'application/json' },
        });
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : lock card — request body as JSON array (VAL_9999)', async ({ request }, testInfo) => {
        const arrayBody = [{ cardId: 'someCardId', lock: true }];

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: otpToken, payload: arrayBody });
        const response = await request.post('/issuance/v1/extp/card/lock', {
            data: arrayBody,
            headers: { Authorization: `Bearer ${otpToken}`, 'Content-Type': 'application/json' },
        });
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : block card — request body as JSON array (VAL_9999)', async ({ request }, testInfo) => {
        const arrayBody = [{ cardId: 'someCardId', reason: 'LOST' }];

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload: arrayBody });
        const response = await request.post('/issuance/v1/extp/card/block', {
            data: arrayBody,
            headers: { Authorization: `Bearer ${otpToken}`, 'Content-Type': 'application/json' },
        });
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    // --- IAM_1003 (Not Authorised to access resource) -----------------------------

    test('Negative : validate kit — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';
        const payload: Record<string, unknown> = { kitNumber: '240000111911', last4Digits: '1234' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/validate', token: wrongToken, payload });
        const response = await bizApi.validateKit(payload, wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : lock card — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';
        const payload: Record<string, unknown> = { cardId: cardId || 'someCardId', lock: true };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/lock', token: wrongToken, payload });
        const response = await bizApi.lockUnlockCard(payload, wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : block card — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';
        const payload: Record<string, unknown> = { cardId: 'fakeCardForCrossOrg', reason: 'LOST' };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: wrongToken, payload });
        const response = await bizApi.blockCard(payload, wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    // --- VAL_1002 (Length Validation) ─────────────────────────────────────────────

    test('Negative : block card — very long reason string (VAL_1002)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = { cardId: 'someCardId', reason: 'A'.repeat(500) };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card/block', token: otpToken, payload });
        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Card Programs — GET /issuance/v1/extp/org/{orgId}/cardprograms
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : get card programs — invalid orgId', async ({ }, testInfo) => {
        const fakeOrgId = 'INVALID_ORG_ID_999';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : get card programs — non-existent orgId', async ({ }, testInfo) => {
        const fakeOrgId = `999999999999999ID1OID0000000`;

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get card programs — orgId belonging to different issuer', async ({ }, testInfo) => {
        // Use a random org-format ID that is valid format but not owned by this token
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

    test('Negative : get card programs — orgId as whitespace only', async ({ }, testInfo) => {
        const fakeOrgId = '   ';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/org/${fakeOrgId}/cardprograms`, token: otpToken, payload: null });
        const response = await bizApi.getCardPrograms(fakeOrgId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });
});
