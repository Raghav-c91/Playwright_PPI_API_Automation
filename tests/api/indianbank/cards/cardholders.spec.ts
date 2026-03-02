import { test, expect, chromium } from '@playwright/test';
import { kycPortalUrl } from '../../../../playwright.config';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardsApi } from '../../../../apis/cards';
import { IndianBankGcApi } from '../../../../apis/indianBankGc';
import { OrgApi } from '../../../../apis/orgs';
import { AdminsApi } from '../../../../apis/admins';
import { InstaKitApi } from '../../../../apis/instaKit';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import {
    buildGprCardPayload,
    buildGiftCardPayload,
    buildNoKycNcmcPayload,
    buildGcOtpPayload,
    buildGcOtpVerifyPayload,
    extractCardId,
} from './payloads';
import {
    buildInstaKitInventoryPayload,
    extractAdminId,
    extractAdminAddressId,
} from '../orgs/payloads';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let cardholderApi: CardholderApi;
let cardsApi: CardsApi;
let indianBankGcApi: IndianBankGcApi;
let instaKitApi: InstaKitApi;
let tokenDetails: LoginTokenDetails;
let issuerToken: string;

test.describe('Indian Bank Cardholders API', () => {
    test.describe.configure({ mode: 'parallel', timeout: 180000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

        const issuerTokenHelper = new IssuerTokenHelper(request);
        const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('INDIANBANK', undefined, undefined, { useCache: true });
        issuerToken = issuerTokenDetails.token;
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardholderApi = new CardholderApi(apiClient);
        cardsApi = new CardsApi(apiClient);
        indianBankGcApi = new IndianBankGcApi(apiClient);
        instaKitApi = new InstaKitApi(apiClient);
    });

    test('should verify Indian Bank defaults exist', async ({ }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'indianbank');
        expect(defaults.DEFAULT_ORG_ID).toBeDefined();
        expect(defaults.DEFAULT_ORG_ID).toBeTruthy();

        const gprCpId = (defaults as any)['GPR_DEFAULT_CARD_PROGRAM_ID'];
        const gprWalletId = (defaults as any)['GPR_DEFAULT_WALLET_ID'];
        const gcCpId = (defaults as any)['GC_RUPAY_DEFAULT_CARD_PROGRAM_ID'];
        const gcWalletId = (defaults as any)['GC_RUPAY_DEFAULT_WALLET_ID'];
        const ncmcCpId = (defaults as any)['NO_KYC_NCMC_DEFAULT_CARD_PROGRAM_ID'];
        const ncmcWalletId = (defaults as any)['NO_KYC_NCMC_DEFAULT_WALLET_ID'];

        console.log(`GPR   - CP: ${gprCpId}, Wallet: ${gprWalletId}`);
        console.log(`GC    - CP: ${gcCpId}, Wallet: ${gcWalletId}`);
        console.log(`NCMC  - CP: ${ncmcCpId}, Wallet: ${ncmcWalletId}`);

        expect(gprCpId).toBeTruthy();
        expect(gprWalletId).toBeTruthy();
        expect(gcCpId).toBeTruthy();
        expect(gcWalletId).toBeTruthy();
        expect(ncmcCpId).toBeTruthy();
        expect(ncmcWalletId).toBeTruthy();
    });

    // ─── GPR Card with Min KYC ────────────────────────────────────────────────

    test('should create GPR card and complete Min KYC', async ({ request }, testInfo) => {
        // Re-init API clients for this parallel test
        const client = new ApiClient(request);
        const chApi = new CardholderApi(client);
        const cdApi = new CardsApi(client);

        const defaults = DefaultsManager.getDefaults(ENV, 'indianbank');
        const orgId = defaults.DEFAULT_ORG_ID;
        const cardProgramId = (defaults as any)['GPR_DEFAULT_CARD_PROGRAM_ID'];
        const walletId = (defaults as any)['GPR_DEFAULT_WALLET_ID'];

        expect(orgId).toBeTruthy();
        expect(cardProgramId).toBeTruthy();
        expect(walletId).toBeTruthy();

        console.log(`[Min KYC] Creating GPR Card - Org: ${orgId}, CP: ${cardProgramId}, Wallet: ${walletId}`);

        const payload = buildGprCardPayload(ENV, orgId, cardProgramId, walletId, '1000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: issuerToken,
            payload,
            name: 'create-gpr-minkyc-request',
        });

        const response = await chApi.createCardholder(payload, issuerToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'create-gpr-minkyc-response',
        });

        expect([200, 201]).toContain(response.status());
        const cardId = extractCardId(body);
        expect(cardId).toBeTruthy();
        const mobile = (payload.mobile as string).replace(/^91/, '');
        console.log(`\u2705 Created GPR Card ID: ${cardId}, Mobile: ${mobile}`);

        // Save card ID to defaults
        DefaultsManager.updateDefaults(ENV, { GPR_MIN_KYC_CARD_ID: cardId! } as any, 'indianbank');

        // Poll for card readiness
        console.log('[Min KYC] Polling for card readiness...');
        let cardDetailsBody: any;
        let attempts = 0;
        const maxAttempts = 10;
        const delayMs = 2000;

        while (attempts < maxAttempts) {
            const detailsResponse = await cdApi.fetchCardDetails(cardId!, issuerToken);
            cardDetailsBody = await safeParseBody(detailsResponse);
            console.log(`Attempt ${attempts + 1}: Status=${cardDetailsBody.status}, Last4=${cardDetailsBody.last4Digit}`);
            if (cardDetailsBody.status !== 'PENDING' && cardDetailsBody.last4Digit) {
                console.log('\u2705 Card is ready for KYC.');
                break;
            }
            await new Promise(resolve => setTimeout(resolve, delayMs));
            attempts++;
        }
        if (attempts === maxAttempts) {
            throw new Error(`GPR Card stuck in PENDING after ${maxAttempts} attempts.`);
        }

        // \u2500\u2500\u2500 Min KYC via headed browser (KYC portal doesn't work headless) \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

        const browser = await chromium.launch({ headless: false });
        const context = await browser.newContext();
        const page = await context.newPage();

        try {
            console.log(`[Min KYC] Navigating to KYC portal: ${kycPortalUrl}`);
            await page.goto(kycPortalUrl, { waitUntil: 'networkidle', timeout: 30000 });

            // Enter phone number
            const phoneInput = page.getByRole('textbox', { name: 'Phone number' });
            await phoneInput.waitFor({ state: 'visible', timeout: 10000 });
            await phoneInput.click();
            await phoneInput.type(mobile);
            console.log(`[Min KYC] Entered phone: ${mobile}`);

            // Click Send OTP
            await page.waitForTimeout(1000);
            await page.getByRole('button', { name: 'Send OTP' }).click();
            console.log('[Min KYC] Clicked Send OTP');
            await page.waitForTimeout(2000);

            // Enter OTP (111111)
            console.log('[Min KYC] Entering OTP...');
            const otpInputs = page.getByRole('spinbutton');
            const otpCount = await otpInputs.count();
            if (otpCount > 0) {
                for (let i = 0; i < 6; i++) {
                    await otpInputs.nth(i).fill('1');
                    await page.waitForTimeout(100);
                }
            } else {
                // Fallback
                const numInputs = page.locator('input[type="number"]');
                await numInputs.first().waitFor({ state: 'visible', timeout: 15000 });
                for (let i = 0; i < 6; i++) {
                    await numInputs.nth(i).fill('1');
                    await page.waitForTimeout(100);
                }
            }

            await page.getByRole('button', { name: 'Verify OTP' }).click();
            console.log('[Min KYC] OTP verified');
            await page.waitForTimeout(2000);

            // Select document type and enter unique value
            const docValue = `DL${Date.now().toString().slice(-8)}`;
            await page.getByRole('combobox', { name: 'Voter Id' }).click();
            await page.getByRole('option', { name: 'Driving License' }).click();
            await page.getByRole('textbox', { name: 'Document Value' }).click();
            await page.getByRole('textbox', { name: 'Document Value' }).fill(docValue);
            console.log(`[Min KYC] Using document value: ${docValue}`);

            // Submit Min KYC
            await page.getByRole('button', { name: 'Submit' }).click();

            // Verify success
            await expect(page.locator('[id="__next"]')).toContainText('KYC Process Completed', { timeout: 30000 });
            console.log('\u2705 Min KYC completed successfully');
        } finally {
            await browser.close();
            console.log('[Min KYC] Browser closed');
        }

        // Fetch final card details post-KYC
        const finalResponse = await cdApi.fetchCardDetails(cardId!, issuerToken);
        const finalBody = await safeParseBody(finalResponse);

        await attachJsonResponse(testInfo, {
            status: finalResponse.status(),
            headers: finalResponse.headers(),
            body: finalBody,
            name: 'gpr-minkyc-card-details-final',
        });

        console.log(`Final Card Status: ${finalBody.status}`);
    });

    // ─── GPR Card with Full KYC ───────────────────────────────────────────────

    test('should create GPR card and complete Full KYC', async ({ request }, testInfo) => {
        // Re-init API clients for this parallel test
        const client = new ApiClient(request);
        const chApi = new CardholderApi(client);
        const cdApi = new CardsApi(client);

        const defaults = DefaultsManager.getDefaults(ENV, 'indianbank');
        const orgId = defaults.DEFAULT_ORG_ID;
        const cardProgramId = (defaults as any)['GPR_DEFAULT_CARD_PROGRAM_ID'];
        const walletId = (defaults as any)['GPR_DEFAULT_WALLET_ID'];

        expect(orgId).toBeTruthy();
        expect(cardProgramId).toBeTruthy();
        expect(walletId).toBeTruthy();

        console.log(`[Full KYC] Creating GPR Card - Org: ${orgId}, CP: ${cardProgramId}, Wallet: ${walletId}`);

        const payload = buildGprCardPayload(ENV, orgId, cardProgramId, walletId, '1000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: issuerToken,
            payload,
            name: 'create-gpr-fullkyc-request',
        });

        const response = await chApi.createCardholder(payload, issuerToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'create-gpr-fullkyc-response',
        });

        expect([200, 201]).toContain(response.status());
        const cardId = extractCardId(body);
        expect(cardId).toBeTruthy();
        const mobile = (payload.mobile as string).replace(/^91/, '');
        console.log(`\u2705 Created GPR Card ID: ${cardId}, Mobile: ${mobile}`);

        // Save card ID to defaults
        DefaultsManager.updateDefaults(ENV, { GPR_FULL_KYC_CARD_ID: cardId! } as any, 'indianbank');

        // Poll for card readiness
        console.log('[Full KYC] Polling for card readiness...');
        let cardDetailsBody: any;
        let attempts = 0;
        const maxAttempts = 10;
        const delayMs = 2000;

        while (attempts < maxAttempts) {
            const detailsResponse = await cdApi.fetchCardDetails(cardId!, issuerToken);
            cardDetailsBody = await safeParseBody(detailsResponse);
            console.log(`Attempt ${attempts + 1}: Status=${cardDetailsBody.status}, Last4=${cardDetailsBody.last4Digit}`);
            if (cardDetailsBody.status !== 'PENDING' && cardDetailsBody.last4Digit) {
                console.log('\u2705 Card is ready for KYC.');
                break;
            }
            await new Promise(resolve => setTimeout(resolve, delayMs));
            attempts++;
        }
        if (attempts === maxAttempts) {
            throw new Error(`GPR Card stuck in PENDING after ${maxAttempts} attempts.`);
        }

        // \u2500\u2500\u2500 Full KYC via headed browser (KYC portal doesn't work headless) \u2500\u2500\u2500\u2500\u2500\u2500\u2500

        const browser = await chromium.launch({ headless: false });
        const context = await browser.newContext();
        const page = await context.newPage();

        try {
            console.log(`[Full KYC] Navigating to KYC portal: ${kycPortalUrl}`);
            await page.goto(kycPortalUrl, { waitUntil: 'networkidle', timeout: 30000 });

            // Enter phone number
            const phoneInput = page.getByRole('textbox', { name: 'Phone number' });
            await phoneInput.waitFor({ state: 'visible', timeout: 10000 });
            await phoneInput.click();
            await phoneInput.type(mobile);
            console.log(`[Full KYC] Entered phone: ${mobile}`);

            // Click Send OTP
            await page.waitForTimeout(1000);
            await page.getByRole('button', { name: 'Send OTP' }).click();
            console.log('[Full KYC] Clicked Send OTP');
            await page.waitForTimeout(2000);

            // Enter OTP (111111)
            console.log('[Full KYC] Entering OTP...');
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
            console.log('[Full KYC] OTP verified');
            await page.waitForTimeout(2000);

            // Select document type and enter unique value
            const docValue = `DL${Date.now().toString().slice(-8)}`;
            await page.getByRole('combobox', { name: 'Voter Id' }).click();
            await page.getByRole('option', { name: 'Driving License' }).click();
            await page.getByRole('textbox', { name: 'Document Value' }).click();
            await page.getByRole('textbox', { name: 'Document Value' }).fill(docValue);
            console.log(`[Full KYC] Using document value: ${docValue}`);

            // Select Full KYC radio
            await page.getByRole('radio', { name: 'Full KYC' }).check();

            // Check Full KYC Status
            await page.getByRole('button', { name: 'Check the Full KYC Status' }).click();

            // Wait for the "Go to customer portal" link to appear
            await expect(page.getByRole('link', { name: 'Go to customer portal' })).toBeVisible({ timeout: 30000 });
            console.log('\u2705 Full KYC completed successfully');
        } finally {
            await browser.close();
            console.log('[Full KYC] Browser closed');
        }

        // Fetch final card details post-KYC
        const finalResponse = await cdApi.fetchCardDetails(cardId!, issuerToken);
        const finalBody = await safeParseBody(finalResponse);

        await attachJsonResponse(testInfo, {
            status: finalResponse.status(),
            headers: finalResponse.headers(),
            body: finalBody,
            name: 'gpr-fullkyc-card-details-final',
        });

        console.log(`Final Card Status: ${finalBody.status}`);
    });

    // ─── Gift Card (GC Rupay - Digital Only) ────────────────────────────────────

    test('should create Gift Card successfully', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'indianbank');
        const orgId = defaults.DEFAULT_ORG_ID;
        const cardProgramId = (defaults as any)['GC_RUPAY_DEFAULT_CARD_PROGRAM_ID'];
        const walletId = (defaults as any)['GC_RUPAY_DEFAULT_WALLET_ID'];

        expect(orgId).toBeTruthy();
        expect(cardProgramId).toBeTruthy();
        expect(walletId).toBeTruthy();

        console.log(`Creating Gift Card - Org: ${orgId}, CP: ${cardProgramId}, Wallet: ${walletId}`);

        const payload = buildGiftCardPayload(ENV, orgId, cardProgramId, walletId, '10000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: issuerToken,
            payload,
            name: 'create-gift-card-request',
        });

        const response = await cardholderApi.createCardholder(payload, issuerToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'create-gift-card-response',
        });

        expect([200, 201]).toContain(response.status());
        const cardId = extractCardId(body);
        expect(cardId).toBeTruthy();
        console.log(`✅ Created Gift Card ID: ${cardId}`);

        // Save card ID to defaults
        DefaultsManager.updateDefaults(ENV, { GC_RUPAY_CARD_ID: cardId! } as any, 'indianbank');

        // Store card ID
        (global as any).indianBankGcCardId = cardId;
        (global as any).indianBankGcMobile = payload.mobile;

        // Poll for card readiness
        console.log('Polling for card readiness...');
        let cardDetailsBody: any;
        let attempts = 0;
        const maxAttempts = 10;
        const delayMs = 2000;

        while (attempts < maxAttempts) {
            const detailsResponse = await cardsApi.fetchCardDetails(cardId!, issuerToken);
            cardDetailsBody = await safeParseBody(detailsResponse);

            console.log(`Attempt ${attempts + 1}: Status=${cardDetailsBody.status}, Last4=${cardDetailsBody.last4Digit}`);

            if (cardDetailsBody.status !== 'PENDING' && cardDetailsBody.last4Digit) {
                console.log('✅ Gift Card is ready for activation.');
                break;
            }

            await new Promise(resolve => setTimeout(resolve, delayMs));
            attempts++;
        }

        if (attempts === maxAttempts) {
            throw new Error(`Gift Card stuck in PENDING after ${maxAttempts} attempts. Status: ${cardDetailsBody?.status}`);
        }

        // ─── OTP Activation ──────────────────────────────────────────────────────

        // Step 1: Request OTP
        const otpPayload = buildGcOtpPayload(cardId!);
        console.log('Requesting Gift Card Activation OTP...');

        const otpTokenCandidates = [
            { label: 'issuer-token', token: issuerToken },
            { label: 'admin-token', token: tokenDetails.token },
        ];

        let otpTokenUsed: { label: string; token: string } | null = null;
        let otpBody: any;
        let otpResponseStatus: number | null = null;

        for (const candidate of otpTokenCandidates) {
            await attachJsonRequest(testInfo, {
                url: '/issuance/v2/cardholders/INDIANBANK/gc/otp',
                token: candidate.token,
                payload: otpPayload,
                name: `gc-otp-request-${candidate.label}`,
            });

            const otpResponse = await indianBankGcApi.requestActivationOtp(otpPayload, candidate.token);
            otpBody = await safeParseBody(otpResponse);
            otpResponseStatus = otpResponse.status();

            await attachJsonResponse(testInfo, {
                status: otpResponse.status(),
                headers: otpResponse.headers(),
                body: otpBody,
                name: `gc-otp-response-${candidate.label}`,
            });

            console.log(`OTP (${candidate.label}) Status: ${otpResponse.status()}, Body: ${JSON.stringify(otpBody)}`);

            if (otpResponse.status() === 200) {
                otpTokenUsed = candidate;
                break;
            }

            if (![401, 403].includes(otpResponse.status())) {
                break;
            }
        }

        if (!otpTokenUsed) {
            const message = typeof otpBody === 'object' && otpBody?.message ? otpBody.message : JSON.stringify(otpBody);
            throw new Error(`Failed to request GC OTP. Status=${otpResponseStatus}. Response=${message}`);
        }

        await testInfo.attach('gc-otp-token-used', {
            contentType: 'text/plain',
            body: Buffer.from(otpTokenUsed.label, 'utf-8'),
        });

        expect(otpBody?.sessionId).toBeDefined();
        const sessionId = otpBody.sessionId;
        console.log(`✅ OTP initiated. SessionId: ${sessionId}`);

        // Step 2: Verify OTP
        const verifyPayload = buildGcOtpVerifyPayload(cardId!, '111111', sessionId);
        console.log('Verifying Gift Card Activation OTP...');

        const verifyTokenCandidates = [
            otpTokenUsed,
            ...otpTokenCandidates.filter((c) => c.label !== otpTokenUsed!.label),
        ];

        let verifyBody: any;
        let verifyResponseStatus: number | null = null;
        let verifyTokenUsed: { label: string; token: string } | null = null;

        for (const candidate of verifyTokenCandidates) {
            await attachJsonRequest(testInfo, {
                url: '/issuance/v2/cardholders/INDIANBANK/gc/otp/verify',
                token: candidate.token,
                payload: verifyPayload,
                name: `gc-otp-verify-request-${candidate.label}`,
            });

            const verifyResponse = await indianBankGcApi.verifyActivationOtp(verifyPayload, candidate.token);
            verifyBody = await safeParseBody(verifyResponse);
            verifyResponseStatus = verifyResponse.status();

            await attachJsonResponse(testInfo, {
                status: verifyResponse.status(),
                headers: verifyResponse.headers(),
                body: verifyBody,
                name: `gc-otp-verify-response-${candidate.label}`,
            });

            console.log(`Verify (${candidate.label}) Status: ${verifyResponse.status()}, Body: ${JSON.stringify(verifyBody)}`);

            if (verifyResponse.status() === 200) {
                verifyTokenUsed = candidate;
                break;
            }

            if (![401, 403].includes(verifyResponse.status())) {
                break;
            }
        }

        if (!verifyTokenUsed) {
            const message = typeof verifyBody === 'object' && verifyBody?.message ? verifyBody.message : JSON.stringify(verifyBody);
            throw new Error(`Failed to verify GC OTP. Status=${verifyResponseStatus}. Response=${message}`);
        }

        await testInfo.attach('gc-otp-verify-token-used', {
            contentType: 'text/plain',
            body: Buffer.from(verifyTokenUsed.label, 'utf-8'),
        });

        console.log('✅ Gift Card OTP verified — card activation under process');

        // Fetch final card details after activation
        console.log('Fetching final card details post-activation...');

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}`,
            token: issuerToken,
            payload: null,
            name: 'gift-card-details-final-request',
        });

        const finalDetailsResponse = await cardsApi.fetchCardDetails(cardId!, issuerToken);
        const finalDetailsBody = await safeParseBody(finalDetailsResponse);

        await attachJsonResponse(testInfo, {
            status: finalDetailsResponse.status(),
            headers: finalDetailsResponse.headers(),
            body: finalDetailsBody,
            name: 'gift-card-details-final',
        });

        console.log(`Final Card Status: ${finalDetailsBody.status}`);
    });

    // ─── No KYC NCMC Card (InstaKit Flow) ───────────────────────────────────────

    test('should create and map No KYC NCMC card via InstaKit', async ({ request }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'indianbank');
        const orgId = defaults.DEFAULT_ORG_ID;
        const ncmcProgramId = (defaults as any)['NO_KYC_NCMC_DEFAULT_CARD_PROGRAM_ID'];
        const ncmcWalletId = (defaults as any)['NO_KYC_NCMC_DEFAULT_WALLET_ID'];

        if (!orgId || !ncmcProgramId || !ncmcWalletId) {
            test.skip(!orgId || !ncmcProgramId || !ncmcWalletId, 'Skipping: Missing NCMC defaults. Run org/program setup first.');
            return;
        }

        console.log(`Creating No KYC NCMC Card - Org: ${orgId}, CP: ${ncmcProgramId}, Wallet: ${ncmcWalletId}`);

        // 1. Create Cardholder (Physical No Named Card)
        const createPayload = buildNoKycNcmcPayload(ENV, orgId, ncmcProgramId, ncmcWalletId);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: issuerToken,
            payload: createPayload,
            name: 'create-ncmc-card-request',
        });

        const createResponse = await cardholderApi.createCardholder(createPayload, issuerToken);
        const createBody = await safeParseBody(createResponse);

        await attachJsonResponse(testInfo, {
            status: createResponse.status(),
            headers: createResponse.headers(),
            body: createBody,
            name: 'create-ncmc-card-response',
        });

        expect([200, 201]).toContain(createResponse.status());
        const cardId = extractCardId(createBody);
        const mobile = createPayload.mobile as string;

        expect(cardId).toBeTruthy();
        console.log(`Created NCMC Card ID: ${cardId}`);

        // Save card ID to defaults
        DefaultsManager.updateDefaults(ENV, { NO_KYC_NCMC_CARD_ID: cardId! } as any, 'indianbank');

        // Authenticate cardholder to get customer token
        const authHelper = new CardholderAuthHelper(request);
        console.log(`Authenticating cardholder ${mobile}...`);
        const authDetails = await authHelper.authenticateCardholder(mobile);
        const customerToken = authDetails.token;
        console.log('Obtained Customer Token');

        // 2. Request InstaKit Map OTP
        console.log('Requesting InstaKit Map OTP...');
        const otpRequestPayload = {
            phoneNumber: mobile,
            issuer: 'INDIANBANK',
        };

        const otpRequestUrl = `/issuance/v1/instakit/map/otp/${mobile}?issuer=INDIANBANK`;
        const adminToken = tokenDetails.token;

        await attachJsonRequest(testInfo, {
            url: otpRequestUrl,
            token: adminToken,
            payload: otpRequestPayload,
            name: 'instakit-otp-request',
        });

        const otpResponse = await apiClient.post(otpRequestUrl, otpRequestPayload, {
            headers: { Authorization: `Bearer ${adminToken}` },
        });
        const otpBody = await safeParseBody(otpResponse);

        await attachJsonResponse(testInfo, {
            status: otpResponse.status(),
            headers: otpResponse.headers(),
            body: otpBody,
            name: 'instakit-otp-response',
        });

        expect([200, 201]).toContain(otpResponse.status());
        console.log('InstaKit OTP Request Successful');

        // 3. Verify OTP
        const verifyOtpPayload = {
            mobile: mobile,
            otp: '111111',
            sessionId: (otpBody as any).sessionId || 'OTPBLOCKED',
            issuerCode: 'INDIANBANK',
            cardId: cardId,
        };
        console.log(`Verifying InstaKit OTP...`);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/instakit/map/otp/verify',
            token: adminToken,
            payload: verifyOtpPayload,
            name: 'instakit-otp-verify-request',
        });

        const verifyResponse = await apiClient.post('/issuance/v1/instakit/map/otp/verify', verifyOtpPayload, {
            headers: { Authorization: `Bearer ${adminToken}` },
        });
        const verifyBody = await safeParseBody(verifyResponse);

        await attachJsonResponse(testInfo, {
            status: verifyResponse.status(),
            headers: verifyResponse.headers(),
            body: verifyBody,
            name: 'instakit-otp-verify-response',
        });

        expect([200, 201]).toContain(verifyResponse.status());
        console.log('✅ OTP Verified Successfully');

        // 4. Create Insta Kit Inventory
        console.log('Creating InstaKit inventory...');
        const orgApi = new OrgApi(apiClient);
        const adminsApi = new AdminsApi(apiClient);

        // Get admin details
        const adminsResponse = await orgApi.getAdmins(orgId, issuerToken);
        const adminsBody = await safeParseBody(adminsResponse);

        await attachJsonResponse(testInfo, {
            status: adminsResponse.status(),
            headers: adminsResponse.headers(),
            body: adminsBody,
            name: 'get-admins-response',
        });

        const adminId = extractAdminId(adminsBody);
        expect(adminId).toBeTruthy();

        let adminAddressId: string | null = null;
        try {
            const adminDetailsResponse = await adminsApi.getAdminDetails(adminId!, issuerToken);
            const adminDetailsBody = await safeParseBody(adminDetailsResponse);
            adminAddressId = extractAdminAddressId(adminDetailsBody);
        } catch (e) {
            console.warn('Failed to fetch admin address:', e);
        }

        const inventoryPayload = buildInstaKitInventoryPayload(orgId, ncmcProgramId, adminId!, adminAddressId!);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/instakits/inventory',
            token: issuerToken,
            payload: inventoryPayload,
            name: 'create-instakit-request',
        });

        const inventoryResponse = await instaKitApi.createInventory(inventoryPayload, issuerToken);
        const inventoryBody = await safeParseBody(inventoryResponse);

        await attachJsonResponse(testInfo, {
            status: inventoryResponse.status(),
            headers: inventoryResponse.headers(),
            body: inventoryBody,
            name: 'create-instakit-response',
        });

        expect(inventoryResponse.status()).toBe(200);
        const instaKitRequestId = (inventoryBody as any).instaKitRequestId;
        expect(instaKitRequestId).toBeTruthy();
        console.log(`InstaKit Request ID: ${instaKitRequestId}`);

        // 5. Fetch Kit Number from inventory details
        let kitNumber: string | null = null;
        for (let i = 0; i < 10; i++) {
            const detailsResponse = await instaKitApi.getInventoryDetails(instaKitRequestId, issuerToken);
            const detailsBody = await safeParseBody(detailsResponse);

            if (detailsBody.kits && detailsBody.kits.length > 0) {
                kitNumber = detailsBody.kits[0].kitNumber;
                console.log(`Found Kit Number: ${kitNumber}`);

                await attachJsonResponse(testInfo, {
                    status: detailsResponse.status(),
                    headers: detailsResponse.headers(),
                    body: detailsBody,
                    name: 'instakit-inventory-details',
                });

                break;
            }
            await new Promise(resolve => setTimeout(resolve, 2000));
        }

        if (!kitNumber) {
            throw new Error('Failed to retrieve Kit Number from Inventory');
        }

        // 6. Map Kit to Card
        const mapPayload = {
            kitNumber,
            mobile: mobile,
            orgId,
            cardProgramId: ncmcProgramId,
        };

        console.log(`Mapping Kit ${kitNumber} to Mobile ${mobile}...`);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders/map',
            token: issuerToken,
            payload: mapPayload,
            name: 'map-kit-request',
        });

        const mapResponse = await cardholderApi.mapKit(mapPayload, issuerToken);
        const mapBody = await safeParseBody(mapResponse);

        await attachJsonResponse(testInfo, {
            status: mapResponse.status(),
            headers: mapResponse.headers(),
            body: mapBody,
            name: 'map-kit-response',
        });

        expect([200, 201]).toContain(mapResponse.status());
        console.log('✅ Kit Mapped Successfully');
    });
});
