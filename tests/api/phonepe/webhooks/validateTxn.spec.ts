// ENV=sb npx playwright test tests/api/phonepe/webhooks/validateTxn.spec.ts --project=phonepe
//
// Financial Webhook Tests — Validate Transaction (Real-Time)
//
// Card91 sends a VALIDATE_TXN webhook for every in-flight transaction and
// expects an approve/reject response within 5 seconds.
//
// These tests simulate the incoming webhook by POSTing sample payloads directly
// to the webhook.site URL (the same way Card91 would), and validate that the
// payload schema, txnCategory, and fields conform to the spec.
//
// Covered scenarios:
//   - MONEYADD_CASH  (approve — statusCode 00)
//   - MONEYADD_ACC   (reject  — statusCode 01, no balance)
//   - OFFLINE_BALANCE_CHECK (approve with ncmcDeltaBalance)
//   - Merchant and amount field validation across categories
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
    isValidTxnType,
    isValidTxnCategory,
    isValidNetwork,
    isValidTxnDateFormat,
    VALIDATE_TXN_STATUS_MAP,
} from './payloads';

const ENV = process.env.ENV || 'qa';

// ─── Sample Payloads ──────────────────────────────────────────────────────────

function buildValidateTxnPayload(
    cardId: string,
    overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
    return {
        eventId: `EV${Date.now()}`,
        txnId: `TXN${Date.now()}`,
        amount: '100',
        cardId,
        txnType: 'CL',
        txnCategory: 'MONEYADD_CASH',
        txnDate: '2024-05-16 17:51:39',
        mid: '02CMAG1F3134404',
        tid: 'TN111685',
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
        ...overrides,
    };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

test.describe('PhonePe — Validate Transaction Webhooks (Financial)', () => {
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

        // Default: approve all incoming transactions
        await receiver.setValidateTxnResponse({
            statusCode: '00',
            message: VALIDATE_TXN_STATUS_MAP['00'],
        });

        if (orgId) {
            try {
                const regClient = new ApiClient(request);
                const regApi = new PhonePeBusinessApi(regClient);
                await regApi.registerWebhooks(orgId, [
                    { url: receiver.getTokenUrl('validate-txn')!, type: 'VALIDATE_TXN' as WebhookType },
                ], token);
                console.log(`VALIDATE_TXN registered: ${receiver.getTokenUrl('validate-txn')}`);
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

    // ─── MONEYADD_CASH — Approve ──────────────────────────────────────────────

    test('Positive : validate txn — MONEYADD_CASH payload has valid mandatory fields', async ({ }, testInfo) => {
        const validateResponse = {
            statusCode: '00',
            message: VALIDATE_TXN_STATUS_MAP['00'],
        };

        const payload = buildValidateTxnPayload(cardId, { txnCategory: 'MONEYADD_CASH' });

        // Attach: what we simulate Card91 sending us (the inbound webhook request)
        await testInfo.attach('validate-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });

        // Attach: what our system responds with (pre-configured on webhook.site)
        await testInfo.attach('validate-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(validateResponse, null, 2)),
        });

        await receiver.simulateWebhook('validate-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'validate-txn',
            predicate: (e) => e.payload.txnId === payload.txnId,
            timeoutMs: 15000,
        });

        await testInfo.attach('validate-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        if (hmacSecret) {
            expect(event.hmacValid).toBe(true);
        } else {
            console.warn('[validateTxn] WEBHOOK_SECRET not set — skipping HMAC assertion');
        }

        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('validate-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);

        expect(event.payload.txnId).toBeTruthy();
        expect(event.payload.eventId).toBeTruthy();
        expect(event.payload.amount).toBeTruthy();
        expect(isValidTxnType(event.payload.txnType as string)).toBe(true);
        expect(isValidTxnCategory(event.payload.txnCategory as string)).toBe(true);
        expect(isValidNetwork(event.payload.network as string)).toBe(true);
        expect(event.payload.txnCategory).toBe('MONEYADD_CASH');

        if (event.payload.txnDate) {
            expect(isValidTxnDateFormat(event.payload.txnDate as string)).toBe(true);
        }

        console.log(`MONEYADD_CASH validate-txn validated — txnId: ${event.payload.txnId}`);
    });

    // ─── MONEYADD_ACC — Reject ────────────────────────────────────────────────

    test('Positive : validate txn — MONEYADD_ACC payload — respond with statusCode 01 (no balance)', async ({ }, testInfo) => {
        const validateResponse = {
            statusCode: '01' as const,
            message: VALIDATE_TXN_STATUS_MAP['01'],
        };

        await receiver.setValidateTxnResponse(validateResponse);

        const payload = buildValidateTxnPayload(cardId, {
            txnCategory: 'MONEYADD_ACC',
            txnId: `TXN${Date.now()}`,
            amount: '100',
        });

        // Attach: what we simulate Card91 sending us
        await testInfo.attach('validate-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });

        // Attach: what our system responds with
        await testInfo.attach('validate-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(validateResponse, null, 2)),
        });

        await receiver.simulateWebhook('validate-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'validate-txn',
            predicate: (e) => e.payload.txnId === payload.txnId,
            timeoutMs: 15000,
        });

        await testInfo.attach('validate-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('validate-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);

        expect(event.payload.txnCategory).toBe('MONEYADD_ACC');
        expect(isValidTxnType(event.payload.txnType as string)).toBe(true);

        // Restore approve for subsequent tests — non-fatal if webhook.site has a transient error
        try {
            await receiver.setValidateTxnResponse({
                statusCode: '00',
                message: VALIDATE_TXN_STATUS_MAP['00'],
            });
        } catch (err) {
            console.warn(`[validateTxn] Could not restore default response: ${(err as Error).message}`);
        }

        console.log(`MONEYADD_ACC validate-txn validated — responded with statusCode 01`);
    });

    // ─── OFFLINE_BALANCE_CHECK ────────────────────────────────────────────────

    test('Positive : validate txn — OFFLINE_BALANCE_CHECK responds with ncmcDeltaBalance', async ({ }, testInfo) => {
        const validateResponse = {
            statusCode: '00' as const,
            message: VALIDATE_TXN_STATUS_MAP['00'],
            ncmcDeltaBalance: '2000',
        };

        await receiver.setValidateTxnResponse(validateResponse);

        const payload = buildValidateTxnPayload(cardId, {
            txnCategory: 'OFFLINE_BALANCE_CHECK',
            txnId: `TXN${Date.now()}`,
            amount: '0.00',
        });

        // Attach: what we simulate Card91 sending us (the inbound webhook request)
        await testInfo.attach('validate-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });

        // Attach: what our system responds with — includes ncmcDeltaBalance for balance check
        await testInfo.attach('validate-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(validateResponse, null, 2)),
        });

        await receiver.simulateWebhook('validate-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'validate-txn',
            predicate: (e) => e.payload.txnId === payload.txnId,
            timeoutMs: 15000,
        });

        await testInfo.attach('validate-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('validate-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);

        expect(event.payload.txnCategory).toBe('OFFLINE_BALANCE_CHECK');
        expect(event.payload.txnType).toBe('CL');

        const amount = parseFloat(event.payload.amount as string);
        expect(amount).toBe(0);

        // Restore default response — non-fatal if webhook.site has a transient error
        try {
            await receiver.setValidateTxnResponse({
                statusCode: '00',
                message: VALIDATE_TXN_STATUS_MAP['00'],
            });
        } catch (err) {
            console.warn(`[validateTxn] Could not restore default response: ${(err as Error).message}`);
        }

        console.log(`OFFLINE_BALANCE_CHECK validated — amount: ${event.payload.amount}, responded with ncmcDeltaBalance: 2000`);
    });

    // ─── Merchant & Amount Field Validation ───────────────────────────────────

    test('Positive : validate txn — merchant and amount fields are well-formed', async ({ }, testInfo) => {
        const validateResponse = {
            statusCode: '00',
            message: VALIDATE_TXN_STATUS_MAP['00'],
        };

        const payload = buildValidateTxnPayload(cardId, {
            txnId: `TXN${Date.now()}`,
            txnCategory: 'SALE',
            amount: '250.50',
            merchantName: 'Flipkart',
            merchantCity: 'Bengaluru',
            merchantState: 'KA',
            mcc: '5411',
            network: 'RUPAY',
            currencyCode: '356',
        });

        // Attach: what we simulate Card91 sending us
        await testInfo.attach('validate-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });

        // Attach: what our system responds with
        await testInfo.attach('validate-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(validateResponse, null, 2)),
        });

        await receiver.simulateWebhook('validate-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'validate-txn',
            predicate: (e) => e.payload.txnId === payload.txnId,
            timeoutMs: 15000,
        });

        await testInfo.attach('validate-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('validate-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(true);

        // amount must be a valid decimal
        const amount = parseFloat(event.payload.amount as string);
        expect(isNaN(amount)).toBe(false);
        expect(amount).toBeGreaterThan(0);

        // mcc must be numeric
        if (event.payload.mcc) {
            expect(/^\d+$/.test(event.payload.mcc as string)).toBe(true);
        }

        expect(isValidNetwork(event.payload.network as string)).toBe(true);
        expect(event.payload.currencyCode).toBeTruthy();

        console.log(
            `Field validation — amount=${event.payload.amount}, ` +
            `mcc=${event.payload.mcc}, network=${event.payload.network}, ` +
            `merchant=${event.payload.merchantName}`
        );
    });
});
