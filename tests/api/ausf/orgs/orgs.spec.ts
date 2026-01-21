//This test also adds Defaults in defaults.json file. The ids stored will be used if independant test cases runs

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { OrgApi } from '../../../../apis/orgs';
import { CardProgramApi } from '../../../../apis/cardPrograms';
import { CardProgramWalletApi } from '../../../../apis/cardProgramWallets';
import { IssuerApprovalsApi } from '../../../../apis/issuerApprovals';
import { OrgMoneyLoadApi } from '../../../../apis/orgMoneyLoad';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { AusfEcollectApi } from '../../../../apis/ausfEcollect';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import {
  ORG_ID,
  CARD_PROGRAM_ID,
  CARD_PROGRAM_WALLET_ID,
  VAN_NUMBER,
  CLIENT_ID,
  setOrgId,
  setCardProgramId,
  setCardProgramWalletId,
  setVanNumber,
  setClientId,
} from '../../../../constants/ausf/org.constants';
import { CARD_ID } from '../../../../constants/ausf/cardholder.constants';
import {
  attachJsonRequest,
  attachJsonResponse,
  safeParseBody,
} from '../../helpers/apiTestUtils';
import {
  buildAusfOrgPayload,
  buildCardProgramApprovalPayload,
  buildCardProgramPayload,
  buildCardProgramWalletPayload,
  buildOrgApprovalPayload,
  buildOrgMoneyLoadPayload,
  buildEcollectCallbackPayload,
  extractCardProgramId,
  extractOrgId,
  extractWalletId,
  extractVanNumber,
  extractOrgBalance,
  extractClientId,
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
let cardLoadApi: CardLoadApi;
let ausfEcollectApi: AusfEcollectApi;
let tokenDetails: LoginTokenDetails;
let issuerToken: string;
let orgApproved = false;
let cardProgramCreated = false;
let cardProgramWalletCreated = false;

test.describe('Org API', () => {
  test.describe.configure({ timeout: 120000 });

  test.beforeAll(async ({ request }) => {
    tokenHelper = new LoginTokenHelper(request);
    tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

    const issuerTokenHelper = new IssuerTokenHelper(request);
    const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });
    issuerToken = issuerTokenDetails.token;

    // Load defaults to ensure variables are set if tests are run individually or if state is lost
    const defaults = DefaultsManager.getDefaults(ENV, 'ausf');
    if (!ORG_ID && defaults.DEFAULT_ORG_ID) {
      setOrgId(defaults.DEFAULT_ORG_ID);
      orgApproved = true; // Assume approved if loading from defaults to allow subsequent tests to run
      console.log(`Loaded ORG_ID from defaults: ${defaults.DEFAULT_ORG_ID}`);
    }
    if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
      setClientId(defaults.DEFAULT_CLIENT_ID);
      console.log(`Loaded CLIENT_ID from defaults: ${defaults.DEFAULT_CLIENT_ID}`);
    }

    // Load VAN_NUMBER
    if (!VAN_NUMBER && defaults.DEFAULT_VAN_NUMBER) {
      setVanNumber(defaults.DEFAULT_VAN_NUMBER);
      console.log(`Loaded VAN_NUMBER from defaults: ${defaults.DEFAULT_VAN_NUMBER}`);
    }
    // Note: VAN_NUMBER might not be in defaults unless validly persisted separately, 
    // but typically we rely on the specific run's VAN. 
    // If needed we could persist DEFAULT_VAN_NUMBER but it's not currently standard.
  });

  test.beforeEach(async ({ request }) => {
    apiClient = new ApiClient(request);
    orgApi = new OrgApi(apiClient);
    cardProgramApi = new CardProgramApi(apiClient);
    cardProgramWalletApi = new CardProgramWalletApi(apiClient);
    issuerApprovalsApi = new IssuerApprovalsApi(apiClient);
    orgMoneyLoadApi = new OrgMoneyLoadApi(apiClient);
    cardLoadApi = new CardLoadApi(apiClient);
    ausfEcollectApi = new AusfEcollectApi(apiClient);
  });

  test('should create AUSF org successfully', async ({ }, testInfo) => {
    const payload = buildAusfOrgPayload();

    // Store the VAN number from payload for e-collect callback
    const vanFromPayload = payload.vanNumber as string;
    if (vanFromPayload) {
      setVanNumber(vanFromPayload);
      DefaultsManager.updateDefaults(ENV, { DEFAULT_VAN_NUMBER: vanFromPayload });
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
      DefaultsManager.updateDefaults(ENV, { DEFAULT_ORG_ID: createdOrgId });
      await testInfo.attach('created-org-id', {
        contentType: 'text/plain',
        body: Buffer.from(createdOrgId, 'utf-8'),
      });
    }

    // Extract and store Client ID from payload
    const clientId = extractClientId(payload);
    if (clientId) {
      setClientId(clientId);
      DefaultsManager.updateDefaults(ENV, { DEFAULT_CLIENT_ID: clientId });
      console.log(`Captured Client ID: ${clientId}`);
      await testInfo.attach('client-id', {
        contentType: 'text/plain',
        body: Buffer.from(clientId, 'utf-8'),
      });
    }

    // Also try to extract VAN from response (fallback)
    const vanFromResponse = extractVanNumber(body);
    if (vanFromResponse && !vanFromPayload) {
      setVanNumber(vanFromResponse);
      DefaultsManager.updateDefaults(ENV, { DEFAULT_VAN_NUMBER: vanFromResponse });
    }
  });



  test('should approve AUSF org successfully', async ({ }, testInfo) => {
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

  test('should load money to org successfully', async ({ }, testInfo) => {
    if (!ORG_ID) {
      throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
    }

    const payload = buildOrgMoneyLoadPayload(ORG_ID, '1000000');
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
    const balance = extractOrgBalance(orgDetailsBody);
    expect(balance).not.toBeNull();
    expect(balance).toBeGreaterThanOrEqual(1000000); // At least the amount we loaded
  });

  test('should load money to org via callback', async ({ }, testInfo) => {
    if (!VAN_NUMBER) {
      throw new Error('VAN_NUMBER not set. Run the org creation test first to capture VAN number.');
    }

    const payload = buildEcollectCallbackPayload(VAN_NUMBER, '10000');
    await attachJsonRequest(testInfo, {
      url: '/issuance/v1/ausf/ecollect/callback',
      token: issuerToken, // Using issuer token for authentication
      payload,
      name: 'ecollect-callback-request-debug-log',
    });

    const response = await ausfEcollectApi.triggerCallback(payload, issuerToken);
    const body = await safeParseBody(response);

    await attachJsonResponse(testInfo, {
      status: response.status(),
      headers: response.headers(),
      body,
      name: 'ecollect-callback-response-debug-log',
    });

    expect([200, 201, 202]).toContain(response.status());
    expect(body).toBeTruthy();
  });

  test('should verify org balance after loading via orgload and callback', async ({ }, testInfo) => {
    if (!ORG_ID) {
      throw new Error('ORG_ID not set. Run the org creation test first.');
    }

    const orgDetailsResponse = await orgApi.getOrgDetails(ORG_ID, tokenDetails.token);
    const orgDetailsBody = await safeParseBody(orgDetailsResponse);

    await attachJsonResponse(testInfo, {
      status: orgDetailsResponse.status(),
      headers: orgDetailsResponse.headers(),
      body: orgDetailsBody,
      name: 'org-details-after-ecollect-response',
    });

    expect([200, 201, 202]).toContain(orgDetailsResponse.status());

    // Poll for balance update with retries
    let balance: number | null = null;
    let retries = 5;
    while (retries > 0) {
      const orgDetailsResponseLoop = await orgApi.getOrgDetails(ORG_ID, tokenDetails.token);
      const orgDetailsBodyLoop = await safeParseBody(orgDetailsResponseLoop);
      balance = extractOrgBalance(orgDetailsBodyLoop);

      if (balance !== null && balance >= 1010000) {
        break;
      }

      console.log(`Waiting for org balance update... Current: ${balance}, Retries left: ${retries}`);
      await new Promise(resolve => setTimeout(resolve, 2000));
      retries--;
    }

    expect(balance).not.toBeNull();
    expect(balance).toBeGreaterThanOrEqual(1010000); // Previous load (1000000) + ecollect (10000)
  });

  test('should create card program for AUSF org successfully', async ({ }, testInfo) => {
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
      DefaultsManager.updateDefaults(ENV, { DEFAULT_CARD_PROGRAM_ID: createdCardProgramId });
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
      DefaultsManager.updateDefaults(ENV, { DEFAULT_WALLET_ID: createdWalletId });
      cardProgramWalletCreated = true;
      await testInfo.attach('created-card-program-wallet-id', {
        contentType: 'text/plain',
        body: Buffer.from(createdWalletId, 'utf-8'),
      });
    }
  });

  test('should fail when creating org with duplicate VAN Number', async ({ }, testInfo) => {
    // Attempt to reuse VAN_NUMBER usually set by previous test or loaded from defaults
    if (!VAN_NUMBER) {
      console.warn('No VAN_NUMBER available to test duplication. Skipping.');
      test.skip('No VAN_NUMBER available', () => { });
      return;
    }

    console.log(`Testing duplicate Org creation with VAN Number: ${VAN_NUMBER}`);

    const payload = buildAusfOrgPayload();
    // Force duplicate VAN Number
    payload.vanNumber = VAN_NUMBER;

    await attachJsonRequest(testInfo, {
      url: '/issuance/v1/orgs/primary/saveOrgDetails',
      token: tokenDetails.token,
      payload,
      name: 'duplicate-van-request'
    });

    const response = await orgApi.createOrg(payload, tokenDetails.token);
    const body = await safeParseBody(response);

    await attachJsonResponse(testInfo, {
      status: response.status(),
      headers: response.headers(),
      body,
      name: 'duplicate-van-response'
    });

    if (response.status() === 200 || response.status() === 201) {
      console.error(`ERROR: Duplicate VAN creation succeeded! VAN: ${VAN_NUMBER}`);
      console.error(`Response Body: ${JSON.stringify(body)}`);
    }

    // Expecting failure due to duplicate VAN
    expect(response.status()).not.toBe(200);
    expect(response.status()).not.toBe(201);
    expect(response.status()).not.toBe(202);

    if (body && typeof body === 'object') {
      console.log('Duplicate VAN Error Response:', JSON.stringify(body));
    }
  });

  test('should fail when creating org with duplicate Client ID', async ({ }, testInfo) => {
    // Attempt to reuse CLIENT_ID usually set by previous test or loaded from defaults
    // Note: If running independently without defaults, this might skip
    // Note: If running independently without defaults, this might skip
    let duplicateClientId: string | null | undefined = CLIENT_ID;
    if (!duplicateClientId) {
      const defaults = DefaultsManager.getDefaults(ENV, 'ausf');
      duplicateClientId = defaults.DEFAULT_CLIENT_ID;
    }

    if (!duplicateClientId) {
      console.warn('No CLIENT_ID available to test duplication. Skipping.');
      test.skip('No CLIENT_ID available', () => { });
      return;
    }

    console.log(`Testing duplicate Org creation with Client ID: ${duplicateClientId}`);

    const payload = buildAusfOrgPayload();
    // Force duplicate Client ID
    if (payload.issuers && Array.isArray(payload.issuers) && payload.issuers.length > 0) {
      payload.issuers[0].clientId = duplicateClientId;
    }

    await attachJsonRequest(testInfo, {
      url: '/issuance/v1/orgs/primary/saveOrgDetails',
      token: tokenDetails.token,
      payload,
      name: 'duplicate-client-id-request'
    });

    const response = await orgApi.createOrg(payload, tokenDetails.token);
    const body = await safeParseBody(response);

    await attachJsonResponse(testInfo, {
      status: response.status(),
      headers: response.headers(),
      body,
      name: 'duplicate-client-id-response'
    });

    // Expecting failure due to duplicate Client ID
    expect(response.status()).not.toBe(200);
    expect(response.status()).not.toBe(201);
    expect(response.status()).not.toBe(202);

    if (body && typeof body === 'object') {
      console.log('Duplicate Client ID Error Response:', JSON.stringify(body));
    }
  });
});