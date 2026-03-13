// ENV=sb npx playwright test tests/api/phonepe/business/cardIssuance.negative.spec.ts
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
import {
    buildInstakitPayload,
    buildPersonalizedCardPayload,
    isBizResponseSuccess,
} from './payloads';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe Business API — Card Issuance (Negative & Edge Cases)', () => {
    test.describe.configure({ timeout: 60000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;
    let cardProgramId: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'];

        const businessHelper = new BusinessTokenHelper(request);
        otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        bizApi = new PhonePeBusinessApi(apiClient);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Instakit Issuance — POST /issuance/v1/extp/instakit
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : instakit — missing kitNumber', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            last4Digits: '1234',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            name: 'Test Customer',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`Status: ${response.status()}, errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : instakit — missing last4Digits', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            name: 'Test Customer',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`Status: ${response.status()}, errorParam: ${body.errorParam}, msg: ${body.errorMesssage || body.errorMessage}`);
    });

    test('Negative : instakit — missing extCardRefNo', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: '1234',
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            name: 'Test Customer',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — missing extCustomerRefNo', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: '1234',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            name: 'Test Customer',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — empty request body', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {};

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — invalid kitNumber (non-existent)', async ({ }, testInfo) => {
        const payload = buildInstakitPayload('INVALID_KIT_999', '9999');

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — last4Digits mismatch with kitNumber', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const kitNumber = (defaults as any)['DEFAULT_KIT_NUMBER'];
        if (!kitNumber) return;

        const payload = buildInstakitPayload(kitNumber, '0000');

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — last4Digits exceeds max length (5 chars)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: '12345',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — extCardRefNo exceeds max length (31 chars)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: '1234',
            extCardRefNo: 'A'.repeat(31),
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — extCustomerRefNo exceeds max length (31 chars)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: '1234',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: 'B'.repeat(31),
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — no authorization header (401)', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const kitNumber = (defaults as any)['DEFAULT_KIT_NUMBER'] || '240000000000';
        const last4 = (defaults as any)['DEFAULT_KIT_LAST4'] || '1234';
        const payload = buildInstakitPayload(kitNumber, last4);

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: '', payload });
        const response = await bizApi.issueInstakit(payload, '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : instakit — invalid token (401)', async ({ }, testInfo) => {
        const payload = buildInstakitPayload('240000000000', '1234');

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: 'invalid.jwt.token', payload });
        const response = await bizApi.issueInstakit(payload, 'invalid.jwt.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : instakit — kitNumber exceeds max 12 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '1'.repeat(13),
            last4Digits: '1234',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — kitNumber with special characters', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: 'HY@#$%^&*()',
            last4Digits: '1234',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — last4Digits non-numeric', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: 'ABCD',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — last4Digits too short (3 chars)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: '123',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — null kitNumber', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: null,
            last4Digits: '1234',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — null last4Digits', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: null,
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — extCardRefNo as empty string', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: '1234',
            extCardRefNo: '',
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — extCustomerRefNo as empty string', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: '1234',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: '',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : instakit — name exceeds max 200 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            kitNumber: '240000000000',
            last4Digits: '1234',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            name: 'A'.repeat(201),
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Personalised Card — POST /issuance/v1/extp/card
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : personalized card — missing cardProgramId', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — invalid cardProgramId', async ({ }, testInfo) => {
        const payload = buildPersonalizedCardPayload('INVALID_CP_ID_999');

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — missing name', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — missing nameOnCard', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — nameOnCard exceeds max 20 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'A'.repeat(21),
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — missing extCardRefNo', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — missing extCustomerRefNo', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — missing addresses object', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address missing pincode', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — invalid pincode (3 digits)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '123', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — invalid countryISOCode', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'INVALID',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — empty request body', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {};

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — no authorization header (401)', async ({ }, testInfo) => {
        const payload = buildPersonalizedCardPayload(cardProgramId);

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: '', payload });
        const response = await bizApi.issuePersonalizedCard(payload, '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : personalized card — name exceeds max 200 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'A'.repeat(201),
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address1 too short (1 char, min 2)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'A', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address1 exceeds max 40 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'A'.repeat(41), address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — invalid token (401)', async ({ }, testInfo) => {
        const payload = buildPersonalizedCardPayload(cardProgramId);

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: 'invalid.token', payload });
        const response = await bizApi.issuePersonalizedCard(payload, 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : personalized card — invalid addressType', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'HOME_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address missing address1', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address missing address2', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address missing city', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address missing state', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address missing countryISOCode', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address2 too short (1 char, min 2)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'S',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — address2 exceeds max 40 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'B'.repeat(41),
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — city too short (1 char, min 2)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'B', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — city exceeds max 40 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'C'.repeat(41), state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — state too short (1 char, min 2)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'K', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — state exceeds max 40 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'S'.repeat(41), countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — countryISOCode too short (1 char)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'I',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — pincode non-numeric', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: 'ABCDEF', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — pincode exceeds max 6 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '5600011', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — extCardRefNo exceeds max 30 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: 'R'.repeat(31),
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — extCustomerRefNo exceeds max 30 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: 'Q'.repeat(31),
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — null cardProgramId', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId: null,
            name: 'Test User',
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — null name', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: null,
            nameOnCard: 'TestU',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : personalized card — null nameOnCard', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Test User',
            nameOnCard: null,
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Error Code Coverage — VAL_2002, VAL_9999, IAM_1003
    // ═══════════════════════════════════════════════════════════════════════════

    // --- VAL_2002 (Duplicate Value) ------------------------------------------------

    test('Negative : instakit — duplicate extCardRefNo already used (VAL_2002)', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const usedRef = (defaults as any)['DEFAULT_EXT_CARD_REF_NO'] || 'card0017';
        const payload: Record<string, unknown> = {
            kitNumber: '999999999999',
            last4Digits: '0000',
            extCardRefNo: usedRef,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            name: 'Dup CardRef Test',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`VAL_2002 — status: ${body.status}, errorParam: ${body.errorParam}`);
    });

    test('Negative : instakit — duplicate extCustomerRefNo (KNOWN BEHAVIOUR: API maps to existing customer)', async ({ }, testInfo) => {
        // VAL_2002 does NOT apply to extCustomerRefNo for instakit either.
        // The API maps the new instakit to the existing customer identified by extCustomerRefNo.
        // Note: this test will also fail at the kitNumber/last4Digits level (VAL_1001/VAL_2001)
        // since '999999999999' is not a real kit — the customer-ref behaviour is only observable
        // when both kit and extCustomerRefNo are valid. This is documented as a known gap.
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const usedRef = (defaults as any)['DEFAULT_EXT_CUSTOMER_REF_NO'] || 'cust0014';
        const payload: Record<string, unknown> = {
            kitNumber: '999999999999',
            last4Digits: '0000',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: usedRef,
            name: 'Dup CustRef Test',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload });
        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        // Expect a 400 because the kitNumber is invalid — not because of duplicate extCustomerRefNo.
        // VAL_2002 is not enforced for extCustomerRefNo (by design).
        expect(response.status()).toBeGreaterThanOrEqual(400);
        console.log(`KNOWN BEHAVIOUR: status: ${body.status}, errorParam: ${body.errorParam} (likely kitNumber/last4Digits, not VAL_2002)`);
    });

    test('Negative : personalized card — duplicate extCardRefNo already used (VAL_2002)', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const usedRef = (defaults as any)['DEFAULT_EXT_CARD_REF_NO'] || 'card0017';
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Dup CardRef User',
            nameOnCard: 'DupTest',
            extCardRefNo: usedRef,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
        console.log(`VAL_2002 — status: ${body.status}, errorParam: ${body.errorParam}`);
    });

    test('Negative : personalized card — duplicate extCustomerRefNo (KNOWN GAP: API allows, links to existing customer)', async ({ }, testInfo) => {
        // VAL_2002 does NOT apply to extCustomerRefNo for personalized cards.
        // PhonePe intentionally allows the same extCustomerRefNo to issue multiple cards —
        // the API simply maps the new card to the existing customer rather than rejecting.
        // This test documents and verifies that known behaviour.
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const usedRef = (defaults as any)['DEFAULT_EXT_CUSTOMER_REF_NO'] || 'cust0014';
        const payload: Record<string, unknown> = {
            cardProgramId,
            name: 'Dup CustRef User',
            nameOnCard: 'DupTest',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: usedRef,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        // API returns 200 and creates a new card linked to the existing customer — this is by design.
        if (response.status() === 200) {
            console.log('KNOWN BEHAVIOUR: API allows duplicate extCustomerRefNo — new card issued to existing customer');
            expect(body.status).toBe('0000');
        } else {
            // If the API ever starts enforcing VAL_2002 here, log it as an improvement
            console.log(`API now rejects duplicate extCustomerRefNo — status: ${body.status}, errorParam: ${body.errorParam}`);
            expect(response.status()).toBeGreaterThanOrEqual(400);
        }
    });

    // --- VAL_9999 (Unhandled Exception) -------------------------------------------

    test('Negative : instakit — request body as JSON array (VAL_9999)', async ({ request }, testInfo) => {
        const arrayBody = [{ kitNumber: '240000111911', last4Digits: '6725' }];

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: otpToken, payload: arrayBody });
        const response = await request.post('/issuance/v1/extp/instakit', {
            data: arrayBody,
            headers: { Authorization: `Bearer ${otpToken}`, 'Content-Type': 'application/json' },
        });
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : personalized card — request body as JSON array (VAL_9999)', async ({ request }, testInfo) => {
        const arrayBody = [{ cardProgramId, name: 'Test', nameOnCard: 'T' }];

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload: arrayBody });
        const response = await request.post('/issuance/v1/extp/card', {
            data: arrayBody,
            headers: { Authorization: `Bearer ${otpToken}`, 'Content-Type': 'application/json' },
        });
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    // --- IAM_1003 (Not Authorised to access resource) -----------------------------

    test('Negative : instakit — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';
        const payload: Record<string, unknown> = {
            kitNumber: '240000111911',
            last4Digits: '1234',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            name: 'Cross Org Test',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit', token: wrongToken, payload });
        const response = await bizApi.issueInstakit(payload, wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : personalized card — cross-org cardProgramId (IAM_1003)', async ({ }, testInfo) => {
        const crossOrgCpId = `260101000000000ID1CP${TestDataGenerator.generateRandomDigits(7)}`;
        const payload: Record<string, unknown> = {
            cardProgramId: crossOrgCpId,
            name: 'Cross Org User',
            nameOnCard: 'CrossOrg',
            extCardRefNo: `PPCARD${TestDataGenerator.generateRandomDigits(6)}`,
            extCustomerRefNo: `PPCUST${TestDataGenerator.generateRandomDigits(6)}`,
            addresses: {
                addressType: 'DELIVERY_ADDRESS', address1: 'Flat 1', address2: 'Street 2',
                pincode: '560001', city: 'Bangalore', state: 'Karnataka', countryISOCode: 'IND',
            },
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/card', token: otpToken, payload });
        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });
});
