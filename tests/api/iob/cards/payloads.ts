import { chromium, expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { iobKycPortalUrl } from '../../../../playwright.config';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { IOB_BRANCH_IDS } from '../../../../constants/issuer.constants';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardsApi } from '../../../../apis/cards';
import { IobGcApi } from '../../../../apis/iobGc';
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

export function buildGiftCardPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string,
    initAmount: string = '10000' // Default 10k, can be customized
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    // Determine branchId based on environment
    const branchId = IOB_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`IOB Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null, // Let system generate or optional
        cardProgramId,
        fullName: `IOB GC ${uniqueSuffix}`,
        mobile,
        email: `iob-gc-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IOB User ${uniqueSuffix}`,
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
                country: 'IND'
            }
        ],
        documents: [],
        dateOfBirth: '2000-01-01',
        gender: 'M',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: initAmount
                }
            ]
        }
    };
}

/**
 * IOB GPR Rupay — physical named card (issuer programme: IOB_PROGRAM_IDS.GPR_RUPAY).
 */
export function buildGprRupayPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string,
    initAmount: string = '1000'
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    const branchId = IOB_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`IOB Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null,
        cardProgramId,
        fullName: `IOB GPR ${uniqueSuffix}`,
        mobile,
        email: `iob-gpr-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IOB GPR ${uniqueSuffix}`,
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
            narration: `IOB GPR Rupay creation ${uniqueSuffix}`,
        },
        embossLine4: null,
    };
}

export function buildNoKycNcmcPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    // Determine branchId based on environment
    const branchId = IOB_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`IOB Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null,
        cardProgramId,
        fullName: `IOB NCMC ${uniqueSuffix}`,
        mobile,
        email: `iob-ncmc-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IOB NCMC User ${uniqueSuffix}`,
        cardMode: 'PHYSICAL_NO_NAMED_CARD', // Specific for NCMC Insta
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
                country: 'IND'
            }
        ],
        documents: [],
        dateOfBirth: '2000-01-01', // Valid DOB
        gender: 'M',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: 0 // Zero balance init for NCMC usually
                }
            ]
        }
    };
}

export function buildIobGcOtpPayload(cardId: string): Record<string, unknown> {
    return {
        cardId
    };
}

export function buildIobGcOtpVerifyPayload(
    cardId: string,
    otp: string,
    sessionId: string
): Record<string, unknown> {
    return {
        cardId,
        otp,
        sessionId
    };
}

export function extractCardId(responseBody: any): string | null {
    if (!responseBody) return null;
    return responseBody.entityId || responseBody.cardId || (responseBody.card && responseBody.card.id) || null;
}

/** Wallet line for `/issuance/v1/card/load/via-account` (IFT + corporate account). */
function buildIobViaAccountWalletLine(walletId: string, amount: string): Record<string, unknown> {
    return {
        walletId,
        amount,
        loadFromBlAccount: false,
        refId: '',
        narration: '',
    };
}

/**
 * Build payload for loading a Gift Card
 */
export function buildGiftCardLoadPayload(
    cardId: string,
    walletId: string,
    amount: string
): Record<string, unknown> {
    const refId = `GCL${Date.now()}${Math.random().toString(36).substr(2, 6)}`;
    return {
        cardId,
        wallets: [buildIobViaAccountWalletLine(walletId, amount)],
        narration: 'Gift Card Load',
        refId,
        transferTxnMethod: 'IFT',
        loadViaAccountSource: 'CORPORATE_ACC',
    };
}

/** Load via `/issuance/v1/card/load/via-account` — same shape as gift load, IOB GPR narration/refId. */
export function buildGprRupayLoadPayload(
    cardId: string,
    walletId: string,
    amount: string
): Record<string, unknown> {
    const refId = `GPR${Date.now()}${Math.random().toString(36).substring(2, 8)}`;
    return {
        cardId,
        wallets: [buildIobViaAccountWalletLine(walletId, amount)],
        narration: 'IOB GPR Rupay load via account',
        refId,
        transferTxnMethod: 'IFT',
        loadViaAccountSource: 'CORPORATE_ACC',
    };
}

/** Direct `/issuance/v1/card/load` (not via-account). Minimal shape like CSC card load payloads. */
export function buildGprRupayNormalLoadPayload(
    cardId: string,
    walletId: string,
    amount: string
): Record<string, unknown> {
    const refId = `GPRNL${Date.now()}${Math.random().toString(36).substring(2, 8)}`;
    return {
        cardId,
        wallets: [{ walletId, amount }],
        narration: `IOB${Date.now()}`,
        refId,
    };
}

// ─── Fresh card setup for cardOperations.spec (one new card per test) ───

export type IobCardOpsTokens = {
    adminToken: string;
    issuerToken: string;
};

async function pollCardIssuanceReady(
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

async function waitForCardActive(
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

async function activateIobGiftCardOtp(
    iobGcApi: IobGcApi,
    cardId: string,
    testInfo: TestInfo,
    prefix: string,
    tokens: IobCardOpsTokens
): Promise<void> {
    const otpPayload = buildIobGcOtpPayload(cardId);
    const otpTokenCandidates = [
        { label: 'issuer-token', token: tokens.issuerToken },
        { label: 'admin-token', token: tokens.adminToken },
    ];

    let otpTokenUsed: { label: string; token: string } | null = null;
    let otpBody: Record<string, unknown> = {};
    let otpResponseStatus: number | null = null;

    for (const candidate of otpTokenCandidates) {
        await attachJsonRequest(testInfo, {
            url: '/issuance/v2/cardholders/IOB/gc/otp',
            token: candidate.token,
            payload: otpPayload,
            name: `${prefix}-gc-otp-request-${candidate.label}`,
        });
        const otpResponse = await iobGcApi.requestActivationOtp(otpPayload, candidate.token);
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

    if (!otpTokenUsed || !otpBody?.sessionId) {
        throw new Error(
            `[${prefix}] GC OTP request failed. status=${otpResponseStatus} body=${JSON.stringify(otpBody)}`
        );
    }

    const sessionId = otpBody.sessionId as string;
    const verifyPayload = buildIobGcOtpVerifyPayload(cardId, '111111', sessionId);
    const verifyTokenCandidates = [
        otpTokenUsed,
        ...otpTokenCandidates.filter((c) => c.label !== otpTokenUsed.label),
    ];

    let verifyBody: Record<string, unknown> = {};
    let verifyResponseStatus: number | null = null;
    let verifyTokenUsed: { label: string; token: string } | null = null;

    for (const candidate of verifyTokenCandidates) {
        await attachJsonRequest(testInfo, {
            url: '/issuance/v2/cardholders/IOB/gc/otp/verify',
            token: candidate.token,
            payload: verifyPayload,
            name: `${prefix}-gc-otp-verify-request-${candidate.label}`,
        });
        const verifyResponse = await iobGcApi.verifyActivationOtp(verifyPayload, candidate.token);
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
    expect(String((verifyBody as Record<string, unknown>)?.message ?? '')).toContain('success');
}

export async function createFreshIobGiftCardActivated(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: IobCardOpsTokens,
    logPrefix: string
): Promise<{ cardId: string; walletId: string }> {
    const apiClient = new ApiClient(request);
    const cardholderApi = new CardholderApi(apiClient);
    const cardsApi = new CardsApi(apiClient);
    const iobGcApi = new IobGcApi(apiClient);

    const iobDefaults = DefaultsManager.getDefaults(env, 'iob');
    const orgId = iobDefaults.DEFAULT_ORG_ID;
    const giftCardProgramId = (iobDefaults as any)['GIFT_CARD_DEFAULT_CARD_PROGRAM_ID'] as string | undefined;
    const giftCardWalletId = (iobDefaults as any)['GIFT_CARD_DEFAULT_WALLET_ID'] as string | undefined;
    if (!orgId || !giftCardProgramId || !giftCardWalletId) {
        throw new Error('IOB Gift Card defaults missing. Run tests/api/iob/orgs/orgs.spec.ts first.');
    }

    const createPayload = buildGiftCardPayload(env, orgId, giftCardProgramId, giftCardWalletId, '1000');
    await attachJsonRequest(testInfo, {
        url: '/issuance/v1/cardholders',
        token: tokens.issuerToken,
        payload: createPayload,
        name: `${logPrefix}-create-gift-request`,
    });
    const createResponse = await cardholderApi.createCardholder(createPayload, tokens.issuerToken);
    const createBody = await safeParseBody(createResponse);
    await attachJsonResponse(testInfo, {
        status: createResponse.status(),
        headers: createResponse.headers(),
        body: createBody,
        name: `${logPrefix}-create-gift-response`,
    });
    expect([200, 201]).toContain(createResponse.status());
    const cardId = extractCardId(createBody);
    if (!cardId) throw new Error(`[${logPrefix}] No cardId after gift creation`);

    await pollCardIssuanceReady(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    await activateIobGiftCardOtp(iobGcApi, cardId, testInfo, logPrefix, tokens);
    await waitForCardActive(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    return { cardId, walletId: giftCardWalletId };
}

async function runIobMinKycBrowser(mobileWithCountry: string): Promise<void> {
    async function clickWithRetry(
        page: Page,
        candidates: Locator[],
        label: string,
        attempts: number = 3
    ): Promise<void> {
        let lastError: unknown;
        for (let attempt = 1; attempt <= attempts; attempt++) {
            for (const locator of candidates) {
                try {
                    await locator.waitFor({ state: 'visible', timeout: 7000 });
                    await locator.scrollIntoViewIfNeeded();
                    await locator.click({ timeout: 7000, trial: true });
                    await locator.click({ timeout: 7000 });
                    return;
                } catch (error) {
                    lastError = error;
                }
            }
            await page.waitForTimeout(500);
        }

        // Fallback: focus first visible candidate and press Enter.
        try {
            const fallback = candidates[0];
            await fallback.waitFor({ state: 'visible', timeout: 7000 });
            await fallback.focus();
            await page.keyboard.press('Enter');
            return;
        } catch (error) {
            lastError = error;
        }

        throw new Error(
            `[IOB Min KYC] Failed to click '${label}' after retries: ${
                lastError instanceof Error ? lastError.message : String(lastError)
            }`
        );
    }

    const mobile = mobileWithCountry.replace(/^91/, '');
    const browser = await chromium.launch({ headless: false });
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
        await page.goto(iobKycPortalUrl, { waitUntil: 'networkidle', timeout: 30000 });
        const phoneInput = page.getByRole('textbox', { name: 'Phone number' });
        await phoneInput.waitFor({ state: 'visible', timeout: 10000 });
        await phoneInput.click();
        await phoneInput.fill(mobile);
        await page.waitForTimeout(1000);
        await clickWithRetry(
            page,
            [
                page.getByRole('button', { name: 'Send OTP' }),
                page.locator('button:has-text("Send OTP")').first(),
            ],
            'Send OTP'
        );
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
        await clickWithRetry(
            page,
            [
                page.getByRole('button', { name: 'Verify OTP' }),
                page.locator('button:has-text("Verify OTP")').first(),
            ],
            'Verify OTP'
        );
        await page.waitForTimeout(2000);
        const docValue = `V${Date.now().toString().slice(-8)}`;
        await page.getByRole('combobox', { name: 'Voter Id' }).click();
        await page.getByRole('option', { name: 'Voter Id' }).click();
        await page.getByRole('textbox', { name: 'Document Value' }).click();
        await page.getByRole('textbox', { name: 'Document Value' }).fill(docValue);
        await clickWithRetry(
            page,
            [
                page.getByRole('button', { name: 'Submit' }),
                page.locator('button:has-text("Submit")').first(),
                page.locator('button[type="submit"]').first(),
            ],
            'Submit'
        );
        await expect(page.locator('[id="__next"]')).toContainText('KYC Process Completed', { timeout: 30000 });
        await expect(page.locator('[id="__next"]')).toContainText('successfully activated', { timeout: 10000 });
    } finally {
        await browser.close();
    }
}

export type CreateFreshIobGprOptions = {
    /** Initial wallet balance at issuance. Default `'1000'`. Use `'0'` for limit tests funded only via `/card/load`. */
    walletsInitAmount?: string;
};

export async function createFreshIobGprCardActivated(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: IobCardOpsTokens,
    logPrefix: string,
    options?: CreateFreshIobGprOptions
): Promise<{ cardId: string; walletId: string }> {
    const apiClient = new ApiClient(request);
    const cardholderApi = new CardholderApi(apiClient);
    const cardsApi = new CardsApi(apiClient);

    const iobDefaults = DefaultsManager.getDefaults(env, 'iob');
    const orgId = iobDefaults.DEFAULT_ORG_ID;
    const cpId = (iobDefaults as any)['GPR_DEFAULT_CARD_PROGRAM_ID'] as string | undefined;
    const walletId = (iobDefaults as any)['GPR_DEFAULT_WALLET_ID'] as string | undefined;
    if (!orgId || !cpId || !walletId) {
        throw new Error('IOB GPR defaults missing. Run tests/api/iob/orgs/orgs.spec.ts first.');
    }

    const walletsInitAmount = options?.walletsInitAmount ?? '1000';
    const createPayload = buildGprRupayPayload(env, orgId, cpId, walletId, walletsInitAmount);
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

    await pollCardIssuanceReady(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    const mobile = createPayload.mobile as string;
    await runIobMinKycBrowser(mobile);
    await waitForCardActive(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    return { cardId, walletId };
}

export async function createFreshIobNcmcCardMapped(
    request: APIRequestContext,
    testInfo: TestInfo,
    env: string,
    tokens: IobCardOpsTokens,
    logPrefix: string
): Promise<{ cardId: string; walletId: string }> {
    const apiClient = new ApiClient(request);
    const cardholderApi = new CardholderApi(apiClient);
    const cardsApi = new CardsApi(apiClient);
    const instaKitApi = new InstaKitApi(apiClient);
    const orgApi = new OrgApi(apiClient);
    const adminsApi = new AdminsApi(apiClient);

    const iobDefaults = DefaultsManager.getDefaults(env, 'iob');
    const orgId = iobDefaults.DEFAULT_ORG_ID;
    const ncmcProgramId = (iobDefaults as any)['NO_KYC_NCMC_DEFAULT_CARD_PROGRAM_ID'] as string | undefined;
    const ncmcWalletId = (iobDefaults as any)['NO_KYC_NCMC_DEFAULT_WALLET_ID'] as string | undefined;
    if (!orgId || !ncmcProgramId || !ncmcWalletId) {
        throw new Error('IOB NCMC defaults missing. Run tests/api/iob/orgs/orgs.spec.ts first.');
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
    const otpRequestUrl = `/issuance/v1/instakit/map/otp/${mobile}?issuer=IOB`;
    const otpRequestPayload = { phoneNumber: mobile, issuer: 'IOB' };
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
        issuerCode: 'IOB',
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

    await waitForCardActive(cardsApi, cardId, tokens.issuerToken, testInfo, logPrefix);
    return { cardId, walletId: ncmcWalletId };
}
