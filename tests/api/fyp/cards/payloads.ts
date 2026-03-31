import { expect, type TestInfo } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardsApi } from '../../../../apis/cards';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi, type FypKycType } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import {
    ORG_ID,
    CARD_PROGRAM_ID,
    CARD_PROGRAM_WALLET_ID,
    TCC_GPR_CARD_PROGRAM_ID,
    TCC_GPR_WALLET_ID,
} from '../../../../constants/fyp/org.constants';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import {
    buildFypCustomerPayload,
    buildFypCardholderPayload,
} from '../customers/payloads';

export type { FypKycType };
export { buildFypCustomerPayload, buildFypCardholderPayload };

export type FypCardOpsTokens = {
    adminToken: string;
};

/** Which card program to use when creating a card */
export type FypGprVariant = 'FYP_GPR' | 'TCC_GPR';

export function buildFypCardLoadPayload(
    cardId: string,
    walletId: string,
    amount: string
): Record<string, unknown> {
    return {
        cardId,
        wallets: [{ walletId, amount }],
        narration: `FYP card ops load ${Date.now()}`,
        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
    };
}

export function extractFypPrepaidBalance(body: Record<string, unknown>): number {
    const wallets = body?.wallets as Record<string, unknown> | undefined;
    if (!wallets) return 0;
    if (wallets.prepaidBalance !== undefined && wallets.prepaidBalance !== '')
        return Number(wallets.prepaidBalance);
    const appBalances = wallets.appBalances as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(appBalances) && appBalances[0]?.balance !== undefined)
        return Number(appBalances[0].balance);
    return 0;
}

// ─── Internal polling helpers ──────────────────────────────────────────────

async function fypPollCardIssuanceReady(
    cardsApi: CardsApi,
    cardId: string,
    adminToken: string,
    testInfo: TestInfo,
    logPrefix: string
): Promise<Record<string, unknown>> {
    let lastBody: Record<string, unknown> = {};
    let lastStatus = 0;
    for (let attempt = 0; attempt < 12; attempt++) {
        const res = await cardsApi.fetchCardDetails(cardId, adminToken);
        lastStatus = res.status();
        lastBody = (await safeParseBody(res)) as Record<string, unknown>;
        const st = lastBody.status;
        const last4 = lastBody.last4Digit;
        console.log(`[${logPrefix}] poll ${attempt + 1}: status=${st}, last4=${last4}`);
        if (st !== 'PENDING' && last4) {
            await attachJsonResponse(testInfo, {
                status: res.status(),
                headers: res.headers(),
                body: lastBody,
                name: `${logPrefix}-issuance-ready`,
            });
            return lastBody;
        }
        await new Promise((r) => setTimeout(r, 2000));
    }
    await attachJsonResponse(testInfo, {
        status: lastStatus,
        headers: {},
        body: lastBody,
        name: `${logPrefix}-issuance-timeout`,
    });
    throw new Error(`[${logPrefix}] Card stuck in PENDING or missing last4`);
}

async function fypWaitForCardActive(
    cardsApi: CardsApi,
    cardId: string,
    adminToken: string,
    testInfo: TestInfo,
    logPrefix: string,
    timeoutMs = 120000
): Promise<void> {
    const start = Date.now();
    let lastBody: Record<string, unknown> = {};
    while (Date.now() - start < timeoutMs) {
        const res = await cardsApi.fetchCardDetails(cardId, adminToken);
        lastBody = (await safeParseBody(res)) as Record<string, unknown>;
        if (lastBody.status === 'ACTIVE') {
            await attachJsonResponse(testInfo, {
                status: res.status(),
                headers: res.headers(),
                body: lastBody,
                name: `${logPrefix}-active`,
            });
            return;
        }
        await new Promise((r) => setTimeout(r, 2000));
    }
    await attachJsonResponse(testInfo, {
        status: 200,
        headers: {},
        body: lastBody,
        name: `${logPrefix}-active-timeout`,
    });
    throw new Error(`[${logPrefix}] Card did not become ACTIVE in time (last status=${lastBody.status})`);
}

// ─── Core reusable helper ──────────────────────────────────────────────────

/**
 * Creates a fresh activated FYP GPR or TCC GPR card with the specified KYC level.
 * Flow: create customer → apply KYC → create card → authenticate → enable card flags → wait ACTIVE.
 */
async function createFreshFypCardActivated(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: FypCardOpsTokens,
    logPrefix: string,
    variant: FypGprVariant,
    kycType: FypKycType
): Promise<{ cardId: string; walletId: string; mobile: string; customerId: string }> {
    const apiClient = new ApiClient(request);
    const customerApi = new CustomerApi(apiClient);
    const customerKycApi = new CustomerKycApi(apiClient);
    const cardholderApi = new CardholderApi(apiClient);
    const cardsApi = new CardsApi(apiClient);
    const cardFlagsApi = new CardFlagsApi(apiClient);

    const defaults = DefaultsManager.getDefaults(env, 'fyp');

    let orgId: string;
    let cardProgramId: string;
    let walletId: string;

    if (variant === 'TCC_GPR') {
        orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        cardProgramId = TCC_GPR_CARD_PROGRAM_ID || (defaults as any).DEFAULT_TCC_GPR_CARD_PROGRAM_ID;
        walletId = TCC_GPR_WALLET_ID || (defaults as any).DEFAULT_TCC_GPR_WALLET_ID;
    } else {
        orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
        walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
    }

    if (!orgId || !cardProgramId || !walletId) {
        throw new Error(
            `FYP ${variant} defaults missing (org/cardProgram/wallet). Run fyp/orgs/orgs.spec.ts first.`
        );
    }

    // 1. Create customer
    const customerPayload = buildFypCustomerPayload(orgId, cardProgramId);
    const mobile = customerPayload.mobile as string;
    const fullName = customerPayload.fullName as string;
    const email = customerPayload.email as string;
    const mobileWithCountry = mobile.length === 10 ? `91${mobile}` : mobile;

    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/orgs/customers',
        token: tokens.adminToken,
        payload: customerPayload,
        name: `${logPrefix}-customer-request`,
    });
    const customerResponse = await customerApi.createCustomer(customerPayload, tokens.adminToken);
    const customerBody = (await safeParseBody(customerResponse)) as Record<string, unknown>;
    await attachJsonResponse(testInfo, {
        status: customerResponse.status(),
        headers: customerResponse.headers(),
        body: customerBody,
        name: `${logPrefix}-customer-response`,
    });
    expect(customerResponse.status()).toBe(200);
    const customerId = (customerBody.id ?? customerBody.customerId ?? '') as string;

    // 2. Apply KYC
    const kycPayload = CustomerKycApi.buildFypKycPayload(mobileWithCountry, kycType);
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/customers/updateKYC',
        token: tokens.adminToken,
        payload: kycPayload,
        name: `${logPrefix}-kyc-request`,
    });
    const kycResponse = await customerKycApi.updateKyc(kycPayload, tokens.adminToken);
    const kycBody = await safeParseBody(kycResponse);
    await attachJsonResponse(testInfo, {
        status: kycResponse.status(),
        headers: kycResponse.headers(),
        body: kycBody,
        name: `${logPrefix}-kyc-response`,
    });
    expect([200, 201]).toContain(kycResponse.status());

    await new Promise((r) => setTimeout(r, 3000));

    // 3. Create card — links the card to customer via mobile
    const cardPayload = buildFypCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/cardholders',
        token: tokens.adminToken,
        payload: cardPayload,
        name: `${logPrefix}-card-request`,
    });
    const cardResponse = await cardholderApi.createCardholder(cardPayload, tokens.adminToken);
    const cardBody = (await safeParseBody(cardResponse)) as Record<string, unknown>;
    await attachJsonResponse(testInfo, {
        status: cardResponse.status(),
        headers: cardResponse.headers(),
        body: cardBody,
        name: `${logPrefix}-card-response`,
    });
    expect([200, 201, 202]).toContain(cardResponse.status());

    const cardId = (cardBody.cardId ?? cardBody.cardID ?? (cardBody.data as any)?.cardId ?? '') as string;
    if (!cardId) throw new Error(`[${logPrefix}] No cardId returned after cardholder creation`);

    await new Promise((r) => setTimeout(r, 5000));

    // 4. Authenticate cardholder and enable all card flags
    const authHelper = new CardholderAuthHelper(request);
    const cardholderAuth = await authHelper.authenticateCardholder(
        mobileWithCountry,
        undefined,
        undefined,
        { useCache: false }
    );
    const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
    await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);

    await new Promise((r) => setTimeout(r, 3000));

    // 5. Poll until card is issued and active
    await fypPollCardIssuanceReady(cardsApi, cardId, tokens.adminToken, testInfo, logPrefix);
    await fypWaitForCardActive(cardsApi, cardId, tokens.adminToken, testInfo, logPrefix);

    return { cardId, walletId, mobile, customerId };
}

// ─── Public per-variant/per-KYC exported helpers ──────────────────────────

export async function createFreshFypGprMinKycCardActivated(
    request: APIRequestContext, testInfo: TestInfo, env: string,
    tokens: FypCardOpsTokens, logPrefix: string
): Promise<{ cardId: string; walletId: string; mobile: string; customerId: string }> {
    return createFreshFypCardActivated(request, testInfo, env, tokens, logPrefix, 'FYP_GPR', 'FYP_MINIMUM');
}

export async function createFreshFypGprFullKycCardActivated(
    request: APIRequestContext, testInfo: TestInfo, env: string,
    tokens: FypCardOpsTokens, logPrefix: string
): Promise<{ cardId: string; walletId: string; mobile: string; customerId: string }> {
    return createFreshFypCardActivated(request, testInfo, env, tokens, logPrefix, 'FYP_GPR', 'FYP_FULL_KYC');
}

export async function createFreshFypGprEkycCardActivated(
    request: APIRequestContext, testInfo: TestInfo, env: string,
    tokens: FypCardOpsTokens, logPrefix: string
): Promise<{ cardId: string; walletId: string; mobile: string; customerId: string }> {
    return createFreshFypCardActivated(request, testInfo, env, tokens, logPrefix, 'FYP_GPR', 'FYP_EKYC');
}

export async function createFreshTccGprMinKycCardActivated(
    request: APIRequestContext, testInfo: TestInfo, env: string,
    tokens: FypCardOpsTokens, logPrefix: string
): Promise<{ cardId: string; walletId: string; mobile: string; customerId: string }> {
    return createFreshFypCardActivated(request, testInfo, env, tokens, logPrefix, 'TCC_GPR', 'FYP_MINIMUM');
}

export async function createFreshTccGprFullKycCardActivated(
    request: APIRequestContext, testInfo: TestInfo, env: string,
    tokens: FypCardOpsTokens, logPrefix: string
): Promise<{ cardId: string; walletId: string; mobile: string; customerId: string }> {
    return createFreshFypCardActivated(request, testInfo, env, tokens, logPrefix, 'TCC_GPR', 'FYP_FULL_KYC');
}

export async function createFreshTccGprEkycCardActivated(
    request: APIRequestContext, testInfo: TestInfo, env: string,
    tokens: FypCardOpsTokens, logPrefix: string
): Promise<{ cardId: string; walletId: string; mobile: string; customerId: string }> {
    return createFreshFypCardActivated(request, testInfo, env, tokens, logPrefix, 'TCC_GPR', 'FYP_EKYC');
}

/** @deprecated Use the KYC-specific variants above. Defaults to FYP_GPR + FYP_FULL_KYC. */
export async function createFreshFypGprCardActivated(
    request: APIRequestContext, testInfo: TestInfo, env: string,
    tokens: FypCardOpsTokens, logPrefix: string
): Promise<{ cardId: string; walletId: string; mobile: string; customerId: string }> {
    return createFreshFypCardActivated(request, testInfo, env, tokens, logPrefix, 'FYP_GPR', 'FYP_FULL_KYC');
}
