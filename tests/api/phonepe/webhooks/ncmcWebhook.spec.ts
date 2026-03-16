// ENV=sb npx playwright test tests/api/phonepe/webhooks/ncmcWebhook.spec.ts --project=phonepe
//
// NCMC-Specific Webhook Tests
//
// Validates webhook payloads for each NCMC transaction category:
//   - SERVICECREATION       (success / failure)
//   - OFFLINE_BALANCE_CHECK (success / failure)
//   - MONEYADD_CASH         (success / failure)
//   - MONEYADD_ACC          (success / failure)
//
// Tests simulate Card91's webhook calls by POSTing sample payloads (matching
// the spec examples) directly to the webhook.site notify-txn URL, then
// validating schema, category-specific rules, and failure fields.
//
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { WebhookSiteReceiver, WebhookEvent } from '../../../../utils/webhookSiteReceiver';
import { PhonePeBusinessApi, WebhookType } from '../../../../apis/phonePeBusinessApi';
import {
    PHONEPE_ADMIN_EMAIL,
    PHONEPE_ADMIN_PASSWORD,
} from '../../../../constants/issuer.constants';
import {
    validateTxnWebhookSchema,
    validateFailureFields,
    isValidTxnType,
    isValidTxnCategory,
    isValidTxnStatus,
    VALIDATE_TXN_STATUS_MAP,
} from './payloads';

const ENV = process.env.ENV || 'qa';

// ─── Payload Builder ──────────────────────────────────────────────────────────

function buildNcmcPayload(
    cardId: string,
    overrides: Partial<Record<string, unknown>> = {},
): Record<string, unknown> {
    return {
        eventId: `EV${Date.now()}`,
        txnId: `TXN${Date.now()}`,
        amount: '200.00',
        cardId,
        txnType: 'CL',
        txnCategory: 'MONEYADD_CASH',
        txnDate: '2024-05-16 17:51:39',
        mid: '5PT000000731774',
        tid: '5P976007',
        cardLast4Digits: '1234',
        merchantName: 'Delhi Metro Rail Corpor',
        merchantCity: 'New Delhi',
        merchantState: 'DL',
        merchantzipcode: '560103',
        merchantCountryCode: 'IN',
        merchantLat: 41.40338,
        merchantLong: 2.17403,
        mcc: '4111',
        network: 'RUPAY',
        currencyCode: '356',
        rrn: '413513681070',
        acquirerId: '720489',
        ...overrides,
    };
}

function buildNcmcFailurePayload(
    cardId: string,
    txnCategory: string,
): Record<string, unknown> {
    return buildNcmcPayload(cardId, {
        txnId: `TXN${Date.now()}`,
        txnCategory,
        txnStatus: 'FAILURE',
        failureCode: '1016',
        failureReason: 'Insufficient Funds',
    });
}

// ─── Tests ────────────────────────────────────────────────────────────────────

test.describe('PhonePe — NCMC Webhook Payloads', () => {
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
                console.log('NCMC webhook URLs registered');
                console.log(`  VALIDATE_TXN: ${receiver.getTokenUrl('validate-txn')}`);
                console.log(`  TXN_NOTIFY:   ${receiver.getTokenUrl('notify-txn')}`);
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

    /**
     * Common assertions for every NCMC webhook event.
     */
    function validateNcmcEvent(event: WebhookEvent, expectedCategory: string): void {
        if (hmacSecret) {
            expect(event.hmacValid).toBe(true);
        }
        const schema = validateTxnWebhookSchema(event.payload);
        expect(schema.valid).toBe(true);
        expect(event.payload.txnCategory).toBe(expectedCategory);
        expect(isValidTxnType(event.payload.txnType as string)).toBe(true);
        expect(isValidTxnCategory(event.payload.txnCategory as string)).toBe(true);
    }

    // ─── Service Creation ─────────────────────────────────────────────────────

    test('Positive : NCMC — SERVICECREATION success webhook has valid schema', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNcmcPayload(cardId, {
            txnId: `TXN${Date.now()}`,
            txnCategory: 'SERVICECREATION',
            amount: '100',
            mcc: '4111',
            rrn: '413513681068',
        });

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

        validateNcmcEvent(event, 'SERVICECREATION');
        const schema = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema.valid, missingFields: schema.missingFields }, null, 2)),
        });
        expect(event.payload.txnType).toBe('CL');

        console.log(`SERVICECREATION success — txnId: ${event.payload.txnId}`);
    });

    test('Positive : NCMC — SERVICECREATION failure webhook contains failureCode', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNcmcFailurePayload(cardId, 'SERVICECREATION');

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

        validateNcmcEvent(event, 'SERVICECREATION');
        const schema1 = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema1.valid, missingFields: schema1.missingFields }, null, 2)),
        });
        expect(isValidTxnStatus(event.payload.txnStatus as string)).toBe(true);

        const failureResult = validateFailureFields(event.payload);
        await testInfo.attach('notify-txn-failure-fields-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: failureResult.valid, missingFields: failureResult.missingFields }, null, 2)),
        });
        expect(failureResult.valid).toBe(true);

        console.log(`SERVICECREATION failure — failureCode: ${event.payload.failureCode}`);
    });

    // ─── Offline Balance Check ────────────────────────────────────────────────

    test('Positive : NCMC — OFFLINE_BALANCE_CHECK success webhook has amount 0.00', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNcmcPayload(cardId, {
            txnId: `TXN${Date.now()}`,
            txnCategory: 'OFFLINE_BALANCE_CHECK',
            amount: '0.00',
            rrn: '413513681069',
        });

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

        validateNcmcEvent(event, 'OFFLINE_BALANCE_CHECK');
        const schema2 = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema2.valid, missingFields: schema2.missingFields }, null, 2)),
        });
        expect(event.payload.txnType).toBe('CL');

        const amount = parseFloat(event.payload.amount as string);
        expect(amount).toBe(0);

        console.log(`OFFLINE_BALANCE_CHECK success — amount: ${event.payload.amount}`);
    });

    test('Positive : NCMC — OFFLINE_BALANCE_CHECK failure webhook contains failure fields', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNcmcFailurePayload(cardId, 'OFFLINE_BALANCE_CHECK');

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

        validateNcmcEvent(event, 'OFFLINE_BALANCE_CHECK');
        const schema3 = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema3.valid, missingFields: schema3.missingFields }, null, 2)),
        });

        const failureResult = validateFailureFields(event.payload);
        await testInfo.attach('notify-txn-failure-fields-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: failureResult.valid, missingFields: failureResult.missingFields }, null, 2)),
        });
        expect(failureResult.valid).toBe(true);

        console.log(`OFFLINE_BALANCE_CHECK failure — txnStatus: ${event.payload.txnStatus}`);
    });

    // ─── Money Add Cash ───────────────────────────────────────────────────────

    test('Positive : NCMC — MONEYADD_CASH success webhook has valid amount', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNcmcPayload(cardId, {
            txnId: `TXN${Date.now()}`,
            txnCategory: 'MONEYADD_CASH',
            amount: '200.00',
            rrn: '413513681070',
        });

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

        validateNcmcEvent(event, 'MONEYADD_CASH');
        const schema4 = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema4.valid, missingFields: schema4.missingFields }, null, 2)),
        });
        expect(event.payload.txnType).toBe('CL');
        expect(parseFloat(event.payload.amount as string)).toBeGreaterThan(0);

        console.log(`MONEYADD_CASH success — amount: ${event.payload.amount}`);
    });

    test('Positive : NCMC — MONEYADD_CASH failure webhook contains failure fields', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNcmcFailurePayload(cardId, 'MONEYADD_CASH');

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

        validateNcmcEvent(event, 'MONEYADD_CASH');
        const schema5 = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema5.valid, missingFields: schema5.missingFields }, null, 2)),
        });

        const failureResult = validateFailureFields(event.payload);
        await testInfo.attach('notify-txn-failure-fields-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: failureResult.valid, missingFields: failureResult.missingFields }, null, 2)),
        });
        expect(failureResult.valid).toBe(true);

        console.log(`MONEYADD_CASH failure — txnStatus: ${event.payload.txnStatus}`);
    });

    // ─── Money Add Account ────────────────────────────────────────────────────

    test('Positive : NCMC — MONEYADD_ACC success webhook has valid amount', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNcmcPayload(cardId, {
            txnId: `TXN${Date.now()}`,
            txnCategory: 'MONEYADD_ACC',
            amount: '100.00',
            rrn: '413513694066',
        });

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

        validateNcmcEvent(event, 'MONEYADD_ACC');
        const schema6 = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema6.valid, missingFields: schema6.missingFields }, null, 2)),
        });
        expect(event.payload.txnType).toBe('CL');
        expect(parseFloat(event.payload.amount as string)).toBeGreaterThan(0);

        console.log(`MONEYADD_ACC success — amount: ${event.payload.amount}`);
    });

    test('Positive : NCMC — MONEYADD_ACC failure webhook contains failure fields', async ({}, testInfo) => {
        const notifyResponse = { statusCode: '00' };
        const payload = buildNcmcFailurePayload(cardId, 'MONEYADD_ACC');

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

        validateNcmcEvent(event, 'MONEYADD_ACC');
        const schema7 = validateTxnWebhookSchema(event.payload);
        await testInfo.attach('notify-txn-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schema7.valid, missingFields: schema7.missingFields }, null, 2)),
        });

        const failureResult = validateFailureFields(event.payload);
        await testInfo.attach('notify-txn-failure-fields-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: failureResult.valid, missingFields: failureResult.missingFields }, null, 2)),
        });
        expect(failureResult.valid).toBe(true);

        console.log(`MONEYADD_ACC failure — txnStatus: ${event.payload.txnStatus}`);
    });
});
