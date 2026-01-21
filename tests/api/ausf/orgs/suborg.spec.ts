import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { OrgApi } from '../../../../apis/orgs';
import { CardProgramApi } from '../../../../apis/cardPrograms';
import { IssuerApprovalsApi } from '../../../../apis/issuerApprovals';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import {
    ORG_ID,
    CARD_PROGRAM_ID,
    SUB_ORG_ID,
    SUB_ORG_CLIENT_ID,
    setOrgId,
    setCardProgramId,
    setSubOrgId,
    setSubOrgClientId,
} from '../../../../constants/ausf/org.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildAusfSubOrgPayload,
    buildOrgApprovalPayload,
    extractOrgId,
    extractClientId,
} from './payloads';
import { DefaultsManager } from '../../../../utils/defaultsManager';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let orgApi: OrgApi;
let cardProgramApi: CardProgramApi;
let issuerApprovalsApi: IssuerApprovalsApi;
let tokenDetails: LoginTokenDetails;
let issuerToken: string;

test.describe('Sub-Org API', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

        const issuerTokenHelper = new IssuerTokenHelper(request);
        const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });
        issuerToken = issuerTokenDetails.token;

        // Load the parent ORG_ID and CARD_PROGRAM_ID from defaults.json if not already set
        if (!ORG_ID || !CARD_PROGRAM_ID) {
            const defaults = DefaultsManager.getDefaults(ENV, 'ausf');
            if (!ORG_ID && defaults.DEFAULT_ORG_ID) {
                setOrgId(defaults.DEFAULT_ORG_ID);
                console.log(`Loaded parent ORG_ID from defaults: ${defaults.DEFAULT_ORG_ID}`);
            }
            if (!CARD_PROGRAM_ID && defaults.DEFAULT_CARD_PROGRAM_ID) {
                setCardProgramId(defaults.DEFAULT_CARD_PROGRAM_ID);
                console.log(`Loaded CARD_PROGRAM_ID from defaults: ${defaults.DEFAULT_CARD_PROGRAM_ID}`);
            }
        }
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        orgApi = new OrgApi(apiClient);
        cardProgramApi = new CardProgramApi(apiClient);
        issuerApprovalsApi = new IssuerApprovalsApi(apiClient);
    });

    test('should create AUSF sub-org successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture parent orgId.');
        }

        const payload = buildAusfSubOrgPayload(ORG_ID);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/primary/saveSubOrgDetails',
            token: tokenDetails.token,
            payload,
        });

        const response = await orgApi.createSubOrg(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdSubOrgId = extractOrgId(body);
        if (createdSubOrgId) {
            setSubOrgId(createdSubOrgId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_SUB_ORG_ID: createdSubOrgId });
            await testInfo.attach('created-sub-org-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdSubOrgId, 'utf-8'),
            });
        }

        // Capture and store Client ID for sub-org
        const createdClientId = extractClientId(payload); // ClientID is in the payload sent
        if (createdClientId) {
            setSubOrgClientId(createdClientId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_SUB_ORG_CLIENT_ID: createdClientId });
            console.log(`Captured Sub-Org Client ID: ${createdClientId}`);
        } else {
            console.warn('Could not extract Client ID from sub-org payload');
        }
    });

    test('should approve AUSF sub-org successfully', async ({ }, testInfo) => {
        if (!SUB_ORG_ID) {
            throw new Error('SUB_ORG_ID not set. Run the sub-org creation test first to capture subOrgId.');
        }

        const payload = buildOrgApprovalPayload(SUB_ORG_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/issuer/approvals',
            token: tokenDetails.token,
            payload,
            name: 'sub-org-approval-request-debug-log',
        });

        const response = await issuerApprovalsApi.approveEntity(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'sub-org-approval-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
    });

    test('should get sub-org details successfully', async ({ }, testInfo) => {
        if (!SUB_ORG_ID) {
            throw new Error('SUB_ORG_ID not set. Run the sub-org creation test first.');
        }

        const response = await orgApi.getOrgDetails(SUB_ORG_ID, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'sub-org-details-response',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        // Verify sub-org has correct parent org reference
        const data = body as Record<string, any>;
        const org = data.org || data;
        if (org.parentOrgId) {
            expect(org.parentOrgId).toBe(ORG_ID);
        }
    });

    test('should fail when creating sub-org with duplicate Client ID', async ({ }, testInfo) => {
        if (!ORG_ID) {
            test.skip('Parent ORG_ID not set', () => { });
            return;
        }

        // Use the just captured SUB_ORG_CLIENT_ID or load from defaults
        let duplicateClientId: string | null | undefined = SUB_ORG_CLIENT_ID;
        if (!duplicateClientId) {
            const defaults = DefaultsManager.getDefaults(ENV, 'ausf');
            duplicateClientId = defaults.DEFAULT_SUB_ORG_CLIENT_ID;
        }

        if (!duplicateClientId) {
            console.warn('No existing SUB_ORG_CLIENT_ID found to test duplication. Skipping.');
            return;
        }

        console.log(`Testing duplicate sub-org creation with Client ID: ${duplicateClientId}`);

        const payload = buildAusfSubOrgPayload(ORG_ID);
        // Force duplicate Client ID
        if (payload.issuers && Array.isArray(payload.issuers) && payload.issuers.length > 0) {
            payload.issuers[0].clientId = duplicateClientId;
        }

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/primary/saveSubOrgDetails',
            token: tokenDetails.token,
            payload,
            name: 'duplicate-client-id-request'
        });

        const response = await orgApi.createSubOrg(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'duplicate-client-id-response'
        });

        // Expecting failure due to duplicate Client ID
        // Note: Accepting 400s or 500s as failure depending on API behavior
        expect(response.status()).not.toBe(200);
        expect(response.status()).not.toBe(201);
        expect(response.status()).not.toBe(202);

        if (body && typeof body === 'object') {
            console.log('Duplicate Client ID Error Response:', JSON.stringify(body));
        }
    });

    test('should associate card program with sub-org successfully', async ({ }, testInfo) => {
        if (!SUB_ORG_ID) {
            throw new Error('SUB_ORG_ID not set. Run the sub-org creation test first.');
        }

        if (!CARD_PROGRAM_ID) {
            throw new Error('CARD_PROGRAM_ID not set. Run the parent org card program creation test first.');
        }

        const payload = {
            orgId: SUB_ORG_ID,
            cardProgramId: CARD_PROGRAM_ID,
        };

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms/associate',
            token: tokenDetails.token,
            payload,
            name: 'card-program-associate-request-debug-log',
        });

        const response = await cardProgramApi.associateCardProgram(SUB_ORG_ID, CARD_PROGRAM_ID, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'card-program-associate-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
    });
});
