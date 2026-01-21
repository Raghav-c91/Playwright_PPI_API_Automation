import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { OrgApi } from '../../../../apis/orgs';
import { CardProgramApi } from '../../../../apis/cardPrograms';
import { CardProgramWalletApi } from '../../../../apis/cardProgramWallets';
import { IssuerApprovalsApi } from '../../../../apis/issuerApprovals';
import { CardholderApi } from '../../../../apis/cardholders';
import { OrgMoneyLoadApi } from '../../../../apis/orgMoneyLoad';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper, IssuerTokenDetails } from '../../../../utils/issuerTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import {
  ORG_ID,
  CARD_PROGRAM_ID,
  CARD_PROGRAM_WALLET_ID,
  setOrgId,
  setCardProgramId,
  setCardProgramWalletId,
} from '../../../../constants/ausf/org.constants';
import { CARD_ID, setCardId } from '../../../../constants/ausf/cardholder.constants';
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
  extractCardProgramId,
  extractOrgId,
  extractWalletId,
} from '../orgs/payloads';
import { buildCardholderPayload, buildCardLoadPayload } from '../cardholders/payloadBuilder';

test.describe('AUSF Setup Workflow', () => {
  test.describe.configure({ mode: 'serial', timeout: 180000 });

  let tokenHelper: LoginTokenHelper;
  let tokenDetails: LoginTokenDetails;
  let apiClient: ApiClient;
  let orgApi: OrgApi;
  let cardProgramApi: CardProgramApi;
  let cardProgramWalletApi: CardProgramWalletApi;
  let issuerApprovalsApi: IssuerApprovalsApi;
  let cardholderApi: CardholderApi;
  let orgMoneyLoadApi: OrgMoneyLoadApi;
  let cardLoadApi: CardLoadApi;
  let cardsApi: CardsApi;
  let cardFlagsApi: CardFlagsApi;
  let cardholderMobile: string | null = null;  // Store cardholder mobile for authentication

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
    cardholderApi = new CardholderApi(apiClient);
    orgMoneyLoadApi = new OrgMoneyLoadApi(apiClient);
    cardLoadApi = new CardLoadApi(apiClient);
    cardsApi = new CardsApi(apiClient);
    cardFlagsApi = new CardFlagsApi(apiClient);
  });

  test('should create AUSF org successfully', async ({ }, testInfo) => {
    const payload = buildAusfOrgPayload();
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
      await testInfo.attach('created-org-id', {
        contentType: 'text/plain',
        body: Buffer.from(createdOrgId, 'utf-8'),
      });
    } else {
      throw new Error('Org creation response missing orgId.');
    }
  });

  test('should approve AUSF org successfully', async ({ }, testInfo) => {
    if (!ORG_ID) {
      throw new Error('ORG_ID not set. Run the org creation step first.');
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
  });

  test('should load money to org successfully', async ({ }, testInfo) => {
    if (!ORG_ID) {
      throw new Error('ORG_ID not available for money load.');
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
  });

  test('should create card program for AUSF org successfully', async ({ }, testInfo) => {
    if (!ORG_ID) {
      throw new Error('ORG_ID not available for card program creation.');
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
      await testInfo.attach('created-card-program-id', {
        contentType: 'text/plain',
        body: Buffer.from(createdCardProgramId, 'utf-8'),
      });
    } else {
      throw new Error('Card program creation response missing cardProgramId.');
    }
  });

  test('should approve card program successfully', async ({ }, testInfo) => {
    if (!CARD_PROGRAM_ID) {
      throw new Error('CARD_PROGRAM_ID not available for approval.');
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

  test('should create wallet successfully', async ({ }, testInfo) => {
    if (!ORG_ID || !CARD_PROGRAM_ID) {
      throw new Error('ORG_ID or CARD_PROGRAM_ID not available for wallet creation.');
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

    const walletId = extractWalletId(body);
    if (walletId) {
      setCardProgramWalletId(walletId);
      await testInfo.attach('created-card-program-wallet-id', {
        contentType: 'text/plain',
        body: Buffer.from(walletId, 'utf-8'),
      });
    } else {
      throw new Error('Wallet creation response missing walletId.');
    }
  });


  test('should create cardholder successfully', async ({ }, testInfo) => {
    if (!ORG_ID || !CARD_PROGRAM_ID) {
      throw new Error('Org or card program identifiers unavailable for cardholder creation.');
    }

    // Ensure wallet exists (reuse if previously created)
    if (!CARD_PROGRAM_WALLET_ID) {
      const walletPayload = buildCardProgramWalletPayload(ORG_ID, CARD_PROGRAM_ID);
      await attachJsonRequest(testInfo, {
        url: '/issuance/v1/orgs/cardPrograms/wallets',
        token: tokenDetails.token,
        payload: walletPayload,
        name: 'card-program-wallet-request-debug-log',
      });

      const walletResponse = await cardProgramWalletApi.createWallet(walletPayload, tokenDetails.token);
      const walletBody = await safeParseBody(walletResponse);

      await attachJsonResponse(testInfo, {
        status: walletResponse.status(),
        headers: walletResponse.headers(),
        body: walletBody,
        name: 'card-program-wallet-response-debug-log',
      });

      expect([200, 201, 202]).toContain(walletResponse.status());
      const createdWalletId = extractWalletId(walletBody);
      if (createdWalletId) {
        setCardProgramWalletId(createdWalletId);
        await testInfo.attach('created-card-program-wallet-id', {
          contentType: 'text/plain',
          body: Buffer.from(createdWalletId, 'utf-8'),
        });
      } else {
        throw new Error('Wallet creation response missing walletId.');
      }
    }

    const cardholderPayload = buildCardholderPayload(ORG_ID ?? undefined);
    await attachJsonRequest(testInfo, {
      url: '/issuance/v1/cardholders',
      token: tokenDetails.token,
      payload: cardholderPayload,
      name: 'cardholder-request-debug-log',
    });

    const cardholderResponse = await cardholderApi.createAusfCardholder(cardholderPayload as Record<string, any>, tokenDetails.token);
    const cardholderBody = await safeParseBody(cardholderResponse);

    await attachJsonResponse(testInfo, {
      status: cardholderResponse.status(),
      headers: cardholderResponse.headers(),
      body: cardholderBody,
      name: 'cardholder-response-debug-log',
    });

    expect([200, 201, 202]).toContain(cardholderResponse.status());
    expect(cardholderBody).toBeTruthy();

    const createdCardholderId =
      (cardholderBody as Record<string, any>)?.cardholderId ??
      (cardholderBody as Record<string, any>)?.cardId;

    if (createdCardholderId) {
      setCardId(createdCardholderId);
      await testInfo.attach('created-cardholder-id', {
        contentType: 'text/plain',
        body: Buffer.from(createdCardholderId, 'utf-8'),
      });
    }

    // Extract mobile from the cardholder creation response to ensure correct association
    cardholderMobile = (cardholderBody as any).mobile || (cardholderPayload as any).mobile;
    if (cardholderMobile) {
      await testInfo.attach('cardholder-mobile', {
        contentType: 'text/plain',
        body: Buffer.from(cardholderMobile, 'utf-8'),
      });
    }
  });

  test('should enable all card flags successfully', async ({ request }, testInfo) => {
    if (!CARD_ID) {
      throw new Error('CARD_ID not available for enabling card flags.');
    }

    if (!cardholderMobile) {
      throw new Error('Cardholder mobile not available. Cardholder creation test must run first.');
    }

    //Authenticate cardholder to get token for card flags update
    const cardholderAuthHelper = new CardholderAuthHelper(request);

    // Ensure mobile has country code prefix (10 digits = no country code, 12 digits = has country code)
    const mobileWithCountryCode = cardholderMobile.length === 10
      ? `91${cardholderMobile}`
      : cardholderMobile;

    const cardholderAuth = await cardholderAuthHelper.authenticateCardholder(
      mobileWithCountryCode,
      '111111',  // mpin
      '111111',  // otp (if MPIN setup needed)
      { useCache: true }
    );

    const payload = CardFlagsApi.buildEnableAllFlagsPayload(CARD_ID);
    await attachJsonRequest(testInfo, {
      url: '/issuance/v1/cardholders/cards/v2/flags',
      token: cardholderAuth.token,
      payload,
      name: 'card-flags-update-request-debug-log',
    });

    const response = await cardFlagsApi.updateCardFlags(payload, cardholderAuth.token);
    const body = await safeParseBody(response);

    await attachJsonResponse(testInfo, {
      status: response.status(),
      headers: response.headers(),
      body,
      name: 'card-flags-update-response-debug-log',
    });

    expect([200, 201, 202]).toContain(response.status());
    expect(body).toBeTruthy();

    // Verify that flags were updated
    const responseBody = body as Record<string, any>;
    if (responseBody.cardFlags) {
      await testInfo.attach('updated-card-flags', {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify(responseBody.cardFlags, null, 2), 'utf-8'),
      });

      // Verify all flags are enabled
      expect(responseBody.cardFlags.ATM_ENABLED).toBe(true);
      expect(responseBody.cardFlags.POS_ENABLED).toBe(true);
      expect(responseBody.cardFlags.ECOM_ENABLED).toBe(true);
      expect(responseBody.cardFlags.CL_ENABLED).toBe(true);
    }
  });

  test('should set ATM PIN via customer portal', async ({ page }, testInfo) => {
    if (!CARD_ID) {
      throw new Error('CARD_ID not available for ATM PIN setup.');
    }

    if (!cardholderMobile) {
      throw new Error('Cardholder mobile not available. Cardholder creation test must run first.');
    }

    const atmPinHelper = new AtmPinHelper(process.env.ENV || 'sb');

    await testInfo.attach('atm-pin-setup-mobile', {
      contentType: 'text/plain',
      body: Buffer.from(cardholderMobile, 'utf-8'),
    });

    try {
      await atmPinHelper.setAtmPin(
        cardholderMobile,
        '111111', // MPIN
        '111111', // OTP
        '1111'    // ATM PIN
      );

      await testInfo.attach('atm-pin-setup-result', {
        contentType: 'text/plain',
        body: Buffer.from('ATM PIN set successfully', 'utf-8'),
      });
    } catch (error) {
      console.error('Failed to set ATM PIN:', error);
      throw error;
    }
  });

  test('should load card successfully', async ({ request }, testInfo) => {
    if (!CARD_ID) {
      throw new Error('CARD_ID not available for card load.');
    }

    if (!CARD_PROGRAM_WALLET_ID) {
      throw new Error('CARD_PROGRAM_WALLET_ID not available for card load.');
    }

    // Wait for card creation to propagate
    await new Promise((resolve) => setTimeout(resolve, 5000));

    // Fetch issuer token for card load operation using test's own request context
    const issuerTokenHelper = new IssuerTokenHelper(request);
    const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });

    const payload = buildCardLoadPayload(CARD_ID, CARD_PROGRAM_WALLET_ID, '100000');
    await attachJsonRequest(testInfo, {
      url: '/issuance/v1/card/load/via-account',
      token: issuerTokenDetails.token,  // Use issuer token for card load
      payload,
      name: 'card-load-request-debug-log',
    });

    const response = await cardLoadApi.loadCard(payload, issuerTokenDetails.token);  // Use issuer token
    const body = await safeParseBody(response);

    await attachJsonResponse(testInfo, {
      status: response.status(),
      headers: response.headers(),
      body,
      name: 'card-load-response-debug-log',
    });

    expect([200, 201, 202]).toContain(response.status());
    expect(body).toBeTruthy();

    // Verify card balance after load
    const cardDetailsResponse = await cardsApi.fetchCardDetails(CARD_ID, tokenDetails.token);
    const cardDetailsBody = await safeParseBody(cardDetailsResponse);

    await attachJsonResponse(testInfo, {
      status: cardDetailsResponse.status(),
      headers: cardDetailsResponse.headers(),
      body: cardDetailsBody,
      name: 'card-details-after-load-response',
    });

    expect([200, 201, 202]).toContain(cardDetailsResponse.status());

    // Validate wallet balance
    const wallets = (cardDetailsBody as any)?.wallets;
    if (Array.isArray(wallets) && wallets.length > 0) {
      const wallet = wallets.find((w: any) => w.walletId === CARD_PROGRAM_WALLET_ID);
      if (wallet) {
        const balance = parseFloat(wallet.balance || '0');
        expect(balance).toBeGreaterThanOrEqual(100000); // At least the amount we loaded
        await testInfo.attach('card-wallet-balance', {
          contentType: 'text/plain',
          body: Buffer.from(`Balance: ${balance}`, 'utf-8'),
        });
      }
    }
  });
});

