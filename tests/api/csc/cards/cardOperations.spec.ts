// ENV={qa,sb} npx playwright test tests/api/csc/cards/cardOperations.spec.ts
// Fresh card per test: Min KYC and Full KYC prepaid (default CSC programme). Full KYC runs headed ATM PIN setup. Prerequisites: constants/csc/defaults.json.

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { CardLockApi } from '../../../../apis/cardLock';
import { CardsApi } from '../../../../apis/cards';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import {
    buildCscCardLoadPayload,
    createFreshCscFullKycCardActivated,
    createFreshCscMinKycCardActivated,
    extractCscPrepaidBalance,
    type CscCardOpsTokens,
} from './payloads';

const ENV = process.env.ENV || 'qa';

let adminToken: string;

function tokens(): CscCardOpsTokens {
    return { adminToken };
}

test.describe('CSC Card Operations', () => {
    test.describe.configure({ mode: 'parallel', timeout: 480000 });

    test.beforeAll(async ({ request }) => {
        const loginHelper = new LoginTokenHelper(request);
        const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = loginDetails.token;
    });

    test('Positive : CSC Min KYC prepaid — should lock and unlock', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshCscMinKycCardActivated(request, testInfo, ENV, tokens(), 'csc-min-lock');
        const cardLockApi = new CardLockApi(new ApiClient(request));

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'csc-min-lock-request',
        });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'csc-min-lock-response',
        });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as Record<string, unknown>).message ?? '')).toContain('LOCKED');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'csc-min-lock-again-request',
        });
        const lockAgainResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockAgainBody = await safeParseBody(lockAgainResponse);
        await attachJsonResponse(testInfo, {
            status: lockAgainResponse.status(),
            headers: lockAgainResponse.headers(),
            body: lockAgainBody,
            name: 'csc-min-lock-again-response',
        });

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'csc-min-unlock-request',
        });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, {
            status: unlockResponse.status(),
            headers: unlockResponse.headers(),
            body: unlockBody,
            name: 'csc-min-unlock-response',
        });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as Record<string, unknown>).message ?? '')).toContain('ACTIVE');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'csc-min-unlock-again-request',
        });
        const unlockAgainResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockAgainBody = await safeParseBody(unlockAgainResponse);
        await attachJsonResponse(testInfo, {
            status: unlockAgainResponse.status(),
            headers: unlockAgainResponse.headers(),
            body: unlockAgainBody,
            name: 'csc-min-unlock-again-response',
        });
    });

    test('Positive : CSC Min KYC prepaid — should block card', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId, walletId } = await createFreshCscMinKycCardActivated(
            request,
            testInfo,
            ENV,
            tokens(),
            'csc-min-block'
        );
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, adminToken);
        const beforeBody = (await safeParseBody(detailsBefore)) as Record<string, unknown>;
        const initialBalance = extractCscPrepaidBalance(beforeBody);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'csc-min-block-request',
        });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'csc-min-block-response',
        });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as Record<string, unknown>).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildCscCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load',
            token: adminToken,
            payload: loadPayload,
            name: 'csc-min-load-after-block-request',
        });
        const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
            timeout: 120000,
            headers: { Authorization: `Bearer ${adminToken}` },
        });
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'csc-min-load-after-block-response',
        });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, adminToken);
        const afterBody = (await safeParseBody(detailsAfter)) as Record<string, unknown>;
        expect(extractCscPrepaidBalance(afterBody)).toBe(initialBalance);
    });

    test('Positive : CSC Full KYC prepaid — should lock and unlock', async ({ request }, testInfo) => {
        test.setTimeout(420000);
        const { cardId } = await createFreshCscFullKycCardActivated(
            request,
            testInfo,
            ENV,
            tokens(),
            'csc-full-lock'
        );
        const cardLockApi = new CardLockApi(new ApiClient(request));

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'csc-full-lock-request',
        });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'csc-full-lock-response',
        });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as Record<string, unknown>).message ?? '')).toContain('LOCKED');

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'csc-full-unlock-request',
        });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, {
            status: unlockResponse.status(),
            headers: unlockResponse.headers(),
            body: unlockBody,
            name: 'csc-full-unlock-response',
        });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as Record<string, unknown>).message ?? '')).toContain('ACTIVE');
    });

    test('Positive : CSC Full KYC prepaid — should block card', async ({ request }, testInfo) => {
        test.setTimeout(420000);
        const { cardId, walletId } = await createFreshCscFullKycCardActivated(
            request,
            testInfo,
            ENV,
            tokens(),
            'csc-full-block'
        );
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, adminToken);
        const beforeBody = (await safeParseBody(detailsBefore)) as Record<string, unknown>;
        const initialBalance = extractCscPrepaidBalance(beforeBody);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'csc-full-block-request',
        });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'csc-full-block-response',
        });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as Record<string, unknown>).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildCscCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load',
            token: adminToken,
            payload: loadPayload,
            name: 'csc-full-load-after-block-request',
        });
        const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
            timeout: 120000,
            headers: { Authorization: `Bearer ${adminToken}` },
        });
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'csc-full-load-after-block-response',
        });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, adminToken);
        const afterBody = (await safeParseBody(detailsAfter)) as Record<string, unknown>;
        expect(extractCscPrepaidBalance(afterBody)).toBe(initialBalance);
    });
});
