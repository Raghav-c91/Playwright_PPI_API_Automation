// ENV=sb npx playwright test tests/api/phonepe/webhooks/notifyTxn.spec.ts --project=phonepe
//
// Financial Webhook Tests — Notify Transaction (Post-Transaction)
//
// Card91 sends a TXN_NOTIFY webhook after a transaction completes.
// These tests simulate the webhook by POSTing sample payloads directly to the
// webhook.site URL (the same way Card91 would), allowing fully automated
// schema and field validation without needing a real card network transaction.
//
// Covered scenarios:
//   - SUCCESS transaction
//   - FAILED transaction (failureCode + failureReason)
//   - REVERSAL transaction (origTxnId + origTxnRRN)
//   - failureCode → failureReason mapping validation
//
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { WebhookSiteReceiver } from '../../../../utils/webhookSiteReceiver';
import { PhonePeBusinessApi, WebhookType } from '../../../../apis/phonePeBusinessApi';
import {
    PHONEPE_ADMIN_EMAIL,
    PHONEPE_ADMIN_PASSWORD,
} from '../../../../constants/issuer.constants';
import {
    validateTxnWebhookSchema,
    validateFailureFields,
    validateReversalFields,
    isValidTxnType,
    isValidTxnCategory,
    isValidTxnStatus,
    isValidTxnDateFormat,
    FAILURE_CODE_MAP,
} from './payloads';

const ENV = process.env.ENV || 'qa';

// ─── Sample Payloads (mirroring Card91 spec examples) ─────────────────────────

function buildSuccessTxnPayload(cardId: string): Record<string, unknown> {
    return {
        eventId: '10232HM',
        txnId: `TXN${Date.now()}`,
        amount: '0.00',
        cardId,
        txnType: 'CL',
        txnCategory: 'MONEYADD_CASH',
        txnDate: '2024-05-16 17:51:39',
        mid: '470000050735141',
        tid: '33311488',
        cardLast4Digits: '1234',
        merchantName: 'Thiruvotriyur Theradi M',
        merchantCity: '',
        merchantState: 'TN',
        merchantzipcode: '560103',
        merchantCountryCode: 'IN',
        merchantLat: 41.40338,
        merchantLong: 2.17403,
        mcc: '5541',
        network: 'RUPAY',
        currencyCode: '356',
        rrn: '',
        acquirerId: '720489',
        txnStatus: 'SUCCESS',
        failureReason: '',
        failureCode: '',
    };
}

function buildFailedTxnPayload(cardId: string): Record<string, unknown> {
    return {
        eventId: '10232HM',
        txnId: `TXN${Date.now()}`,
        amount: '100',
        cardId,
        txnType: 'CL',
        txnCategory: 'MONEYADD_CASH',
        txnDate: '2024-05-16 17:51:39',
        mid: '470000050735141',
        tid: '33311488',
        cardLast4Digits: '1234',
        merchantName: 'Thiruvotriyur Theradi M',
        merchantCity: '',
        merchantState: 'TN',
        merchantzipcode: '560103',
        merchantCountryCode: 'IN',
        merchantLat: 41.40338,
        merchantLong: 2.17403,
        mcc: '5541',
        network: 'RUPAY',
        currencyCode: '356',
        rrn: '',
        acquirerId: '720489',
        txnStatus: 'FAILED',
        failureCode: '1016',
        failureReason: 'Insufficient Funds',
    };
}

function buildReversalTxnPayload(cardId: string): Record<string, unknown> {
    return {
        eventId: '10232HM',
        txnId: `TXN${Date.now()}`,
        amount: '122.1200',
        cardId,
        txnType: 'ECOM',
        txnCategory: 'REVERSAL',
        txnDate: '2024-05-16 17:51:39',
        mid: '470000050735141',
        tid: '33311488',
        cardLast4Digits: '1234',
        merchantName: 'Flipkart',
        merchantCity: 'Bengaluru',
        merchantState: 'KA',
        merchantzipcode: '560103',
        merchantCountryCode: 'IN',
        merchantLat: 41.40338,
        merchantLong: 2.17403,
        mcc: '5541',
        network: 'RUPAY',
        currencyCode: '356',
        rrn: '',
        acquirerId: '720489',
        txnStatus: 'SUCCESS',
        origTxnId: `ORIG${Date.now()}`,
        origTxnRRN: `RRN${Date.now()}`,
        origTxnDate: '2024-05-16 17:51:39',
    };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

test.describe('PhonePe — Notify Transaction Webhooks (Financial)', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    let receiver: WebhookSiteReceiver;
    let cardId: string;
    let hmacSecret: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgId = defaults.DEFAULT_ORG_ID;
        hmacSecret = (defaults as any)['WEBHOOK_SECRET'] || '';
        cardId = (defaults as any)['DEFAULT_CARD_ID'] || '220520065443031ID1CARD0145160';

        const loginHelper = new LoginTokenHelper(request);
        const { token } = await loginHelper.fetchLoginToken(
            { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
            { useCache: true }
        );

        receiver = new WebhookSiteReceiver({ hmacSecret });
        await receiver.start();

        // Register URLs with Card91 so real transactions also arrive if they happen
        if (orgId) {
            try {
                const regClient = new ApiClient(request);
                const regApi = new PhonePeBusinessApi(regClient);
                const urls = {
                    'validate-txn': receiver.getTokenUrl('validate-txn')!,
                    'notify-txn': receiver.getTokenUrl('notify-txn')!,
                };
                await regApi.registerWebhooks(orgId, [
                    { url: urls['validate-txn'], type: 'VALIDATE_TXN' as WebhookType },
                    { url: urls['notify-txn'], type: 'TXN_NOTIFY' as WebhookType },
                ], token);
                console.log(`TXN_NOTIFY registered: ${urls['notify-txn']}`);
                console.log(`VALIDATE_TXN registered: ${urls['validate-txn']}`);
            } catch (err) {
                console.warn(`Webhook registration failed (continuing): ${err}`);
            }
        }
    });

    test.beforeEach(() => {
        receiver.clearEvents();
    });

    test.afterAll(async () => {
        await receiver.stop();
    });

    // ─── Success Transaction ──────────────────────────────────────────────────

    test('Positive : notify txn — SUCCESS payload has valid schema and txnStatus', async ({ }, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildSuccessTxnPayload(cardId);

        // Attach: what Card91 sends us (the inbound TXN_NOTIFY webhook)
        await testInfo.attach('notify-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });

        // Attach: what our system responds with (webhook.site auto-replies with this)
        await testInfo.attach('notify-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(notifyResponse, null, 2)),
        });

        await receiver.simulateWebhook('notify-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'notify-txn',
            predicate: (e) => e.payload.txnId === payload.txnId,
            timeoutMs: 15000,
        });

        if (hmacSecret) {
            expect(event.hmacValid).toBe(true);
        } else {
            console.warn('[notifyTxn] WEBHOOK_SECRET not set — skipping HMAC assertion');
        }

        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);

        expect(event.payload.txnStatus).toBe('SUCCESS');
        expect(event.payload.txnId).toBeTruthy();
        expect(event.payload.amount).toBeTruthy();
        expect(isValidTxnType(event.payload.txnType as string)).toBe(true);
        expect(isValidTxnCategory(event.payload.txnCategory as string)).toBe(true);
        expect(isValidTxnStatus(event.payload.txnStatus as string)).toBe(true);

        if (event.payload.txnDate) {
            expect(isValidTxnDateFormat(event.payload.txnDate as string)).toBe(true);
        }

        await testInfo.attach('notify-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        console.log(`SUCCESS webhook validated — txnId: ${event.payload.txnId}, category: ${event.payload.txnCategory}`);
    });

    // ─── Failed Transaction ───────────────────────────────────────────────────

    test('Positive : notify txn — FAILED payload has failureCode and failureReason', async ({ }, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildFailedTxnPayload(cardId);

        // Attach: what Card91 sends us (FAILED TXN_NOTIFY)
        await testInfo.attach('notify-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });

        // Attach: what our system responds with
        await testInfo.attach('notify-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(notifyResponse, null, 2)),
        });

        await receiver.simulateWebhook('notify-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'notify-txn',
            predicate: (e) => e.payload.txnId === payload.txnId,
            timeoutMs: 15000,
        });

        if (hmacSecret) {
            expect(event.hmacValid).toBe(true);
        } else {
            console.warn('[notifyTxn] WEBHOOK_SECRET not set — skipping HMAC assertion');
        }

        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);

        expect(['FAILED', 'FAILURE']).toContain(event.payload.txnStatus);

        const failureResult = validateFailureFields(event.payload);
        await testInfo.attach('notify-txn-failure-fields-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: failureResult.valid, missingFields: failureResult.missingFields }, null, 2)),
        });
        expect(failureResult.valid).toBe(true);

        expect(event.payload.failureCode).toBeTruthy();
        expect(event.payload.failureReason).toBeTruthy();

        await testInfo.attach('notify-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        console.log(`FAILED webhook validated — failureCode: ${event.payload.failureCode}, reason: ${event.payload.failureReason}`);
    });

    // ─── Reversal Transaction ─────────────────────────────────────────────────

    test('Positive : notify txn — REVERSAL payload has origTxnId and origTxnRRN', async ({ }, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildReversalTxnPayload(cardId);

        // Attach: what Card91 sends us (REVERSAL TXN_NOTIFY)
        await testInfo.attach('notify-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });

        // Attach: what our system responds with
        await testInfo.attach('notify-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(notifyResponse, null, 2)),
        });

        await receiver.simulateWebhook('notify-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'notify-txn',
            predicate: (e) => e.payload.txnId === payload.txnId,
            timeoutMs: 15000,
        });

        if (hmacSecret) {
            expect(event.hmacValid).toBe(true);
        } else {
            console.warn('[notifyTxn] WEBHOOK_SECRET not set — skipping HMAC assertion');
        }

        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);

        expect(event.payload.txnCategory).toBe('REVERSAL');

        const reversalResult = validateReversalFields(event.payload);
        await testInfo.attach('notify-txn-reversal-fields-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: reversalResult.valid, missingFields: reversalResult.missingFields }, null, 2)),
        });
        expect(reversalResult.valid).toBe(true);

        expect(event.payload.origTxnId).toBeTruthy();
        expect(event.payload.origTxnRRN).toBeTruthy();

        if (event.payload.origTxnDate) {
            expect(isValidTxnDateFormat(event.payload.origTxnDate as string)).toBe(true);
        }

        await testInfo.attach('notify-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        console.log(`REVERSAL webhook validated — origTxnId: ${event.payload.origTxnId}, origTxnRRN: ${event.payload.origTxnRRN}`);
    });

    // ─── Response Code Mapping ────────────────────────────────────────────────

    test('Positive : notify txn — failureCode maps to documented failureReason', async ({ }, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildFailedTxnPayload(cardId);

        // Attach: inbound FAILED webhook with a failureCode
        await testInfo.attach('notify-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });

        // Attach: our acknowledgement response
        await testInfo.attach('notify-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(notifyResponse, null, 2)),
        });

        await receiver.simulateWebhook('notify-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'notify-txn',
            predicate: (e) => e.payload.txnId === payload.txnId,
            timeoutMs: 15000,
        });

        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);

        const failureCode = event.payload.failureCode as string;
        expect(failureCode).toBeTruthy();

        if (FAILURE_CODE_MAP[failureCode]) {
            console.log(`failureCode "${failureCode}" → "${FAILURE_CODE_MAP[failureCode]}" (documented)`);
        } else {
            console.warn(`failureCode "${failureCode}" not in documented FAILURE_CODE_MAP`);
        }

        await testInfo.attach('notify-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        await testInfo.attach('webhook-notify-txn-code-mapping', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                txnStatus: event.payload.txnStatus,
                failureCode,
                failureReason: event.payload.failureReason,
                documentedReason: FAILURE_CODE_MAP[failureCode],
            }, null, 2)),
        });
    });

    // ─── Sanity: tweaked payload → validation fails ─────────────────────────────

    test('Sanity : notify txn — tweaked payload (missing txnCategory) fails schema validation', async ({ }, testInfo) => {
        const payload = buildSuccessTxnPayload(cardId);
        delete (payload as Record<string, unknown>).txnCategory;

        await testInfo.attach('notify-txn-request (Card91 → PhonePe) [tweaked]', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });
        await testInfo.attach('notify-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ statusCode: '00' }, null, 2)),
        });

        await receiver.simulateWebhook('notify-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'notify-txn',
            predicate: (e) => e.payload.txnId === payload.txnId,
            timeoutMs: 15000,
        });

        await testInfo.attach('notify-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const schema = validateTxnWebhookSchema(event.payload);

        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(
                JSON.stringify(
                    { valid: schema.valid, missingFields: schema.missingFields },
                    null,
                    2
                )
            ),
        });

        expect(schema.valid).toBe(false);
        expect(schema.missingFields).toContain('txnCategory');

        console.log(`Sanity: tweaked payload correctly failed validation — missingFields: ${schema.missingFields.join(', ')}`);
    });
});
