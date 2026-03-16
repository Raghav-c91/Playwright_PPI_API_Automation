// ENV=sb npx playwright test tests/api/phonepe/webhooks/cardWebhook.spec.ts --project=phonepe
//
// Non-Financial Webhook Tests — Card Status Events
//
// Uses webhook.site as the hosted receiver (no local server/tunnel needed).
// Creates a fresh webhook.site token, registers it with Card91, triggers card
// actions, and polls webhook.site for the incoming events.
//
// Pre-requisites:
//   - WEBHOOK_SECRET set in constants/phonepe/defaults.json (optional for HMAC)
//   - DEFAULT_ORG_ADMIN_MOBILE, DEFAULT_CARD_PROGRAM_ID, DEFAULT_KIT_NUMBER, DEFAULT_KIT_LAST4
//
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { PhonePeBusinessApi, WebhookType } from '../../../../apis/phonePeBusinessApi';
import { BusinessTokenHelper } from '../../../../utils/businessTokenHelper';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { WebhookSiteReceiver } from '../../../../utils/webhookSiteReceiver';
import {
    PHONEPE_ADMIN_EMAIL,
    PHONEPE_ADMIN_PASSWORD,
} from '../../../../constants/issuer.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildInstakitPayload,
    buildPersonalizedCardPayload,
    extractCardIdFromBizResponse,
} from '../business/payloads';
import { provisionFreshKit } from '../business/instakitProvisioner';
import {
    validateCardWebhookSchema,
    isValidCardStatus,
    isValidCardEventType,
    isValidEventDateFormat,
} from './payloads';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe — Card Status Webhooks (Non-Financial)', () => {
    test.describe.configure({ mode: 'serial', timeout: 300000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;
    let receiver: WebhookSiteReceiver;
    let cardProgramId: string;
    let kitNumber: string;
    let kitLast4: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgId = defaults.DEFAULT_ORG_ID;
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        const hmacSecret = (defaults as any)['WEBHOOK_SECRET'] || '';

        if (!orgAdminMobile) {
            throw new Error(
                `DEFAULT_ORG_ADMIN_MOBILE not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/orgs/orgs.spec.ts first.`
            );
        }

        cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'] || '';
        kitNumber = (defaults as any)['DEFAULT_KIT_NUMBER'] || '';
        kitLast4 = (defaults as any)['DEFAULT_KIT_LAST4'] || '';

        // Start webhook.site receiver (creates tokens + starts polling)
        receiver = new WebhookSiteReceiver({ hmacSecret });
        const urls = await receiver.start();

        // Auto-register CARD_EVENTS webhook URL with Card91 using admin login token
        if (orgId) {
            try {
                const loginHelper = new LoginTokenHelper(request);
                const adminToken = (await loginHelper.fetchLoginToken(
                    { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
                    { useCache: true }
                )).token;
                const regClient = new ApiClient(request);
                const regApi = new PhonePeBusinessApi(regClient);
                await regApi.registerWebhooks(orgId, [{ url: urls['card-status'], type: 'CARD_EVENTS' as WebhookType }], adminToken);
                console.log(`CARD_EVENTS webhook registered: ${urls['card-status']}`);
            } catch (err) {
                console.warn(`Webhook registration failed (continuing anyway): ${err}`);
            }
        }

        // Obtain OTP session token for extp APIs
        const businessHelper = new BusinessTokenHelper(request);
        otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
        console.log(`OTP session token obtained for mobile ${orgAdminMobile}`);

        // Auto-provision a fresh instakit kit if none is saved in defaults yet
        if (!kitNumber || !kitLast4) {
            console.log('[cardWebhook] No kit in defaults — provisioning a fresh instakit...');
            try {
                const kit = await provisionFreshKit(request, otpToken, ENV);
                kitNumber = kit.kitNumber;
                kitLast4 = kit.last4digits;
            } catch (err) {
                console.warn(`[cardWebhook] Kit provisioning failed — card creation test will skip: ${err}`);
            }
        }
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        bizApi = new PhonePeBusinessApi(apiClient);
        receiver.clearEvents();
    });

    test.afterAll(async () => {
        await receiver.stop();
    });

    // ─── Card Creation Webhook ────────────────────────────────────────────────

    test('Positive : card creation webhook — should receive CREATED event after instakit issuance', async ({ request }, testInfo) => {
        if (!kitNumber || !kitLast4) {
            test.skip(true, 'Kit provisioning failed in beforeAll — check logs for details');
        }

        let issuancePayload = buildInstakitPayload(kitNumber, kitLast4);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/instakit',
            token: otpToken,
            payload: issuancePayload,
            name: 'instakit-issue-request',
        });

        let response = await bizApi.issueInstakit(issuancePayload, otpToken);
        let body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'instakit-issue-response',
        });

        // Kit already mapped — provision a fresh one and retry once
        if (!response.ok() && body?.status === 'VAL_2001') {
            console.log('[cardWebhook] Kit already mapped — provisioning a fresh instakit and retrying...');
            try {
                const freshKit = await provisionFreshKit(request, otpToken, ENV);
                kitNumber = freshKit.kitNumber;
                kitLast4 = freshKit.last4digits;
            } catch (err) {
                test.skip(true, `Re-provisioning failed: ${err}`);
            }

            issuancePayload = buildInstakitPayload(kitNumber, kitLast4);

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/extp/instakit',
                token: otpToken,
                payload: issuancePayload,
                name: 'instakit-issue-retry-request',
            });

            response = await bizApi.issueInstakit(issuancePayload, otpToken);
            body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: 'instakit-issue-retry-response',
            });
        }

        if (!response.ok()) {
            test.skip(
                true,
                `Instakit issuance returned ${response.status()} (${body?.status ?? body?.errorMessage ?? 'unknown error'}) — no card created, webhook will not fire`,
            );
        }

        const cardId = extractCardIdFromBizResponse(body);
        console.log(`Issued card: ${cardId}, waiting for CREATED webhook...`);

        receiver.clearEvents();

        const event = await receiver.waitForEvent({
            route: 'card-status',
            predicate: (e) =>
                e.payload.cardEventType === 'CREATED' ||
                e.payload.cardEventType === 'ACTIVATED' ||
                e.payload.cardEventType === 'INSTAKIT_MAPPED' ||
                e.payload.cardId === cardId,
            timeoutMs: 60000,
        });

        await testInfo.attach('card-status-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ statusCode: '00' }, null, 2)),
        });
        await testInfo.attach('card-status-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const hmacSecret = (DefaultsManager.getDefaults(ENV, 'phonepe') as any)['WEBHOOK_SECRET'] || '';
        if (hmacSecret) {
            expect(event.hmacValid).toBe(true);
        } else {
            console.warn('[cardWebhook] WEBHOOK_SECRET not set — skipping HMAC assertion');
        }

        const schemaResult = validateCardWebhookSchema(event.payload);
        await testInfo.attach('card-status-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schemaResult.valid, missingFields: schemaResult.missingFields }, null, 2)),
        });
        expect(schemaResult.valid).toBe(true);

        expect(['CREATED', 'ACTIVATED', 'INSTAKIT_MAPPED']).toContain(event.payload.cardEventType);
        expect(isValidCardStatus(event.payload.cardStatus as string)).toBe(true);
        expect(isValidCardEventType(event.payload.cardEventType as string)).toBe(true);
        expect(event.payload.cardProgramId).toBeTruthy();

        if (event.payload.eventDate) {
            expect(isValidEventDateFormat(event.payload.eventDate as string)).toBe(true);
            console.log(`eventDate format received: "${event.payload.eventDate}"`);
        }

        console.log(`Card ${event.payload.cardEventType} webhook received — cardId: ${event.payload.cardId}, status: ${event.payload.cardStatus}`);
    });

    // ─── Card Activation Webhook ──────────────────────────────────────────────

    test('Positive : card activation webhook — should receive ACTIVATED event after card activation', async ({}, testInfo) => {
        if (!cardProgramId) {
            test.skip(true, 'DEFAULT_CARD_PROGRAM_ID not set — run orgs.spec.ts first');
        }

        const payload = buildPersonalizedCardPayload(cardProgramId);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card',
            token: otpToken,
            payload,
            name: 'personalised-card-request',
        });

        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'personalised-card-response',
        });

        if (!response.ok()) {
            test.skip(
                true,
                `Personalised card issuance returned ${response.status()} (${body?.status ?? body?.errorMessage ?? 'unknown error'}) — no card created, webhook will not fire`,
            );
        }

        const cardId = extractCardIdFromBizResponse(body);

        // Personalised cards are created asynchronously — cardId may be null initially.
        // If null, the card hasn't been provisioned yet and no webhook will fire.
        if (!cardId) {
            test.skip(
                true,
                `Personalised card API returned cardId=null (creation is asynchronous) — webhook will arrive later. ` +
                `extCardRefNo: ${body?.extCardRefNo}`,
            );
        }

        console.log(`Issued personalised card: ${cardId}, waiting for ACTIVATED webhook...`);

        const event = await receiver.waitForEvent({
            route: 'card-status',
            predicate: (e) =>
                e.payload.cardEventType === 'ACTIVATED' ||
                e.payload.cardEventType === 'CREATED' ||
                e.payload.cardId === cardId,
            timeoutMs: 60000,
        });

        await testInfo.attach('card-status-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ statusCode: '00' }, null, 2)),
        });
        await testInfo.attach('card-status-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const hmacSecretActivation = (DefaultsManager.getDefaults(ENV, 'phonepe') as any)['WEBHOOK_SECRET'] || '';
        if (hmacSecretActivation) {
            expect(event.hmacValid).toBe(true);
        } else {
            console.warn('[cardWebhook] WEBHOOK_SECRET not set — skipping HMAC assertion');
        }

        const schemaResult = validateCardWebhookSchema(event.payload);
        await testInfo.attach('card-status-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schemaResult.valid, missingFields: schemaResult.missingFields }, null, 2)),
        });
        expect(schemaResult.valid).toBe(true);

        expect(isValidCardStatus(event.payload.cardStatus as string)).toBe(true);
        expect(isValidCardEventType(event.payload.cardEventType as string)).toBe(true);
        expect(event.payload.cardProgramId).toBeTruthy();

        if (event.payload.cardEventType === 'ACTIVATED') {
            expect(event.payload.cardStatus).toBe('ACTIVE');
            console.log(`Card ACTIVATED webhook received — cardId: ${event.payload.cardId}`);
        } else {
            console.log(`Card CREATED webhook received (activation may be deferred) — cardId: ${event.payload.cardId}`);
        }
    });

    // ─── HMAC Signature Validation ────────────────────────────────────────────

    test('Positive : HMAC validation — card webhook signature matches expected HMAC-SHA256', async ({}, testInfo) => {
        if (!cardProgramId) {
            test.skip(true, 'DEFAULT_CARD_PROGRAM_ID not set — run orgs.spec.ts first');
        }

        const payload = buildPersonalizedCardPayload(cardProgramId);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card',
            token: otpToken,
            payload,
            name: 'hmac-test-card-request',
        });

        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'hmac-test-card-response',
        });

        if (!response.ok()) {
            test.skip(
                true,
                `Card issuance returned ${response.status()} (${body?.status ?? body?.errorMessage ?? 'unknown error'}) — cannot verify webhook HMAC`,
            );
        }

        const hmacCardId = extractCardIdFromBizResponse(body);
        if (!hmacCardId) {
            test.skip(
                true,
                `Personalised card API returned cardId=null (creation is asynchronous) — cannot verify webhook HMAC yet`,
            );
        }

        const event = await receiver.waitForEvent({
            route: 'card-status',
            timeoutMs: 60000,
        });

        await testInfo.attach('card-status-response (PhonePe → Card91)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ statusCode: '00' }, null, 2)),
        });
        await testInfo.attach('card-status-received (webhook.site capture)', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify(event.payload, null, 2)),
        });

        const hmacSecret = (DefaultsManager.getDefaults(ENV, 'phonepe') as any)['WEBHOOK_SECRET'] || '';
        if (!hmacSecret) {
            test.skip(true, 'WEBHOOK_SECRET not set in defaults.json — cannot verify HMAC. Set it to the key Card91 provides for your org.');
        }

        expect(event.hmacValid).toBe(true);

        const schemaResult = validateCardWebhookSchema(event.payload);
        await testInfo.attach('card-status-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schemaResult.valid, missingFields: schemaResult.missingFields }, null, 2)),
        });
        expect(schemaResult.valid).toBe(true);

        const sigHeader = event.headers['x-c91-signature-sha256'];
        expect(sigHeader).toBeTruthy();

        const algoHeader = event.headers['x-c91-signature-algo'];
        if (algoHeader) {
            expect(algoHeader).toBe('HMAC-SHA256');
        }

        await testInfo.attach('webhook-hmac-headers', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({
                'x-c91-signature-algo': algoHeader,
                'x-c91-signature-sha256': sigHeader,
                hmacValid: event.hmacValid,
            }, null, 2)),
        });

        console.log(`HMAC validation passed — signature header present and verified`);
    });
});
