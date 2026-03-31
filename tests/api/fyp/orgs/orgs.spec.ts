// This test also adds Defaults in defaults.json file. The ids stored will be used if independent test cases run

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
    TCC_GPR_CARD_PROGRAM_ID,
    TCC_GIFT_CARD_PROGRAM_ID,
    setOrgId,
    setCardProgramId,
    setCardProgramWalletId,
    setTccGprCardProgramId,
    setTccGprWalletId,
    setTccGiftCardProgramId,
    setTccGiftWalletId,
} from '../../../../constants/fyp/org.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildFypOrgPayload,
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
let fypGprCreated = false;
let tccGprCreated = false;
let tccGiftCreated = false;

test.describe('FYP Org API', () => {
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

    test('Positive : should create FYP org successfully', async ({ }, testInfo) => {
        const payload = buildFypOrgPayload();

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
            DefaultsManager.updateDefaults(ENV, { DEFAULT_ORG_ID: createdOrgId }, 'fyp');
            await testInfo.attach('created-org-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdOrgId, 'utf-8'),
            });
        }
    });

    test('Positive : should approve FYP org successfully', async ({ }, testInfo) => {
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

    test('Positive : should load money to FYP org successfully', async ({ }, testInfo) => {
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

        const orgDetailsResponse = await orgApi.getOrgDetails(ORG_ID, tokenDetails.token);
        const orgDetailsBody = await safeParseBody(orgDetailsResponse);

        await attachJsonResponse(testInfo, {
            status: orgDetailsResponse.status(),
            headers: orgDetailsResponse.headers(),
            body: orgDetailsBody,
            name: 'org-details-after-load-response',
        });

        expect([200, 201, 202]).toContain(orgDetailsResponse.status());
        const balance = extractOrgBalance(orgDetailsBody, 'FYP');
        expect(balance).not.toBeNull();
        expect(balance).toBeGreaterThanOrEqual(100000000);
    });

    // ── FYP GPR Card Program ────────────────────────────────────────────────

    test('Positive : should create FYP GPR card program successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }
        if (!orgApproved) {
            throw new Error('Org not approved. Run the org approval test first.');
        }

        const payload = buildCardProgramPayload(ORG_ID, 'FYP_GPR');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms',
            token: tokenDetails.token,
            payload,
            name: 'fyp-gpr-card-program-request-debug-log',
        });

        const response = await cardProgramApi.createCardProgram(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'fyp-gpr-card-program-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdId = extractCardProgramId(body);
        if (createdId) {
            setCardProgramId(createdId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_CARD_PROGRAM_ID: createdId }, 'fyp');
            fypGprCreated = true;
            await testInfo.attach('created-fyp-gpr-card-program-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdId, 'utf-8'),
            });
        }
    });

    test('Positive : should approve FYP GPR card program successfully', async ({ }, testInfo) => {
        if (!CARD_PROGRAM_ID || !fypGprCreated) {
            throw new Error('FYP GPR card program not created. Run the card program creation test first.');
        }

        const payload = buildCardProgramApprovalPayload(CARD_PROGRAM_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/issuer/approvals',
            token: tokenDetails.token,
            payload,
            name: 'fyp-gpr-card-program-approval-request-debug-log',
        });

        const response = await issuerApprovalsApi.approveEntity(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'fyp-gpr-card-program-approval-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
    });

    test('Positive : should create wallet for FYP GPR card program successfully', async ({ }, testInfo) => {
        if (!ORG_ID || !CARD_PROGRAM_ID || !fypGprCreated) {
            throw new Error('FYP GPR card program not created. Run prior tests first.');
        }

        const payload = buildCardProgramWalletPayload(ORG_ID, CARD_PROGRAM_ID, 'fyp-gpr');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms/wallets',
            token: tokenDetails.token,
            payload,
            name: 'fyp-gpr-wallet-request-debug-log',
        });

        const response = await cardProgramWalletApi.createWallet(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'fyp-gpr-wallet-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdWalletId = extractWalletId(body);
        if (createdWalletId) {
            setCardProgramWalletId(createdWalletId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_WALLET_ID: createdWalletId }, 'fyp');
            await testInfo.attach('created-fyp-gpr-wallet-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdWalletId, 'utf-8'),
            });
        }
    });

    // ── TCC GPR Card Program ────────────────────────────────────────────────

    test('Positive : should create TCC GPR card program successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }
        if (!orgApproved) {
            throw new Error('Org not approved. Run the org approval test first.');
        }

        const payload = buildCardProgramPayload(ORG_ID, 'TCC_GPR');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms',
            token: tokenDetails.token,
            payload,
            name: 'tcc-gpr-card-program-request-debug-log',
        });

        const response = await cardProgramApi.createCardProgram(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'tcc-gpr-card-program-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdId = extractCardProgramId(body);
        if (createdId) {
            setTccGprCardProgramId(createdId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_TCC_GPR_CARD_PROGRAM_ID: createdId }, 'fyp');
            tccGprCreated = true;
            await testInfo.attach('created-tcc-gpr-card-program-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdId, 'utf-8'),
            });
        }
    });

    test('Positive : should approve TCC GPR card program successfully', async ({ }, testInfo) => {
        if (!TCC_GPR_CARD_PROGRAM_ID || !tccGprCreated) {
            throw new Error('TCC GPR card program not created. Run the card program creation test first.');
        }

        const payload = buildCardProgramApprovalPayload(TCC_GPR_CARD_PROGRAM_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/issuer/approvals',
            token: tokenDetails.token,
            payload,
            name: 'tcc-gpr-card-program-approval-request-debug-log',
        });

        const response = await issuerApprovalsApi.approveEntity(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'tcc-gpr-card-program-approval-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
    });

    test('Positive : should create wallet for TCC GPR card program successfully', async ({ }, testInfo) => {
        if (!ORG_ID || !TCC_GPR_CARD_PROGRAM_ID || !tccGprCreated) {
            throw new Error('TCC GPR card program not created. Run prior tests first.');
        }

        const payload = buildCardProgramWalletPayload(ORG_ID, TCC_GPR_CARD_PROGRAM_ID, 'tcc-gpr');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms/wallets',
            token: tokenDetails.token,
            payload,
            name: 'tcc-gpr-wallet-request-debug-log',
        });

        const response = await cardProgramWalletApi.createWallet(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'tcc-gpr-wallet-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdWalletId = extractWalletId(body);
        if (createdWalletId) {
            setTccGprWalletId(createdWalletId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_TCC_GPR_WALLET_ID: createdWalletId }, 'fyp');
            await testInfo.attach('created-tcc-gpr-wallet-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdWalletId, 'utf-8'),
            });
        }
    });

    // ── TCC Non-Static Gift Card Program ────────────────────────────────────

    test('Positive : should create TCC Non-Static Gift card program successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }
        if (!orgApproved) {
            throw new Error('Org not approved. Run the org approval test first.');
        }

        const payload = buildCardProgramPayload(ORG_ID, 'TCC_GIFT');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms',
            token: tokenDetails.token,
            payload,
            name: 'tcc-gift-card-program-request-debug-log',
        });

        const response = await cardProgramApi.createCardProgram(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'tcc-gift-card-program-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdId = extractCardProgramId(body);
        if (createdId) {
            setTccGiftCardProgramId(createdId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_TCC_GIFT_CARD_PROGRAM_ID: createdId }, 'fyp');
            tccGiftCreated = true;
            await testInfo.attach('created-tcc-gift-card-program-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdId, 'utf-8'),
            });
        }
    });

    test('Positive : should approve TCC Non-Static Gift card program successfully', async ({ }, testInfo) => {
        if (!TCC_GIFT_CARD_PROGRAM_ID || !tccGiftCreated) {
            throw new Error('TCC Gift card program not created. Run the card program creation test first.');
        }

        const payload = buildCardProgramApprovalPayload(TCC_GIFT_CARD_PROGRAM_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/issuer/approvals',
            token: tokenDetails.token,
            payload,
            name: 'tcc-gift-card-program-approval-request-debug-log',
        });

        const response = await issuerApprovalsApi.approveEntity(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'tcc-gift-card-program-approval-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
    });

    test('Positive : should create wallet for TCC Non-Static Gift card program successfully', async ({ }, testInfo) => {
        if (!ORG_ID || !TCC_GIFT_CARD_PROGRAM_ID || !tccGiftCreated) {
            throw new Error('TCC Gift card program not created. Run prior tests first.');
        }

        const payload = buildCardProgramWalletPayload(ORG_ID, TCC_GIFT_CARD_PROGRAM_ID, 'tcc-gift');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms/wallets',
            token: tokenDetails.token,
            payload,
            name: 'tcc-gift-wallet-request-debug-log',
        });

        const response = await cardProgramWalletApi.createWallet(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'tcc-gift-wallet-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdWalletId = extractWalletId(body);
        if (createdWalletId) {
            setTccGiftWalletId(createdWalletId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_TCC_GIFT_WALLET_ID: createdWalletId }, 'fyp');
            await testInfo.attach('created-tcc-gift-wallet-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdWalletId, 'utf-8'),
            });
        }
    });
});
