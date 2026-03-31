// ENV={qa,sb} npx playwright test tests/api/fyp/cards/cardOperations.spec.ts
// Pre-requisites: run tests/api/fyp/orgs/orgs.spec.ts to populate constants/fyp/defaults.json

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { CardLockApi } from '../../../../apis/cardLock';
import { CardsApi } from '../../../../apis/cards';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import {
    buildFypCardLoadPayload,
    createFreshFypGprMinKycCardActivated,
    createFreshFypGprFullKycCardActivated,
    createFreshFypGprEkycCardActivated,
    createFreshTccGprMinKycCardActivated,
    createFreshTccGprFullKycCardActivated,
    createFreshTccGprEkycCardActivated,
    extractFypPrepaidBalance,
    type FypCardOpsTokens,
} from './payloads';

const ENV = process.env.ENV || 'qa';

let adminToken: string;

function tokens(): FypCardOpsTokens {
    return { adminToken };
}

test.describe('FYP Card Operations', () => {
    test.describe.configure({ mode: 'parallel', timeout: 480000 });

    test.beforeAll(async ({ request }) => {
        const loginHelper = new LoginTokenHelper(request);
        const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = loginDetails.token;
    });

    // ── FYP GPR ────────────────────────────────────────────────────────────

    test('Positive : FYP GPR Min KYC — should create customer and activate card successfully', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshFypGprMinKycCardActivated(request, testInfo, ENV, tokens(), 'fyp-gpr-min');

        const cardsApi = new CardsApi(new ApiClient(request));
        const detailsResponse = await cardsApi.fetchCardDetails(cardId, adminToken);
        const detailsBody = (await safeParseBody(detailsResponse)) as Record<string, unknown>;
        await attachJsonResponse(testInfo, {
            status: detailsResponse.status(),
            headers: detailsResponse.headers(),
            body: detailsBody,
            name: 'fyp-gpr-min-card-details-response',
        });
        expect(detailsResponse.status()).toBe(200);
        expect(detailsBody.status).toBe('ACTIVE');
    });

    test('Positive : FYP GPR Full KYC — should create customer and activate card successfully', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshFypGprFullKycCardActivated(request, testInfo, ENV, tokens(), 'fyp-gpr-full');

        const cardsApi = new CardsApi(new ApiClient(request));
        const detailsResponse = await cardsApi.fetchCardDetails(cardId, adminToken);
        const detailsBody = (await safeParseBody(detailsResponse)) as Record<string, unknown>;
        await attachJsonResponse(testInfo, {
            status: detailsResponse.status(),
            headers: detailsResponse.headers(),
            body: detailsBody,
            name: 'fyp-gpr-full-card-details-response',
        });
        expect(detailsResponse.status()).toBe(200);
        expect(detailsBody.status).toBe('ACTIVE');
    });

    test('Positive : FYP GPR EKYC — should create customer and activate card successfully', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshFypGprEkycCardActivated(request, testInfo, ENV, tokens(), 'fyp-gpr-ekyc');

        const cardsApi = new CardsApi(new ApiClient(request));
        const detailsResponse = await cardsApi.fetchCardDetails(cardId, adminToken);
        const detailsBody = (await safeParseBody(detailsResponse)) as Record<string, unknown>;
        await attachJsonResponse(testInfo, {
            status: detailsResponse.status(),
            headers: detailsResponse.headers(),
            body: detailsBody,
            name: 'fyp-gpr-ekyc-card-details-response',
        });
        expect(detailsResponse.status()).toBe(200);
        expect(detailsBody.status).toBe('ACTIVE');
    });

    test('Positive : FYP GPR Full KYC — should lock and unlock card successfully', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshFypGprFullKycCardActivated(request, testInfo, ENV, tokens(), 'fyp-gpr-lock');
        const cardLockApi = new CardLockApi(new ApiClient(request));

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, { url: '/issuance/v1/card/lock', token: adminToken, payload: lockPayload, name: 'fyp-gpr-lock-request' });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, { status: lockResponse.status(), headers: lockResponse.headers(), body: lockBody, name: 'fyp-gpr-lock-response' });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as Record<string, unknown>).message ?? '')).toContain('LOCKED');

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, { url: '/issuance/v1/card/lock', token: adminToken, payload: unlockPayload, name: 'fyp-gpr-unlock-request' });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, { status: unlockResponse.status(), headers: unlockResponse.headers(), body: unlockBody, name: 'fyp-gpr-unlock-response' });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as Record<string, unknown>).message ?? '')).toContain('ACTIVE');
    });

    test('Positive : FYP GPR Full KYC — should block card and reject card load', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId, walletId } = await createFreshFypGprFullKycCardActivated(request, testInfo, ENV, tokens(), 'fyp-gpr-block');
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, adminToken);
        const initialBalance = extractFypPrepaidBalance((await safeParseBody(detailsBefore)) as Record<string, unknown>);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, { url: '/issuance/v1/card/block', token: adminToken, payload: blockPayload, name: 'fyp-gpr-block-request' });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, { status: blockResponse.status(), headers: blockResponse.headers(), body: blockBody, name: 'fyp-gpr-block-response' });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as Record<string, unknown>).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildFypCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: adminToken, payload: loadPayload, name: 'fyp-gpr-load-after-block-request' });
        const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
            timeout: 120000,
            headers: { Authorization: `Bearer ${adminToken}` },
        });
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, { status: loadResponse.status(), headers: loadResponse.headers(), body: loadBody, name: 'fyp-gpr-load-after-block-response' });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, adminToken);
        const afterBody = (await safeParseBody(detailsAfter)) as Record<string, unknown>;
        expect(extractFypPrepaidBalance(afterBody)).toBe(initialBalance);
    });

    // ── TCC GPR ────────────────────────────────────────────────────────────

    test('Positive : TCC GPR Min KYC — should create customer and activate card successfully', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshTccGprMinKycCardActivated(request, testInfo, ENV, tokens(), 'tcc-gpr-min');

        const cardsApi = new CardsApi(new ApiClient(request));
        const detailsResponse = await cardsApi.fetchCardDetails(cardId, adminToken);
        const detailsBody = (await safeParseBody(detailsResponse)) as Record<string, unknown>;
        await attachJsonResponse(testInfo, {
            status: detailsResponse.status(),
            headers: detailsResponse.headers(),
            body: detailsBody,
            name: 'tcc-gpr-min-card-details-response',
        });
        expect(detailsResponse.status()).toBe(200);
        expect(detailsBody.status).toBe('ACTIVE');
    });

    test('Positive : TCC GPR Full KYC — should create customer and activate card successfully', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshTccGprFullKycCardActivated(request, testInfo, ENV, tokens(), 'tcc-gpr-full');

        const cardsApi = new CardsApi(new ApiClient(request));
        const detailsResponse = await cardsApi.fetchCardDetails(cardId, adminToken);
        const detailsBody = (await safeParseBody(detailsResponse)) as Record<string, unknown>;
        await attachJsonResponse(testInfo, {
            status: detailsResponse.status(),
            headers: detailsResponse.headers(),
            body: detailsBody,
            name: 'tcc-gpr-full-card-details-response',
        });
        expect(detailsResponse.status()).toBe(200);
        expect(detailsBody.status).toBe('ACTIVE');
    });

    test('Positive : TCC GPR EKYC — should create customer and activate card successfully', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshTccGprEkycCardActivated(request, testInfo, ENV, tokens(), 'tcc-gpr-ekyc');

        const cardsApi = new CardsApi(new ApiClient(request));
        const detailsResponse = await cardsApi.fetchCardDetails(cardId, adminToken);
        const detailsBody = (await safeParseBody(detailsResponse)) as Record<string, unknown>;
        await attachJsonResponse(testInfo, {
            status: detailsResponse.status(),
            headers: detailsResponse.headers(),
            body: detailsBody,
            name: 'tcc-gpr-ekyc-card-details-response',
        });
        expect(detailsResponse.status()).toBe(200);
        expect(detailsBody.status).toBe('ACTIVE');
    });

    test('Positive : TCC GPR Full KYC — should lock and unlock card successfully', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshTccGprFullKycCardActivated(request, testInfo, ENV, tokens(), 'tcc-gpr-lock');
        const cardLockApi = new CardLockApi(new ApiClient(request));

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, { url: '/issuance/v1/card/lock', token: adminToken, payload: lockPayload, name: 'tcc-gpr-lock-request' });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, { status: lockResponse.status(), headers: lockResponse.headers(), body: lockBody, name: 'tcc-gpr-lock-response' });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as Record<string, unknown>).message ?? '')).toContain('LOCKED');

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, { url: '/issuance/v1/card/lock', token: adminToken, payload: unlockPayload, name: 'tcc-gpr-unlock-request' });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, { status: unlockResponse.status(), headers: unlockResponse.headers(), body: unlockBody, name: 'tcc-gpr-unlock-response' });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as Record<string, unknown>).message ?? '')).toContain('ACTIVE');
    });

    test('Positive : TCC GPR Full KYC — should block card and reject card load', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId, walletId } = await createFreshTccGprFullKycCardActivated(request, testInfo, ENV, tokens(), 'tcc-gpr-block');
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, adminToken);
        const initialBalance = extractFypPrepaidBalance((await safeParseBody(detailsBefore)) as Record<string, unknown>);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, { url: '/issuance/v1/card/block', token: adminToken, payload: blockPayload, name: 'tcc-gpr-block-request' });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, { status: blockResponse.status(), headers: blockResponse.headers(), body: blockBody, name: 'tcc-gpr-block-response' });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as Record<string, unknown>).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildFypCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: adminToken, payload: loadPayload, name: 'tcc-gpr-load-after-block-request' });
        const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
            timeout: 120000,
            headers: { Authorization: `Bearer ${adminToken}` },
        });
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, { status: loadResponse.status(), headers: loadResponse.headers(), body: loadBody, name: 'tcc-gpr-load-after-block-response' });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, adminToken);
        const afterBody = (await safeParseBody(detailsAfter)) as Record<string, unknown>;
        expect(extractFypPrepaidBalance(afterBody)).toBe(initialBalance);
    });
});
