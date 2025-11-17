import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../clients/apiClient';
import { LoginTokenHelper, LoginTokenDetails } from '../../../utils/loginTokenHelper';
import { CardholderApi } from '../../../apis/cardholders';
import { DemoTransactionApi } from '../../../apis/demoTransactions';
import { buildCardholderPayload } from '../cardholders/payloadBuilder';
import { CARD_ID } from '../../../constants/cardholder.constants';

const TXN_TYPES = ['ATM', 'ECOM', 'POS', 'TAP'] as const;
type TxnType = (typeof TXN_TYPES)[number];

let apiClient: ApiClient;
let tokenHelper: LoginTokenHelper;
let cardholderApi: CardholderApi;
let demoTransactionApi: DemoTransactionApi;
let tokenDetails: LoginTokenDetails;
let cardId: string;
let cardholderCreationError: string | null = null;

const endpoint = '/issuance/v1/demoTxn';

test.describe('Demo Transactions API', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    tokenHelper = new LoginTokenHelper(request);

    tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

    // Use the cardholder ID produced by the first Cardholder API test only
    if (CARD_ID) {
      cardId = CARD_ID;
      return;
    }

    cardholderCreationError = 'Cardholder ID not available. Ensure "should create a cardholder successfully" runs first.';
  });

  test.beforeEach(async ({ request }) => {
    apiClient = new ApiClient(request);
    demoTransactionApi = new DemoTransactionApi(apiClient);
  });

  test.beforeEach(async () => {
    if (!cardId && CARD_ID) cardId = CARD_ID;
    // Brief wait to allow backend propagation after card creation (if needed)
    await new Promise((r) => setTimeout(r, 1500));
  });

  for (const txnType of TXN_TYPES) {
    test(`should perform ${txnType} transaction successfully`, async ({}, testInfo) => {
      if (!cardId) {
        throw new Error(cardholderCreationError ?? 'Cardholder ID not available for transaction.');
      }

      await testInfo.attach('card-id', {
        contentType: 'text/plain',
        body: Buffer.from(cardId, 'utf-8'),
      });
      await testInfo.attach('authorization-header', {
        contentType: 'text/plain',
        body: Buffer.from(`Bearer ${tokenDetails.token ?? ''}`, 'utf-8'),
      });
      await testInfo.attach('login-token-header', {
        contentType: 'text/plain',
        body: Buffer.from(tokenDetails.token ?? '', 'utf-8'),
      });

      const payload = buildDemoTxnPayload(cardId, txnType);
      await testInfo.attach(`${txnType.toLowerCase()}-txn-request`, {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify(payload, null, 2), 'utf-8'),
      });

      const response = await demoTransactionApi.performTransaction(payload, tokenDetails.token);
      const body = await safeParseBody(response);

      await testInfo.attach(`${txnType.toLowerCase()}-txn-response`, {
        contentType: 'application/json',
        body: Buffer.from(JSON.stringify({
          status: response.status(),
          headers: response.headers(),
          body,
        }, null, 2), 'utf-8'),
      });

      expect([200, 201, 202]).toContain(response.status());
      expect(body).toBeTruthy();
    });
  }
});

function buildDemoTxnPayload(cardIdValue: string, txnType: TxnType) {
  return {
    cardId: cardIdValue,
    txnType,
    amount: '2',
    merchantName: 'AMAXON',
    merchantCity: 'ONLINE',
    merchantId: '1234',
    terminalId: '1234',
    merchantCategoryCode: '1234',
    pin: '0001',
  };
}

async function safeParseBody(response: import('@playwright/test').APIResponse) {
  try {
    return await response.json();
  } catch {
    try {
      return await response.text();
    } catch {
      return '<unreadable response body>';
    }
  }
}
