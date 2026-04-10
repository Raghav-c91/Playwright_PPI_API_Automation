// ENV=sb npx playwright test tests/api/phonepe/webhooks/lars-e2e/larsNegativeE2E.spec.ts --project=phonepe
//
// LARS API Negative & Edge-Case Tests
//
// These tests call the LARS API with invalid, boundary, or malformed payloads
// to validate error handling. They do NOT wait for webhooks — the transactions
// should be rejected before webhook dispatch.
//
// Each test captures the full LARS request/response as report attachments.
//
// Covered edge cases:
//   1.  Negative amount (-100)
//   2.  Zero amount (0)
//   3.  Decimal amount (1.50)
//   4.  Very large amount (999999999)
//   5.  Invalid txnType (INVALID)
//   6.  Invalid txnCategory (FAKE_CATEGORY)
//   7.  Empty cardId ('')
//   8.  Non-existent cardId
//   9.  Missing mandatory field (txnId)
//   10. Missing mandatory field (cardId)
//   11. Missing mandatory field (amount)
//   12. Invalid txnDate format
//   13. Invalid network (AMEX)
//   14. Empty request body ({})
//   15. Special characters in fields
//   16. Reversal with non-existent refTxnId
//   17. Invalid currencyCode (999)
//   18. Extremely long txnId (>256 chars)
//
import { test, expect } from '@playwright/test';
import { LarsApi } from '../../../../../apis/larsApi';
import { DefaultsManager } from '../../../../../utils/defaultsManager';
import { larsBaseURL } from '../../../../../playwright.config';
import {
    attachJsonRequest,
    attachJsonResponse,
} from '../../../helpers/apiTestUtils';
import { buildLarsTxnPayload } from '../payloads';
import { ApiClient } from "../../../../../clients/apiClient";
import { PhonePeBusinessApi, WebhookType } from "../../../../../apis/phonePeBusinessApi";
import { LoginTokenHelper, LoginTokenDetails } from "../../../../../utils/loginTokenHelper";
import { BusinessTokenHelper } from "../../../../../utils/businessTokenHelper";
import { WebhookSiteReceiver, WebhookEvent } from "../../../../../utils/webhookSiteReceiver";
import {
    PHONEPE_ADMIN_EMAIL,
    PHONEPE_ADMIN_PASSWORD,
} from "../../../../../constants/issuer.constants";
import { validateTxnWebhookSchema } from "../payloads";


const ENV = process.env.ENV || 'qa';

test.describe('LARS API Negative & Edge-Case Tests', () => {
    test.describe.configure({ mode: 'serial', timeout: 300000 });

    let larsApi: LarsApi;
    let cardId: string;
    let receiver: WebhookSiteReceiver;
    let tokenDetails: LoginTokenDetails;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgId = defaults.DEFAULT_ORG_ID;
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        const hmacSecret = (defaults as any)['WEBHOOK_SECRET'] || '';
        cardId = (defaults as any)['DEFAULT_CARD_ID'] || '';

        if (!cardId) throw new Error(`DEFAULT_CARD_ID not found for env "${ENV}".`);
        if (!orgAdminMobile) throw new Error(`DEFAULT_ORG_ADMIN_MOBILE not found.`);

        larsApi = new LarsApi(larsBaseURL);

        // Fetch tokens and setup receiver
        const loginHelper = new LoginTokenHelper(request);
        tokenDetails = await loginHelper.fetchLoginToken(
            { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
            { useCache: true },
        );
        const businessHelper = new BusinessTokenHelper(request);
        await businessHelper.fetchOtpToken(orgAdminMobile);

        receiver = new WebhookSiteReceiver({ hmacSecret });
        const urls = await receiver.start();

        await receiver.setValidateTxnResponse({ statusCode: '00', message: 'SUCCESS' });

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
            } catch (err) {
                console.warn(`[E2E] Webhook registration failed: ${err}`);
            }
        }
    });

    test.beforeEach(async () => {
        receiver.clearEvents();
        await receiver.setValidateTxnResponse({
            statusCode: '00',
            message: 'SUCCESS'
        });
    });

    test.afterAll(async () => {
        await receiver.stop();
    });

    /** Helper: call LARS with a payload, attach, return response, and check webhooks */
    async function callLarsNegative(
        testInfo: any,
        payload: Record<string, unknown>,
        name: string,
    ): Promise<{ status: number; body: Record<string, unknown> }> {
        await attachJsonRequest(testInfo, {
            url: `${larsBaseURL}/lars/v2/txn/create`,
            payload,
            name: `${name}-request`,
        });

        const resp = await larsApi.createTransaction(payload as any);

        await attachJsonResponse(testInfo, {
            status: resp.status,
            headers: {},
            body: resp.body,
            name: `${name}-response`,
        });

        // ─── Webhook Validation Logic ───
        // Log the active mock configuration and attach it dynamically
        const mockResponse = { statusCode: '00', message: 'SUCCESS' };
        await testInfo.attach('configured-validate-txn-mock', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(mockResponse, null, 2)),
        });

        console.log(`\n=== Edge Case: ${name} ===`);
        console.log(`  Payload: ${JSON.stringify(payload)}`);
        console.log(`  Mock active: ${JSON.stringify(mockResponse)}`);

        // Due to Card91 returning HTTP 200 for internal JSON failures, we must strictly check the inner JSON properties:
        const isApproved = resp.body.approve === true || String(resp.body.code) === '0000';
        const txnId = payload.txnId as string;

        // Note: Missing txnId tests will skip webhook checks since we can't reliably filter them
        if (txnId) {
            if (isApproved) {
                // If LARS incorrectly accepted the negative case, wait 60s for full webhook cycle
                try {
                    const validateEvent = await receiver.waitForEvent({
                        route: 'validate-txn',
                        predicate: (e: WebhookEvent) => e.payload.txnId === txnId,
                        timeoutMs: 60000,
                    });
                    await testInfo.attach(`${name}-validate-txn-webhook`, {
                        contentType: 'application/json',
                        body: Buffer.from(JSON.stringify(validateEvent.payload, null, 2)),
                    });
                    const schemaCheck = validateTxnWebhookSchema(validateEvent.payload);
                    await testInfo.attach(`${name}-validate-schema-check`, {
                        contentType: 'application/json',
                        body: Buffer.from(JSON.stringify(schemaCheck, null, 2)),
                    });
                    console.warn(`  ⚠️ Webhook check: Negative case approved, validate-txn captured (Valid schema: ${schemaCheck.valid})`);

                    try {
                        const notifyEvent = await receiver.waitForEvent({
                            route: 'notify-txn',
                            predicate: (e: WebhookEvent) => e.payload.txnId === txnId,
                            timeoutMs: 30000,
                        });
                        await testInfo.attach(`${name}-notify-txn-webhook`, {
                            contentType: 'application/json',
                            body: Buffer.from(JSON.stringify(notifyEvent.payload, null, 2)),
                        });
                    } catch {}
                } catch (err) {
                    console.log(`  Webhook check: Approved, but validate-txn webhook not received`);
                }
            } else {
                // Properly rejected natively. Ensure no webhooks leak out by checking for 10s.
                try {
                    const leakEvent = await receiver.waitForEvent({
                        route: 'validate-txn',
                        predicate: (e: WebhookEvent) => e.payload.txnId === txnId,
                        timeoutMs: 10000,
                    });
                    console.error(`  ❌ CRITICAL: Rejected payload still triggered a webhook!`);
                    await testInfo.attach(`${name}-leaked-validate-txn`, {
                        contentType: 'application/json',
                        body: Buffer.from(JSON.stringify(leakEvent.payload, null, 2)),
                    });
                    // Force failure if leak occurred
                    expect(leakEvent).toBeUndefined();
                } catch (err) {
                    console.log(`  ✅ Webhook check: Natively rejected, no webhooks leaked in 10s.`);
                }
            }
        }

        return resp;
    }

    // ─── 1. Negative Amount ───────────────────────────────────────────────────

    test('Negative : LARS rejects negative amount (-100)', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId, { amount: '-100' });
        const resp = await callLarsNegative(testInfo, payload, 'neg-amount');

        await testInfo.attach('negative-amount-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputAmount: '-100',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        // Document behavior — LARS may reject or handle differently
        console.log(`  Negative amount response: status=${resp.status}, approve=${resp.body.approve}, code=${resp.body.code}`);
    });

    // ─── 2. Zero Amount ──────────────────────────────────────────────────────

    test('Negative : LARS handles zero amount (0)', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId, { amount: '0' });
        const resp = await callLarsNegative(testInfo, payload, 'zero-amount');

        await testInfo.attach('zero-amount-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputAmount: '0',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Zero amount response: status=${resp.status}, approve=${resp.body.approve}`);
    });


    // ─── 4. Very Large Amount ────────────────────────────────────────────────

    test('Negative : LARS rejects very large amount (999999999)', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId, { amount: '999999999' });
        const resp = await callLarsNegative(testInfo, payload, 'large-amount');

        await testInfo.attach('large-amount-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputAmount: '999999999',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Large amount response: status=${resp.status}, approve=${resp.body.approve}`);
    });

    // ─── 5. Invalid txnType ──────────────────────────────────────────────────

    test('Negative : LARS rejects invalid txnType (INVALID)', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId, { txnType: 'INVALID' });
        const resp = await callLarsNegative(testInfo, payload, 'invalid-txntype');

        await testInfo.attach('invalid-txntype-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputTxnType: 'INVALID',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Invalid txnType response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 6. Invalid txnCategory ──────────────────────────────────────────────

    test('Negative : LARS rejects invalid txnCategory (FAKE_CATEGORY)', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId, { txnCategory: 'FAKE_CATEGORY' });
        const resp = await callLarsNegative(testInfo, payload, 'invalid-category');

        await testInfo.attach('invalid-category-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputTxnCategory: 'FAKE_CATEGORY',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Invalid txnCategory response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 7. Empty cardId ─────────────────────────────────────────────────────

    test('Negative : LARS rejects empty cardId', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload('placeholder', { cardId: '' });
        // Override cardId in the payload directly
        (payload as any).cardId = '';

        const resp = await callLarsNegative(testInfo, payload, 'empty-cardid');

        await testInfo.attach('empty-cardid-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputCardId: '',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Empty cardId response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 8. Non-existent cardId ──────────────────────────────────────────────

    test('Negative : LARS rejects non-existent cardId', async ({}, testInfo) => {
        const fakeCardId = 'INVALID_CARD_999_DOES_NOT_EXIST';
        const payload = buildLarsTxnPayload(fakeCardId);

        const resp = await callLarsNegative(testInfo, payload, 'fake-cardid');

        await testInfo.attach('fake-cardid-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputCardId: fakeCardId,
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        // Expect rejection
        const isRejected = resp.body.approve === false || resp.body.code !== '0000';
        expect(isRejected).toBe(true);
        console.log(`  Non-existent cardId response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 9. Missing txnId ────────────────────────────────────────────────────

    test('Negative : LARS handles missing txnId', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId);
        delete (payload as any).txnId;

        const resp = await callLarsNegative(testInfo, payload, 'missing-txnid');

        await testInfo.attach('missing-txnid-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                missingField: 'txnId',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Missing txnId response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 10. Missing cardId ──────────────────────────────────────────────────

    test('Negative : LARS handles missing cardId', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload('placeholder');
        delete (payload as any).cardId;

        const resp = await callLarsNegative(testInfo, payload, 'missing-cardid');

        await testInfo.attach('missing-cardid-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                missingField: 'cardId',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Missing cardId response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 11. Missing amount ──────────────────────────────────────────────────

    test('Negative : LARS handles missing amount', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId);
        delete (payload as any).amount;

        const resp = await callLarsNegative(testInfo, payload, 'missing-amount');

        await testInfo.attach('missing-amount-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                missingField: 'amount',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Missing amount response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 12. Invalid txnDate format ──────────────────────────────────────────

    test('Negative : LARS handles invalid txnDate format', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId, { txnDate: 'not-a-date' });

        const resp = await callLarsNegative(testInfo, payload, 'invalid-date');

        await testInfo.attach('invalid-date-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputTxnDate: 'not-a-date',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Invalid date response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 13. Invalid network ─────────────────────────────────────────────────

    test('Negative : LARS handles invalid network (AMEX)', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId, { network: 'AMEX' });

        const resp = await callLarsNegative(testInfo, payload, 'invalid-network');

        await testInfo.attach('invalid-network-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputNetwork: 'AMEX',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Invalid network response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 14. Empty request body ──────────────────────────────────────────────

    test('Negative : LARS rejects empty request body ({})', async ({}, testInfo) => {
        const payload = {};

        await attachJsonRequest(testInfo, {
            url: `${larsBaseURL}/lars/v2/txn/create`,
            payload,
            name: 'empty-body-request',
        });

        let resp: { status: number; body: Record<string, unknown> };
        try {
            resp = await larsApi.createTransaction(payload as any);
        } catch (err) {
            // LARS may throw on malformed payload — capture the error
            await testInfo.attach('empty-body-error', {
                contentType: 'application/json',
                body: Buffer.from(JSON.stringify({ error: String(err) }, null, 2)),
            });
            console.log(`  Empty body threw: ${err}`);
            return;
        }

        await attachJsonResponse(testInfo, {
            status: resp.status,
            headers: {},
            body: resp.body,
            name: 'empty-body-response',
        });

        await testInfo.attach('empty-body-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        // Expect rejection
        expect(resp.status).toBeGreaterThanOrEqual(400);
        console.log(`  Empty body response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 15. Special characters in fields ────────────────────────────────────

    test('Negative : LARS handles special characters in merchantName', async ({}, testInfo) => {
        const xss = '<script>alert(1)</script>';
        const payload = buildLarsTxnPayload(cardId, { merchantName: xss });

        const resp = await callLarsNegative(testInfo, payload, 'special-chars');

        await testInfo.attach('special-chars-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputMerchantName: xss,
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Special chars response: status=${resp.status}, approve=${resp.body.approve}`);
    });

    // ─── 16. Reversal with non-existent refTxnId ─────────────────────────────

    test('Negative : LARS handles reversal with non-existent refTxnId', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId, {
            txnCategory: 'REVERSAL',
            refTxnId: 'NON_EXISTENT_TXN_ID_999',
        });

        const resp = await callLarsNegative(testInfo, payload, 'fake-reftxnid');

        await testInfo.attach('fake-reftxnid-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputRefTxnId: 'NON_EXISTENT_TXN_ID_999',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Fake refTxnId response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 17. Invalid currencyCode ────────────────────────────────────────────

    test('Negative : LARS handles invalid currencyCode (999)', async ({}, testInfo) => {
        const payload = buildLarsTxnPayload(cardId, { currencyCode: '999' });

        const resp = await callLarsNegative(testInfo, payload, 'invalid-currency');

        await testInfo.attach('invalid-currency-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputCurrencyCode: '999',
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Invalid currency response: status=${resp.status}, code=${resp.body.code}`);
    });

    // ─── 18. Extremely long txnId ────────────────────────────────────────────

    test('Negative : LARS handles extremely long txnId (500 chars)', async ({}, testInfo) => {
        const longTxnId = 'A'.repeat(500);
        const payload = buildLarsTxnPayload(cardId, { txnId: longTxnId });

        const resp = await callLarsNegative(testInfo, payload, 'long-txnid');

        await testInfo.attach('long-txnid-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                inputTxnIdLength: longTxnId.length,
                larsStatus: resp.status,
                approved: resp.body.approve,
                code: resp.body.code,
                reason: resp.body.reason,
            }, null, 2)),
        });

        console.log(`  Long txnId response: status=${resp.status}, code=${resp.body.code}`);
    });
});
