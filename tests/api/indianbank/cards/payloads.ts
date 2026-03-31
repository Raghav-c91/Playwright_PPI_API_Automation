import { chromium, expect, type TestInfo } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { kycPortalUrl } from '../../../../playwright.config';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { INDIANBANK_BRANCH_IDS } from '../../../../constants/issuer.constants';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardsApi } from '../../../../apis/cards';
import { IndianBankGcApi } from '../../../../apis/indianBankGc';
import { InstaKitApi } from '../../../../apis/instaKit';
import { OrgApi } from '../../../../apis/orgs';
import { AdminsApi } from '../../../../apis/admins';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    buildInstaKitInventoryPayload,
    extractAdminId,
    extractAdminAddressId,
} from '../orgs/payloads';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';

/**
 * Build GPR (Physical Named Card) payload for Indian Bank //DIGITAL_ONLY_CARD
 * Uses PHYSICAL_NAMED_CARD mode with branchId, printNamedCardBeforeKyc, and embossLine4
 */
export function buildGprCardPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string,
    initAmount: string = '1000'
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    const branchId = INDIANBANK_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`INDIANBANK Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null,
        cardProgramId,
        fullName: `IB GPR ${uniqueSuffix}`,
        mobile,
        email: `ib-gpr-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IB GPR ${uniqueSuffix}`,
        cardMode: 'PHYSICAL_NAMED_CARD',
        printNamedCardBeforeKyc: true,
        addresses: [
            {
                addressType: 'DELIVERY_ADDRESS',
                address1: `Address 1 ${uniqueSuffix}`,
                address2: `Address 2 ${uniqueSuffix}`,
                landmark: 'Landmark',
                pincode: TestDataGenerator.generatePincode(),
                city: 'Bangalore',
                state: 'Karnataka',
                country: 'IND',
            },
        ],
        documents: [],
        pinMailer: false,
        dateOfBirth: '2000-01-15',
        gender: 'M',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: initAmount,
                },
            ],
            narration: `GPR card creation ${uniqueSuffix}`,
        },
        embossLine4: null,
    };
}

/**
 * Build Gift Card (GC Rupay) payload for Indian Bank
 * Uses DIGITAL_ONLY_CARD mode
 */
export function buildGiftCardPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string,
    initAmount: string = '1000'
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    const branchId = INDIANBANK_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`INDIANBANK Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null,
        cardProgramId,
        fullName: `IB GC ${uniqueSuffix}`,
        mobile,
        email: `ib-gc-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IB GC ${uniqueSuffix}`,
        cardMode: 'DIGITAL_ONLY_CARD',
        printNamedCardBeforeKyc: false,
        addresses: [
            {
                addressType: 'DELIVERY_ADDRESS',
                address1: `Address 1 ${uniqueSuffix}`,
                address2: `Address 2 ${uniqueSuffix}`,
                landmark: 'Landmark',
                pincode: TestDataGenerator.generatePincode(),
                city: 'Bangalore',
                state: 'Karnataka',
                country: 'IND',
            },
        ],
        documents: [],
        dateOfBirth: '2000-01-01',
        gender: 'M',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: initAmount,
                },
            ],
        },
    };
}

/**
 * Build No KYC NCMC Card payload for Indian Bank
 * Uses PHYSICAL_NO_NAMED_CARD mode (InstaKit-based)
 */
export function buildNoKycNcmcPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    const branchId = INDIANBANK_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`INDIANBANK Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null,
        cardProgramId,
        fullName: `IB NCMC ${uniqueSuffix}`,
        mobile,
        email: `ib-ncmc-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IB NCMC ${uniqueSuffix}`,
        cardMode: 'PHYSICAL_NO_NAMED_CARD',
        printNamedCardBeforeKyc: false,
        addresses: [
            {
                addressType: 'DELIVERY_ADDRESS',
                address1: `Address 1 ${uniqueSuffix}`,
                address2: `Address 2 ${uniqueSuffix}`,
                landmark: 'Landmark',
                pincode: TestDataGenerator.generatePincode(),
                city: 'Bangalore',
                state: 'Karnataka',
                country: 'IND',
            },
        ],
        documents: [],
        dateOfBirth: '2000-01-01',
        gender: 'M',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: 0,
                },
            ],
        },
    };
}

export function buildGcOtpPayload(cardId: string): Record<string, unknown> {
    return {
        cardId,
    };
}

export function buildGcOtpVerifyPayload(
    cardId: string,
    otp: string,
    sessionId: string
): Record<string, unknown> {
    return {
        otp,
        sessionId,
        cardId,
    };
}

export function extractCardId(responseBody: any): string | null {
    if (!responseBody) return null;
    return responseBody.entityId || responseBody.cardId || (responseBody.card && responseBody.card.id) || null;
}

export function buildCardLoadPayload(
    cardId: string,
    walletId: string,
    amount: string = '10000'
): Record<string, unknown> {
    return {
        cardId,
        wallets: [
            {
                walletId,
                amount,
            },
        ],
        narration: `IB auto load ${Date.now()}`,
        loadViaAccountSource: 'CORPORATE_ACC',
    };
}

export function buildNcmcLoadPayload(
    cardId: string,
    amount: string = '2000'
): Record<string, unknown> {
    return {
        cardId,
        amount,
        merchantName: 'AutoTest Merchant',
        merchantZipCode: '560001000',
    };
}

export function extractNcmcBalance(body: any): number {
    const wallets = body?.wallets;
    if (!wallets) return 0;

    // NCMC balance could be in various fields
    if (wallets.ncmcBalance !== undefined) return parseFloat(wallets.ncmcBalance);
    if (wallets.transitBalance !== undefined) return parseFloat(wallets.transitBalance);

    // Check individual wallet entries
    if (Array.isArray(wallets)) {
        for (const w of wallets) {
            if (w.balanceType === 'NCMC' || w.balanceType === 'TRANSIT') {
                return parseFloat(w.balance || w.amount || '0');
            }
        }
        const total = wallets.reduce((sum: number, w: any) => sum + parseFloat(w.balance || w.amount || '0'), 0);
        if (total > 0) return total;
    }

    // Fallback: check prepaidBalance
    if (wallets.prepaidBalance !== undefined) return parseFloat(wallets.prepaidBalance);

    return 0;
}

/** Balance for card-ops assertions: prepaid first, then NCMC-shaped wallets */
export function extractIndianBankCardBalance(body: Record<string, unknown>): number {
    const wallets = body?.wallets as Record<string, unknown> | undefined;
    if (wallets?.prepaidBalance !== undefined && wallets.prepaidBalance !== '') {
        return Number(wallets.prepaidBalance);
    }
    return extractNcmcBalance(body as any);
}

// ─── Fresh card setup for cardOperations.spec (one new card per test) ───

export type IndianBankCardOpsTokens = {
    adminToken: string;
    issuerToken: string;
};

async function ibPollCardIssuanceReady(
    cardsApi: CardsApi,
    cardId: string,
    issuerToken: string,
    testInfo: TestInfo,
    logPrefix: string
): Promise<Record<string, unknown>> {
    let lastBody: Record<string, unknown> = {};
    let lastStatus = 0;
    for (let attempt = 0; attempt < 12; attempt++) {
        const res = await cardsApi.fetchCardDetails(cardId, issuerToken);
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

async function ibWaitForCardActive(
    cardsApi: CardsApi,
    cardId: string,
    issuerToken: string,
    testInfo: TestInfo,
    logPrefix: string,
    timeoutMs = 120000
): Promise<void> {
    const start = Date.now();
    let lastBody: Record<string, unknown> = {};
    while (Date.now() - start < timeoutMs) {
        const res = await cardsApi.fetchCardDetails(cardId, issuerToken);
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
    throw new Error(`[${logPrefix}] Card did not become ACTIVE within ${timeoutMs}ms (last status=${lastBody.status})`);
}

async function activateIndianBankGiftCardOtp(
    gcApi: IndianBankGcApi,
    cardId: string,
    testInfo: TestInfo,
    prefix: string,
    tokens: IndianBankCardOpsTokens
): Promise<void> {
    const otpPayload = buildGcOtpPayload(cardId);
    const otpTokenCandidates = [
        { label: 'issuer-token', token: tokens.issuerToken },
        { label: 'admin-token', token: tokens.adminToken },
    ];
    let otpTokenUsed: { label: string; token: string } | null = null;
    let otpBody: Record<string, unknown> = {};
    let otpResponseStatus: number | null = null;

    for (const candidate of otpTokenCandidates) {
        await attachJsonRequest(testInfo, {
            url: '/issuance/v2/cardholders/INDIANBANK/gc/otp',
            token: candidate.token,
            payload: otpPayload,
            name: `${prefix}-gc-otp-request-${candidate.label}`,
        });
        const otpResponse = await gcApi.requestActivationOtp(otpPayload, candidate.token);
        otpBody = (await safeParseBody(otpResponse)) as Record<string, unknown>;
        otpResponseStatus = otpResponse.status();
        await attachJsonResponse(testInfo, {
            status: otpResponse.status(),
            headers: otpResponse.headers(),
            body: otpBody,
            name: `${prefix}-gc-otp-response-${candidate.label}`,
        });
        if (otpResponse.status() === 200) {
            otpTokenUsed = candidate;
            break;
        }
        if (![401, 403].includes(otpResponse.status())) break;
    }

    if (!otpTokenUsed || !otpBody.sessionId) {
        throw new Error(
            `[${prefix}] GC OTP request failed. status=${otpResponseStatus} body=${JSON.stringify(otpBody)}`
        );
    }

    const sessionId = otpBody.sessionId as string;
    const verifyPayload = buildGcOtpVerifyPayload(cardId, '111111', sessionId);
    const verifyTokenCandidates = [
        otpTokenUsed,
        ...otpTokenCandidates.filter((c) => c.label !== otpTokenUsed.label),
    ];
    let verifyBody: Record<string, unknown> = {};
    let verifyResponseStatus: number | null = null;
    let verifyTokenUsed: { label: string; token: string } | null = null;

    for (const candidate of verifyTokenCandidates) {
        await attachJsonRequest(testInfo, {
            url: '/issuance/v2/cardholders/INDIANBANK/gc/otp/verify',
            token: candidate.token,
            payload: verifyPayload,
            name: `${prefix}-gc-otp-verify-request-${candidate.label}`,
        });
        const verifyResponse = await gcApi.verifyActivationOtp(verifyPayload, candidate.token);
        verifyBody = (await safeParseBody(verifyResponse)) as Record<string, unknown>;
        verifyResponseStatus = verifyResponse.status();
        await attachJsonResponse(testInfo, {
            status: verifyResponse.status(),
            headers: verifyResponse.headers(),
            body: verifyBody,
            name: `${prefix}-gc-otp-verify-response-${candidate.label}`,
        });
        if (verifyResponse.status() === 200) {
            verifyTokenUsed = candidate;
            break;
        }
        if (![401, 403].includes(verifyResponse.status())) break;
    }

    if (!verifyTokenUsed) {
        throw new Error(
            `[${prefix}] GC OTP verify failed. status=${verifyResponseStatus} body=${JSON.stringify(verifyBody)}`
        );
    }
}

async function runIndianBankMinKycBrowser(mobile10: string): Promise<void> {
    const browser = await chromium.launch({ headless: false });
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
        await page.goto(kycPortalUrl, { waitUntil: 'networkidle', timeout: 30000 });
        const phoneInput = page.getByRole('textbox', { name: 'Phone number' });
        await phoneInput.waitFor({ state: 'visible', timeout: 10000 });
        await phoneInput.click();
        await phoneInput.fill(mobile10);
        await page.waitForTimeout(1000);
        await page.getByRole('button', { name: 'Send OTP' }).click();
        await page.waitForTimeout(2000);
        const otpInputs = page.getByRole('spinbutton');
        const otpCount = await otpInputs.count();
        if (otpCount > 0) {
            for (let i = 0; i < 6; i++) {
                await otpInputs.nth(i).fill('1');
                await page.waitForTimeout(100);
            }
        } else {
            const numInputs = page.locator('input[type="number"]');
            await numInputs.first().waitFor({ state: 'visible', timeout: 15000 });
            for (let i = 0; i < 6; i++) {
                await numInputs.nth(i).fill('1');
                await page.waitForTimeout(100);
            }
        }
        await page.getByRole('button', { name: 'Verify OTP' }).click();
        await page.waitForTimeout(2000);
        const docValue = `DL${Date.now().toString().slice(-8)}`;
        await page.getByRole('combobox', { name: 'Voter Id' }).click();
        await page.getByRole('option', { name: 'Driving License' }).click();
        await page.getByRole('textbox', { name: 'Document Value' }).click();
        await page.getByRole('textbox', { name: 'Document Value' }).fill(docValue);
        await page.getByRole('button', { name: 'Submit' }).click();
        await expect(page.locator('[id="__next"]')).toContainText('KYC Process Completed', { timeout: 30000 });
    } finally {
        await browser.close();
    }
}

export async function createFreshIndianBankGiftCardActivated(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: IndianBankCardOpsTokens,
    logPrefix: string
): Promise<{ cardId: string; walletId: string }> {
    const apiClient = new ApiClient(request);
    const cardholderApi = new CardholderApi(apiClient);
    const cardsApi = new CardsApi(apiClient);
    const gcApi = new IndianBankGcApi(apiClient);

    const defaults = DefaultsManager.getDefaults(env, 'indianbank');
    const orgId = defaults.DEFAULT_ORG_ID;
    const cpId = (defaults as any)['GC_RUPAY_DEFAULT_CARD_PROGRAM_ID'] as string | undefined;
    const walletId = (defaults as any)['GC_RUPAY_DEFAULT_WALLET_ID'] as string | undefined;
    if (!orgId || !cpId || !walletId) {
        throw new Error('Indian Bank GC Rupay defaults missing. Run tests/api/indianbank/orgs/orgs.spec.ts first.');
    }

    const createPayload = buildGiftCardPayload(env, orgId, cpId, walletId, '1000');
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/cardholders',
        token: tokens.issuerToken,
        payload: createPayload,
        name: `${logPrefix}-create-gc-request`,
    });
    const createResponse = await cardholderApi.createCardholder(createPayload, tokens.issuerToken);
    const createBody = await safeParseBody(createResponse);
    await attachJsonResponse(testInfo, {
        status: createResponse.status(),
        headers: createResponse.headers(),
        body: createBody,
        name: `${logPrefix}-create-gc-response`,
    });
    expect([200, 201]).toContain(createResponse.status());
    const cardId = extractCardId(createBody);
    if (!cardId) throw new Error(`[${logPrefix}] No cardId after GC creation`);

    await ibPollCardIssuanceReady(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    await activateIndianBankGiftCardOtp(gcApi, cardId, testInfo, logPrefix, tokens);
    await ibWaitForCardActive(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    return { cardId, walletId };
}

export async function createFreshIndianBankGprCardActivated(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: IndianBankCardOpsTokens,
    logPrefix: string
): Promise<{ cardId: string; walletId: string }> {
    const apiClient = new ApiClient(request);
    const cardholderApi = new CardholderApi(apiClient);
    const cardsApi = new CardsApi(apiClient);

    const defaults = DefaultsManager.getDefaults(env, 'indianbank');
    const orgId = defaults.DEFAULT_ORG_ID;
    const cpId = (defaults as any)['GPR_DEFAULT_CARD_PROGRAM_ID'] as string | undefined;
    const walletId = (defaults as any)['GPR_DEFAULT_WALLET_ID'] as string | undefined;
    if (!orgId || !cpId || !walletId) {
        throw new Error('Indian Bank GPR defaults missing. Run tests/api/indianbank/orgs/orgs.spec.ts first.');
    }

    const createPayload = buildGprCardPayload(env, orgId, cpId, walletId, '1000');
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/cardholders',
        token: tokens.issuerToken,
        payload: createPayload,
        name: `${logPrefix}-create-gpr-request`,
    });
    const createResponse = await cardholderApi.createCardholder(createPayload, tokens.issuerToken);
    const createBody = await safeParseBody(createResponse);
    await attachJsonResponse(testInfo, {
        status: createResponse.status(),
        headers: createResponse.headers(),
        body: createBody,
        name: `${logPrefix}-create-gpr-response`,
    });
    expect([200, 201]).toContain(createResponse.status());
    const cardId = extractCardId(createBody);
    if (!cardId) throw new Error(`[${logPrefix}] No cardId after GPR creation`);

    await ibPollCardIssuanceReady(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    const mobile10 = (createPayload.mobile as string).replace(/^91/, '');
    await runIndianBankMinKycBrowser(mobile10);
    await ibWaitForCardActive(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    return { cardId, walletId };
}

export async function createFreshIndianBankNcmcCardMapped(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: IndianBankCardOpsTokens,
    logPrefix: string
): Promise<{ cardId: string; walletId: string }> {
    const apiClient = new ApiClient(request);
    const cardholderApi = new CardholderApi(apiClient);
    const cardsApi = new CardsApi(apiClient);
    const instaKitApi = new InstaKitApi(apiClient);
    const orgApi = new OrgApi(apiClient);
    const adminsApi = new AdminsApi(apiClient);

    const defaults = DefaultsManager.getDefaults(env, 'indianbank');
    const orgId = defaults.DEFAULT_ORG_ID;
    const ncmcProgramId = (defaults as any)['NO_KYC_NCMC_DEFAULT_CARD_PROGRAM_ID'] as string | undefined;
    const ncmcWalletId = (defaults as any)['NO_KYC_NCMC_DEFAULT_WALLET_ID'] as string | undefined;
    if (!orgId || !ncmcProgramId || !ncmcWalletId) {
        throw new Error('Indian Bank NCMC defaults missing. Run tests/api/indianbank/orgs/orgs.spec.ts first.');
    }

    const createPayload = buildNoKycNcmcPayload(env, orgId, ncmcProgramId, ncmcWalletId);
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/cardholders',
        token: tokens.issuerToken,
        payload: createPayload,
        name: `${logPrefix}-create-ncmc-request`,
    });
    const createResponse = await cardholderApi.createCardholder(createPayload, tokens.issuerToken);
    const createBody = await safeParseBody(createResponse);
    await attachJsonResponse(testInfo, {
        status: createResponse.status(),
        headers: createResponse.headers(),
        body: createBody,
        name: `${logPrefix}-create-ncmc-response`,
    });
    expect([200, 201]).toContain(createResponse.status());
    const cardId = extractCardId(createBody);
    const mobile = createPayload.mobile as string;
    if (!cardId) throw new Error(`[${logPrefix}] No cardId after NCMC creation`);

    const authHelper = new CardholderAuthHelper(request);
    await authHelper.authenticateCardholder(mobile);

    const adminToken = tokens.adminToken;
    const otpRequestUrl = `/issuance/v1/instakit/map/otp/${mobile}?issuer=INDIANBANK`;
    const otpRequestPayload = { phoneNumber: mobile, issuer: 'INDIANBANK' };
    await attachJsonRequest(testInfo, {
        url: otpRequestUrl,
        token: adminToken,
        payload: otpRequestPayload,
        name: `${logPrefix}-instakit-otp-request`,
    });
    const otpResponse = await apiClient.post(otpRequestUrl, otpRequestPayload, {
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    const otpBody = await safeParseBody(otpResponse);
    await attachJsonResponse(testInfo, {
        status: otpResponse.status(),
        headers: otpResponse.headers(),
        body: otpBody,
        name: `${logPrefix}-instakit-otp-response`,
    });
    expect([200, 201]).toContain(otpResponse.status());

    const verifyOtpPayload = {
        mobile,
        otp: '111111',
        sessionId: (otpBody as Record<string, unknown>).sessionId || 'OTPBLOCKED',
        issuerCode: 'INDIANBANK',
        cardId,
    };
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/instakit/map/otp/verify',
        token: adminToken,
        payload: verifyOtpPayload,
        name: `${logPrefix}-instakit-otp-verify-request`,
    });
    const verifyResponse = await apiClient.post('/issuance/v1/instakit/map/otp/verify', verifyOtpPayload, {
        headers: { Authorization: `Bearer ${adminToken}` },
    });
    const verifyBody = await safeParseBody(verifyResponse);
    await attachJsonResponse(testInfo, {
        status: verifyResponse.status(),
        headers: verifyResponse.headers(),
        body: verifyBody,
        name: `${logPrefix}-instakit-otp-verify-response`,
    });
    expect([200, 201]).toContain(verifyResponse.status());

    await attachJsonRequest(testInfo, {
        url: `/issuance/v1/orgs/${orgId}/admins`,
        token: tokens.issuerToken,
        name: `${logPrefix}-get-admins-request`,
    });
    const adminsResponse = await orgApi.getAdmins(orgId, tokens.issuerToken);
    const adminsBody = await safeParseBody(adminsResponse);
    await attachJsonResponse(testInfo, {
        status: adminsResponse.status(),
        headers: adminsResponse.headers(),
        body: adminsBody,
        name: `${logPrefix}-get-admins-response`,
    });
    const adminId = extractAdminId(adminsBody);
    if (!adminId) throw new Error(`[${logPrefix}] No admin id`);

    let adminAddressId: string | null = null;
    await attachJsonRequest(testInfo, {
        url: `/issuance/v1/admins/${adminId}`,
        token: tokens.issuerToken,
        name: `${logPrefix}-get-admin-details-request`,
    });
    const adminDetailsResponse = await adminsApi.getAdminDetails(adminId, tokens.issuerToken);
    const adminDetailsBody = await safeParseBody(adminDetailsResponse);
    await attachJsonResponse(testInfo, {
        status: adminDetailsResponse.status(),
        headers: adminDetailsResponse.headers(),
        body: adminDetailsBody,
        name: `${logPrefix}-get-admin-details-response`,
    });
    adminAddressId = extractAdminAddressId(adminDetailsBody);

    const addressIdForPayload = adminAddressId ?? '210807';
    const inventoryPayload = buildInstaKitInventoryPayload(orgId, ncmcProgramId, adminId, addressIdForPayload);
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/instakit/inventory',
        token: tokens.issuerToken,
        payload: inventoryPayload,
        name: `${logPrefix}-instakit-inventory-request`,
    });
    const inventoryResponse = await instaKitApi.createInventory(inventoryPayload, tokens.issuerToken);
    const inventoryBody = await safeParseBody(inventoryResponse);
    await attachJsonResponse(testInfo, {
        status: inventoryResponse.status(),
        headers: inventoryResponse.headers(),
        body: inventoryBody,
        name: `${logPrefix}-instakit-inventory-response`,
    });
    expect(inventoryResponse.status()).toBe(200);
    const instaKitRequestId = (inventoryBody as Record<string, unknown>).instaKitRequestId;
    if (!instaKitRequestId) throw new Error(`[${logPrefix}] No instaKitRequestId`);

    let kitNumber: string | null = null;
    for (let i = 0; i < 10; i++) {
        const detailsResponse = await instaKitApi.getInventoryDetails(instaKitRequestId as string, tokens.issuerToken);
        const detailsBody = await safeParseBody(detailsResponse);
        if (i === 0) {
            await attachJsonResponse(testInfo, {
                status: detailsResponse.status(),
                headers: detailsResponse.headers(),
                body: detailsBody,
                name: `${logPrefix}-instakit-inventory-details`,
            });
        }
        const kits = (detailsBody as Record<string, unknown>).kits as unknown[] | undefined;
        if (kits?.length) {
            kitNumber = (kits[0] as { kitNumber: string }).kitNumber;
            break;
        }
        await new Promise((r) => setTimeout(r, 2000));
    }
    if (!kitNumber) throw new Error(`[${logPrefix}] No kit number`);

    const mapPayload = { kitNumber, mobile, orgId, cardProgramId: ncmcProgramId };
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/cardholders/map',
        token: tokens.issuerToken,
        payload: mapPayload,
        name: `${logPrefix}-map-kit-request`,
    });
    const mapResponse = await cardholderApi.mapKit(mapPayload, tokens.issuerToken);
    const mapBody = await safeParseBody(mapResponse);
    await attachJsonResponse(testInfo, {
        status: mapResponse.status(),
        headers: mapResponse.headers(),
        body: mapBody,
        name: `${logPrefix}-map-kit-response`,
    });
    expect([200, 201]).toContain(mapResponse.status());

    await ibWaitForCardActive(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    return { cardId, walletId: ncmcWalletId };
}

