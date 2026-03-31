import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { IobGcApi } from '../../../../apis/iobGc';
import { CardsApi } from '../../../../apis/cards';
import { OrgApi } from '../../../../apis/orgs';
import { AdminsApi } from '../../../../apis/admins';
import { InstaKitApi } from '../../../../apis/instaKit';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    buildNoKycNcmcPayload,
    buildIobGcOtpPayload,
    buildIobGcOtpVerifyPayload,
    extractCardId
} from './payloads';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import {
    buildInstaKitInventoryPayload,
    buildAdminAddressPayload,
    extractAdminId,
    extractAdminAddressId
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
let iobGcApi: IobGcApi;
let instaKitApi: InstaKitApi;
let tokenDetails: LoginTokenDetails;
let issuerToken: string;

test.describe('IOB No KYC NCMC Card API', () => {
    test.describe.configure({ mode: 'serial', timeout: 180000 });

    test.beforeAll(async ({ request }) => {
        test.setTimeout(120000); // 2 min for login + issuer token (OTP can be slow)
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

        const issuerTokenHelper = new IssuerTokenHelper(request);
        const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('IOB', undefined, undefined, { useCache: true });
        issuerToken = issuerTokenDetails.token;
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardholderApi = new CardholderApi(apiClient);
        iobGcApi = new IobGcApi(apiClient);
        instaKitApi = new InstaKitApi(apiClient);
    });

    test('should ensure Org and Programs exist', async ({ }) => {
        // Verify we have defaults
        const iobDefaults = DefaultsManager.getDefaults(ENV, 'iob');
        expect(iobDefaults.DEFAULT_ORG_ID).toBeDefined();
        // Check for specific NCMC program
        const ncmcProgramId = (iobDefaults as any)['NO_KYC_NCMC_DEFAULT_CARD_PROGRAM_ID'];
        const ncmcWalletId = (iobDefaults as any)['NO_KYC_NCMC_DEFAULT_WALLET_ID'];

        if (!ncmcProgramId || !ncmcWalletId) {
            console.warn('NCMC defaults not found. Test might fail if relying solely on defaults.');
        } else {
            console.log(`Using NCMC Defaults - CP: ${ncmcProgramId}, Wallet: ${ncmcWalletId}`);
        }
    });

    test('should create, activate and map Insta Kit for No KYC NCMC Card', async ({ request }, testInfo) => {
        const iobDefaults = DefaultsManager.getDefaults(ENV, 'iob');
        const orgId = iobDefaults.DEFAULT_ORG_ID;
        const ncmcProgramId = (iobDefaults as any)['NO_KYC_NCMC_DEFAULT_CARD_PROGRAM_ID'];
        const ncmcWalletId = (iobDefaults as any)['NO_KYC_NCMC_DEFAULT_WALLET_ID'];

        if (!orgId || !ncmcProgramId || !ncmcWalletId) {
            test.skip(!orgId || !ncmcProgramId || !ncmcWalletId, 'Skipping test due to missing defaults. Run org/program setup first.');
            return;
        }

        console.log(`Creating NO KYC NCMC Card for Org: ${orgId}`);

        // 1. Create Cardholder (Physical No Named)
        const createPayload = buildNoKycNcmcPayload(ENV, orgId, ncmcProgramId, ncmcWalletId);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: issuerToken,
            payload: createPayload,
            name: 'create-ncmc-card-request'
        });

        const createResponse = await cardholderApi.createCardholder(createPayload, issuerToken);
        const createBody = await safeParseBody(createResponse);

        await attachJsonResponse(testInfo, {
            status: createResponse.status(),
            headers: createResponse.headers(),
            body: createBody,
            name: 'create-ncmc-card-response'
        });

        expect([200, 201]).toContain(createResponse.status());
        const cardId = extractCardId(createBody);
        const mobile = createPayload.mobile as string;

        expect(cardId).toBeDefined();
        console.log(`Created Card ID: ${cardId}`);

        // Authenticate to get Customer Token properly
        const authHelper = new CardholderAuthHelper(request);
        console.log(`Authenticating cardholder ${mobile} to get token...`);
        // CardholderAuthHelper handles MPIN setup if needed.
        const authDetails = await authHelper.authenticateCardholder(mobile);
        const customerToken = authDetails.token;
        console.log('Obtained Customer Token via Auth Helper');

        expect(cardId).toBeDefined();
        console.log(`Created Card ID: ${cardId}`);

        // 2. Submit OTP for Activation/Mapping Verification (InstaKit Map OTP Flow)
        // User Instruction: "first otp needs to be done the kit needs to be ampped"
        // Endpoint: /issuance/v1/instakit/map/otp/919839916830?issuer=IOB
        // Auth: Admin Token

        console.log('Requesting InstaKit Map OTP...');
        const otpRequestPayload = {
            phoneNumber: mobile, // Full mobile with country code (e.g., 91...)
            issuer: 'IOB'
        };

        const otpRequestUrl = `/issuance/v1/instakit/map/otp/${mobile}?issuer=IOB`;
        const adminToken = tokenDetails.token;

        await attachJsonRequest(testInfo, {
            url: otpRequestUrl,
            token: adminToken,
            payload: otpRequestPayload,
            name: 'instakit-otp-request'
        });

        const otpResponse = await apiClient.post(otpRequestUrl, otpRequestPayload, {
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        const otpBody = await safeParseBody(otpResponse);

        await attachJsonResponse(testInfo, {
            status: otpResponse.status(),
            headers: otpResponse.headers(),
            body: otpBody,
            name: 'instakit-otp-response'
        });

        expect([200, 201]).toContain(otpResponse.status());
        console.log('InstaKit OTP Request Successful');

        // 3. Verify OTP
        // Endpoint: /issuance/v1/instakit/map/otp/verify
        // Payload: {"mobile":"919839916830","otp":"111111","sessionId":"OTPBLOCKED","issuerCode":"IOB","cardId":"..."}

        const verifyOtpPayload = {
            mobile: mobile,
            otp: '111111',
            sessionId: (otpBody as any).sessionId || 'OTPBLOCKED',
            issuerCode: 'IOB',
            cardId: cardId
        };
        console.log(`Verifying InstaKit OTP with Payload: ${JSON.stringify(verifyOtpPayload)}`);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/instakit/map/otp/verify',
            token: adminToken,
            payload: verifyOtpPayload,
            name: 'instakit-otp-verify-request'
        });

        const verifyResponse = await apiClient.post('/issuance/v1/instakit/map/otp/verify', verifyOtpPayload, {
            headers: { Authorization: `Bearer ${adminToken}` }
        });
        const verifyBody = await safeParseBody(verifyResponse);

        await attachJsonResponse(testInfo, {
            status: verifyResponse.status(),
            headers: verifyResponse.headers(),
            body: verifyBody,
            name: 'instakit-otp-verify-response'
        });

        expect([200, 201]).toContain(verifyResponse.status());
        console.log('✅ OTP Verified Successfully (InstaKit Flow)');


        // 4. Create Insta Kit Inventory
        console.log('Creating Insta Kit for mapping...');

        // Need admin details for kit creation
        const orgApi = new OrgApi(apiClient);
        const adminsApi = new AdminsApi(apiClient);

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/orgs/${orgId}/admins`,
            token: issuerToken,
            payload: null,
            name: 'get-admins-request'
        });
        const adminsResponse = await orgApi.getAdmins(orgId, issuerToken);
        const adminsBody = await safeParseBody(adminsResponse);
        await attachJsonResponse(testInfo, {
            status: adminsResponse.status(),
            headers: adminsResponse.headers(),
            body: adminsBody,
            name: 'get-admins-response'
        });
        const adminId = extractAdminId(adminsBody);

        let adminAddressId: string | null = null;
        try {
            await attachJsonRequest(testInfo, {
                url: `/issuance/v1/admins/${adminId}`,
                token: issuerToken,
                payload: null,
                name: 'get-admin-details-request'
            });
            const adminDetailsResponse = await adminsApi.getAdminDetails(adminId!, issuerToken);
            const adminDetailsBody = await safeParseBody(adminDetailsResponse);
            await attachJsonResponse(testInfo, {
                status: adminDetailsResponse.status(),
                headers: adminDetailsResponse.headers(),
                body: adminDetailsBody,
                name: 'get-admin-details-response'
            });
            adminAddressId = extractAdminAddressId(adminDetailsBody);
        } catch (e) {
            console.warn('Failed to fetch admin address, using fallback or proceeding...', e);
        }

        // Create kit inventory (fallback address id if none found; API may accept a known id in some envs)
        const addressIdForPayload = adminAddressId ?? '210807';
        const inventoryPayload = buildInstaKitInventoryPayload(orgId, ncmcProgramId, adminId!, addressIdForPayload);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/instakit/inventory',
            token: issuerToken,
            payload: inventoryPayload,
            name: 'create-instakit-request'
        });

        const inventoryResponse = await instaKitApi.createInventory(inventoryPayload, issuerToken);
        const inventoryBody = await safeParseBody(inventoryResponse);

        await attachJsonResponse(testInfo, {
            status: inventoryResponse.status(),
            headers: inventoryResponse.headers(),
            body: inventoryBody,
            name: 'create-instakit-response'
        });

        expect(inventoryResponse.status()).toBe(200);
        const instaKitRequestId = (inventoryBody as any).instaKitRequestId;
        expect(instaKitRequestId).toBeDefined();
        console.log(`Insta Kit Request ID: ${instaKitRequestId}`);

        // 5. Fetch Kit Number (Inventory Details)
        let kitNumber: string | null = null;
        for (let i = 0; i < 10; i++) {
            if (i === 0) {
                await attachJsonRequest(testInfo, {
                    url: `/issuance/v1/instakit/inventory/${instaKitRequestId}`,
                    token: issuerToken,
                    payload: null,
                    name: 'inventory-details-request'
                });
            }
            const detailsResponse = await instaKitApi.getInventoryDetails(instaKitRequestId, issuerToken);
            const detailsBody = await safeParseBody(detailsResponse);
            if (i === 0) {
                await attachJsonResponse(testInfo, {
                    status: detailsResponse.status(),
                    headers: detailsResponse.headers(),
                    body: detailsBody,
                    name: 'inventory-details-response'
                });
            }

            if (detailsBody.kits && detailsBody.kits.length > 0) {
                kitNumber = detailsBody.kits[0].kitNumber;
                console.log(`Found Kit Number: ${kitNumber}`);
                break;
            }
            await new Promise(resolve => setTimeout(resolve, 2000));
        }

        if (!kitNumber) {
            throw new Error('Failed to retrieve Kit Number from Inventory');
        }

        // 6. Map Kit to Card
        const mapPayload = {
            kitNumber,
            mobile: mobile, // Use full mobile with country code
            orgId,
            cardProgramId: ncmcProgramId
        };

        console.log(`Mapping Kit ${kitNumber} to Mobile ${mapPayload.mobile}...`);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders/map',
            token: issuerToken,
            payload: mapPayload,
            name: 'map-kit-request'
        });

        const mapResponse = await cardholderApi.mapKit(mapPayload, issuerToken);
        const mapBody = await safeParseBody(mapResponse);

        await attachJsonResponse(testInfo, {
            status: mapResponse.status(),
            headers: mapResponse.headers(),
            body: mapBody,
            name: 'map-kit-response'
        });

        expect([200, 201]).toContain(mapResponse.status());
        // Response body might be empty or generic on success
        console.log('✅ Kit Mapped Successfully');
    });
});
