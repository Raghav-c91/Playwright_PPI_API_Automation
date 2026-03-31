// ENV=qa npx playwright test tests/api/indianbank/cards/cardOperations.spec.ts
// Fresh card per test (GC Rupay, NCMC, GPR). Prerequisites: indianbank org/program defaults.

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardLockApi } from '../../../../apis/cardLock';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import {
    buildCardLoadPayload,
    createFreshIndianBankGiftCardActivated,
    createFreshIndianBankGprCardActivated,
    createFreshIndianBankNcmcCardMapped,
    extractIndianBankCardBalance,
    type IndianBankCardOpsTokens,
} from './payloads';

const ENV = process.env.ENV || 'qa';

let adminToken: string;
let issuerToken: string;

function tokens(): IndianBankCardOpsTokens {
    return { adminToken, issuerToken };
}

test.describe('Indian Bank Card Operations', () => {
    test.describe.configure({ mode: 'parallel', timeout: 360000 });

    test.beforeAll(async ({ request }) => {
        const loginHelper = new LoginTokenHelper(request);
        const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = loginDetails.token;

        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken('INDIANBANK', undefined, undefined, {
            useCache: true,
        });
        issuerToken = issuerDetails.token;
    });

    test('Positive : Indian Bank GC Rupay — should lock and unlock', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId } = await createFreshIndianBankGiftCardActivated(request, testInfo, ENV, tokens(), 'ib-gc-lock');
        const cardLockApi = new CardLockApi(new ApiClient(request));

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'ib-gc-lock-request',
        });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'ib-gc-lock-response',
        });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as Record<string, unknown>).message ?? '')).toContain('LOCKED');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'ib-gc-lock-again-request',
        });
        const lockAgainResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockAgainBody = await safeParseBody(lockAgainResponse);
        await attachJsonResponse(testInfo, {
            status: lockAgainResponse.status(),
            headers: lockAgainResponse.headers(),
            body: lockAgainBody,
            name: 'ib-gc-lock-again-response',
        });

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'ib-gc-unlock-request',
        });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, {
            status: unlockResponse.status(),
            headers: unlockResponse.headers(),
            body: unlockBody,
            name: 'ib-gc-unlock-response',
        });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as Record<string, unknown>).message ?? '')).toContain('ACTIVE');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'ib-gc-unlock-again-request',
        });
        const unlockAgainResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockAgainBody = await safeParseBody(unlockAgainResponse);
        await attachJsonResponse(testInfo, {
            status: unlockAgainResponse.status(),
            headers: unlockAgainResponse.headers(),
            body: unlockAgainBody,
            name: 'ib-gc-unlock-again-response',
        });
    });

    test('Positive : Indian Bank GC Rupay — should block card', async ({ request }, testInfo) => {
        test.setTimeout(300000);
        const { cardId, walletId } = await createFreshIndianBankGiftCardActivated(
            request,
            testInfo,
            ENV,
            tokens(),
            'ib-gc-block'
        );
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const beforeBody = (await safeParseBody(detailsBefore)) as Record<string, unknown>;
        const initialBalance = extractIndianBankCardBalance(beforeBody);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'ib-gc-block-request',
        });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'ib-gc-block-response',
        });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as Record<string, unknown>).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'ib-gc-load-after-block-request',
        });
        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'ib-gc-load-after-block-response',
        });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const afterBody = (await safeParseBody(detailsAfter)) as Record<string, unknown>;
        expect(extractIndianBankCardBalance(afterBody)).toBe(initialBalance);
    });

    test('Positive : Indian Bank NCMC — should lock and unlock', async ({ request }, testInfo) => {
        test.setTimeout(360000);
        const { cardId } = await createFreshIndianBankNcmcCardMapped(request, testInfo, ENV, tokens(), 'ib-ncmc-lock');
        const cardLockApi = new CardLockApi(new ApiClient(request));

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'ib-ncmc-lock-request',
        });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'ib-ncmc-lock-response',
        });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as Record<string, unknown>).message ?? '')).toContain('LOCKED');

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'ib-ncmc-unlock-request',
        });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, {
            status: unlockResponse.status(),
            headers: unlockResponse.headers(),
            body: unlockBody,
            name: 'ib-ncmc-unlock-response',
        });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as Record<string, unknown>).message ?? '')).toContain('ACTIVE');
    });

    test('Positive : Indian Bank NCMC — should block card', async ({ request }, testInfo) => {
        test.setTimeout(360000);
        const { cardId, walletId } = await createFreshIndianBankNcmcCardMapped(
            request,
            testInfo,
            ENV,
            tokens(),
            'ib-ncmc-block'
        );
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const beforeBody = (await safeParseBody(detailsBefore)) as Record<string, unknown>;
        const initialBalance = extractIndianBankCardBalance(beforeBody);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'ib-ncmc-block-request',
        });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'ib-ncmc-block-response',
        });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as Record<string, unknown>).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'ib-ncmc-load-after-block-request',
        });
        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'ib-ncmc-load-after-block-response',
        });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const afterBody = (await safeParseBody(detailsAfter)) as Record<string, unknown>;
        expect(extractIndianBankCardBalance(afterBody)).toBe(initialBalance);
    });

    test('Positive : Indian Bank GPR — should lock and unlock', async ({ request }, testInfo) => {
        test.setTimeout(360000);
        const { cardId } = await createFreshIndianBankGprCardActivated(request, testInfo, ENV, tokens(), 'ib-gpr-lock');
        const cardLockApi = new CardLockApi(new ApiClient(request));

        const lockPayload = CardLockApi.buildLockPayload(cardId, true);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'ib-gpr-lock-request',
        });
        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);
        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'ib-gpr-lock-response',
        });
        expect(lockResponse.status()).toBe(200);
        expect(String((lockBody as Record<string, unknown>).message ?? '')).toContain('LOCKED');

        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'ib-gpr-unlock-request',
        });
        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);
        await attachJsonResponse(testInfo, {
            status: unlockResponse.status(),
            headers: unlockResponse.headers(),
            body: unlockBody,
            name: 'ib-gpr-unlock-response',
        });
        expect(unlockResponse.status()).toBe(200);
        expect(String((unlockBody as Record<string, unknown>).message ?? '')).toContain('ACTIVE');
    });

    test('Positive : Indian Bank GPR — should block card', async ({ request }, testInfo) => {
        test.setTimeout(360000);
        const { cardId, walletId } = await createFreshIndianBankGprCardActivated(
            request,
            testInfo,
            ENV,
            tokens(),
            'ib-gpr-block'
        );
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        const detailsBefore = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const beforeBody = (await safeParseBody(detailsBefore)) as Record<string, unknown>;
        const initialBalance = extractIndianBankCardBalance(beforeBody);

        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'ib-gpr-block-request',
        });
        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);
        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'ib-gpr-block-response',
        });
        expect(blockResponse.status()).toBe(200);
        expect(String((blockBody as Record<string, unknown>).message ?? '')).toContain('BLOCKED');

        const loadPayload = buildCardLoadPayload(cardId, walletId, '100');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'ib-gpr-load-after-block-request',
        });
        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'ib-gpr-load-after-block-response',
        });
        expect([200, 201, 202]).not.toContain(loadResponse.status());

        await new Promise((r) => setTimeout(r, 2000));
        const detailsAfter = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const afterBody = (await safeParseBody(detailsAfter)) as Record<string, unknown>;
        expect(extractIndianBankCardBalance(afterBody)).toBe(initialBalance);
    });
});
