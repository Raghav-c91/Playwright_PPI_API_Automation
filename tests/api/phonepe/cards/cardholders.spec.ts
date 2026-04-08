import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardsApi } from '../../../../apis/cards';
import { NcmcLoadApi } from '../../../../apis/ncmcLoad';
import { OrgApi } from '../../../../apis/orgs';
import { AdminsApi } from '../../../../apis/admins';
import { InstaKitApi } from '../../../../apis/instaKit';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { BusinessTokenHelper } from '../../../../utils/businessTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    PHONEPE_ADMIN_EMAIL,
    PHONEPE_ADMIN_PASSWORD,
} from '../../../../constants/issuer.constants';
import {
    buildPhonePeCardPayload,
    extractCardId,
    extractLast4Digits,
    extractKitLast4Digits,
    buildNcmcLoadPayload,
} from './payloads';
import { extractNcmcBalance } from '../../indianbank/cards/payloads';
import {
    buildInstaKitInventoryPayload,
    buildAdminAddressPayload,
    extractAdminId,
    extractAdminAddressId,
} from '../orgs/payloads';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let cardholderApi: CardholderApi;
let cardsApi: CardsApi;
let ncmcLoadApi: NcmcLoadApi;
let orgApi: OrgApi;
let adminsApi: AdminsApi;
let instaKitApi: InstaKitApi;
let tokenDetails: LoginTokenDetails;  // Admin token
let businessToken: string;            // Business token (JWT from apiKey + apiSecretKey)

test.describe('PhonePe Cardholders API', () => {
    test.describe.configure({ mode: 'serial', timeout: 180000 });

    test.beforeAll(async ({ request }) => {
        // Admin token
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(
            { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
            { useCache: true }
        );

        // Business token — generated from apiKey + apiSecretKey stored by orgs.spec.ts
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgId = defaults.DEFAULT_ORG_ID;
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        const existingApiKey = (defaults as any)['DEFAULT_API_KEY'];
        const existingApiSecretKey = (defaults as any)['DEFAULT_API_SECRET_KEY'];

        const businessHelper = new BusinessTokenHelper(request);
        const businessDetails = await businessHelper.fetchBusinessToken({
            orgId,
            orgAdminMobile,
            existingApiKey,
            existingApiSecretKey,
        });
        businessToken = businessDetails.token;
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardholderApi = new CardholderApi(apiClient);
        cardsApi = new CardsApi(apiClient);
        ncmcLoadApi = new NcmcLoadApi(apiClient);
        orgApi = new OrgApi(apiClient);
        adminsApi = new AdminsApi(apiClient);
        instaKitApi = new InstaKitApi(apiClient);
    });

    test('should verify PhonePe defaults exist', async ({ }) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        expect(defaults.DEFAULT_ORG_ID).toBeDefined();
        expect(defaults.DEFAULT_ORG_ID).toBeTruthy();

        const cpId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'];
        console.log(`Org: ${defaults.DEFAULT_ORG_ID}, CP: ${cpId}`);

        expect(cpId).toBeTruthy();
    });

    test('should create InstaKit and get kit number', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgId = defaults.DEFAULT_ORG_ID;
        const cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'];

        expect(orgId).toBeTruthy();
        expect(cardProgramId).toBeTruthy();

        console.log(`Creating InstaKit for Org: ${orgId}, CP: ${cardProgramId}`);

        // 1. Get Org Admins to find an Admin ID
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/orgs/${orgId}/admins`,
            token: businessToken,
            payload: null,
            name: 'get-org-admins-request',
        });

        const adminsResponse = await orgApi.getAdmins(orgId, businessToken);
        const adminsBody = await safeParseBody(adminsResponse);

        await attachJsonResponse(testInfo, {
            status: adminsResponse.status(),
            headers: adminsResponse.headers(),
            body: adminsBody,
            name: 'get-org-admins-response',
        });

        expect(adminsResponse.status()).toBe(200);
        const adminId = extractAdminId(adminsBody);
        expect(adminId).toBeTruthy();
        console.log(`Found Admin ID: ${adminId}`);

        // 2. Get Admin Details to find Address ID
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/admins/${adminId}`,
            token: businessToken,
            payload: null,
            name: 'get-admin-details-request',
        });

        const adminDetailsResponse = await adminsApi.getAdminDetails(adminId!, businessToken);
        const adminDetailsBody = await safeParseBody(adminDetailsResponse);

        await attachJsonResponse(testInfo, {
            status: adminDetailsResponse.status(),
            headers: adminDetailsResponse.headers(),
            body: adminDetailsBody,
            name: 'get-admin-details-response',
        });

        expect(adminDetailsResponse.status()).toBe(200);
        let adminAddressId = extractAdminAddressId(adminDetailsBody);

        // 3. If no address, create one
        if (!adminAddressId) {
            console.log('No address found for admin, creating one...');
            const addressPayload = buildAdminAddressPayload();

            await attachJsonRequest(testInfo, {
                url: `/issuance/v1/admins/${adminId}/address`,
                token: businessToken,
                payload: addressPayload,
                name: 'create-admin-address-request',
            });

            const addAddressResponse = await adminsApi.addAdminAddress(adminId!, addressPayload, businessToken);
            const addAddressBody = await safeParseBody(addAddressResponse);

            await attachJsonResponse(testInfo, {
                status: addAddressResponse.status(),
                headers: addAddressResponse.headers(),
                body: addAddressBody,
                name: 'create-admin-address-response',
            });

            expect(addAddressResponse.status()).toBe(200);

            // Re-fetch admin details to get the new address ID
            const updatedAdminDetailsResponse = await adminsApi.getAdminDetails(adminId!, businessToken);
            const updatedAdminDetailsBody = await safeParseBody(updatedAdminDetailsResponse);

            await attachJsonResponse(testInfo, {
                status: updatedAdminDetailsResponse.status(),
                headers: updatedAdminDetailsResponse.headers(),
                body: updatedAdminDetailsBody,
                name: 'get-updated-admin-details-response',
            });

            expect(updatedAdminDetailsResponse.status()).toBe(200);
            adminAddressId = extractAdminAddressId(updatedAdminDetailsBody);
        }

        expect(adminAddressId).toBeTruthy();
        console.log(`Using Admin Address ID: ${adminAddressId}`);

        // 4. Create InstaKit Inventory
        const inventoryPayload = buildInstaKitInventoryPayload(
            orgId,
            cardProgramId,
            adminId!,
            adminAddressId!
        );

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/instakits/inventory',
            token: businessToken,
            payload: inventoryPayload,
            name: 'instakit-inventory-request',
        });

        const inventoryResponse = await instaKitApi.createInventory(inventoryPayload, businessToken);
        const inventoryBody = await safeParseBody(inventoryResponse);

        await attachJsonResponse(testInfo, {
            status: inventoryResponse.status(),
            headers: inventoryResponse.headers(),
            body: inventoryBody,
            name: 'instakit-inventory-response',
        });

        expect(inventoryResponse.status()).toBe(200);
        const instaKitRequestId = (inventoryBody as any).instaKitRequestId;
        expect(instaKitRequestId).toBeTruthy();
        console.log(`InstaKit Request ID: ${instaKitRequestId}`);

        // 5. Poll for Kit Number from inventory details
        let kitNumber: string | null = null;
        let kitLast4: string | null = null;
        for (let i = 0; i < 10; i++) {
            const detailsResponse = await instaKitApi.getInventoryDetails(instaKitRequestId, businessToken);
            const detailsBody = await safeParseBody(detailsResponse);

            if (detailsBody.kits && detailsBody.kits.length > 0) {
                const kit = detailsBody.kits[0];
                kitNumber = kit.kitNumber;
                kitLast4 = extractKitLast4Digits(kit);
                console.log(`Found Kit Number: ${kitNumber}, Last4: ${kitLast4}`);

                await attachJsonResponse(testInfo, {
                    status: detailsResponse.status(),
                    headers: detailsResponse.headers(),
                    body: detailsBody,
                    name: 'instakit-inventory-details',
                });

                break;
            }
            console.log(`Attempt ${i + 1}: Waiting for kit number...`);
            await new Promise(resolve => setTimeout(resolve, 2000));
        }

        if (!kitNumber) {
            throw new Error('Failed to retrieve Kit Number from InstaKit Inventory');
        }

        // Save kit number and last4 to defaults for use in cardholder creation
        const kitDefaults: Record<string, string> = { DEFAULT_KIT_NUMBER: kitNumber };
        if (kitLast4) {
            kitDefaults['DEFAULT_KIT_LAST4'] = kitLast4;
        }
        DefaultsManager.updateDefaults(ENV, kitDefaults as any, 'phonepe');

        await testInfo.attach('kit-number', {
            contentType: 'text/plain',
            body: Buffer.from(kitNumber, 'utf-8'),
        });

        console.log(`✅ InstaKit created. Kit Number: ${kitNumber}`);
    });

    test('should create PhonePe cardholder successfully', async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgId = defaults.DEFAULT_ORG_ID;
        const cardProgramId = (defaults as any)['DEFAULT_CARD_PROGRAM_ID'];
        const walletId = (defaults as any)['DEFAULT_WALLET_ID'] || '';
        const kitNumber = (defaults as any)['DEFAULT_KIT_NUMBER'];
        const last4Digits = (defaults as any)['DEFAULT_KIT_LAST4'] || '';

        expect(orgId).toBeTruthy();
        expect(cardProgramId).toBeTruthy();
        expect(kitNumber).toBeTruthy();
        expect(last4Digits).toBeTruthy();

        console.log(`Creating PhonePe Card - Org: ${orgId}, CP: ${cardProgramId}, Kit: ${kitNumber}, Last4: ${last4Digits}`);

        const payload = buildPhonePeCardPayload(orgId, cardProgramId, walletId, kitNumber, last4Digits);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: tokenDetails.token,                  // Admin token
            payload,
            name: 'create-phonepe-card-request',
        });

        const response = await cardholderApi.createCardholder(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'create-phonepe-card-response',
        });

        expect([200, 201]).toContain(response.status());
        const cardId = extractCardId(body);
        expect(cardId).toBeTruthy();
        console.log(`✅ Created PhonePe Card ID: ${cardId}`);

        // Save card ID to defaults
        DefaultsManager.updateDefaults(ENV, { DEFAULT_CARD_ID: cardId! } as any, 'phonepe');

        // Poll for card readiness and capture last 4 digits
        console.log('Polling for card readiness...');
        let cardDetailsBody: any;
        let attempts = 0;
        const maxAttempts = 10;
        const delayMs = 2000;

        while (attempts < maxAttempts) {
            const detailsResponse = await cardsApi.fetchCardDetails(cardId!, businessToken);
            cardDetailsBody = await safeParseBody(detailsResponse);

            const last4 = extractLast4Digits(cardDetailsBody);
            console.log(`Attempt ${attempts + 1}: Status=${cardDetailsBody.status}, Last4=${last4}`);

            if (cardDetailsBody.status !== 'PENDING' && last4) {
                console.log(`✅ Card is ready. Last 4 digits: ${last4}`);

                // Save last 4 digits to defaults
                DefaultsManager.updateDefaults(ENV, { DEFAULT_CARD_LAST4: last4 } as any, 'phonepe');

                await testInfo.attach('card-last-4-digits', {
                    contentType: 'text/plain',
                    body: Buffer.from(last4, 'utf-8'),
                });

                break;
            }
            await new Promise(resolve => setTimeout(resolve, delayMs));
            attempts++;
        }

        if (attempts === maxAttempts) {
            console.warn(`Card still PENDING after ${maxAttempts} attempts. Proceeding without last4.`);
        }

        // Attach final card details
        await attachJsonResponse(testInfo, {
            status: 200,
            headers: {},
            body: cardDetailsBody,
            name: 'phonepe-card-details-final',
        });

        console.log(`Final Card Status: ${cardDetailsBody?.status}`);
    });

    // ─── NCMC load via demoNcmcMoneyLoad ─────────────────────────────────────────

    test(`should load ₹100 to NCMC card via demoNcmcMoneyLoad`, async ({ }, testInfo) => {
        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const cardId = (defaults as any)['DEFAULT_CARD_ID'];
        const loadAmount = '1000';

        if (!cardId) {
            throw new Error(`DEFAULT_CARD_ID not found in defaults.json for env "${ENV}". Run card creation first.`);
        }

        console.log(`\n=== Loading PhonePe NCMC Card ===`);
        console.log(`  Card ID : ${cardId}`);
        console.log(`  Amount  : ₹${loadAmount}`);
        console.log(`  API     : /issuance/v1/demoNcmcMoneyLoad`);

        // 1. Balance before
        const beforeResponse = await cardsApi.fetchCardDetails(cardId, businessToken);
        const beforeBody = await safeParseBody(beforeResponse);
        await attachJsonResponse(testInfo, {
            status: beforeResponse.status(),
            headers: beforeResponse.headers(),
            body: beforeBody,
            name: 'phonepe-ncmc-balance-before',
        });
        const balanceBefore = extractNcmcBalance(beforeBody);
        console.log(`  Balance before: ₹${balanceBefore}`);

        // 2. Load via demoNcmcMoneyLoad
        const payload = buildNcmcLoadPayload(cardId, loadAmount);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoNcmcMoneyLoad',
            token: tokenDetails.token, // Admin token
            payload,
            name: 'phonepe-ncmc-load-request',
        });

        const loadResponse = await ncmcLoadApi.loadNcmcCard(payload, tokenDetails.token);
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'phonepe-ncmc-load-response',
        });

        expect([200, 201, 202]).toContain(loadResponse.status());
        console.log(`  ✅ NCMC Load response: ${loadResponse.status()}`);

        // 3. Verify balance increased (Polling)
        let balanceAfter = balanceBefore;
        let retries = 10;
        console.log('  Polling for balance update...');

        while (retries > 0 && balanceAfter <= balanceBefore) {
            await new Promise(resolve => setTimeout(resolve, 3000));
            const afterResponse = await cardsApi.fetchCardDetails(cardId, businessToken);
            const afterBody = await safeParseBody(afterResponse);

            if (afterResponse.status() === 200) {
                balanceAfter = extractNcmcBalance(afterBody);
            }
            retries--;
        }

        console.log(`  Balance after : ₹${balanceAfter}`);
        expect(balanceAfter).toBeGreaterThan(balanceBefore);
        console.log(`  ✅ PhonePe NCMC loaded (₹${balanceBefore} → ₹${balanceAfter})`);
    });
});
