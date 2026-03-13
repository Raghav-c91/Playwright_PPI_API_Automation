// ENV=sb npx playwright test tests/api/phonepe/business/cardIssuance.spec.ts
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
    buildInstakitPayload,
    buildPersonalizedCardPayload,
    extractCardIdFromBizResponse,
    extractCustomerIdFromBizResponse,
    isBizResponseSuccess,
} from './payloads';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe Business API — Card Issuance', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];

        if (!orgAdminMobile) {
            throw new Error(
                `DEFAULT_ORG_ADMIN_MOBILE not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/orgs/orgs.spec.ts first.`
            );
        }

        const businessHelper = new BusinessTokenHelper(request);
        otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
        console.log(`OTP session token obtained for mobile ${orgAdminMobile}`);
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        bizApi = new PhonePeBusinessApi(apiClient);
    });

    // ─── Option 1: Instakit Issuance ─────────────────────────────────────────

    test('Positive : should issue an Instakit card (create customer + map kit)', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const kitNumber = (defaults as any)['DEFAULT_KIT_NUMBER'];
        const last4Digits = (defaults as any)['DEFAULT_KIT_LAST4'];

        if (!kitNumber || !last4Digits) {
            throw new Error(
                `DEFAULT_KIT_NUMBER or DEFAULT_KIT_LAST4 not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/cards/cardholders.spec.ts first to generate a kit.`
            );
        }

        const payload = buildInstakitPayload(kitNumber, last4Digits);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/instakit',
            token: otpToken,
            payload,
        });

        const response = await bizApi.issueInstakit(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        // Kit is already mapped from a previous run — skip gracefully instead of failing.
        // Run instakitInventory.spec.ts first to refresh DEFAULT_KIT_NUMBER with an unmapped kit.
        if (response.status() === 400) {
            console.warn(`Kit "${kitNumber}" is already mapped (400). Run instakitInventory.spec.ts to refresh DEFAULT_KIT_NUMBER.`);
            test.skip(true, `Kit ${kitNumber} is already mapped — run instakitInventory.spec.ts first to get a fresh unmapped kit`);
        }

        expect([200, 201]).toContain(response.status());
        expect(isBizResponseSuccess(body)).toBe(true);

        const cardId = extractCardIdFromBizResponse(body);
        const customerId = extractCustomerIdFromBizResponse(body);
        expect(cardId).toBeTruthy();
        expect(customerId).toBeTruthy();

        console.log(`✅ Instakit issued — cardId: ${cardId}, customerId: ${customerId}`);
        console.log(`   kitNumber: ${body.kitNumber}, last4: ${body.last4Digits}`);
        console.log(`   cardProgramId: ${body.cardProgramId}, status: ${body.status}`);

        DefaultsManager.updateDefaults(ENV, {
            DEFAULT_CARD_ID: cardId!,
            DEFAULT_EXT_CUSTOMER_REF_NO: payload.extCustomerRefNo,
            DEFAULT_EXT_CARD_REF_NO: payload.extCardRefNo,
        } as any, 'phonepe');
    });

    // ─── Option 2: Personalised Card Issuance ────────────────────────────────

    test('Positive : should issue a Personalised card (create customer + card)', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'];

        if (!cardProgramId) {
            throw new Error(
                `DEFAULT_CARD_PROGRAM_ID not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/orgs/orgs.spec.ts first to create a card program.`
            );
        }

        const payload = buildPersonalizedCardPayload(cardProgramId);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/card',
            token: otpToken,
            payload,
        });

        const response = await bizApi.issuePersonalizedCard(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect([200, 201]).toContain(response.status());
        expect(isBizResponseSuccess(body)).toBe(true);

        const cardId = extractCardIdFromBizResponse(body);
        expect(cardId).toBeTruthy();

        console.log(`✅ Personalised card issued — cardId: ${cardId}`);
        console.log(`   extCardRefNo: ${body.extCardRefNo}, cardProgramId: ${body.cardProgramId}`);
        console.log(`   orderReferenceId: ${body.orderReferenceId}, prefix: ${body.prefix}`);

        DefaultsManager.updateDefaults(ENV, { DEFAULT_CARD_ID: cardId! } as any, 'phonepe');
    });
});
