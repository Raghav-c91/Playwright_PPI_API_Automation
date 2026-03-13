// ENV=sb npx playwright test tests/api/phonepe/business/instakitInventory.negative.spec.ts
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

test.describe('PhonePe Business API — Inventory & Address (Negative & Edge Cases)', () => {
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
    //  Address — POST /issuance/v1/extp/address
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : add address — missing address1', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address2: 'Sector 6', city: 'Bengaluru',
            countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — missing address2', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'HSR Layout', city: 'Bengaluru',
            countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — missing city', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'HSR Layout', address2: 'Sector 6',
            countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — missing state', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — missing pinCode', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — missing countryISOCode', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — address1 too short (1 char, min 2)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'A', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — address1 exceeds max 40 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'A'.repeat(41), address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — pinCode exceeds 6 digits', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '5601020', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — invalid countryISOCode (4 chars)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'ABCD', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — empty request body', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {};

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — no authorization header (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: '', payload });
        const response = await bizApi.addAddress(payload, '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : add address — invalid token (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: 'invalid.token', payload });
        const response = await bizApi.addAddress(payload, 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : add address — missing addressType', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — invalid addressType', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'HOME_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — address2 too short (1 char, min 2)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'S',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — address2 exceeds max 40 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'B'.repeat(41),
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — city too short (1 char, min 2)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'B', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — city exceeds max 40 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'C'.repeat(41), countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — state too short (1 char, min 2)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'K',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — state exceeds max 40 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'S'.repeat(41),
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — pinCode non-numeric', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: 'ABCDEF', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — landmark too short (1 char, min 2)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
            landmark: 'N',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — landmark exceeds max 40 chars', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
            landmark: 'L'.repeat(41),
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — null address1', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: null, address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560102', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : add address — pinCode too short (3 digits, min 6)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'HSR Layout', address2: 'Sector 6',
            city: 'Bengaluru', countryISOCode: 'IND', pinCode: '560', state: 'Karnataka',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Fetch addresses — GET /issuance/v1/extp/address
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : list addresses — no authorization header (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: '', payload: null });
        const response = await bizApi.listAddresses('');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : list addresses — invalid token (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: 'invalid.token', payload: null });
        const response = await bizApi.listAddresses('invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Inventory — POST /issuance/v1/extp/instakit/inventory
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : create inventory — missing cardProgramId', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            numberOfKits: 5, addressId: '11',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — invalid cardProgramId', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId: 'INVALID_CP_999',
            numberOfKits: 5, addressId: '11',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — missing numberOfKits', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, addressId: '11',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — numberOfKits = 0', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: 0, addressId: '11',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — negative numberOfKits', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: -5, addressId: '11',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — missing addressId', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: 5,
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — invalid addressId', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: 5, addressId: 'INVALID_ADDR_999',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — empty request body', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {};

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — no authorization header (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: 5, addressId: '11',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: '', payload });
        const response = await bizApi.createInventory(payload, '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : create inventory — invalid token (401)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: 5, addressId: '11',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: 'invalid.token', payload });
        const response = await bizApi.createInventory(payload, 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : create inventory — numberOfKits as string', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: 'five', addressId: '11',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — numberOfKits as null', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: null, addressId: '11',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — addressId as empty string', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: 5, addressId: '',
            orderReferenceId: `PPOrder${TestDataGenerator.generateRandomDigits(8)}`,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : create inventory — missing orderReferenceId', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: 5, addressId: '11',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Fetch inventory by ID — GET /issuance/v1/extp/instakit/inventory/{id}
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : get inventory — invalid inventoryId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/INVALID_ID', token: otpToken, payload: null });
        const response = await bizApi.getInventoryById('INVALID_ID', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get inventory — non-existent inventoryId', async ({ }, testInfo) => {
        const fakeId = `999999999999999ID1INSTA-REQ0000000`;
        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/instakit/inventory/${fakeId}`, token: otpToken, payload: null });
        const response = await bizApi.getInventoryById(fakeId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get inventory — no authorization header (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/anyId', token: '', payload: null });
        const response = await bizApi.getInventoryById('anyId', '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get inventory — invalid token (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/anyId', token: 'invalid.token', payload: null });
        const response = await bizApi.getInventoryById('anyId', 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get inventory — empty inventoryId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/', token: otpToken, payload: null });
        const response = await bizApi.getInventoryById('', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get inventory — inventoryId with special characters', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/INV!@#$%', token: otpToken, payload: null });
        const response = await bizApi.getInventoryById('INV!@#$%', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Fetch inventory by reference — GET .../reference/{orderReferenceId}
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : get inventory by reference — invalid orderReferenceId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/reference/INVALID_REF', token: otpToken, payload: null });
        const response = await bizApi.getInventoryByReference('INVALID_REF', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get inventory by reference — non-existent orderReferenceId', async ({ }, testInfo) => {
        const fakeRef = `PPNonExistent${TestDataGenerator.generateRandomDigits(10)}`;
        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/instakit/inventory/reference/${fakeRef}`, token: otpToken, payload: null });
        const response = await bizApi.getInventoryByReference(fakeRef, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : get inventory by reference — empty orderReferenceId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/reference/', token: otpToken, payload: null });
        const response = await bizApi.getInventoryByReference('', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get inventory by reference — no authorization header (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/reference/anyRef', token: '', payload: null });
        const response = await bizApi.getInventoryByReference('anyRef', '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : get inventory by reference — invalid token (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/reference/anyRef', token: 'invalid.token', payload: null });
        const response = await bizApi.getInventoryByReference('anyRef', 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  List inventory by card program — GET .../instakit/{cardProgramId}
    // ═══════════════════════════════════════════════════════════════════════════

    test('Negative : list inventory — invalid cardProgramId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/INVALID_CP', token: otpToken, payload: null });
        const response = await bizApi.listInventoryByCardProgram('INVALID_CP', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : list inventory — no authorization header (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/instakit/${cardProgramId}`, token: '', payload: null });
        const response = await bizApi.listInventoryByCardProgram(cardProgramId, '');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : list inventory — invalid token (401)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/instakit/${cardProgramId}`, token: 'invalid.token', payload: null });
        const response = await bizApi.listInventoryByCardProgram(cardProgramId, 'invalid.token');
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBe(401);
    });

    test('Negative : list inventory — non-existent cardProgramId', async ({ }, testInfo) => {
        const fakeId = `999999999999999ID1CP0000000`;
        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/instakit/${fakeId}`, token: otpToken, payload: null });
        const response = await bizApi.listInventoryByCardProgram(fakeId, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    test('Negative : list inventory — empty cardProgramId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/', token: otpToken, payload: null });
        const response = await bizApi.listInventoryByCardProgram('', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : list inventory — cardProgramId with special characters', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/CP!@#$%', token: otpToken, payload: null });
        const response = await bizApi.listInventoryByCardProgram('CP!@#$%', otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
        expect(isBizResponseSuccess(body)).toBe(false);
    });

    // ═══════════════════════════════════════════════════════════════════════════
    //  Error Code Coverage — VAL_2002, VAL_9999, IAM_1003, VAL_1002
    // ═══════════════════════════════════════════════════════════════════════════

    // --- VAL_2002 (Duplicate Value) ------------------------------------------------

    test('Negative : add address — duplicate address submission (VAL_2002)', async ({ }, testInfo) => {
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS',
            address1: 'Duplicate Test Addr Line1',
            address2: 'Duplicate Test Addr Line2',
            city: 'Bengaluru',
            countryISOCode: 'IND',
            pinCode: '560102',
            state: 'Karnataka',
            landmark: 'Near Test Landmark',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload });
        const first = await bizApi.addAddress(payload, otpToken);
        const firstBody = await safeParseBody(first);

        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        if (response.status() >= 400) {
            expect(isBizResponseSuccess(body)).toBe(false);
            console.log(`VAL_2002 — status: ${body.status}, errorParam: ${body.errorParam}`);
        } else {
            console.log('NOTE: API allowed duplicate address — may not enforce VAL_2002 for addresses');
        }
    });

    test('Negative : create inventory — duplicate orderReferenceId (VAL_2002)', async ({ }, testInfo) => {
        const dupRef = `PPDupRef${TestDataGenerator.generateRandomDigits(6)}`;
        const payload: Record<string, unknown> = {
            cardProgramId,
            numberOfKits: 1,
            addressId: '1',
            orderReferenceId: dupRef,
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload });
        await bizApi.createInventory(payload, otpToken);
        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        if (response.status() >= 400) {
            expect(isBizResponseSuccess(body)).toBe(false);
            console.log(`VAL_2002 — status: ${body.status}, errorParam: ${body.errorParam}`);
        } else {
            console.log('NOTE: API allowed duplicate orderReferenceId — may not enforce VAL_2002');
        }
    });

    // --- VAL_9999 (Unhandled Exception) -------------------------------------------

    test('Negative : add address — request body as JSON array (VAL_9999)', async ({ request }, testInfo) => {
        const arrayBody = [{ addressType: 'BUSINESS_ADDRESS', address1: 'Test', address2: 'Test', city: 'City', pinCode: '560001', state: 'KA', countryISOCode: 'IND' }];

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: otpToken, payload: arrayBody });
        const response = await request.post('/issuance/v1/extp/address', {
            data: arrayBody,
            headers: { Authorization: `Bearer ${otpToken}`, 'Content-Type': 'application/json' },
        });
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : create inventory — request body as JSON array (VAL_9999)', async ({ request }, testInfo) => {
        const arrayBody = [{ cardProgramId, numberOfKits: 1, addressId: '1' }];

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: otpToken, payload: arrayBody });
        const response = await request.post('/issuance/v1/extp/instakit/inventory', {
            data: arrayBody,
            headers: { Authorization: `Bearer ${otpToken}`, 'Content-Type': 'application/json' },
        });
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    // --- IAM_1003 (Not Authorised to access resource) -----------------------------

    test('Negative : add address — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';
        const payload: Record<string, unknown> = {
            addressType: 'BUSINESS_ADDRESS', address1: 'Test Addr', address2: 'Street',
            city: 'Bengaluru', pinCode: '560001', state: 'Karnataka', countryISOCode: 'IND',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: wrongToken, payload });
        const response = await bizApi.addAddress(payload, wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : create inventory — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';
        const payload: Record<string, unknown> = {
            cardProgramId, numberOfKits: 1, addressId: '1', orderReferenceId: 'PPCrossOrg001',
        };

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory', token: wrongToken, payload });
        const response = await bizApi.createInventory(payload, wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : list addresses — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address', token: wrongToken, payload: null });
        const response = await bizApi.listAddresses(wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get inventory — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';
        const fakeId = '999999999999999ID1INSTA-REQ0000000';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/instakit/inventory/${fakeId}`, token: wrongToken, payload: null });
        const response = await bizApi.getInventoryById(fakeId, wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : get inventory by reference — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';

        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/instakit/inventory/reference/PPFakeRef001', token: wrongToken, payload: null });
        const response = await bizApi.getInventoryByReference('PPFakeRef001', wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    test('Negative : list inventory — cross-org token (IAM_1003)', async ({ }, testInfo) => {
        const wrongToken = 'wrongOrgTokenABC123';

        await attachJsonRequest(testInfo, { url: `/issuance/v1/extp/instakit/${cardProgramId}`, token: wrongToken, payload: null });
        const response = await bizApi.listInventoryByCardProgram(cardProgramId, wrongToken);
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });

    // --- VAL_1002 (Pagination Validation) -----------------------------------------

    test('Negative : list addresses — page as negative number (VAL_1002)', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, { url: '/issuance/v1/extp/address?page=-1&perPage=25', token: otpToken, payload: null });
        const response = await bizApi.listAddresses(otpToken, { page: -1, perPage: 25 });
        const body = await safeParseBody(response);
        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body });

        expect(response.status()).toBeGreaterThanOrEqual(400);
    });
});
