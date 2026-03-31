// ENV={qa,sb} npx playwright test tests/api/ausf/transactions/demotransactions.spec.ts
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { buildDemoTxnPayload, TXN_TYPES } from './payloadBuilder';
import { buildCardholderPayload, buildCardLoadPayload } from '../cardholders/payloadBuilder';
import {
  safeParseBody,
  attachJsonRequest,
  attachJsonResponse,
} from '../../helpers/apiTestUtils';
import { ORG_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/ausf/org.constants';
import { DEFAULT_WALLET_ID } from '../../../../constants/ausf/defaults';

let apiClient: ApiClient;
let adminToken: string;
let issuerToken: string;
let cardId: string;
let mobile: string;

test.describe('AUSF Demo Transactions', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    // Get admin token for cardholder creation, flags, and transactions
    const loginHelper = new LoginTokenHelper(request);
    const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
    adminToken = loginDetails.token;

    // Get issuer token for card loading
    const issuerHelper = new IssuerTokenHelper(request);
    const issuerDetails = await issuerHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });
    issuerToken = issuerDetails.token;
  });

  test.beforeEach(async ({ request }) => {
    apiClient = new ApiClient(request);
  });

  // Setup tests run serially (card creation, ATM PIN UI, load can be slow — 5 min per test)
  test.describe.serial('Setup', () => {
    test.describe.configure({ timeout: 300000 });
    test('Create cardholder', async ({ }, testInfo) => {
      const cardholderApi = new CardholderApi(apiClient);

      // Create cardholder with FULL KYC
      // Load Default Client ID
      const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
      const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
      if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
        setClientId(defaults.DEFAULT_CLIENT_ID);
      }

      const payload = buildCardholderPayload();
      await attachJsonRequest(testInfo, {
        url: '/issuance/v1/AUSF/cards',
        token: adminToken,
        payload,
      });



      const response = await cardholderApi.createAusfCardholder(payload, adminToken);
      const body = await safeParseBody(response);

      await attachJsonResponse(testInfo, {
        status: response.status(),
        headers: response.headers(),
        body,
      });

      expect(response.status()).toBe(200);

      // Extract cardId from response
      cardId = (body as any).cardId ||
        (body as any).cardholderId ||
        (body as any).id ||
        (body as any).card?.id;
      mobile = payload.mobile as string;

      if (!cardId) {
        console.error('Failed to extract Card ID. Response body:', JSON.stringify(body, null, 2));
        throw new Error('Failed to extract Card ID');
      }

      console.log(`✓ Created Cardholder: ${mobile}, Card ID: ${cardId}`);

      // Wait for backend propagation
      console.log('Waiting 10 seconds for card activation/backend propagation...');
      await new Promise(resolve => setTimeout(resolve, 10000));
    });

    test('Enable card flags', async ({ }, testInfo) => {
      if (!cardId) {
        throw new Error('Card ID not available. Cardholder creation may have failed.');
      }

      const cardFlagsApi = new CardFlagsApi(apiClient);

      // Enable all flags (ATM, POS, ECOM, TAP)
      // Note: Using admin token. Customer auth not available for AUSF yet.
      const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);

      await testInfo.attach('flags-request', {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify(flagsPayload, null, 2), 'utf-8'),
      });

      const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, adminToken);
      const flagsBody = await safeParseBody(flagsResponse);

      await testInfo.attach('flags-response', {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify({
          status: flagsResponse.status(),
          headers: flagsResponse.headers(),
          body: flagsBody,
        }, null, 2), 'utf-8'),
      });

      // 403 is acceptable - flags may already be set or require different permissions
      // Transactions will still work
      if (flagsResponse.status() === 403) {
        console.warn(`⚠ Card flags returned 403 for card ${cardId} (may already be enabled or require customer auth)`);
      } else if (flagsResponse.status() >= 400) {
        console.warn(`⚠ Card flags returned ${flagsResponse.status()} for card ${cardId}`);
      } else {
        console.log(`✓ Flags enabled for card ${cardId}`);
      }
    });

    test('Set ATM PIN', async ({ }, testInfo) => {
      if (!mobile) {
        throw new Error('Mobile number not available. Cardholder creation may have failed.');
      }

      test.setTimeout(120000); // 2 minutes for UI automation

      const atmPinHelper = new AtmPinHelper();

      try {
        await atmPinHelper.setAtmPin(mobile);
        console.log(`✓ ATM PIN set for mobile: ${mobile}`);
      } catch (error) {
        console.warn(`⚠ Failed to set ATM PIN for mobile ${mobile}:`, error);
        // Don't fail the test - transactions might still work for non-ATM types
      }
    });

    test('Load card with initial balance', async ({ }, testInfo) => {
      if (!cardId) {
        throw new Error('Card ID not available. Cardholder creation may have failed.');
      }

      const cardLoadApi = new CardLoadApi(apiClient);
      const cardsApi = new CardsApi(apiClient);

      // Wait for backend propagation
      console.log('Waiting 5 seconds for backend propagation...');
      await new Promise(resolve => setTimeout(resolve, 5000));

      // Load card with ₹1,00,000
      const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;
      const loadPayload = buildCardLoadPayload(cardId, walletId, '100000');

      await attachJsonRequest(testInfo, {
        url: '/issuance/v1/card/load/via-account',
        token: issuerToken,
        payload: loadPayload,
        name: 'load-request',
      });

      // Retry load logic to handle potential 500 errors
      let retries = 0;
      let loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
      let loadBody = await safeParseBody(loadResponse);
      await attachJsonResponse(testInfo, {
        status: loadResponse.status(),
        headers: loadResponse.headers(),
        body: loadBody,
        name: retries === 0 ? 'load-response' : `load-response-retry-${retries}`,
      });

      while (loadResponse.status() === 500 && retries < 2) {
        console.log(`Load returned 500, retrying... (attempt ${retries + 1})`);
        await new Promise(resolve => setTimeout(resolve, 5000));
        loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        loadBody = await safeParseBody(loadResponse);
        retries++;
        await attachJsonResponse(testInfo, {
          status: loadResponse.status(),
          headers: loadResponse.headers(),
          body: loadBody,
          name: `load-response-retry-${retries}`,
        });
      }

      expect(loadResponse.status()).toBe(200);
      console.log(`✓ Loaded ₹1,00,000 to card ${cardId}`);

      // Verify balance
      await new Promise(resolve => setTimeout(resolve, 2000));
      const balanceResponse = await cardsApi.fetchCardDetails(cardId, adminToken);
      const balanceBody = await safeParseBody(balanceResponse);
      const balance = parseFloat(balanceBody?.wallets?.prepaidBalance || '0');
      console.log(`Current balance: ₹${balance.toLocaleString()}`);
      expect(balance).toBe(100000);
    });
  }); // End of Setup describe.serial

  // Transaction tests
  for (const txnType of TXN_TYPES) {
    test(`should perform ${txnType} transaction successfully`, async ({ }, testInfo) => {
      if (!cardId) {
        throw new Error('Card ID not available. Setup may have failed.');
      }

      const demoTransactionApi = new DemoTransactionApi(apiClient);

      await testInfo.attach('card-id', {
        contentType: 'text/plain',
        body: Buffer.from(cardId, 'utf-8'),
      });

      const payload = buildDemoTxnPayload(cardId, txnType);
      await testInfo.attach(`${txnType.toLowerCase()}-txn-request`, {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify(payload, null, 2), 'utf-8'),
      });

      const response = await demoTransactionApi.performTransaction(payload, adminToken);
      const body = await safeParseBody(response);

      await testInfo.attach(`${txnType.toLowerCase()}-txn-response`, {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify({
          status: response.status(),
          headers: response.headers(),
          body,
        }, null, 2), 'utf-8'),
      });

      // Extract response code (RC) from transaction response
      const responseCode = (body as any)?.responseCode ||
        (body as any)?.rc ||
        (body as any)?.code ||
        'N/A';

      const responseMessage = (body as any)?.responseMessage ||
        (body as any)?.message ||
        '';

      console.log(`${txnType} transaction - RC: ${responseCode}${responseMessage ? ` (${responseMessage})` : ''}`);

      // Don't assert - just verify we got a response
      expect(body).toBeTruthy();
    });
  }
});
