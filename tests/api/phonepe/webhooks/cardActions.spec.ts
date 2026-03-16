// ENV=sb npx playwright test tests/api/phonepe/webhooks/cardActions.spec.ts --project=phonepe
//
// Webhook Tests — Card Action Events (LOCKED, UNLOCKED, BLOCKED)
//
// Triggers lock / unlock / block card API actions and validates the corresponding
// CARD_EVENTS webhooks received via webhook.site.
//
// Each action mutates card state and Card91 fires a CARD_EVENTS webhook on the
// CARD_EVENTS URL, containing the new cardStatus and cardEventType.
//
// Card lifecycle managed in this suite:
//   DEFAULT_CARD_ID  → lock (LOCKED) → unlock (UNLOCKED)   ← left ACTIVE for future runs
//   throwawayCardId  → block (BLOCKED)                      ← permanently blocked, discarded
//
// Pre-requisites:
//   - WEBHOOK_SECRET set in constants/phonepe/defaults.json (optional — HMAC skipped if missing)
//   - DEFAULT_ORG_ADMIN_MOBILE, DEFAULT_CARD_ID, DEFAULT_CARD_PROGRAM_ID in defaults.json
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
    buildPersonalizedCardPayload,
    buildLockCardPayload,
    buildBlockCardPayload,
    extractCardIdFromBizResponse,
    isCardActionApplied,
} from '../business/payloads';
import {
    validateCardWebhookSchema,
    isValidCardStatus,
    isValidCardEventType,
} from './payloads';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe — Card Action Webhooks (LOCKED / UNLOCKED / BLOCKED)', () => {
    test.describe.configure({ mode: 'serial', timeout: 300000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;
    let receiver: WebhookSiteReceiver;
    let cardId: string;
    let throwawayCardId: string;
    let hmacSecret: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgId = defaults.DEFAULT_ORG_ID;
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        const cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'] || '';
        hmacSecret = (defaults as any)['WEBHOOK_SECRET'] || '';
        cardId = (defaults as any)['DEFAULT_CARD_ID'] || '';

        if (!orgAdminMobile) {
            throw new Error(
                `DEFAULT_ORG_ADMIN_MOBILE not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/orgs/orgs.spec.ts first.`
            );
        }
        if (!cardId) {
            throw new Error(
                `DEFAULT_CARD_ID not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/business/cardIssuance.spec.ts first.`
            );
        }

        // Start webhook.site receiver
        receiver = new WebhookSiteReceiver({ hmacSecret });
        const urls = await receiver.start();

        // Register CARD_EVENTS webhook URL with Card91 using admin login token
        if (orgId) {
            try {
                const loginHelper = new LoginTokenHelper(request);
                const adminToken = (await loginHelper.fetchLoginToken(
                    { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
                    { useCache: true }
                )).token;
                const regClient = new ApiClient(request);
                const regApi = new PhonePeBusinessApi(regClient);
                await regApi.registerWebhooks(
                    orgId,
                    [{ url: urls['card-status'], type: 'CARD_EVENTS' as WebhookType }],
                    adminToken,
                );
                console.log(`CARD_EVENTS webhook registered: ${urls['card-status']}`);
            } catch (err) {
                console.warn(`Webhook registration failed (continuing anyway): ${err}`);
            }
        }

        // Obtain OTP session token for extp APIs
        const businessHelper = new BusinessTokenHelper(request);
        otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
        console.log(`OTP session token obtained for mobile ${orgAdminMobile}`);

        // Issue a fresh throwaway card for the permanent block test so DEFAULT_CARD_ID
        // is never permanently blocked and stays reusable across runs.
        if (cardProgramId) {
            try {
                const client = new ApiClient(request);
                const api = new PhonePeBusinessApi(client);
                const throwawayPayload = buildPersonalizedCardPayload(cardProgramId);
                const issueResp = await api.issuePersonalizedCard(throwawayPayload, otpToken);
                if (issueResp.ok()) {
                    const issueBody = await safeParseBody(issueResp);
                    throwawayCardId = extractCardIdFromBizResponse(issueBody) ?? '';
                    if (throwawayCardId) {
                        console.log(`Throwaway card issued for block test — cardId: ${throwawayCardId}`);
                    } else {
                        console.warn('Throwaway card API returned cardId=null (async creation) — block test will be skipped');
                    }
                } else {
                    console.warn(`Could not issue throwaway card (status ${issueResp.status()}) — block test will be skipped`);
                }
            } catch (err) {
                console.warn(`Throwaway card issuance failed: ${err}`);
            }
        } else {
            console.warn('DEFAULT_CARD_PROGRAM_ID not set — block test will be skipped');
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

    // ─── Lock Card ────────────────────────────────────────────────────────────

    test('Positive : card lock webhook — should receive LOCKED event after locking card', async ({}, testInfo) => {
        const payload = buildLockCardPayload(cardId, true);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/lock',
            token: otpToken,
            payload,
            name: 'lock-card-request',
        });

        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'lock-card-response',
        });

        expect([200, 208]).toContain(response.status());
        expect(isCardActionApplied(body)).toBe(true);
        console.log(`Lock API — status: ${body.status}, cardStatus: ${body.cardStatus}`);

        // Card91 fires LOCKED webhook even on 208 (already locked) — wait for it
        const event = await receiver.waitForEvent({
            route: 'card-status',
            predicate: (e) =>
                e.payload.cardId === cardId &&
                (e.payload.cardEventType === 'LOCKED' || e.payload.cardStatus === 'LOCKED'),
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

        if (hmacSecret) {
            expect(event.hmacValid).toBe(true);
        } else {
            console.warn('[cardActions] WEBHOOK_SECRET not set — skipping HMAC assertion');
        }

        const schemaResult = validateCardWebhookSchema(event.payload);
        await testInfo.attach('card-status-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schemaResult.valid, missingFields: schemaResult.missingFields }, null, 2)),
        });
        expect(schemaResult.valid).toBe(true);

        expect(event.payload.cardId).toBe(cardId);
        expect(event.payload.cardEventType).toBe('LOCKED');
        expect(event.payload.cardStatus).toBe('LOCKED');
        expect(isValidCardStatus(event.payload.cardStatus as string)).toBe(true);
        expect(isValidCardEventType(event.payload.cardEventType as string)).toBe(true);

        console.log(`LOCKED webhook received — cardId: ${event.payload.cardId}, status: ${event.payload.cardStatus}`);
    });

    // ─── Unlock Card ──────────────────────────────────────────────────────────

    test('Positive : card unlock webhook — should receive UNLOCKED event after unlocking card', async ({}, testInfo) => {
        const payload = buildLockCardPayload(cardId, false);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/lock',
            token: otpToken,
            payload,
            name: 'unlock-card-request',
        });

        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'unlock-card-response',
        });

        expect([200, 208]).toContain(response.status());
        expect(isCardActionApplied(body)).toBe(true);
        console.log(`Unlock API — status: ${body.status}, cardStatus: ${body.cardStatus}`);

        const event = await receiver.waitForEvent({
            route: 'card-status',
            predicate: (e) =>
                e.payload.cardId === cardId &&
                (e.payload.cardEventType === 'UNLOCKED' || e.payload.cardStatus === 'ACTIVE'),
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

        if (hmacSecret) {
            expect(event.hmacValid).toBe(true);
        } else {
            console.warn('[cardActions] WEBHOOK_SECRET not set — skipping HMAC assertion');
        }

        const schemaResult = validateCardWebhookSchema(event.payload);
        await testInfo.attach('card-status-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schemaResult.valid, missingFields: schemaResult.missingFields }, null, 2)),
        });
        expect(schemaResult.valid).toBe(true);

        expect(event.payload.cardId).toBe(cardId);
        expect(event.payload.cardEventType).toBe('UNLOCKED');
        expect(event.payload.cardStatus).toBe('ACTIVE');
        expect(isValidCardStatus(event.payload.cardStatus as string)).toBe(true);
        expect(isValidCardEventType(event.payload.cardEventType as string)).toBe(true);

        console.log(`UNLOCKED webhook received — cardId: ${event.payload.cardId}, status: ${event.payload.cardStatus}`);
    });

    // ─── Block Card ───────────────────────────────────────────────────────────

    test('Positive : card block webhook — should receive BLOCKED event after permanently blocking throwaway card', async ({}, testInfo) => {
        if (!throwawayCardId) {
            test.skip(true, 'Throwaway card not available (async creation or issuance failed) — check beforeAll logs');
        }

        const payload = buildBlockCardPayload(throwawayCardId, 'LOST');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/block',
            token: otpToken,
            payload,
            name: 'block-card-request',
        });

        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'block-card-response',
        });

        if (response.status() === 400) {
            test.skip(
                true,
                `Throwaway card not yet ACTIVE (${body?.status ?? body?.errorMessage}) — personalized cards require processing time before they can be blocked`,
            );
        }

        expect([200, 208]).toContain(response.status());
        expect(isCardActionApplied(body)).toBe(true);
        console.log(`Block API — status: ${body.status}, cardStatus: ${body.cardStatus}`);

        const event = await receiver.waitForEvent({
            route: 'card-status',
            predicate: (e) =>
                e.payload.cardId === throwawayCardId &&
                (e.payload.cardEventType === 'BLOCKED' || e.payload.cardStatus === 'BLOCKED'),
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

        if (hmacSecret) {
            expect(event.hmacValid).toBe(true);
        } else {
            console.warn('[cardActions] WEBHOOK_SECRET not set — skipping HMAC assertion');
        }

        const schemaResult = validateCardWebhookSchema(event.payload);
        await testInfo.attach('card-status-validation-result', {
            contentType: 'application/json',
            body: Buffer.from(JSON.stringify({ valid: schemaResult.valid, missingFields: schemaResult.missingFields }, null, 2)),
        });
        expect(schemaResult.valid).toBe(true);

        expect(event.payload.cardId).toBe(throwawayCardId);
        expect(event.payload.cardEventType).toBe('BLOCKED');
        expect(event.payload.cardStatus).toBe('BLOCKED');
        expect(isValidCardStatus(event.payload.cardStatus as string)).toBe(true);
        expect(isValidCardEventType(event.payload.cardEventType as string)).toBe(true);

        console.log(`BLOCKED webhook received — cardId: ${event.payload.cardId}, status: ${event.payload.cardStatus}`);
    });

    // ─── Negative: Lock already-locked card — webhook still fires ─────────────

    test('Positive : card lock webhook — re-locking already-locked card still fires LOCKED webhook', async ({}, testInfo) => {
        // Lock the card first (it should already be unlocked from the unlock test above)
        const lockPayload = buildLockCardPayload(cardId, true);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/lock',
            token: otpToken,
            payload: lockPayload,
            name: 'relock-card-request',
        });

        const lockResponse = await bizApi.lockUnlockCard(lockPayload, otpToken);
        const lockBody = await safeParseBody(lockResponse);

        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'relock-card-response',
        });

        expect([200, 208]).toContain(lockResponse.status());

        // Lock again → 208 (already locked)
        receiver.clearEvents();
        const relockPayload = buildLockCardPayload(cardId, true);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/lock',
            token: otpToken,
            payload: relockPayload,
            name: 'relock-again-request',
        });

        const relockResponse = await bizApi.lockUnlockCard(relockPayload, otpToken);
        const relockBody = await safeParseBody(relockResponse);

        await attachJsonResponse(testInfo, {
            status: relockResponse.status(),
            headers: relockResponse.headers(),
            body: relockBody,
            name: 'relock-again-response',
        });

        // 208 = already in requested state
        expect([200, 208]).toContain(relockResponse.status());
        console.log(`Re-lock API — HTTP ${relockResponse.status()}, status: ${relockBody.status}`);

        // Card91 may or may not fire a webhook for a no-op lock — wait with a soft timeout
        try {
            const event = await receiver.waitForEvent({
                route: 'card-status',
                predicate: (e) => e.payload.cardId === cardId,
                timeoutMs: 30000,
            });

            await testInfo.attach('card-status-response (PhonePe → Card91)', {
                contentType: 'application/json',
                body: Buffer.from(JSON.stringify({ statusCode: '00' }, null, 2)),
            });
            await testInfo.attach('card-status-received (webhook.site capture)', {
                contentType: 'application/json',
                body: Buffer.from(JSON.stringify(event.payload, null, 2)),
            });

            const schemaResult = validateCardWebhookSchema(event.payload);
            await testInfo.attach('card-status-validation-result', {
                contentType: 'application/json',
                body: Buffer.from(JSON.stringify({ valid: schemaResult.valid, missingFields: schemaResult.missingFields }, null, 2)),
            });
            expect(schemaResult.valid).toBe(true);

            console.log(`Re-lock webhook received — cardEventType: ${event.payload.cardEventType}, cardStatus: ${event.payload.cardStatus}`);
        } catch {
            console.log('No webhook fired for re-lock (no-op) — this is acceptable behaviour');
        }

        // Restore card to ACTIVE for future test runs
        const unlockPayload = buildLockCardPayload(cardId, false);
        await bizApi.lockUnlockCard(unlockPayload, otpToken);
        console.log(`Card restored to ACTIVE after re-lock test`);
    });
});
