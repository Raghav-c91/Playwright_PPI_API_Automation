// ENV=sb npx playwright test tests/api/phonepe/business/instakitInventory.spec.ts
//
// Serial flow:
//   1. Fetch existing addresses → reuse first one, or create a new address
//   2. Create instakit inventory request
//   3. Fetch all inventories for card program (listing)
//   4. Poll inventory by ID until APPROVED
//   5. Pick first CREATED kit → save DEFAULT_KIT_NUMBER + DEFAULT_KIT_LAST4 to defaults.json
//
// Run this before cardIssuance.spec.ts so a fresh kit is always available.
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
    buildAddressPayload,
    buildInventoryPayload,
    extractAddressId,
    extractFirstAddressId,
    extractInventoryId,
    extractAvailableKit,
    isBizResponseSuccess,
} from './payloads';

const ENV = process.env.ENV || 'qa';

test.describe('PhonePe Business API — Instakit Inventory', () => {
    test.describe.configure({ mode: 'serial', timeout: 300000 });

    let apiClient: ApiClient;
    let bizApi: PhonePeBusinessApi;
    let otpToken: string;
    let addressId: string;
    let inventoryId: string;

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

    // ─── Step 12: Fetch existing addresses ───────────────────────────────────

    test('Positive : should fetch addresses and reuse existing, or note that none exist', async ({ }, testInfo) => {
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/address?page=1&perPage=25',
            token: otpToken,
            payload: null,
        });

        const response = await bizApi.listAddresses(otpToken, { page: 1, perPage: 25 });
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect(response.status()).toBe(200);

        const existingAddressId = extractFirstAddressId(body);
        if (existingAddressId) {
            addressId = existingAddressId;
            console.log(`Reusing existing addressId: ${addressId}`);
        } else {
            console.log('No existing addresses found — will create one in next test.');
        }
    });

    // ─── Step 11: Add address (only if none found above) ─────────────────────

    test('Positive : should add a business address for inventory (if not already present)', async ({ }, testInfo) => {
        if (addressId) {
            console.log(`Skipping address creation — already have addressId: ${addressId}`);
            return;
        }

        const payload = buildAddressPayload();

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/address',
            token: otpToken,
            payload,
        });

        const response = await bizApi.addAddress(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect([200, 201]).toContain(response.status());
        expect(isBizResponseSuccess(body)).toBe(true);

        const newAddressId = extractAddressId(body);
        expect(newAddressId).toBeTruthy();
        addressId = newAddressId!;

        console.log(`✅ Address created — addressId: ${addressId}`);
    });

    // ─── Step 8: Place inventory request ─────────────────────────────────────

    test('Positive : should place an instakit inventory request', async ({ }, testInfo) => {
        expect(addressId).toBeTruthy();

        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'];

        if (!cardProgramId) {
            throw new Error(
                `DEFAULT_CARD_PROGRAM_ID not found in phonepe defaults.json for env "${ENV}". ` +
                `Run tests/api/phonepe/orgs/orgs.spec.ts first.`
            );
        }

        const payload = buildInventoryPayload(cardProgramId, addressId);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/extp/instakit/inventory',
            token: otpToken,
            payload,
        });

        const response = await bizApi.createInventory(payload, otpToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect([200, 201]).toContain(response.status());
        expect(isBizResponseSuccess(body)).toBe(true);

        const newInventoryId = extractInventoryId(body);
        expect(newInventoryId).toBeTruthy();
        inventoryId = newInventoryId!;

        console.log(`✅ Inventory created — inventoryId: ${inventoryId}, kits: ${body.numberOfKits}`);
    });

    // ─── Step 10: List inventories for card program ───────────────────────────

    test('Positive : should list all inventory requests for the card program', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'];

        expect(cardProgramId).toBeTruthy();

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/extp/instakit/${cardProgramId}?page=1&perPage=25`,
            token: otpToken,
            payload: null,
        });

        const response = await bizApi.listInventoryByCardProgram(cardProgramId, otpToken, {
            page: 1,
            perPage: 25,
        });
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect(response.status()).toBe(200);
        expect(isBizResponseSuccess(body)).toBe(true);

        console.log(`Inventory list — total: ${body.totalRecords}, pages: ${body.totalPages}`);
        if (Array.isArray(body.instakitRequestList)) {
            body.instakitRequestList.forEach((item: any) => {
                console.log(`  [${item.id}] status=${item.inventoryStatus} kits=${item.kitQuantity}`);
            });
        }
    });

    // ─── Step 9: Poll inventory until APPROVED, then save a kit ──────────────

    test('Positive : should poll inventory by ID until APPROVED and save a kit to defaults', async ({ }, testInfo) => {
        expect(inventoryId).toBeTruthy();

        console.log(`Polling inventoryId: ${inventoryId} for APPROVED status...`);

        const maxAttempts = 20;
        const delayMs = 5000;
        let body: any = null;
        let approved = false;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            const response = await bizApi.getInventoryById(inventoryId, otpToken);
            body = await safeParseBody(response);

            console.log(`Attempt ${attempt}/${maxAttempts}: inventoryStatus=${body?.inventoryStatus}`);

            if (body?.inventoryStatus === 'APPROVED') {
                approved = true;

                await attachJsonResponse(testInfo, {
                    status: response.status(),
                    headers: response.headers(),
                    body,
                    name: 'inventory-approved-response',
                });

                break;
            }

            if (attempt < maxAttempts) {
                await new Promise(resolve => setTimeout(resolve, delayMs));
            }
        }

        if (!approved) {
            // Attach final state for debugging before failing
            const finalResponse = await bizApi.getInventoryById(inventoryId, otpToken);
            const finalBody = await safeParseBody(finalResponse);
            await attachJsonResponse(testInfo, {
                status: finalResponse.status(),
                headers: finalResponse.headers(),
                body: finalBody,
                name: 'inventory-final-state',
            });
            throw new Error(
                `Inventory ${inventoryId} did not reach APPROVED after ${maxAttempts} attempts. ` +
                `Last status: ${body?.inventoryStatus}. It may need manual approval in the dashboard.`
            );
        }

        // Extract a CREATED (un-issued) kit to use in cardIssuance.spec.ts
        const kit = extractAvailableKit(body);
        expect(kit).toBeTruthy();

        console.log(`✅ Found available kit — kitNumber: ${kit!.kitNumber}, last4: ${kit!.last4digits}`);

        DefaultsManager.updateDefaults(ENV, {
            DEFAULT_KIT_NUMBER: kit!.kitNumber,
            DEFAULT_KIT_LAST4: kit!.last4digits,
        } as any, 'phonepe');

        console.log(`✅ Saved DEFAULT_KIT_NUMBER and DEFAULT_KIT_LAST4 to defaults.json`);

        await testInfo.attach('saved-kit', {
            contentType: 'text/plain',
            body: Buffer.from(`kitNumber=${kit!.kitNumber} last4=${kit!.last4digits}`, 'utf-8'),
        });
    });
});
