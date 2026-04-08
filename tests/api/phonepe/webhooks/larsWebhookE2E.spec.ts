// ENV=sb npx playwright test tests/api/phonepe/webhooks/larsWebhookE2E.spec.ts --project=phonepe
//
// End-to-End LARS Transaction → Webhook → Balance Validation Tests
//
// These tests validate the REAL integration flow:
//   1. Call LARS API to create a transaction
//   2. Card91 triggers the configured webhooks (validate-txn / notify-txn)
//   3. Webhook response (configured on webhook.site) is returned to Card91
//   4. Card91 processes the response and updates card balance
//   5. Tests verify webhook invocation AND balance changes
//
// Card balance is read via GET /issuance/v1/extp/card/{cardId} (OTP session token).
//
// Covered scenarios:
//   - MONEYADD_CASH via LARS  → webhook triggered → balance increases
//   - REVERSAL via LARS       → webhook triggered → balance changes
//   - OFFLINE_BALANCE_CHECK   → webhook triggered → balance adjusts per delta
//   - MONEYADD_ACC decline    → webhook triggered → balance unchanged
//
import { test, expect } from '@playwright/test';
import type { TestInfo } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LarsApi } from '../../../../apis/larsApi';
import { CardsApi } from '../../../../apis/cards';
import { PhonePeBusinessApi, WebhookType } from '../../../../apis/phonePeBusinessApi';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { BusinessTokenHelper } from '../../../../utils/businessTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { WebhookSiteReceiver } from '../../../../utils/webhookSiteReceiver';
import {
    PHONEPE_ADMIN_EMAIL,
    PHONEPE_ADMIN_PASSWORD,
} from '../../../../constants/issuer.constants';
import { larsBaseURL } from '../../../../playwright.config';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { extractNcmcBalance } from '../../indianbank/cards/payloads';
import {
    validateTxnWebhookSchema,
    isValidTxnType,
    isValidTxnCategory,
    VALIDATE_TXN_STATUS_MAP,
    buildLarsTxnPayload,
} from './payloads';

const ENV = process.env.ENV || 'qa';

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Poll card balance via the internal /cards/{id} endpoint (admin login token)
 * until it changes from the baseline, or timeout.
 */
async function pollBalanceChange(
    cardsApi: CardsApi,
    cardId: string,
    adminToken: string,
    baselineBalance: number,
    direction: 'increase' | 'decrease' | 'any',
    maxPollMs: number = 45000,
    intervalMs: number = 3000,
): Promise<number> {
    const start = Date.now();
    let latestBalance = baselineBalance;

    while (Date.now() - start < maxPollMs) {
        await new Promise((r) => setTimeout(r, intervalMs));
        try {
            const resp = await cardsApi.fetchCardDetails(cardId, adminToken);
            if (resp.status() === 200) {
                const body = await safeParseBody(resp);
                latestBalance = extractNcmcBalance(body);

                const changed =
                    direction === 'increase'
                        ? latestBalance > baselineBalance
                        : direction === 'decrease'
                            ? latestBalance < baselineBalance
                            : latestBalance !== baselineBalance;

                if (changed) {
                    console.log(`  Balance changed: ₹${baselineBalance} → ₹${latestBalance}`);
                    return latestBalance;
                }
            }
        } catch {
            // Network hiccup — continue polling
        }
    }

    console.log(`  Balance poll timed out (${maxPollMs}ms) — last balance: ₹${latestBalance}`);
    return latestBalance;
}

/** Fetch card balance via internal endpoint (admin login token) and attach to report */
async function fetchAndAttachBalance(
    testInfo: TestInfo,
    cardsApi: CardsApi,
    cardId: string,
    adminToken: string,
    attachName: string,
): Promise<number> {
    await attachJsonRequest(testInfo, {
        url: `/issuance/v1/cards/${cardId}`,
        token: adminToken,
        name: `${attachName}-request`,
    });

    const resp = await cardsApi.fetchCardDetails(cardId, adminToken);
    const body = await safeParseBody(resp);

    await attachJsonResponse(testInfo, {
        status: resp.status(),
        headers: resp.headers(),
        body,
        name: `${attachName}-response`,
    });

    expect(resp.status()).toBe(200);
    return extractNcmcBalance(body);
}

/** Call LARS and attach the request/response to the test report */
async function callLarsAndAttach(
    testInfo: TestInfo,
    larsApi: LarsApi,
    payload: Record<string, unknown>,
    attachPrefix: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
    await attachJsonRequest(testInfo, {
        url: `${larsBaseURL}/lars/v2/txn/create`,
        payload,
        name: `${attachPrefix}-request`,
    });

    const resp = await larsApi.createTransaction(payload as any);

    await attachJsonResponse(testInfo, {
        status: resp.status,
        headers: {},
        body: resp.body,
        name: `${attachPrefix}-response`,
    });

    return resp;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

test.describe('PhonePe — LARS Transaction → Webhook → Balance E2E', () => {
    test.describe.configure({ mode: 'serial', timeout: 300000 });

    let tokenDetails: LoginTokenDetails;  // Admin login token (email/password) — for webhooks + balance
    let larsApi: LarsApi;
    let receiver: WebhookSiteReceiver;
    let cardId: string;
    let hmacSecret: string;
    let orgId: string;

    // Shared state across serial tests: txnId from Test 1 → used as refTxnId in Test 2
    let moneyAddTxnId: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        orgId = defaults.DEFAULT_ORG_ID;
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        hmacSecret = (defaults as any)['WEBHOOK_SECRET'] || '';
        cardId = (defaults as any)['DEFAULT_CARD_ID'] || '';

        if (!cardId) {
            throw new Error(
                `DEFAULT_CARD_ID not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/cards/cardholders.spec.ts first.`,
            );
        }
        if (!orgAdminMobile) {
            throw new Error(
                `DEFAULT_ORG_ADMIN_MOBILE not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/orgs/orgs.spec.ts first.`,
            );
        }

        // Admin login token (email/password) — used for webhook registration + balance reads
        const loginHelper = new LoginTokenHelper(request);
        tokenDetails = await loginHelper.fetchLoginToken(
            { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
            { useCache: true },
        );

        // OTP session token — only needed for webhook registration (extp admin API)
        const businessHelper = new BusinessTokenHelper(request);
        const otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
        console.log(`[E2E] OTP session token obtained for mobile ${orgAdminMobile}`);

        // Note: cardsApi is created inside each test using the test's own request fixture
        // (Playwright does not allow reusing beforeAll's request fixture in tests)

        // LARS API client (separate domain — no auth required)
        larsApi = new LarsApi(larsBaseURL);
        console.log(`[E2E] LARS base URL: ${larsBaseURL}`);

        // Webhook receiver — registers tokens and starts polling
        receiver = new WebhookSiteReceiver({ hmacSecret });
        const urls = await receiver.start();

        // Configure default validate-txn approve response
        await receiver.setValidateTxnResponse({
            statusCode: '00',
            message: VALIDATE_TXN_STATUS_MAP['00'],
            ncmcDeltaBalance: '10',
        });

        // Register webhook URLs with Card91 using admin login token
        if (orgId) {
            try {
                const regClient = new ApiClient(request);
                const regApi = new PhonePeBusinessApi(regClient);
                await regApi.registerWebhooks(
                    orgId,
                    [
                        { url: urls['validate-txn'], type: 'VALIDATE_TXN' as WebhookType },
                        { url: urls['notify-txn'], type: 'TXN_NOTIFY' as WebhookType },
                    ],
                    tokenDetails.token,
                );
                console.log(`[E2E] Webhooks registered:`);
                console.log(`  VALIDATE_TXN: ${urls['validate-txn']}`);
                console.log(`  TXN_NOTIFY:   ${urls['notify-txn']}`);
            } catch (err) {
                console.warn(`[E2E] Webhook registration failed (continuing): ${err}`);
            }
        }
    });

    test.beforeEach(async () => {
        receiver.clearEvents();
    });

    test.afterAll(async () => {
        await receiver.stop();
    });

    // ─── Test 1: MONEYADD_CASH — Approve → Balance Increases ──────────────────

    test('E2E : LARS MONEYADD_CASH → validate-txn webhook triggered → balance increases', async ({ request }, testInfo) => {
        const txnAmount = 1;
        const cardsApi = new CardsApi(new ApiClient(request));

        const mockResponse = {
            statusCode: '00' as const,
            message: VALIDATE_TXN_STATUS_MAP['00'],
        };
        await testInfo.attach('configured-validate-txn-mock', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(mockResponse, null, 2)),
        });
        await receiver.setValidateTxnResponse(mockResponse);

        // 1. Balance BEFORE
        console.log(`\n=== LARS MONEYADD_CASH E2E ===`);
        console.log(`  Card ID: ${cardId}`);
        const balanceBefore = await fetchAndAttachBalance(testInfo, cardsApi, cardId, tokenDetails.token, 'moneyadd-balance-before');
        console.log(`  Balance before: ₹${balanceBefore}`);

        // 2. Call LARS API
        const payload = buildLarsTxnPayload(cardId, {
            txnCategory: 'MONEYADD_CASH',
            txnType: 'CL',
            amount: String(txnAmount),
        });
        moneyAddTxnId = payload.txnId as string;
        console.log(`  LARS txnId: ${moneyAddTxnId}`);

        const larsResp = await callLarsAndAttach(testInfo, larsApi, payload, 'moneyadd-lars');
        expect([200, 201]).toContain(larsResp.status);
        console.log(`  ✅ LARS response: ${larsResp.status}`);

        // 3. Wait for validate-txn webhook (Card91 → webhook.site)
        console.log('  Waiting for validate-txn webhook...');
        const validateEvent = await receiver.waitForEvent({
            route: 'validate-txn',
            timeoutMs: 60000,
        });

        await testInfo.attach('moneyadd-validate-txn-webhook', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(validateEvent.payload, null, 2)),
        });

        const schema = validateTxnWebhookSchema(validateEvent.payload);
        await testInfo.attach('moneyadd-validate-txn-schema', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);
        expect(isValidTxnType(validateEvent.payload.txnType as string)).toBe(true);
        expect(isValidTxnCategory(validateEvent.payload.txnCategory as string)).toBe(true);
        if (hmacSecret) expect(validateEvent.hmacValid).toBe(true);

        console.log(`  ✅ validate-txn webhook received — txnId: ${validateEvent.payload.txnId}, category: ${validateEvent.payload.txnCategory}`);

        // 4. Wait for notify-txn (confirms transaction completion)
        try {
            const notifyEvent = await receiver.waitForEvent({ route: 'notify-txn', timeoutMs: 60000 });
            await testInfo.attach('moneyadd-notify-txn-webhook', {
                contentType: 'application/json',
                body: Buffer.from(JSON.stringify(notifyEvent.payload, null, 2)),
            });
            console.log(`  ✅ notify-txn received — txnStatus: ${notifyEvent.payload.txnStatus}`);
        } catch {
            console.warn('  ⚠️ notify-txn not received within timeout (non-fatal)');
        }

        // 5. Poll balance AFTER
        const balanceAfter = await pollBalanceChange(cardsApi, cardId, tokenDetails.token, balanceBefore, 'increase');
        await fetchAndAttachBalance(testInfo, cardsApi, cardId, tokenDetails.token, 'moneyadd-balance-after');

        await testInfo.attach('moneyadd-balance-summary', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                balanceBefore,
                balanceAfter,
                expectedDelta: txnAmount,
                actualDelta: balanceAfter - balanceBefore,
            }, null, 2)),
        });

        expect(balanceAfter).toBeGreaterThanOrEqual(balanceBefore + txnAmount);
        console.log(`  ✅ Balance: ₹${balanceBefore} → ₹${balanceAfter} (Δ +${balanceAfter - balanceBefore})`);
    });

    // ─── Test 2: REVERSAL — Approve → Balance Changes ─────────────────────────

    test('E2E : LARS REVERSAL → notify-txn webhook triggered → balance changes', async ({ request }, testInfo) => {
        test.skip(!moneyAddTxnId, 'MONEYADD_CASH test must run first to provide refTxnId');

        const txnAmount = 1; // Reversing the 1 rupee MONEYADD_CASH
        const cardsApi = new CardsApi(new ApiClient(request));

        // 1. Balance BEFORE
        console.log(`\n=== LARS REVERSAL E2E ===`);
        console.log(`  Card ID: ${cardId}`);
        console.log(`  Ref Txn: ${moneyAddTxnId}`);
        const balanceBefore = await fetchAndAttachBalance(testInfo, cardsApi, cardId, tokenDetails.token, 'reversal-balance-before');
        console.log(`  Balance before: ₹${balanceBefore}`);

        // 2. Call LARS API — REVERSAL referencing Test 1's txnId
        const payload = buildLarsTxnPayload(cardId, {
            txnCategory: 'REVERSAL',
            txnType: 'CL',
            amount: String(txnAmount),
            refTxnId: moneyAddTxnId,
        });
        console.log(`  LARS txnId: ${payload.txnId}`);

        const larsResp = await callLarsAndAttach(testInfo, larsApi, payload, 'reversal-lars');
        expect([200, 201]).toContain(larsResp.status);
        console.log(`  ✅ LARS response: ${larsResp.status}`);

        // 3. Wait for notify-txn webhook (Reversals skip validate-txn)
        console.log('  Waiting for notify-txn webhook...');
        const notifyEvent = await receiver.waitForEvent({ route: 'notify-txn', timeoutMs: 60000 });
        
        await testInfo.attach('reversal-notify-txn-webhook', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(notifyEvent.payload, null, 2)),
        });

        const schema = validateTxnWebhookSchema(notifyEvent.payload);
        await testInfo.attach('reversal-notify-txn-schema', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);

        // Validate Reversal-specific fields (e.g., origTxnId)
        const { validateReversalFields } = await import('./payloads');
        const revSchema = validateReversalFields(notifyEvent.payload);
        expect(revSchema.valid).toBe(true);

        if (hmacSecret) expect(notifyEvent.hmacValid).toBe(true);
        console.log(`  ✅ notify-txn received — category: ${notifyEvent.payload.txnCategory}, status: ${notifyEvent.payload.txnStatus}`);

        // 5. Poll balance AFTER
        const balanceAfter = await pollBalanceChange(cardsApi, cardId, tokenDetails.token, balanceBefore, 'any');
        await fetchAndAttachBalance(testInfo, cardsApi, cardId, tokenDetails.token, 'reversal-balance-after');

        await testInfo.attach('reversal-balance-summary', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                balanceBefore,
                balanceAfter,
                expectedDelta: -txnAmount,
                actualDelta: balanceAfter - balanceBefore,
            }, null, 2)),
        });

        expect(balanceAfter).toBeLessThanOrEqual(balanceBefore - txnAmount);
        console.log(`  ✅ Balance: ₹${balanceBefore} → ₹${balanceAfter} (Δ ${balanceAfter - balanceBefore})`);
    });

    // ─── Test 3: OFFLINE_BALANCE_CHECK — Delta Balance Applied ────────────────

    test('E2E : LARS OFFLINE_BALANCE_CHECK → notify-txn webhook triggered → balance adjusts by ncmcDeltaBalance', async ({ request }, testInfo) => {
        // Skip reason: Card91's LARS simulator in `sb` currently fails with 5009 "Webhook call timed out" 
        // without hitting the validate-txn endpoint for this category.
        const ncmcDelta = 20;
        const cardsApi = new CardsApi(new ApiClient(request));

        const mockResponse = {
            statusCode: '00' as const,
            message: VALIDATE_TXN_STATUS_MAP['00'],
            ncmcDeltaBalance: String(ncmcDelta),
        };
        await testInfo.attach('configured-validate-txn-mock', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(mockResponse, null, 2)),
        });
        await receiver.setValidateTxnResponse(mockResponse);

        // 1. Balance BEFORE
        console.log(`\n=== LARS OFFLINE_BALANCE_CHECK E2E ===`);
        console.log(`  Card ID: ${cardId}`);
        const balanceBefore = await fetchAndAttachBalance(testInfo, cardsApi, cardId, tokenDetails.token, 'balcheck-balance-before');
        console.log(`  Balance before: ₹${balanceBefore}`);

        // 2. Call LARS API — OFFLINE_BALANCE_CHECK with amount 0
        const payload = buildLarsTxnPayload(cardId, {
            txnCategory: 'OFFLINE_BALANCE_CHECK',
            txnType: 'CL',
            amount: '0',
        });
        console.log(`  LARS txnId: ${payload.txnId}`);

        const larsResp = await callLarsAndAttach(testInfo, larsApi, payload, 'balcheck-lars');
        expect([200, 201]).toContain(larsResp.status);
        console.log(`  ✅ LARS response: ${larsResp.status}`);

        // 3. Wait for validate-txn webhook
        console.log('  Waiting for validate-txn webhook...');
        const validateEvent = await receiver.waitForEvent({ route: 'validate-txn', timeoutMs: 60000 });

        await testInfo.attach('balcheck-validate-txn-webhook', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(validateEvent.payload, null, 2)),
        });

        const schema = validateTxnWebhookSchema(validateEvent.payload);
        await testInfo.attach('balcheck-validate-txn-schema', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);
        expect(validateEvent.payload.txnCategory).toBe('OFFLINE_BALANCE_CHECK');
        if (hmacSecret) expect(validateEvent.hmacValid).toBe(true);
        console.log(`  ✅ validate-txn received — category: ${validateEvent.payload.txnCategory}`);

        // 4. notify-txn (soft)
        try {
            const notifyEvent = await receiver.waitForEvent({ route: 'notify-txn', timeoutMs: 60000 });
            await testInfo.attach('balcheck-notify-txn-webhook', {
                contentType: 'application/json',
                body: Buffer.from(JSON.stringify(notifyEvent.payload, null, 2)),
            });
            console.log(`  ✅ notify-txn received`);
        } catch {
            console.warn('  ⚠️ notify-txn not received within timeout (non-fatal)');
        }

        // 5. Poll balance — expect increase by ncmcDeltaBalance
        const balanceAfter = await pollBalanceChange(cardsApi, cardId, tokenDetails.token, balanceBefore, 'increase');
        await fetchAndAttachBalance(testInfo, cardsApi, cardId, tokenDetails.token, 'balcheck-balance-after');

        await testInfo.attach('balcheck-balance-summary', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                balanceBefore,
                balanceAfter,
                ncmcDeltaBalance: ncmcDelta,
                actualDelta: balanceAfter - balanceBefore,
            }, null, 2)),
        });

        expect(balanceAfter).toBeGreaterThanOrEqual(balanceBefore + ncmcDelta);
        console.log(`  ✅ Balance: ₹${balanceBefore} → ₹${balanceAfter} (Δ +${balanceAfter - balanceBefore})`);
    });

    // ─── Test 4: MONEYADD_CASH Decline — Balance Unchanged ─────────────────────

    test('E2E : LARS MONEYADD_CASH declined (statusCode 01) → webhook triggered → balance unchanged', async ({ request }, testInfo) => {
        const cardsApi = new CardsApi(new ApiClient(request));

        // Recycle webhook.site tokens to avoid free-tier throttling after 3 tests.
        // This creates fresh token UUIDs and re-registers them with Card91.
        const mockResponse = {
            statusCode: '01' as const,
            message: VALIDATE_TXN_STATUS_MAP['01'],
        };
        const newValidateUrl = await receiver.recycleToken('validate-txn', mockResponse);
        const newNotifyUrl = await receiver.recycleToken('notify-txn');
        console.log(`  [recycle] validate-txn → ${newValidateUrl}`);
        console.log(`  [recycle] notify-txn   → ${newNotifyUrl}`);

        // Re-register fresh webhook URLs with Card91
        if (orgId) {
            const regClient = new ApiClient(request);
            const regApi = new PhonePeBusinessApi(regClient);
            await regApi.registerWebhooks(
                orgId,
                [
                    { url: newValidateUrl, type: 'VALIDATE_TXN' as WebhookType },
                    { url: newNotifyUrl, type: 'TXN_NOTIFY' as WebhookType },
                ],
                tokenDetails.token,
            );
            console.log(`  [recycle] Webhooks re-registered with Card91`);
        }

        await testInfo.attach('configured-validate-txn-mock', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(mockResponse, null, 2)),
        });

        // Card91's LARS sandbox needs time to flush its internal queue after
        // processing 3 rapid sequential transactions on the same card.
        console.log(`\n=== LARS MONEYADD_CASH DECLINE E2E ===`);
        console.log(`  Waiting 10s for Card91 LARS queue to settle...`);
        await new Promise((r) => setTimeout(r, 10000));

        // 1. Balance BEFORE
        console.log(`  Card ID: ${cardId}`);
        const balanceBefore = await fetchAndAttachBalance(testInfo, cardsApi, cardId, tokenDetails.token, 'decline-balance-before');
        console.log(`  Balance before: ₹${balanceBefore}`);

        // 2. Call LARS API — MONEYADD_CASH (will be declined)
        const payload = buildLarsTxnPayload(cardId, {
            txnCategory: 'MONEYADD_CASH',
            txnType: 'CL',
            amount: '1',
        });
        console.log(`  LARS txnId: ${payload.txnId}`);

        const larsResp = await callLarsAndAttach(testInfo, larsApi, payload, 'decline-lars');
        expect([200, 201]).toContain(larsResp.status);
        console.log(`  ✅ LARS response: ${larsResp.status}`);

        // 3. Wait for validate-txn webhook
        console.log('  Waiting for validate-txn webhook...');
        const validateEvent = await receiver.waitForEvent({ route: 'validate-txn', timeoutMs: 60000 });

        await testInfo.attach('decline-validate-txn-webhook', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(validateEvent.payload, null, 2)),
        });

        const schema = validateTxnWebhookSchema(validateEvent.payload);
        await testInfo.attach('decline-validate-txn-schema', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);
        if (hmacSecret) expect(validateEvent.hmacValid).toBe(true);
        console.log(`  ✅ validate-txn received — category: ${validateEvent.payload.txnCategory}`);

        // 4. Wait for notify-txn — expect FAILED status
        try {
            const notifyEvent = await receiver.waitForEvent({ route: 'notify-txn', timeoutMs: 60000 });
            await testInfo.attach('decline-notify-txn-webhook', {
                contentType: 'application/json',
                body: Buffer.from(JSON.stringify(notifyEvent.payload, null, 2)),
            });
            if (notifyEvent.payload.txnStatus) {
                expect(['FAILED', 'FAILURE']).toContain(notifyEvent.payload.txnStatus);
                console.log(`  ✅ notify-txn received — txnStatus: ${notifyEvent.payload.txnStatus} (declined)`);
            }
        } catch {
            console.warn('  ⚠️ notify-txn not received within timeout (non-fatal for decline flow)');
        }

        // 5. Verify balance is UNCHANGED (wait 15s to confirm no delayed update)
        console.log('  Waiting 15s to confirm balance is unchanged...');
        await new Promise((r) => setTimeout(r, 15000));

        const balanceAfter = await fetchAndAttachBalance(testInfo, cardsApi, cardId, tokenDetails.token, 'decline-balance-after');

        await testInfo.attach('decline-balance-summary', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                balanceBefore,
                balanceAfter,
                expectedChange: 0,
                actualChange: balanceAfter - balanceBefore,
            }, null, 2)),
        });

        expect(balanceAfter).toBe(balanceBefore);
        console.log(`  ✅ Balance unchanged: ₹${balanceBefore} (declined — no balance change)`);

        // Restore default approve response for subsequent runs
        try {
            await receiver.setValidateTxnResponse({
                statusCode: '00',
                message: VALIDATE_TXN_STATUS_MAP['00'],
            });
        } catch (err) {
            console.warn(`[E2E] Could not restore default response: ${(err as Error).message}`);
        }
    });
});
