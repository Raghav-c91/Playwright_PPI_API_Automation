import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { OrgApi } from '../../../../apis/orgs';
import { CardProgramApi } from '../../../../apis/cardPrograms';
import { IssuerApprovalsApi } from '../../../../apis/issuerApprovals';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { BusinessTokenHelper } from '../../../../utils/businessTokenHelper';
import {
    ORG_ID,
    CARD_PROGRAM_ID,
    setOrgId,
    setCardProgramId,
    setCardProgramWalletId,
    setVanNumber,
} from '../../../../constants/phonepe/org.constants';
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
    buildPhonePeOrgPayload,
    buildOrgApprovalPayload,
    buildCardProgramPayload,
    buildCardProgramApprovalPayload,
    extractOrgId,
    extractCardProgramId,
    extractVanNumber,
} from './payloads';
import { DefaultsManager } from '../../../../utils/defaultsManager';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let orgApi: OrgApi;
let cardProgramApi: CardProgramApi;
let issuerApprovalsApi: IssuerApprovalsApi;
let tokenDetails: LoginTokenDetails;
let orgApproved = false;

test.describe('PhonePe Org API', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(
            { email: PHONEPE_ADMIN_EMAIL, password: PHONEPE_ADMIN_PASSWORD },
            { useCache: true }
        );
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        orgApi = new OrgApi(apiClient);
        cardProgramApi = new CardProgramApi(apiClient);
        issuerApprovalsApi = new IssuerApprovalsApi(apiClient);
    });

    test('should save PhonePe org details successfully', async ({ }, testInfo) => {
        const payload = buildPhonePeOrgPayload();

        // Store the VAN number from payload if available
        const vanFromPayload = payload.vanNumber as string;
        if (vanFromPayload) {
            setVanNumber(vanFromPayload);
        }

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/primary/saveOrgDetails',
            token: tokenDetails.token,
            payload,
        });

        const response = await orgApi.createOrg(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdOrgId = extractOrgId(body);
        if (createdOrgId) {
            setOrgId(createdOrgId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_ORG_ID: createdOrgId }, 'phonepe');
            await testInfo.attach('created-org-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdOrgId, 'utf-8'),
            });
        }

        // Store org admin mobile for business token generation
        const orgAdminMobile = (payload.admin as any).mobile;
        if (orgAdminMobile) {
            DefaultsManager.updateDefaults(ENV, { DEFAULT_ORG_ADMIN_MOBILE: orgAdminMobile } as any, 'phonepe');
            console.log(`Stored org admin mobile: ${orgAdminMobile}`);
        }

        // Also try to extract VAN from response (fallback)
        const vanFromResponse = extractVanNumber(body);
        if (vanFromResponse && !vanFromPayload) {
            setVanNumber(vanFromResponse);
        }
    });

    test('should approve PhonePe org successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        const payload = buildOrgApprovalPayload(ORG_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/issuer/approvals',
            token: tokenDetails.token,
            payload,
            name: 'org-approval-request-debug-log',
        });

        const response = await issuerApprovalsApi.approveEntity(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'org-approval-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
        orgApproved = true;
    });

    test('should create card program for PhonePe org successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        if (!orgApproved) {
            throw new Error('Org not approved. Run the org approval test first.');
        }

        const payload = buildCardProgramPayload(ORG_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms',
            token: tokenDetails.token,
            payload,
            name: 'card-program-request',
        });

        console.log(`Creating Card Program for PhonePe Org: ${ORG_ID}`);
        const response = await cardProgramApi.createCardProgram(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'card-program-response',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdCardProgramId = extractCardProgramId(body);
        if (createdCardProgramId) {
            setCardProgramId(createdCardProgramId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_CARD_PROGRAM_ID: createdCardProgramId }, 'phonepe');
            await testInfo.attach('created-card-program-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdCardProgramId, 'utf-8'),
            });
        }
    });

    test('should approve card program successfully', async ({ }, testInfo) => {
        if (!CARD_PROGRAM_ID) {
            throw new Error('CARD_PROGRAM_ID not set. Run the card program creation test first.');
        }

        const payload = buildCardProgramApprovalPayload(CARD_PROGRAM_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/issuer/approvals',
            token: tokenDetails.token,
            payload,
            name: 'card-program-approval-request',
        });

        console.log(`Approving Card Program ID: ${CARD_PROGRAM_ID}`);
        const response = await issuerApprovalsApi.approveEntity(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'card-program-approval-response',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
    });

    test('should generate business API credentials', async ({ request }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run previous tests first.');
        }

        const defaults = DefaultsManager.getDefaults(ENV, 'phonepe');
        const orgAdminMobile = (defaults as any)['DEFAULT_ORG_ADMIN_MOBILE'];
        if (!orgAdminMobile) {
            throw new Error('DEFAULT_ORG_ADMIN_MOBILE not found in defaults.json. Run org creation first.');
        }

        console.log(`Generating business token for org ${ORG_ID}, mobile ${orgAdminMobile}`);

        const businessHelper = new BusinessTokenHelper(request);
        const businessDetails = await businessHelper.fetchBusinessToken({
            orgId: ORG_ID,
            orgAdminMobile,
        });

        expect(businessDetails.token).toBeTruthy();
        expect(businessDetails.apiKey).toBeTruthy();
        expect(businessDetails.apiSecretKey).toBeTruthy();

        // Persist API credentials for use by downstream specs (cards, transactions)
        DefaultsManager.updateDefaults(ENV, {
            DEFAULT_API_KEY: businessDetails.apiKey,
            DEFAULT_API_SECRET_KEY: businessDetails.apiSecretKey,
        } as any, 'phonepe');

        console.log(`✅ Business API credentials saved`);
        console.log(`   API Key  : ${businessDetails.apiKey.substring(0, 12)}...`);
        console.log(`   User ID  : ${businessDetails.userId}`);

        await testInfo.attach('business-api-key', {
            contentType: 'text/plain',
            body: Buffer.from(businessDetails.apiKey, 'utf-8'),
        });
    });
});
