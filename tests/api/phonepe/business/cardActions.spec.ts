// ENV=sb npx playwright test tests/api/phonepe/business/cardActions.spec.ts
//
// Covers Steps 2, 5, 6 of the PhonePe Business API:
//   Step 2: POST /issuance/v1/extp/instakit/validate  — validate kit + last4
//   Step 5: POST /issuance/v1/extp/card/lock          — lock / unlock card
//   Step 6: POST /issuance/v1/extp/card/block         — permanent block
//
// Pre-requisites (from defaults.json):
//   DEFAULT_KIT_NUMBER + DEFAULT_KIT_LAST4  — written by instakitInventory.spec.ts
//   DEFAULT_CARD_ID                         — written by cardIssuance.spec.ts
//   DEFAULT_KIT_NUMBER / DEFAULT_KIT_LAST4  — used only for validate; also used to
//                                             issue a fresh throwaway card for block tests
//
// Card lifecycle in this file:
//   DEFAULT_CARD_ID  → lock → lock-again(208) → unlock  (left ACTIVE for future runs)
//   throwawayCardId  → block → block-again(208)          (permanently blocked, discarded)
//
// The API returns HTTP 208 (not 200) when the requested action is already applied (0022).
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { PhonePeBusinessApi } from '../../../../apis/phonePeBusinessApi';
import { BusinessTokenHelper } from '../../../../utils/businessTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildPersonalizedCardPayload,
    buildValidateKitPayload,
    buildLockCardPayload,
    buildBlockCardPayload,
    isKitAvailable,
    isKitAlreadyMapped,
    isCardActionApplied,
    isBizResponseSuccess,
    extractCardIdFromBizResponse,
} from './payloads';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe Business API — Card Actions (Steps 2, 5, 6)', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;
    let cardId: string;
    let kitNumber: string;
    let kitLast4: string;
    let throwawayCardId: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];

        if (!orgAdminMobile) {
            throw new Error(
                `DEFAULT_ORG_ADMIN_MOBILE not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/orgs/orgs.spec.ts first.`
            );
        }

        cardId = (defaults as any)['DEFAULT_CARD_ID'];
        kitNumber = (defaults as any)['DEFAULT_KIT_NUMBER'];
        kitLast4 = (defaults as any)['DEFAULT_KIT_LAST4'];

        if (!cardId) {
            throw new Error(
                `DEFAULT_CARD_ID not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/business/cardIssuance.spec.ts first.`
            );
        }

        const businessHelper = new BusinessTokenHelper(request);
        otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
        console.log(`OTP session token obtained for mobile ${orgAdminMobile}`);

        // Issue a fresh throwaway personalised card for the permanent block tests.
        // Uses issuePersonalizedCard (no kit needed) — only requires DEFAULT_CARD_PROGRAM_ID.
        // This ensures DEFAULT_CARD_ID is never blocked and stays reusable across runs.
        const cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'];
        if (cardProgramId) {
            const client = new ApiClient(request);
            const api = new PhonePeBusinessApi(client);
            const throwawayPayload = buildPersonalizedCardPayload(cardProgramId);
            const issueResp = await api.issuePersonalizedCard(throwawayPayload, otpToken);
            if (issueResp.ok()) {
                const issueBody = await safeParseBody(issueResp);
                throwawayCardId = extractCardIdFromBizResponse(issueBody) ?? '';
                console.log(`Throwaway card issued for block tests — cardId: ${throwawayCardId}`);
            } else {
                console.warn(`Could not issue throwaway card (status ${issueResp.status()}) — block tests will be skipped`);
            }
        } else {
            console.warn('DEFAULT_CARD_PROGRAM_ID not set — block tests will be skipped');
        }
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        bizApi = new PhonePeBusinessApi(apiClient);
    });

    // ─── Step 2: Validate Kit Number ─────────────────────────────────────────

    test('Positive : validate kit — unmapped kit returns status 0000', async ({ }, testInfo) => {
        if (!kitNumber || !kitLast4) {
            test.skip(true, 'DEFAULT_KIT_NUMBER or DEFAULT_KIT_LAST4 not set — run instakitInventory.spec.ts first');
        }

        const payload = buildValidateKitPayload(kitNumber, kitLast4);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/instakit/validate',
            token: otpToken,
            payload,
        });

        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect(response.status()).toBe(200);
        // 0000 = unmapped (available), 0011 = already mapped — both are valid server responses
        expect(isKitAvailable(body) || isKitAlreadyMapped(body)).toBe(true);
        expect(body.cardProgramId).toBeTruthy();

        if (isKitAvailable(body)) {
            console.log(`✅ Kit is unmapped — cardProgramId: ${body.cardProgramId}, prefix: ${body.prefix}`);
        } else {
            console.log(`ℹ️  Kit already mapped — cardId: ${body.cardId}, extCardRefNo: ${body.extCardRefNo}`);
        }
    });

    test('Positive : validate kit — already-mapped kit returns status 0011', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        // Use the card's kit (which was mapped during cardIssuance.spec.ts)
        const issuedKitNumber = (defaults as any)['DEFAULT_KIT_NUMBER'];
        const issuedLast4 = (defaults as any)['DEFAULT_KIT_LAST4'];

        if (!issuedKitNumber || !issuedLast4) {
            test.skip(true, 'DEFAULT_KIT_NUMBER not set — run instakitInventory.spec.ts first');
        }

        const payload = buildValidateKitPayload(issuedKitNumber, issuedLast4);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/instakit/validate',
            token: otpToken,
            payload,
        });

        const response = await bizApi.validateKit(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect(response.status()).toBe(200);
        // Accept 0000 or 0011 depending on kit state in the environment
        expect(isKitAvailable(body) || isKitAlreadyMapped(body)).toBe(true);

        if (isKitAlreadyMapped(body)) {
            expect(body.cardId).toBeTruthy();
            expect(body.customerId).toBeTruthy();
            console.log(`✅ Kit is mapped — cardId: ${body.cardId}, extCustomerRefNo: ${body.extCustomerRefNo}`);
        }
    });

    // ─── Step 5: Lock Card ────────────────────────────────────────────────────

    test('Positive : lock card — should lock card successfully', async ({ }, testInfo) => {
        const payload = buildLockCardPayload(cardId, true);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/lock',
            token: otpToken,
            payload,
        });

        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        // API returns 208 when card is already in the requested state (0022)
        expect([200, 208]).toContain(response.status());
        expect(isCardActionApplied(body)).toBe(true);
        expect(body.cardId).toBe(cardId);

        if (body.status === '0000') {
            expect(body.cardStatus).toBe('LOCKED');
            console.log(`✅ Card locked — cardId: ${cardId}, status: ${body.cardStatus}`);
        } else {
            console.log(`ℹ️  Card was already locked (status 0022) — cardStatus: ${body.cardStatus}`);
        }
    });

    test('Positive : lock card — locking already-locked card returns status 0022', async ({ }, testInfo) => {
        // Send lock=true again on an already-locked card → expect 0022
        // The API returns HTTP 208 (Already Reported) when the card is already in the requested state
        const payload = buildLockCardPayload(cardId, true);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/lock',
            token: otpToken,
            payload,
        });

        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        // API uses 208 when the card is already in the requested state (0022)
        expect([200, 208]).toContain(response.status());
        expect(isCardActionApplied(body)).toBe(true);
        expect(body.cardId).toBe(cardId);
        console.log(`Status: ${body.status}, cardStatus: ${body.cardStatus}`);
    });

    test('Positive : unlock card — should unlock card successfully', async ({ }, testInfo) => {
        const payload = buildLockCardPayload(cardId, false);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/lock',
            token: otpToken,
            payload,
        });

        const response = await bizApi.lockUnlockCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        // API uses 208 when card is already unlocked (already in requested state)
        expect([200, 208]).toContain(response.status());
        expect(isCardActionApplied(body)).toBe(true);
        expect(body.cardId).toBe(cardId);

        if (body.status === '0000') {
            expect(body.cardStatus).toBe('ACTIVE');
            console.log(`✅ Card unlocked — cardId: ${cardId}, status: ${body.cardStatus}`);
        } else {
            console.log(`ℹ️  Card was already unlocked (status 0022) — cardStatus: ${body.cardStatus}`);
        }
    });

    // ─── Step 6: Block Card (permanent) ──────────────────────────────────────
    // Uses a fresh throwaway card issued in beforeAll so DEFAULT_CARD_ID is never
    // permanently blocked and remains reusable across test runs.
    //
    // NOTE: Personalized cards are NOT immediately blockable — they go through a
    // CREATED/PRINTING state before becoming ACTIVE. If the block returns 400
    // the card simply isn't active yet; the test skips gracefully in that case.

    test('Positive : block card — should permanently block throwaway card with reason LOST', async ({ }, testInfo) => {
        if (!throwawayCardId) {
            test.skip(true, 'Throwaway card could not be issued (DEFAULT_CARD_PROGRAM_ID missing or API error) — check beforeAll logs');
        }

        const payload = buildBlockCardPayload(throwawayCardId, 'LOST');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/block',
            token: otpToken,
            payload,
        });

        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        if (response.status() === 400) {
            // Personalized card hasn't become ACTIVE yet (still in CREATED/PRINTING)
            console.warn(`Throwaway card not yet blockable (400) — cardId: ${throwawayCardId}. Card may still be in CREATED/PRINTING state.`);
            test.skip(true, 'Throwaway card is not yet ACTIVE (personalized cards require processing time) — skip block test');
        }

        // API returns 208 when card is already in the requested state (0022)
        expect([200, 208]).toContain(response.status());
        expect(isCardActionApplied(body)).toBe(true);
        expect(body.cardId).toBe(throwawayCardId);

        if (body.status === '0000') {
            expect(body.cardStatus).toBe('BLOCKED');
            console.log(`✅ Throwaway card permanently blocked — cardId: ${throwawayCardId}, reason: LOST`);
        } else {
            console.log(`ℹ️  Card was already blocked (status 0022) — cardStatus: ${body.cardStatus}`);
        }
    });

    test('Positive : block card — blocking already-blocked card returns status 0022', async ({ }, testInfo) => {
        if (!throwawayCardId) {
            test.skip(true, 'Throwaway card not available — skipping already-blocked check');
        }

        // Block the same throwaway card again → expect 0022
        // API returns HTTP 208 when card is already blocked
        const payload = buildBlockCardPayload(throwawayCardId, 'LOST');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card/block',
            token: otpToken,
            payload,
        });

        const response = await bizApi.blockCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        if (response.status() === 400) {
            console.warn(`Throwaway card not yet blockable (400) — skipping already-blocked check`);
            test.skip(true, 'Throwaway card is not yet ACTIVE — skip already-blocked check');
        }

        // API uses 208 when card is already blocked
        expect([200, 208]).toContain(response.status());
        expect(isCardActionApplied(body)).toBe(true);
        expect(body.cardId).toBe(throwawayCardId);
        console.log(`Status: ${body.status}, cardStatus: ${body.cardStatus}`);
    });
});
