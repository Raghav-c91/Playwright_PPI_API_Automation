// ENV=sb npx playwright test tests/api/phonepe/business/cardDetails.spec.ts
//
// Tests Steps 3 & 4 of the PhonePe Business API:
//   Step 3: GET /issuance/v1/extp/customer/{extCustomerRefNo}  — customer + all cards
//   Step 4: GET /issuance/v1/extp/card/{cardId}               — single card details
//
// Pre-requisites (from defaults.json):
//   DEFAULT_CARD_ID            — saved by cardIssuance.spec.ts
//   DEFAULT_EXT_CUSTOMER_REF_NO — saved by cardIssuance.spec.ts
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
    isBizResponseSuccess,
    extractFirstCardFromCustomer,
} from './payloads';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe Business API — Card & Customer Details', () => {
    test.describe.configure({ mode: 'serial', timeout: 60000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;
    let cardId: string;
    let extCustomerRefNo: string;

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
        extCustomerRefNo = (defaults as any)['DEFAULT_EXT_CUSTOMER_REF_NO'];

        if (!cardId) {
            throw new Error(
                `DEFAULT_CARD_ID not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/business/cardIssuance.spec.ts first.`
            );
        }

        const businessHelper = new BusinessTokenHelper(request);
        otpToken = await businessHelper.fetchOtpToken(orgAdminMobile);
        console.log(`OTP session token obtained for mobile ${orgAdminMobile}`);

        // If extCustomerRefNo wasn't persisted yet, derive it by fetching card details first
        if (!extCustomerRefNo) {
            console.log(`DEFAULT_EXT_CUSTOMER_REF_NO missing — deriving from card details for cardId: ${cardId}`);
            const tempApiClient = new ApiClient(request);
            const tempBizApi = new PhonePeBusinessApi(tempApiClient);
            const cardResponse = await tempBizApi.getCardDetails(cardId, otpToken);
            if (cardResponse.status() === 200) {
                const cardBody = await cardResponse.json();
                extCustomerRefNo = cardBody.extCustomerRefNo ?? cardBody.extCardRefNo ?? null;
                if (extCustomerRefNo) {
                    console.log(`Derived extCustomerRefNo: ${extCustomerRefNo}`);
                    DefaultsManager.updateDefaults(ENV, {
                        DEFAULT_EXT_CUSTOMER_REF_NO: extCustomerRefNo,
                    } as any, 'phonepe');
                }
            }
        }

        if (!extCustomerRefNo) {
            throw new Error(
                `Could not determine extCustomerRefNo for env "${ENV}". ` +
                `Run tests/api/phonepe/business/cardIssuance.spec.ts to persist it.`
            );
        }
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        bizApi = new PhonePeBusinessApi(apiClient);
    });

    // ─── Step 3: Get Cardholder Status ───────────────────────────────────────

    test('Positive : should get customer status and all cards by extCustomerRefNo', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/extp/customer/${extCustomerRefNo}`,
            token: otpToken,
            payload: null,
        });

        const response = await bizApi.getCustomerStatus(extCustomerRefNo, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect(response.status()).toBe(200);
        expect(isBizResponseSuccess(body)).toBe(true);
        expect(body.extCustomerRefNo).toBe(extCustomerRefNo);
        expect(Array.isArray(body.cards)).toBe(true);
        expect(body.cards.length).toBeGreaterThan(0);

        const firstCard = extractFirstCardFromCustomer(body);
        expect(firstCard).toBeTruthy();
        expect(firstCard.cardId).toBeTruthy();
        expect(firstCard.cardStatus).toBeTruthy();

        console.log(`✅ Customer status — name: ${body.name}, customerId: ${body.customerId}`);
        console.log(`   extCustomerRefNo: ${body.extCustomerRefNo}, cards: ${body.cards.length}`);
        body.cards.forEach((card: any, i: number) => {
            console.log(`   [${i + 1}] cardId=${card.cardId} status=${card.cardStatus} last4=${card.last4Digits} kit=${card.kitNumber}`);
        });
    });

    // ─── Step 4: Get Card Details ─────────────────────────────────────────────

    test('Positive : should get card details by cardId', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/extp/card/${cardId}`,
            token: otpToken,
            payload: null,
        });

        const response = await bizApi.getCardDetails(cardId, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect(response.status()).toBe(200);
        expect(isBizResponseSuccess(body)).toBe(true);
        expect(body.cardId).toBe(cardId);
        expect(body.cardStatus).toBeTruthy();
        expect(body.last4Digits).toBeTruthy();
        expect(body.expiry).toBeTruthy();
        expect(Array.isArray(body.wallets)).toBe(true);

        console.log(`✅ Card details — cardId: ${body.cardId}`);
        console.log(`   extCardRefNo: ${body.extCardRefNo}, last4: ${body.last4Digits}`);
        console.log(`   status: ${body.cardStatus}, expiry: ${body.expiry}`);
        console.log(`   kitNumber: ${body.kitNumber}, prefix: ${body.prefix}`);
        if (body.wallets?.length) {
            body.wallets.forEach((w: any) => {
                console.log(`   wallet: ${w.walletName} (${w.walletId})`);
            });
        }
    });
});
