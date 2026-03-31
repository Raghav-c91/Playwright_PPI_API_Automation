import { expect, type TestInfo } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardsApi } from '../../../../apis/cards';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { ORG_ID, CARD_PROGRAM_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/csc/org.constants';
import {
    buildCustomerPayload,
    buildCardholderPayload,
    extractCardId,
} from '../orgs/payloads';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';

export type CscCardOpsTokens = {
    adminToken: string;
};

export function buildCscCardLoadPayload(
    cardId: string,
    walletId: string,
    amount: string
): Record<string, unknown> {
    return {
        cardId,
        wallets: [{ walletId, amount }],
        narration: `CSC card ops load ${Date.now()}`,
        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
    };
}

export function extractCscPrepaidBalance(body: Record<string, unknown>): number {
    const wallets = body?.wallets as Record<string, unknown> | undefined;
    if (!wallets) return 0;
    if (wallets.prepaidBalance !== undefined && wallets.prepaidBalance !== '')
        return Number(wallets.prepaidBalance);
    const appBalances = wallets.appBalances as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(appBalances) && appBalances[0]?.balance !== undefined)
        return Number(appBalances[0].balance);
    return 0;
}

async function cscPollCardIssuanceReady(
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

async function cscWaitForCardActive(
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

type CscWalletKyc = 'CSC_MIN_KYC' | 'CSC_FULL_KYC';

/**
 * Prepaid card on default CSC programme with Min or Full customer KYC (matches perTransactionLimits setup).
 */
async function createFreshCscPrepaidKycCardActivated(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: CscCardOpsTokens,
    logPrefix: string,
    kycType: CscWalletKyc
): Promise<{ cardId: string; walletId: string }> {
    const tag = kycType === 'CSC_MIN_KYC' ? 'min' : 'full';
    const apiClient = new ApiClient(request);
    const customerApi = new CustomerApi(apiClient);
    const customerKycApi = new CustomerKycApi(apiClient);
    const cardholderApi = new CardholderApi(apiClient);
    const cardsApi = new CardsApi(apiClient);

    const defaults = DefaultsManager.getDefaults(env, 'csc');
    const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
    const cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
    const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
    if (!orgId || !cardProgramId || !walletId) {
        throw new Error('CSC default org / card program / wallet missing. Run org setup and check defaults.json.');
    }

    const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '0');
    const mobile = (customerPayload as Record<string, unknown>).mobile as string;
    const fullName = (customerPayload as Record<string, unknown>).fullName as string;
    const email = (customerPayload as Record<string, unknown>).email as string;

    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/orgs/customers',
        token: tokens.adminToken,
        payload: customerPayload,
        name: `${logPrefix}-csc-${tag}-customer-request`,
    });
    const customerResponse = await customerApi.createCustomer(customerPayload, tokens.adminToken);
    const customerBody = await safeParseBody(customerResponse);
    await attachJsonResponse(testInfo, {
        status: customerResponse.status(),
        headers: customerResponse.headers(),
        body: customerBody,
        name: `${logPrefix}-csc-${tag}-customer-response`,
    });
    expect(customerResponse.status()).toBe(200);

    const docValue = TestDataGenerator.generateRandomDigits(12);
    const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, kycType, docValue, fullName);
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/customers/updateKYC',
        token: tokens.adminToken,
        payload: kycPayload,
        name: `${logPrefix}-csc-${tag}-kyc-request`,
    });
    const kycResponse = await customerKycApi.updateKyc(kycPayload, tokens.adminToken);
    const kycBody = await safeParseBody(kycResponse);
    await attachJsonResponse(testInfo, {
        status: kycResponse.status(),
        headers: kycResponse.headers(),
        body: kycBody,
        name: `${logPrefix}-csc-${tag}-kyc-response`,
    });
    expect([200, 201]).toContain(kycResponse.status());

    await new Promise((r) => setTimeout(r, 3000));

    const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/cardholders',
        token: tokens.adminToken,
        payload: cardPayload,
        name: `${logPrefix}-csc-${tag}-card-request`,
    });
    const cardResponse = await cardholderApi.createCardholder(cardPayload, tokens.adminToken);
    const cardBody = await safeParseBody(cardResponse);
    await attachJsonResponse(testInfo, {
        status: cardResponse.status(),
        headers: cardResponse.headers(),
        body: cardBody,
        name: `${logPrefix}-csc-${tag}-card-response`,
    });
    expect([200, 201, 202]).toContain(cardResponse.status());
    const cardId = extractCardId(cardBody);
    if (!cardId) throw new Error(`[${logPrefix}] No cardId after ${kycType} card create`);

    await new Promise((r) => setTimeout(r, 5000));

    const authHelper = new CardholderAuthHelper(request);
    const mobileWithCountry = mobile.length === 10 ? `91${mobile}` : mobile;
    const cardholderAuth = await authHelper.authenticateCardholder(
        mobileWithCountry,
        undefined,
        undefined,
        { useCache: false }
    );
    const cardFlagsApi = new CardFlagsApi(apiClient);
    const flagsPayload =
        kycType === 'CSC_MIN_KYC'
            ? CardFlagsApi.buildCustomFlagsPayload(cardId, {
                  ECOM_ENABLED: true,
                  ATM_ENABLED: false,
                  POS_ENABLED: false,
                  CL_ENABLED: false,
              })
            : CardFlagsApi.buildEnableAllFlagsPayload(cardId);
    await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);

    await new Promise((r) => setTimeout(r, 3000));

    if (kycType === 'CSC_FULL_KYC') {
        const atmPinHelper = new AtmPinHelper();
        await atmPinHelper.setAtmPin(mobile);
        await new Promise((r) => setTimeout(r, 3000));
    }

    await cscPollCardIssuanceReady(cardsApi, cardId, tokens.adminToken, testInfo, logPrefix);
    await cscWaitForCardActive(cardsApi, cardId, tokens.adminToken, testInfo, logPrefix);
    return { cardId, walletId };
}

export async function createFreshCscMinKycCardActivated(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: CscCardOpsTokens,
    logPrefix: string
): Promise<{ cardId: string; walletId: string }> {
    return createFreshCscPrepaidKycCardActivated(request, testInfo, env, tokens, logPrefix, 'CSC_MIN_KYC');
}

export async function createFreshCscFullKycCardActivated(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: CscCardOpsTokens,
    logPrefix: string
): Promise<{ cardId: string; walletId: string }> {
    return createFreshCscPrepaidKycCardActivated(request, testInfo, env, tokens, logPrefix, 'CSC_FULL_KYC');
}
