// ENV=qa npx playwright test tests/api/iob/cards/cardOperations.spec.ts
// Fresh card per test (Gift Card, NCMC, GPR). Prerequisites: tests/api/iob/orgs/orgs.spec.ts filled defaults.

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardLockApi } from '../../../../apis/cardLock';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import {
    buildGiftCardLoadPayload,
    createFreshIobGiftCardActivated,
    createFreshIobGprCardActivated,
    createFreshIobNcmcCardMapped,
    type IobCardOpsTokens,
} from './payloads';

const ENV = process.env.ENV || 'qa';

let adminToken: string;
let issuerToken: string;

function tokens(): IobCardOpsTokens {
    return { adminToken, issuerToken };
}

test.describe('IOB Card Operations', () => {
    test.describe.configure({ mode: 'parallel', timeout: 360000 });

    test.beforeAll(async ({ request }) => {
        const loginHelper = new LoginTokenHelper(request);
        const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = loginDetails.token;

        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken('IOB', undefined, undefined, { useCache: true });
        issuerToken = issuerDetails.token;
    });

    test('Positive : IOB Gift Card — should lock and unlock', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshIobGiftCardActivated(request, testInfo, ENV, tokens(), 'gc-lock');
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'gc-lock-request',
        });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'gc-lock-response',
        });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as any).message ?? '')).toContain('LOCKED');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'gc-lock-again-request',
        });
        const lockAgainResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockAgainBody = await safeParseBody(lockAgainResponse);
        await attachJsonResponse(testInfo, {
            status: lockAgainResponse.status(),
            headers: lockAgainResponse.headers(),
            body: lockAgainBody,
            name: 'gc-lock-again-response',
        });

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'gc-unlock-request',
        });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, {
            status: unlockResponse.status(),
            headers: unlockResponse.headers(),
            body: unlockBody,
            name: 'gc-unlock-response',
        });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as any).message ?? '')).toContain('ACTIVE');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'gc-unlock-again-request',
        });
        const unlockAgainResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockAgainBody = await safeParseBody(unlockAgainResponse);
        await attachJsonResponse(testInfo, {
            status: unlockAgainResponse.status(),
            headers: unlockAgainResponse.headers(),
            body: unlockAgainBody,
            name: 'gc-unlock-again-response',
        });
    });

    test('Positive : IOB Gift Card — should block card', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId, walletId } = await createFreshIobGiftCardActivated(request, testInfo, ENV, tokens(), 'gc-block');
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const beforeBody = await safeParseBody(detailsBefore);
        const initialBalance = Number((beforeBody as any).wallets?.prepaidBalance ?? 0);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'gc-block-request',
        });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'gc-block-response',
        });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as any).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildGiftCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'gc-load-after-block-request',
        });
        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'gc-load-after-block-response',
        });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const afterBody = await safeParseBody(detailsAfter);
        const finalBalance = Number((afterBody as any).wallets?.prepaidBalance ?? 0);
        expect(finalBalance).toBe(initialBalance);
    });

    test('Positive : IOB NCMC — should lock and unlock', async ({ request }, testInfo) => {
        test.setTimeout(360000);
        const { cardId } = await createFreshIobNcmcCardMapped(request, testInfo, ENV, tokens(), 'ncmc-lock');
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'ncmc-lock-request',
        });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'ncmc-lock-response',
        });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as any).message ?? '')).toContain('LOCKED');

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'ncmc-unlock-request',
        });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, {
            status: unlockResponse.status(),
            headers: unlockResponse.headers(),
            body: unlockBody,
            name: 'ncmc-unlock-response',
        });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as any).message ?? '')).toContain('ACTIVE');
    });

    test('Positive : IOB NCMC — should block card', async ({ request }, testInfo) => {
        test.setTimeout(360000);
        const { cardId, walletId } = await createFreshIobNcmcCardMapped(request, testInfo, ENV, tokens(), 'ncmc-block');
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const beforeBody = await safeParseBody(detailsBefore);
        const initialBalance = Number((beforeBody as any).wallets?.prepaidBalance ?? 0);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'ncmc-block-request',
        });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'ncmc-block-response',
        });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as any).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildGiftCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'ncmc-load-after-block-request',
        });
        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'ncmc-load-after-block-response',
        });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const afterBody = await safeParseBody(detailsAfter);
        const finalBalance = Number((afterBody as any).wallets?.prepaidBalance ?? 0);
        expect(finalBalance).toBe(initialBalance);
    });

    test('Positive : IOB GPR Rupay — should lock and unlock', async ({ request }, testInfo) => {
        test.setTimeout(360000);
        const { cardId } = await createFreshIobGprCardActivated(request, testInfo, ENV, tokens(), 'gpr-lock');
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'gpr-lock-request',
        });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'gpr-lock-response',
        });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as any).message ?? '')).toContain('LOCKED');

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'gpr-unlock-request',
        });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, {
            status: unlockResponse.status(),
            headers: unlockResponse.headers(),
            body: unlockBody,
            name: 'gpr-unlock-response',
        });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as any).message ?? '')).toContain('ACTIVE');
    });

    test('Positive : IOB GPR Rupay — should block card', async ({ request }, testInfo) => {
        test.setTimeout(360000);
        const { cardId, walletId } = await createFreshIobGprCardActivated(request, testInfo, ENV, tokens(), 'gpr-block');
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const beforeBody = await safeParseBody(detailsBefore);
        const initialBalance = Number((beforeBody as any).wallets?.prepaidBalance ?? 0);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'gpr-block-request',
        });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'gpr-block-response',
        });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as any).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildGiftCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'gpr-load-after-block-request',
        });
        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'gpr-load-after-block-response',
        });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const afterBody = await safeParseBody(detailsAfter);
        const finalBalance = Number((afterBody as any).wallets?.prepaidBalance ?? 0);
        expect(finalBalance).toBe(initialBalance);
    });
});
