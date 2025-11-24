import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { CardholderApi } from '../../../../apis/cardholders';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { buildDemoTxnPayload, TXN_TYPES } from './payloadBuilder';
import { CARD_ID } from '../../../../constants/ausf/cardholder.constants';
import { safeParseBody } from '../../helpers/apiTestUtils';
import { FALLBACK_CARD_ID } from '../../../../constants/ausf/defaults';

let apiClient: ApiClient;
let tokenHelper: LoginTokenHelper;
let demoTransactionApi: DemoTransactionApi;
let tokenDetails: LoginTokenDetails;
let cardId: string;

test.describe('Demo Transactions API', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    tokenHelper = new LoginTokenHelper(request);

    tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

    // Use the cardholder ID produced by the first Cardholder API test only
    if (CARD_ID) {
      cardId = CARD_ID;
    } else {
      console.log('CARD_ID not set. Using FALLBACK_CARD_ID for demo transactions.');
      cardId = FALLBACK_CARD_ID;
    }
  });

  test.beforeEach(async ({ request }) => {
    apiClient = new ApiClient(request);
    demoTransactionApi = new DemoTransactionApi(apiClient);
  });

  test.beforeEach(async () => {
    // Brief wait to allow backend propagation after card creation (if needed)
    await new Promise((r) => setTimeout(r, 1500));
  });

  for (const txnType of TXN_TYPES) {
    test(`should perform ${txnType} transaction successfully`, async ({ }, testInfo) => {
      if (!cardId) {
        throw new Error('Card ID not available for transaction.');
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
