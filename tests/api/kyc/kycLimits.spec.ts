import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../clients/apiClient';
import { LoginTokenHelper, LoginTokenDetails } from '../../../utils/loginTokenHelper';
import { DemoTransactionApi } from '../../../apis/demoTransactions';
import { CardsApi } from '../../../apis/cards';
import { CardLoadApi } from '../../../apis/cardLoad';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../helpers/apiTestUtils';
import { CARD_ID } from '../../../constants/cardholder.constants';
import { CARD_PROGRAM_WALLET_ID } from '../../../constants/org.constants';
import { buildCardLoadPayload } from '../cardholders/payloadBuilder';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';
import {
  FALLBACK_CARD_ID,
  DEFAULT_WALLET_ID,
} from '../../../constants/defaults';

const DAILY_ECOM_LIMIT_COUNT = 25;
const TOTAL_LOAD_AMOUNT = 2600;
const DAILY_TXN_AMOUNT = 100;

function extractWalletIdFromCardDetails(cardData: Record<string, unknown>): string | null {
  const wallets = cardData.wallets as Record<string, unknown> | undefined;
  if (!wallets || typeof wallets !== 'object') {
    return null;
  }

  if (typeof wallets.walletId === 'string' && wallets.walletId.trim()) {
    return wallets.walletId;
  }

  const appBalances = wallets.appBalances as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(appBalances)) {
    for (const entry of appBalances) {
      if (entry && typeof entry === 'object') {
        const candidate =
          (entry.appId as string | undefined) ??
          (entry.walletId as string | undefined) ??
          (entry.accId as string | undefined);
        if (typeof candidate === 'string' && candidate.trim()) {
          return candidate;
        }
      }
    }
  }

  return null;
}

test.describe('KYC Daily Limit validation', () => {
  test.describe.configure({ mode: 'serial' });

  let tokenHelper: LoginTokenHelper;
  let tokenDetails: LoginTokenDetails;
  let apiClient: ApiClient;
  let demoTransactionApi: DemoTransactionApi;
  let cardsApi: CardsApi;
  let cardLoadApi: CardLoadApi;
  let resolvedWalletId: string | null = null;
  let initialPrepaidBalance: number | null = null;

  test.beforeAll(async ({ request }) => {
    tokenHelper = new LoginTokenHelper(request);
    tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
  });

  test.beforeEach(async ({ request }) => {
    apiClient = new ApiClient(request);
    demoTransactionApi = new DemoTransactionApi(apiClient);
    cardsApi = new CardsApi(apiClient);
    cardLoadApi = new CardLoadApi(apiClient);
  });

  test('should enforce daily transaction count for FULL_KYC ECOM operations', async ({ }, testInfo) => {
    const cardId = CARD_ID ?? FALLBACK_CARD_ID;
    if (!cardId) {
      throw new Error('Card ID not available for KYC limit validation.');
    }

    await testInfo.attach('kyc-limit-card-id', {
      contentType: 'text/plain',
      body: Buffer.from(cardId, 'utf-8'),
    });

    await attachJsonRequest(testInfo, {
      url: `/issuance/v1/cards/${cardId}`,
      token: tokenDetails.token,
      name: 'kyc-limit-initial-card-details-request',
    });

    const cardDetailsResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
    const cardDetailsBody = await safeParseBody(cardDetailsResponse);

    await attachJsonResponse(testInfo, {
      status: cardDetailsResponse.status(),
      headers: cardDetailsResponse.headers(),
      body: cardDetailsBody,
      name: 'kyc-limit-initial-card-details-response',
    });

    expect([200, 201, 202]).toContain(cardDetailsResponse.status());

    if (!cardDetailsBody || typeof cardDetailsBody !== 'object') {
      throw new Error('Unable to parse card details for wallet extraction.');
    }

    const cardDetailsData = cardDetailsBody as Record<string, unknown>;
    initialPrepaidBalance = Number((cardDetailsData.wallets as Record<string, unknown> | undefined)?.prepaidBalance ?? 0);
    if (Number.isNaN(initialPrepaidBalance)) {
      initialPrepaidBalance = 0;
    }

    const fallbackWalletFromConstants = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;
    const inferredWalletId = extractWalletIdFromCardDetails(cardDetailsData);
    resolvedWalletId = inferredWalletId ?? fallbackWalletFromConstants;

    if (!resolvedWalletId) {
      throw new Error('Wallet ID could not be determined for card load.');
    }

    await testInfo.attach('kyc-limit-wallet-id', {
      contentType: 'text/plain',
      body: Buffer.from(resolvedWalletId, 'utf-8'),
    });

    const loadPayload = buildCardLoadPayload(cardId, resolvedWalletId, TOTAL_LOAD_AMOUNT.toString());
    await attachJsonRequest(testInfo, {
      url: '/issuance/v1/card/load',
      token: tokenDetails.token,
      payload: loadPayload,
      name: 'kyc-limit-card-load-request',
    });

    const loadResponse = await cardLoadApi.loadCard(loadPayload, tokenDetails.token);
    const loadBody = await safeParseBody(loadResponse);

    await attachJsonResponse(testInfo, {
      status: loadResponse.status(),
      headers: loadResponse.headers(),
      body: loadBody,
      name: 'kyc-limit-card-load-response',
    });

    expect([200, 201, 202]).toContain(loadResponse.status());

    for (let attempt = 1; attempt <= DAILY_ECOM_LIMIT_COUNT; attempt++) {
      const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', DAILY_TXN_AMOUNT.toString());
      await testInfo.attach(`kyc-limit-ecom-txn-${attempt}-request`, {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify(txnPayload, null, 2), 'utf-8'),
      });

      const txnResponse = await demoTransactionApi.performTransaction(txnPayload as Record<string, unknown>, tokenDetails.token);
      const txnBody = await safeParseBody(txnResponse);

      await testInfo.attach(`kyc-limit-ecom-txn-${attempt}-response`, {
        contentType: 'application/json',
        body: Buffer.from(
          JSON.stringify(
            {
              status: txnResponse.status(),
              headers: txnResponse.headers(),
              body: txnBody,
            },
            null,
            2
          ),
          'utf-8'
        ),
      });

      expect([200, 201, 202]).toContain(txnResponse.status());
    }

    const overflowPayload = buildDemoTxnPayload(cardId, 'ECOM', DAILY_TXN_AMOUNT.toString());
    await testInfo.attach('kyc-limit-ecom-overflow-request', {
      contentType: 'application/json',
      body: Buffer.from(JSON.stringify(overflowPayload, null, 2), 'utf-8'),
    });

    const overflowResponse = await demoTransactionApi.performTransaction(overflowPayload as Record<string, unknown>, tokenDetails.token);
    const overflowBody = await safeParseBody(overflowResponse);

    await testInfo.attach('kyc-limit-ecom-overflow-response', {
      contentType: 'application/json',
      body: Buffer.from(
        JSON.stringify(
          {
            status: overflowResponse.status(),
            headers: overflowResponse.headers(),
            body: overflowBody,
          },
          null,
          2
        ),
        'utf-8'
      ),
    });

    const overflowStatus = overflowResponse.status();
    expect(overflowStatus).toBeGreaterThanOrEqual(400);
    expect(overflowStatus).toBeLessThan(500);

    if (typeof overflowBody === 'object' && overflowBody !== null) {
      const serialized = JSON.stringify(overflowBody).toLowerCase();
      expect(serialized).toContain('limit');
    }
  });

  test('should fetch card details and verify wallet balances', async ({ }, testInfo) => {
    const cardId = CARD_ID ?? FALLBACK_CARD_ID;
    if (!cardId) {
      throw new Error('Card ID not available for card details validation.');
    }

    await attachJsonRequest(testInfo, {
      url: `/issuance/v1/cards/${cardId}`,
      token: tokenDetails.token,
      name: 'card-details-request-debug-log',
    });

    const response = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
    const body = await safeParseBody(response);

    await attachJsonResponse(testInfo, {
      status: response.status(),
      headers: response.headers(),
      body,
      name: 'card-details-response-debug-log',
    });

    expect([200, 201, 202]).toContain(response.status());
    if (!body || typeof body !== 'object') {
      throw new Error('Card details response body is not an object.');
    }

    const cardData = body as Record<string, unknown>;
    expect(cardData.id).toBe(cardId);
    expect(cardData).toHaveProperty('status');
    expect(cardData).toHaveProperty('wallets');

    const wallets = cardData.wallets as Record<string, unknown> | undefined;
    if (!wallets || typeof wallets !== 'object') {
      throw new Error('Wallet information missing in card details.');
    }

    const prepaidBalance = (wallets as Record<string, unknown>).prepaidBalance;
    expect(prepaidBalance).not.toBeUndefined();
    const numericPrepaidBalance = Number(prepaidBalance);
    expect(Number.isNaN(numericPrepaidBalance)).toBe(false);

    const baseBalance = initialPrepaidBalance ?? 0;
    const expectedRemaining = baseBalance + TOTAL_LOAD_AMOUNT - DAILY_ECOM_LIMIT_COUNT * DAILY_TXN_AMOUNT;
    expect(numericPrepaidBalance).toBeCloseTo(expectedRemaining, 0);

    const appBalances = (wallets as Record<string, unknown>).appBalances as Array<Record<string, unknown>> | undefined;
    if (Array.isArray(appBalances)) {
      const matchingWallet = appBalances.find((entry) => {
        if (!entry || typeof entry !== 'object') {
          return false;
        }
        const record = entry as Record<string, unknown>;
        const ids = [record.cardId, record.accId, record.walletId, record.appId];
        return ids.some((value) => typeof value === 'string' && value.trim() === (resolvedWalletId ?? cardId));
      });
      expect(matchingWallet).toBeTruthy();
      if (matchingWallet) {
        expect(matchingWallet).toHaveProperty('balance');
        const walletBalance = Number(matchingWallet.balance);
        if (!Number.isNaN(walletBalance)) {
          expect(walletBalance).toBeCloseTo(expectedRemaining, 0);
        }
      }
    }
  });
});
