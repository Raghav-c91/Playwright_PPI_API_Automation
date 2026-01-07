//This test also adds Defaults in defaults.json file. The ids stored will be used if independent test cases run

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { OrgApi } from '../../../../apis/orgs';
import { CardProgramApi } from '../../../../apis/cardPrograms';
import { CardProgramWalletApi } from '../../../../apis/cardProgramWallets';
import { IssuerApprovalsApi } from '../../../../apis/issuerApprovals';
import { OrgMoneyLoadApi } from '../../../../apis/orgMoneyLoad';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import {
    ORG_ID,
    CARD_PROGRAM_ID,
    CARD_PROGRAM_WALLET_ID,
    setOrgId,
    setCardProgramId,
    setCardProgramWalletId,
} from '../../../../constants/csc/org.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildCscOrgPayload,
    buildCardProgramApprovalPayload,
    buildCardProgramPayload,
    buildCardProgramWalletPayload,
    buildOrgApprovalPayload,
    buildOrgMoneyLoadPayload,
    extractCardProgramId,
    extractOrgId,
    extractWalletId,
    extractOrgBalance,
} from './payloads';
import { DefaultsManager } from '../../../../utils/defaultsManager';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let orgApi: OrgApi;
let cardProgramApi: CardProgramApi;
let cardProgramWalletApi: CardProgramWalletApi;
let issuerApprovalsApi: IssuerApprovalsApi;
let orgMoneyLoadApi: OrgMoneyLoadApi;
let tokenDetails: LoginTokenDetails;
let orgApproved = false;
let cardProgramCreated = false;
let cardProgramWalletCreated = false;

test.describe('CSC Org API', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        orgApi = new OrgApi(apiClient);
        cardProgramApi = new CardProgramApi(apiClient);
        cardProgramWalletApi = new CardProgramWalletApi(apiClient);
        issuerApprovalsApi = new IssuerApprovalsApi(apiClient);
        orgMoneyLoadApi = new OrgMoneyLoadApi(apiClient);
    });

    test('should create CSC org successfully', async ({ }, testInfo) => {
        const payload = buildCscOrgPayload();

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
            DefaultsManager.updateDefaults(ENV, { DEFAULT_ORG_ID: createdOrgId }, 'csc');
            await testInfo.attach('created-org-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdOrgId, 'utf-8'),
            });
        }
    });

    test('should approve CSC org successfully', async ({ }, testInfo) => {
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

    test('should load money to CSC org successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        const payload = buildOrgMoneyLoadPayload(ORG_ID, '100000000');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/money/load',
            token: tokenDetails.token,
            payload,
            name: 'org-money-load-request-debug-log',
        });

        const response = await orgMoneyLoadApi.loadMoney(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'org-money-load-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        // Verify balance after money load
        const orgDetailsResponse = await orgApi.getOrgDetails(ORG_ID, tokenDetails.token);
        const orgDetailsBody = await safeParseBody(orgDetailsResponse);

        await attachJsonResponse(testInfo, {
            status: orgDetailsResponse.status(),
            headers: orgDetailsResponse.headers(),
            body: orgDetailsBody,
            name: 'org-details-after-load-response',
        });

        expect([200, 201, 202]).toContain(orgDetailsResponse.status());
        const balance = extractOrgBalance(orgDetailsBody, 'CSC');
        expect(balance).not.toBeNull();
        expect(balance).toBeGreaterThanOrEqual(100000000); // At least the amount we loaded
    });

    test('should create card program for CSC org successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        if (!orgApproved) {
            throw new Error('Org not approved. Run the org approval test first to set approval state.');
        }

        const payload = buildCardProgramPayload(ORG_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms',
            token: tokenDetails.token,
            payload,
            name: 'card-program-request-debug-log',
        });

        const response = await cardProgramApi.createCardProgram(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'card-program-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
        const createdCardProgramId = extractCardProgramId(body);
        if (createdCardProgramId) {
            setCardProgramId(createdCardProgramId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_CARD_PROGRAM_ID: createdCardProgramId }, 'csc');
            cardProgramCreated = true;
            await testInfo.attach('created-card-program-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdCardProgramId, 'utf-8'),
            });
        }
    });

    test('should approve card program successfully', async ({ }, testInfo) => {
        if (!CARD_PROGRAM_ID) {
            throw new Error('CARD_PROGRAM_ID not set. Run the card program creation test first to capture cardProgramId.');
        }

        if (!cardProgramCreated) {
            throw new Error('Card program not created. Run the card program creation test first.');
        }

        const payload = buildCardProgramApprovalPayload(CARD_PROGRAM_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/issuer/approvals',
            token: tokenDetails.token,
            payload,
            name: 'card-program-approval-request-debug-log',
        });

        const response = await issuerApprovalsApi.approveEntity(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'card-program-approval-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
    });

    test('should create wallet for card program successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        if (!CARD_PROGRAM_ID) {
            throw new Error('CARD_PROGRAM_ID not set. Run the card program creation test first to capture cardProgramId.');
        }

        if (!cardProgramCreated) {
            throw new Error('Card program not created. Run the card program creation test first.');
        }

        const payload = buildCardProgramWalletPayload(ORG_ID, CARD_PROGRAM_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms/wallets',
            token: tokenDetails.token,
            payload,
            name: 'card-program-wallet-request-debug-log',
        });

        const response = await cardProgramWalletApi.createWallet(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'card-program-wallet-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
        const createdWalletId = extractWalletId(body);
        if (createdWalletId) {
            setCardProgramWalletId(createdWalletId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_WALLET_ID: createdWalletId }, 'csc');
            cardProgramWalletCreated = true;
            await testInfo.attach('created-card-program-wallet-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdWalletId, 'utf-8'),
            });
        }
    });
    test('should create NO KYC NCMC card program for CSC org successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        if (!orgApproved) {
            throw new Error('Org not approved. Run the org approval test first to set approval state.');
        }

        const payload = buildCardProgramPayload(ORG_ID, true); // Pass true for isNcmc
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms',
            token: tokenDetails.token,
            payload,
            name: 'no-kyc-ncmc-card-program-request-debug-log',
        });

        const response = await cardProgramApi.createCardProgram(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'no-kyc-ncmc-card-program-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
        const createdCardProgramId = extractCardProgramId(body);
        if (createdCardProgramId) {
            // We don't overwrite the main 'CARD_PROGRAM_ID' constant to avoid affecting subsequent standard tests if they ran serially?
            // Actually, the standard card program test runs before this one in the file.
            // But let's just save it to defaults.
            DefaultsManager.updateDefaults(ENV, { DEFAULT_NO_KYC_NCMC_CARD_PROGRAM_ID: createdCardProgramId }, 'csc');

            await testInfo.attach('created-no-kyc-ncmc-card-program-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdCardProgramId, 'utf-8'),
            });

            // Auto-approve this program as well
            const approvalPayload = buildCardProgramApprovalPayload(createdCardProgramId);
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/issuer/approvals',
                token: tokenDetails.token,
                payload: approvalPayload,
                name: 'no-kyc-ncmc-card-program-approval-request-debug-log',
            });

            const approvalResponse = await issuerApprovalsApi.approveEntity(approvalPayload, tokenDetails.token);
            const approvalBody = await safeParseBody(approvalResponse);

            await attachJsonResponse(testInfo, {
                status: approvalResponse.status(),
                headers: approvalResponse.headers(),
                body: approvalBody,
                name: 'no-kyc-ncmc-card-program-approval-response-debug-log',
            });
            expect([200, 201, 202]).toContain(approvalResponse.status());

            // Fetch Card Program details to get the default NCMC Wallet ID
            console.log(`Fetching Card Program Details for NCMC Card Program ID: ${createdCardProgramId}`);
            const cpResponse = await cardProgramApi.getCardProgramDetails(createdCardProgramId, tokenDetails.token);
            const cpBody = await safeParseBody(cpResponse);

            expect([200, 201, 202]).toContain(cpResponse.status());

            if (cpBody.ncmcWallets && Array.isArray(cpBody.ncmcWallets) && cpBody.ncmcWallets.length > 0) {
                const ncmcWalletId = cpBody.ncmcWallets[0].appId;
                console.log(`Extracted NCMC Wallet ID from details: ${ncmcWalletId}`);
                // We might need to store this separately if needed, but for customer creation we likely need the normal wallet
            }

            // Create a Normal Wallet for this program (Required since onlyNCMC is false)
            const walletPayload = buildCardProgramWalletPayload(ORG_ID, createdCardProgramId);
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/orgs/cardPrograms/wallets',
                token: tokenDetails.token,
                payload: walletPayload,
                name: 'no-kyc-ncmc-normal-wallet-request-debug-log',
            });

            const walletResponse = await cardProgramWalletApi.createWallet(walletPayload, tokenDetails.token);
            const walletBody = await safeParseBody(walletResponse);

            await attachJsonResponse(testInfo, {
                status: walletResponse.status(),
                headers: walletResponse.headers(),
                body: walletBody,
                name: 'no-kyc-ncmc-normal-wallet-response-debug-log',
            });

            expect([200, 201, 202]).toContain(walletResponse.status());
            const createdWalletId = extractWalletId(walletBody);

            if (createdWalletId) {
                DefaultsManager.updateDefaults(ENV, { DEFAULT_NO_KYC_NCMC_WALLET_ID: createdWalletId }, 'csc');
                await testInfo.attach('created-no-kyc-ncmc-normal-wallet-id', {
                    contentType: 'text/plain',
                    body: Buffer.from(createdWalletId, 'utf-8'),
                });
            } else {
                console.warn(`Could not create normal wallet for NCMC Program: ${createdCardProgramId}`);
            }
        }
    });
});
