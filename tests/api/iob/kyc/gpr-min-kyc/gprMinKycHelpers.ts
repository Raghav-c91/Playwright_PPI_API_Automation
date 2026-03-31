// Shared helpers for IOB GPR Min KYC limit suites (zero issuance balance; fund via `/issuance/v1/card/load`).

import { expect, type TestInfo, type APIRequestContext } from '@playwright/test';
import { ApiClient } from '../../../../../clients/apiClient';
import { CardBackdateApi } from '../../../../../apis/cardBackdate';
import { CardFlagsApi } from '../../../../../apis/cardFlags';
import { CardsApi } from '../../../../../apis/cards';
import { DemoTransactionApi } from '../../../../../apis/demoTransactions';
import { AtmPinHelper } from '../../../../../utils/atmPinHelper';
import { TestDataGenerator } from '../../../../../utils/testDataGenerator';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../../helpers/apiTestUtils';
import { buildGprRupayNormalLoadPayload, createFreshIobGprCardActivated } from '../../cards/payloads';
import { buildIobDemoTxnPayload } from '../../transactions/payloadBuilder';

export const GPR_MIN_KYC_ENV = process.env.ENV || 'qa';

export function expectLoadRejected(status: number, body: Record<string, unknown> | undefined) {
    const failed = body?.failedWallets as number | undefined;
    const msg = String(body?.message ?? '');
    expect(status >= 400 || (typeof failed === 'number' && failed > 0) || msg.length > 0).toBeTruthy();
}

export function txnRc(body: Record<string, unknown> | undefined): string {
    if (!body) return '';
    const b = body as Record<string, unknown>;
    return String(b.rc ?? b.responseCode ?? b.code ?? '');
}

export async function normalLoad(
    apiClient: ApiClient,
    adminToken: string,
    cardId: string,
    walletId: string,
    amount: string,
    testInfo: TestInfo,
    logLabel: string
): Promise<{ res: Awaited<ReturnType<ApiClient['post']>>; body: Record<string, unknown> }> {
    const loadPayload = buildGprRupayNormalLoadPayload(cardId, walletId, amount);
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/card/load',
        token: adminToken,
        payload: loadPayload,
        name: `${logLabel}-load-req`,
    });
    const res = await apiClient.post('/issuance/v1/card/load', loadPayload, {
        timeout: 120000,
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    const body = (await safeParseBody(res)) as Record<string, unknown>;
    await attachJsonResponse(testInfo, {
        status: res.status(),
        headers: res.headers(),
        body,
        name: `${logLabel}-load-res`,
    });
    return { res, body };
}

/** Fresh GPR Min KYC card with **no** walletsInitBalance at issuance (fund via normal load in tests). */
export async function bootstrapGprMinKycZeroInit(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    adminToken: string,
    issuerToken: string
): Promise<{ cardId: string; walletId: string; logPrefix: string }> {
    const logPrefix = `iob-gpr-mk-${TestDataGenerator.generateAlphaString(5).toLowerCase()}`;
    const { cardId, walletId } = await createFreshIobGprCardActivated(
        request,
        testInfo,
        env,
        { adminToken, issuerToken },
        logPrefix,
        { walletsInitAmount: '0' }
    );
    return { cardId, walletId, logPrefix };
}

/** Min KYC cards reject `ATM_ENABLED: true` (400). POS / ECOM / CL (TAP) only; limits: POS & ECOM separate counts/amounts, TAP amount shares POS pool. */
export async function enableTxnFlagsAndPin(
    request: APIRequestContext,
    testInfo: TestInfo,
    cardId: string,
    issuerToken: string,
    logPrefix: string
): Promise<void> {
    const apiClient = new ApiClient(request);
    const cardsApi = new CardsApi(apiClient);
    const detailsRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
    const details = (await safeParseBody(detailsRes)) as Record<string, unknown>;
    const raw = String(details?.mobile ?? details?.mobileNumber ?? '');
    const mobile10 = raw.replace(/^91/, '').slice(-10);

    const cardFlagsApi = new CardFlagsApi(apiClient);
        const flagsPayload = CardFlagsApi.buildCustomFlagsPayload(cardId, {
            POS_ENABLED: true,
            ECOM_ENABLED: true,
            CL_ENABLED: true,
        });
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/cardholders/cards/v2/flags',
        token: issuerToken,
        payload: flagsPayload,
        name: `${logPrefix}-flags-req`,
    });
    const flagsRes = await cardFlagsApi.updateCardFlags(flagsPayload, issuerToken);
    const flagsBody = await safeParseBody(flagsRes);
    await attachJsonResponse(testInfo, {
        status: flagsRes.status(),
        headers: flagsRes.headers(),
        body: flagsBody,
        name: `${logPrefix}-flags-res`,
    });
    expect(flagsRes.status()).toBe(200);

    await new Promise((r) => setTimeout(r, 2000));
    const atmPinHelper = new AtmPinHelper();
    await atmPinHelper.setAtmPin(mobile10);
    await new Promise((r) => setTimeout(r, 2000));
}

/** Demo txn success bodies usually include `txnId` for backdating (see CSC monthly limits). */
export function extractDemoTxnId(body: Record<string, unknown> | undefined): string | undefined {
    if (!body) return undefined;
    const b = body as Record<string, unknown> & { txnId?: unknown };
    if (b.txnId != null && String(b.txnId).length > 0) return String(b.txnId);
    return undefined;
}

/**
 * Convenience helper: perform a normal load then **immediately backdate** the load entry by
 * `hoursBack` hours (default 840h = 35 days).
 *
 * 35 days is required for IOB MIN KYC because PER_TXN = DAILY_AMT = MONTHLY_AMT = ₹10,000.
 * Backdating by only 1 day would still fall inside the current month, consuming the monthly
 * load quota and blocking subsequent reloads. 35 days pushes the entry outside the monthly
 * window entirely, so the card has balance AND all load quotas (daily + monthly) are free
 * for a later reload (needed for the over-limit probe).
 */
export async function normalLoadAndBackdate(
    apiClient: ApiClient,
    adminToken: string,
    cardId: string,
    walletId: string,
    amount: string,
    testInfo: TestInfo,
    logLabel: string,
    hoursBack: number = 840 // 35 days — outside daily AND monthly window
): Promise<void> {
    const { res } = await normalLoad(apiClient, adminToken, cardId, walletId, amount, testInfo, logLabel);
    expect([200, 201, 202]).toContain(res.status());
    await backdateCardLoadEntriesHelper(
        apiClient,
        adminToken,
        cardId,
        hoursBack,
        `Backdate load for daily spend test (${logLabel})`,
        testInfo,
        logLabel
    );
    await new Promise((r) => setTimeout(r, 1000));
}

export async function backdateCardLoadEntriesHelper(
    apiClient: ApiClient,
    adminToken: string,
    cardId: string,
    hoursBack: number,
    narration: string,
    testInfo: TestInfo,
    attachName: string
): Promise<void> {
    const cardBackdateApi = new CardBackdateApi(apiClient);
    const backPayload = CardBackdateApi.buildBackdatePayload(hoursBack, narration);
    await attachJsonRequest(testInfo, {
        url: `/issuance/v1/cardholder/card-load-entries/${cardId}`,
        token: adminToken,
        payload: backPayload,
        name: `${attachName}-bd-load-req`,
    });
    const bdRes = await cardBackdateApi.backdateCardLoadEntries(cardId, backPayload, adminToken);
    const bdBody = await safeParseBody(bdRes);
    await attachJsonResponse(testInfo, {
        status: bdRes.status(),
        headers: bdRes.headers(),
        body: bdBody,
        name: `${attachName}-bd-load-res`,
    });
    expect([200, 201, 202]).toContain(bdRes.status());
}

export async function backdateCardTransactionHelper(
    apiClient: ApiClient,
    adminToken: string,
    cardId: string,
    txnId: string,
    hoursBack: number,
    narration: string,
    testInfo: TestInfo,
    attachName: string
): Promise<void> {
    const cardBackdateApi = new CardBackdateApi(apiClient);
    const backPayload = CardBackdateApi.buildBackdatePayload(hoursBack, narration);
    await attachJsonRequest(testInfo, {
        url: `/issuance/v1/cardholder/card-txn-entries/${cardId}/${txnId}`,
        token: adminToken,
        payload: backPayload,
        name: `${attachName}-bd-txn-req`,
    });
    const bdRes = await cardBackdateApi.backdateCardTransaction(cardId, txnId, backPayload, adminToken);
    const bdBody = await safeParseBody(bdRes);
    await attachJsonResponse(testInfo, {
        status: bdRes.status(),
        headers: bdRes.headers(),
        body: bdBody,
        name: `${attachName}-bd-txn-res`,
    });
    expect([200, 201, 202]).toContain(bdRes.status());
}

export async function performDemoTxn(
    apiClient: ApiClient,
    issuerToken: string,
    payload: Record<string, unknown>,
    testInfo: TestInfo,
    label: string
): Promise<{ res: Awaited<ReturnType<DemoTransactionApi['performTransaction']>>; body: Record<string, unknown> }> {
    const demoTxnApi = new DemoTransactionApi(apiClient);
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/demoTxn',
        token: issuerToken,
        payload,
        name: `${label}-demo-req`,
    });
    const res = await demoTxnApi.performTransaction(payload, issuerToken);
    const body = (await safeParseBody(res)) as Record<string, unknown>;
    await attachJsonResponse(testInfo, {
        status: res.status(),
        headers: res.headers(),
        body,
        name: `${label}-demo-res`,
    });
    return { res, body };
}
