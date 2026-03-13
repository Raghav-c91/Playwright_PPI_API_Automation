// ENV=sb npx playwright test tests/api/phonepe/webhooks/setup.spec.ts --project=phonepe
//
// Webhook Setup — registers all three webhook URLs with Card91 via API.
//
// Run this ONCE before any webhook test suite. It:
//   1. Creates webhook.site tokens for each route (card-status, validate-txn, notify-txn)
//   2. Registers CARD_EVENTS, VALIDATE_TXN, TXN_NOTIFY URLs with Card91
//   3. Downstream specs (cardWebhook / validateTxn / notifyTxn / ncmcWebhook) use their
//      own WebhookSiteReceiver instances with fresh tokens — no shared tunnel URL.
//
// Pre-requisites:
//   DEFAULT_ORG_ID, DEFAULT_ORG_ADMIN_MOBILE in defaults.json
//
// WEBHOOK_SECRET explained:
//   When Card91 registers your webhook, they generate and share a private secret key
//   with you. Card91 signs every outgoing webhook payload using HMAC-SHA256 with that
//   secret and puts the hex digest in the `x-c91-signature-sha256` header. Your
//   webhook receiver recomputes the signature from the raw body + that same secret
//   and compares — if they match the payload is authentic. Set WEBHOOK_SECRET in
//   defaults.json to whatever key Card91 provides for your org's webhook.
//
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { PhonePeBusinessApi, WebhookType } from '../../../../apis/phonePeBusinessApi';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { WebhookSiteReceiver } from '../../../../utils/webhookSiteReceiver';
import {
    PHONEPE_ADMIN_EMAIL,
    PHONEPE_ADMIN_PASSWORD,
} from '../../../../constants/issuer.constants';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe — Webhook URL Registration', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    let tokenDetails: LoginTokenDetails;
    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let receiver: WebhookSiteReceiver;
    let urls: Record<string, string>;
    let orgId: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        orgId = defaults.DEFAULT_ORG_ID;
        const hmacSecret = (defaults as any)['WEBHOOK_SECRET'] || '';

        if (!orgId) {
            throw new Error(
                `DEFAULT_ORG_ID not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/orgs/orgs.spec.ts first.`
            );
        }

        // Admin login token — used for all webhook registration calls
        const loginHelper = new LoginTokenHelper(request);
        tokenDetails = await loginHelper.fetchLoginToken(
            { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
            { useCache: true }
        );

        // Create webhook.site tokens and get public URLs
        receiver = new WebhookSiteReceiver({ hmacSecret });
        urls = await receiver.start();
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        bizApi = new PhonePeBusinessApi(apiClient);
    });

    test.afterAll(async () => {
        await receiver.stop();
    });

    // ─── Register Card Events Webhook ─────────────────────────────────────────

    test('Positive : register webhook — CARD_EVENTS URL registered successfully', async ({}, testInfo) => {
        const webhookUrl = urls['card-status'];
        const payload = { webhooks: [{ url: webhookUrl, type: 'CARD_EVENTS' as WebhookType }] };

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/orgs/${orgId}/webhooks`,
            token: tokenDetails.token,
            payload,
            name: 'register-card-events-request',
        });

        const response = await bizApi.registerWebhooks(orgId, payload.webhooks, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'register-card-events-response',
        });

        expect([200, 201]).toContain(response.status());
        expect(body.success).toBeTruthy();

        const registered = (body.success as any[]).find((w: any) => w.type === 'CARD_EVENTS');
        expect(registered).toBeTruthy();
        expect(registered.url).toBe(webhookUrl);

        console.log(`CARD_EVENTS webhook registered: ${urls['card-status']}`);
    });

    // ─── Register Validate Transaction Webhook ────────────────────────────────

    test('Positive : register webhook — VALIDATE_TXN URL registered successfully', async ({}, testInfo) => {
        const webhookUrl = urls['validate-txn'];
        const payload = { webhooks: [{ url: webhookUrl, type: 'VALIDATE_TXN' as WebhookType }] };

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/orgs/${orgId}/webhooks`,
            token: tokenDetails.token,
            payload,
            name: 'register-validate-txn-request',
        });

        const response = await bizApi.registerWebhooks(orgId, payload.webhooks, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'register-validate-txn-response',
        });

        expect([200, 201]).toContain(response.status());
        expect(body.success).toBeTruthy();

        const registered = (body.success as any[]).find((w: any) => w.type === 'VALIDATE_TXN');
        expect(registered).toBeTruthy();
        expect(registered.url).toBe(webhookUrl);

        console.log(`VALIDATE_TXN webhook registered: ${urls['validate-txn']}`);
    });

    // ─── Register Notify Transaction Webhook ──────────────────────────────────

    test('Positive : register webhook — TXN_NOTIFY URL registered successfully', async ({}, testInfo) => {
        const webhookUrl = urls['notify-txn'];
        const payload = { webhooks: [{ url: webhookUrl, type: 'TXN_NOTIFY' as WebhookType }] };

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/orgs/${orgId}/webhooks`,
            token: tokenDetails.token,
            payload,
            name: 'register-notify-txn-request',
        });

        const response = await bizApi.registerWebhooks(orgId, payload.webhooks, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'register-notify-txn-response',
        });

        expect([200, 201]).toContain(response.status());
        expect(body.success).toBeTruthy();

        const registered = (body.success as any[]).find((w: any) => w.type === 'TXN_NOTIFY');
        expect(registered).toBeTruthy();
        expect(registered.url).toBe(webhookUrl);

        console.log(`TXN_NOTIFY webhook registered: ${urls['notify-txn']}`);
    });

    // ─── Register All Three at Once ───────────────────────────────────────────

    test('Positive : register webhook — all three types registered in single call', async ({}, testInfo) => {
        const webhooks = [
            { url: urls['card-status'], type: 'CARD_EVENTS' as WebhookType },
            { url: urls['validate-txn'], type: 'VALIDATE_TXN' as WebhookType },
            { url: urls['notify-txn'], type: 'TXN_NOTIFY' as WebhookType },
        ];

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/orgs/${orgId}/webhooks`,
            token: tokenDetails.token,
            payload: { webhooks },
            name: 'register-all-webhooks-request',
        });

        const response = await bizApi.registerWebhooks(orgId, webhooks, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'register-all-webhooks-response',
        });

        expect([200, 201]).toContain(response.status());

        // failures should be null or empty
        if (body.failures) {
            expect((body.failures as any[]).length).toBe(0);
        }

        console.log(`All 3 webhook URLs registered in single API call`);
        console.log(`  CARD_EVENTS:   ${urls['card-status']}`);
        console.log(`  VALIDATE_TXN:  ${urls['validate-txn']}`);
        console.log(`  TXN_NOTIFY:    ${urls['notify-txn']}`);
    });

    // ─── Verify Registered Webhooks ───────────────────────────────────────────

    test('Positive : get webhooks — returns all registered webhook URLs for the org', async ({}, testInfo) => {
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/orgs/${orgId}/webhooks`,
            token: tokenDetails.token,
            name: 'get-webhooks-request',
        });

        const response = await bizApi.getWebhooks(orgId, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'get-webhooks-response',
        });

        expect(response.status()).toBe(200);

        await testInfo.attach('registered-webhooks', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(body, null, 2)),
        });

        console.log(`Registered webhooks fetched:`, JSON.stringify(body, null, 2));
    });
});
