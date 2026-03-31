import { test, expect, chromium } from '@playwright/test';
import { iobKycPortalUrl } from '../../../../playwright.config';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { IOB_PROGRAM_IDS } from '../../../../constants/issuer.constants';
import {
    buildGprRupayLoadPayload,
    buildGprRupayNormalLoadPayload,
    buildGprRupayPayload,
    extractCardId,
} from './payloads';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';

const ENV = process.env.ENV || 'qa';

test.describe('IOB GPR Rupay Card API', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    test('Positive : should verify IOB GPR Rupay defaults exist', async () => {
        expect(IOB_PROGRAM_IDS.GPR_RUPAY).toBe('251118114502241ID1ISP8762912');

        const iobDefaults = DefaultsManager.getDefaults(ENV, 'iob');
        const orgId = iobDefaults.DEFAULT_ORG_ID;
        const gprCardProgramId = (iobDefaults as any)['GPR_DEFAULT_CARD_PROGRAM_ID'] as string | undefined;
        const gprWalletId = (iobDefaults as any)['GPR_DEFAULT_WALLET_ID'] as string | undefined;

        expect(orgId).toBeTruthy();
        expect(gprCardProgramId).toBeTruthy();
        expect(gprWalletId).toBeTruthy();

        console.log(`IOB GPR Rupay — org: ${orgId}, system CP: ${gprCardProgramId}, wallet: ${gprWalletId}`);
    });

    test.describe('with issuer auth', () => {
        let tokenHelper: LoginTokenHelper;
        let apiClient: ApiClient;
        let cardholderApi: CardholderApi;
        let issuerToken: string;

        test.beforeAll(async ({ request }) => {
            tokenHelper = new LoginTokenHelper(request);
            await tokenHelper.fetchLoginToken(undefined, { useCache: true });

            const issuerTokenHelper = new IssuerTokenHelper(request);
            const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('IOB', undefined, undefined, {
                useCache: true,
            });
            issuerToken = issuerTokenDetails.token;
        });

        test.beforeEach(async ({ request }) => {
            apiClient = new ApiClient(request);
            cardholderApi = new CardholderApi(apiClient);
        });

        test('Positive : should create IOB GPR Rupay cardholder and complete Min KYC', async ({ request }, testInfo) => {
            test.setTimeout(180000);

            const client = new ApiClient(request);
            const chApi = new CardholderApi(client);
            const cdApi = new CardsApi(client);

            const iobDefaults = DefaultsManager.getDefaults(ENV, 'iob');
            const orgId = iobDefaults.DEFAULT_ORG_ID;
            const cardProgramId = (iobDefaults as any)['GPR_DEFAULT_CARD_PROGRAM_ID'] as string | undefined;
            const walletId = (iobDefaults as any)['GPR_DEFAULT_WALLET_ID'] as string | undefined;

            if (!orgId || !cardProgramId || !walletId) {
                throw new Error(
                    'GPR defaults missing (GPR_DEFAULT_CARD_PROGRAM_ID / GPR_DEFAULT_WALLET_ID). Run tests/api/iob/orgs/orgs.spec.ts first.'
                );
            }

            const createPayload = buildGprRupayPayload(ENV, orgId, cardProgramId, walletId, '1000');

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: issuerToken,
                payload: createPayload,
                name: 'create-iob-gpr-rupay-minkyc-request',
            });

            const createResponse = await chApi.createCardholder(createPayload, issuerToken);
            const createBody = await safeParseBody(createResponse);

            await attachJsonResponse(testInfo, {
                status: createResponse.status(),
                headers: createResponse.headers(),
                body: createBody,
                name: 'create-iob-gpr-rupay-minkyc-response',
            });

            expect([200, 201]).toContain(createResponse.status());
            const cardId = extractCardId(createBody);
            expect(cardId).toBeDefined();
            const mobile = (createPayload.mobile as string).replace(/^91/, '');
            console.log(`[IOB Min KYC] Created GPR Rupay card ID: ${cardId}, mobile (10-digit): ${mobile}`);

            DefaultsManager.updateDefaults(ENV, { GPR_MIN_KYC_CARD_ID: cardId! } as any, 'iob');

            console.log('[IOB Min KYC] Polling for card readiness...');
            let cardDetailsBody: Record<string, unknown> | undefined;
            let lastPollResponse: Awaited<ReturnType<CardsApi['fetchCardDetails']>> | undefined;
            let attempts = 0;
            const maxAttempts = 10;
            const delayMs = 2000;

            while (attempts < maxAttempts) {
                lastPollResponse = await cdApi.fetchCardDetails(cardId!, issuerToken);
                cardDetailsBody = (await safeParseBody(lastPollResponse)) as Record<string, unknown>;
                console.log(
                    `Attempt ${attempts + 1}: status=${cardDetailsBody.status}, last4=${cardDetailsBody.last4Digit}`
                );
                if (cardDetailsBody.status !== 'PENDING' && cardDetailsBody.last4Digit) {
                    console.log('[IOB Min KYC] Card is ready for KYC portal.');
                    break;
                }
                await new Promise((resolve) => setTimeout(resolve, delayMs));
                attempts++;
            }

            if (attempts === maxAttempts) {
                throw new Error(
                    `IOB GPR Rupay card still PENDING or missing last4 after ${maxAttempts} attempts. status=${cardDetailsBody?.status}`
                );
            }

            expect(lastPollResponse).toBeDefined();
            await attachJsonResponse(testInfo, {
                status: lastPollResponse!.status(),
                headers: lastPollResponse!.headers(),
                body: cardDetailsBody,
                name: 'iob-gpr-rupay-card-details-pre-kyc',
            });

            const browser = await chromium.launch({ headless: false });
            const context = await browser.newContext();
            const page = await context.newPage();

            try {
                console.log(`[IOB Min KYC] Navigating to KYC portal: ${iobKycPortalUrl}`);
                await page.goto(iobKycPortalUrl, { waitUntil: 'networkidle', timeout: 30000 });

                const phoneInput = page.getByRole('textbox', { name: 'Phone number' });
                await phoneInput.waitFor({ state: 'visible', timeout: 10000 });
                await phoneInput.click();
                await phoneInput.fill(mobile);
                console.log(`[IOB Min KYC] Entered phone: ${mobile}`);

                await page.waitForTimeout(1000);
                await page.getByRole('button', { name: 'Send OTP' }).click();
                console.log('[IOB Min KYC] Send OTP clicked');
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
                console.log('[IOB Min KYC] OTP verified');
                await page.waitForTimeout(2000);

                const docValue = `V${Date.now().toString().slice(-8)}`;
                await page.getByRole('combobox', { name: 'Voter Id' }).click();
                await page.getByRole('option', { name: 'Voter Id' }).click();
                await page.getByRole('textbox', { name: 'Document Value' }).click();
                await page.getByRole('textbox', { name: 'Document Value' }).fill(docValue);
                console.log(`[IOB Min KYC] Voter Id document value: ${docValue}`);

                await page.getByRole('button', { name: 'Submit' }).click();

                await expect(page.locator('[id="__next"]')).toContainText('KYC Process Completed', { timeout: 30000 });
                await expect(page.locator('[id="__next"]')).toContainText('successfully activated', {
                    timeout: 10000,
                });
                console.log('[IOB Min KYC] Completed successfully');
            } finally {
                await browser.close();
                console.log('[IOB Min KYC] Browser closed');
            }

            console.log('[IOB Min KYC] Waiting for ACTIVE before load via account...');
            let activeBody: Record<string, unknown> | undefined;
            let activeAttempts = 0;
            const maxActiveAttempts = 60;
            while (activeAttempts < maxActiveAttempts) {
                const activeRes = await cdApi.fetchCardDetails(cardId!, issuerToken);
                activeBody = (await safeParseBody(activeRes)) as Record<string, unknown>;
                if (activeBody.status === 'ACTIVE') {
                    await attachJsonResponse(testInfo, {
                        status: activeRes.status(),
                        headers: activeRes.headers(),
                        body: activeBody,
                        name: 'iob-gpr-rupay-card-details-active-before-load',
                    });
                    break;
                }
                await new Promise((r) => setTimeout(r, 2000));
                activeAttempts++;
            }
            if (activeBody?.status !== 'ACTIVE') {
                throw new Error(
                    `IOB GPR Rupay card not ACTIVE after KYC (status=${String(activeBody?.status)})`
                );
            }

            const loadAmount = '5000';
            const cardLoadApi = new CardLoadApi(client);
            let loadPayload = buildGprRupayLoadPayload(cardId!, walletId!, loadAmount);
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'iob-gpr-rupay-load-via-account-request',
            });

            let loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            let loadBody = await safeParseBody(loadResponse);
            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'iob-gpr-rupay-load-via-account-response',
            });

            let loadRetries = 0;
            while (loadResponse.status() === 500 && loadRetries < 2) {
                console.log(`[IOB Min KYC] Load returned 500, retrying... (${loadRetries + 1})`);
                await new Promise((r) => setTimeout(r, 3000));
                loadPayload = buildGprRupayLoadPayload(cardId!, walletId!, loadAmount);
                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/card/load/via-account',
                    token: issuerToken,
                    payload: loadPayload,
                    name: `iob-gpr-rupay-load-via-account-retry-${loadRetries + 1}-request`,
                });
                loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                loadBody = await safeParseBody(loadResponse);
                loadRetries++;
                await attachJsonResponse(testInfo, {
                    status: loadResponse.status(),
                    headers: loadResponse.headers(),
                    body: loadBody,
                    name: `iob-gpr-rupay-load-via-account-retry-${loadRetries}-response`,
                });
            }

            expect([200, 201, 202]).toContain(loadResponse.status());

            await new Promise((r) => setTimeout(r, 2000));

            const normalLoadAmount = '1000';
            const normalLoadPayload = buildGprRupayNormalLoadPayload(cardId!, walletId!, normalLoadAmount);
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: issuerToken,
                payload: normalLoadPayload,
                name: 'iob-gpr-rupay-normal-load-request',
            });
            const normalLoadResponse = await client.post('/issuance/v1/card/load', normalLoadPayload, {
                timeout: 120000,
                headers: { Authorization: `Bearer ${issuerToken}` },
            });
            const normalLoadBody = await safeParseBody(normalLoadResponse);
            await attachJsonResponse(testInfo, {
                status: normalLoadResponse.status(),
                headers: normalLoadResponse.headers(),
                body: normalLoadBody,
                name: 'iob-gpr-rupay-normal-load-response',
            });
            expect([200, 201, 202]).toContain(normalLoadResponse.status());

            const finalResponse = await cdApi.fetchCardDetails(cardId!, issuerToken);
            const finalBody = await safeParseBody(finalResponse);

            await attachJsonResponse(testInfo, {
                status: finalResponse.status(),
                headers: finalResponse.headers(),
                body: finalBody,
                name: 'iob-gpr-rupay-minkyc-card-details-after-load',
            });
        });
    });
});
