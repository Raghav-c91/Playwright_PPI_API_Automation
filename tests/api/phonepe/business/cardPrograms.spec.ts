// ENV=sb npx playwright test tests/api/phonepe/business/cardPrograms.spec.ts
//
// Covers Step 7 of the PhonePe Business API:
//   Step 7: GET /issuance/v1/extp/org/{orgId}/cardprograms
//
// Pre-requisites (from defaults.json): DEFAULT_ORG_ID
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
import { isBizResponseSuccess, extractCardPrograms } from './payloads';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe Business API — Card Programs (Step 7)', () => {
    test.describe.configure({ timeout: 60000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;
    let orgId: string;

    test.beforeAll(async ({ request }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        orgId = defaults.DEFAULT_ORG_ID;

        if (!orgAdminMobile) {
            throw new Error(
                `DEFAULT_ORG_ADMIN_MOBILE not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/orgs/orgs.spec.ts first.`
            );
        }

        if (!orgId) {
            throw new Error(
                `DEFAULT_ORG_ID not found in phonepe defaults.json for env "${ENV}". ` +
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

    test('Positive : get card programs — should return all card programs for the org', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/extp/org/${orgId}/cardprograms`,
            token: otpToken,
            payload: null,
        });

        const response = await bizApi.getCardPrograms(orgId, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect(response.status()).toBe(200);
        expect(isBizResponseSuccess(body)).toBe(true);

        const programs = extractCardPrograms(body);
        expect(programs.length).toBeGreaterThan(0);

        programs.forEach((cp: any, i: number) => {
            expect(cp.id).toBeTruthy();
            expect(cp.orgId).toBe(orgId);
            // API may return 'status' or 'cardProgramStatus' depending on version
            const programStatus = cp.cardProgramStatus ?? cp.status;
            expect(programStatus).toBeTruthy();
            console.log(`  [${i + 1}] id=${cp.id} name="${cp.name}" status=${programStatus} prefix=${cp.prefix}`);
        });

        console.log(`✅ Fetched ${programs.length} card program(s) for orgId: ${orgId}`);
    });

    test('Positive : get card programs — each program has required fields', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/extp/org/${orgId}/cardprograms`,
            token: otpToken,
            payload: null,
        });

        const response = await bizApi.getCardPrograms(orgId, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect(response.status()).toBe(200);

        const programs = extractCardPrograms(body);
        for (const cp of programs) {
            expect(cp.id).toBeTruthy();
            expect(cp.orgId).toBeTruthy();
            expect(cp.name).toBeTruthy();
            // API may return 'status' or 'cardProgramStatus' depending on version
            const programStatus = cp.cardProgramStatus ?? cp.status;
            expect(['ACTIVE', 'PENDING', 'DRAFT', 'REJECTED']).toContain(programStatus);
            expect(cp.expiry).toBeTruthy();
        }

        console.log(`✅ All ${programs.length} card program(s) have valid fields`);
    });
});
