// ENV=sb npx playwright test tests/api/phonepe/webhooks/negative.spec.ts --project=phonepe
//
// Webhook Negative Tests — invalid payloads, missing fields, schema violations.
//
// Each test attaches: request (Card91 → PhonePe), response (PhonePe → Card91),
// and received (webhook.site capture) for consistent report visibility.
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
    validateReversalFields,
    validateFailureFields,
    VALIDATE_TXN_STATUS_MAP,
} from './payloads';

const ENV = process.env.ENV || 'qa';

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
        merchantName: 'Test Merchant',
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

function buildNotifyTxnPayload(
    cardId: string,
    overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
    return {
        ...buildValidateTxnPayload(cardId, overrides),
        txnStatus: 'SUCCESS',
        failureReason: '',
        failureCode: '',
    };
}

test.describe('PhonePe — Webhook Negative (Invalid Payloads)', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    let receiver: WebhookSiteReceiver;
    let cardId: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgId = defaults.DEFAULT_ORG_ID;
        const hmacSecret = (defaults as any)['WEBHOOK_SECRET'] || '';
        cardId = (defaults as any)['DEFAULT_CARD_ID'] || '220520065443031ID1CARD0145160';

        const loginHelper = new LoginTokenHelper(request);
        const { token } = await loginHelper.fetchLoginToken(
            { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
            { useCache: true }
        );

        receiver = new WebhookSiteReceiver({ hmacSecret });
        await receiver.start();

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
                    { url: receiver.getTokenUrl('notify-txn')!, type: 'TXN_NOTIFY' as WebhookType },
                ], token);
                console.log('Webhook URLs registered for negative tests');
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

    // ─── Validate Transaction — Missing mandatory fields ───────────────────────

    test('Negative : validate txn — payload missing txnId fails schema validation', async ({}, testInfo) => {
        const validateResponse = { statusCode: '04' as const, message: VALIDATE_TXN_STATUS_MAP['04'] };
        const payload = buildValidateTxnPayload(cardId, { txnId: undefined });
        delete (payload as Record<string, unknown>).txnId;

        await testInfo.attach('validate-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });
        await testInfo.attach('validate-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(validateResponse, null, 2)),
        });

        await receiver.simulateWebhook('validate-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'validate-txn',
            predicate: (e) => e.payload.eventId === payload.eventId,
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
        expect(schema.valid).toBe(false);
        expect(schema.missingFields).toContain('txnId');

        console.log(`validate-txn negative — missing txnId, missingFields: ${schema.missingFields.join(', ')}`);
    });

    test('Negative : validate txn — payload missing amount fails schema validation', async ({}, testInfo) => {
        const validateResponse = { statusCode: '04' as const, message: VALIDATE_TXN_STATUS_MAP['04'] };
        const payload = buildValidateTxnPayload(cardId, { amount: undefined });
        delete (payload as Record<string, unknown>).amount;

        await testInfo.attach('validate-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });
        await testInfo.attach('validate-txn-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(validateResponse, null, 2)),
        });

        await receiver.simulateWebhook('validate-txn', payload);

        const event = await receiver.waitForEvent({
            route: 'validate-txn',
            predicate: (e) => e.payload.eventId === payload.eventId,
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
        expect(schema.valid).toBe(false);
        expect(schema.missingFields).toContain('amount');

        console.log(`validate-txn negative — missing amount, missingFields: ${schema.missingFields.join(', ')}`);
    });

    // ─── Notify Transaction — Missing mandatory fields ────────────────────────

    test('Negative : notify txn — payload missing txnCategory fails schema validation', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNotifyTxnPayload(cardId, { txnCategory: undefined });
        delete (payload as Record<string, unknown>).txnCategory;

        await testInfo.attach('notify-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });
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

        await testInfo.attach('notify-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(schema.valid).toBe(false);
        expect(schema.missingFields).toContain('txnCategory');

        console.log(`notify-txn negative — missing txnCategory, missingFields: ${schema.missingFields.join(', ')}`);
    });

    // ─── Notify Transaction — REVERSAL missing orig fields ─────────────────────

    test('Negative : notify txn — REVERSAL without origTxnId/origTxnRRN fails reversal validation', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNotifyTxnPayload(cardId, {
            txnCategory: 'REVERSAL',
            txnType: 'ECOM',
            origTxnId: undefined,
            origTxnRRN: undefined,
        });
        delete (payload as Record<string, unknown>).origTxnId;
        delete (payload as Record<string, unknown>).origTxnRRN;

        await testInfo.attach('notify-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });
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

        await testInfo.attach('notify-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const reversalResult = validateReversalFields(event.payload);
        await testInfo.attach('notify-txn-reversal-fields-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: reversalResult.valid, missingFields: reversalResult.missingFields }, null, 2)),
        });
        expect(reversalResult.valid).toBe(false);
        expect(reversalResult.missingFields.length).toBeGreaterThan(0);

        console.log(`notify-txn REVERSAL negative — missingFields: ${reversalResult.missingFields.join(', ')}`);
    });

    // ─── Notify Transaction — FAILED missing failureCode/failureReason ─────────

    test('Negative : notify txn — FAILED without failureCode/failureReason fails failure validation', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNotifyTxnPayload(cardId, {
            txnStatus: 'FAILED',
            failureCode: undefined,
            failureReason: undefined,
        });
        delete (payload as Record<string, unknown>).failureCode;
        delete (payload as Record<string, unknown>).failureReason;

        await testInfo.attach('notify-txn-request (Card91 → PhonePe)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(payload, null, 2)),
        });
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

        await testInfo.attach('notify-txn-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const failureResult = validateFailureFields(event.payload);
        await testInfo.attach('notify-txn-failure-fields-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: failureResult.valid, missingFields: failureResult.missingFields }, null, 2)),
        });
        expect(failureResult.valid).toBe(false);
        expect(failureResult.missingFields.length).toBeGreaterThan(0);

        console.log(`notify-txn FAILED negative — missingFields: ${failureResult.missingFields.join(', ')}`);
    });
});
