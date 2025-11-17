import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../clients/apiClient';
import { CardholderApi } from '../../../apis/cardholders';
import { LoginTokenHelper, LoginTokenDetails } from '../../../utils/loginTokenHelper';
import { CARD_ID, setCardId } from '../../../constants/cardholder.constants';
import { buildCardholderPayload } from './payloadBuilder';
import { TestDataGenerator } from '../../../utils/testDataGenerator';

let tokenHelper: LoginTokenHelper;
let cardholderApi: CardholderApi;
let apiClient: ApiClient;
let tokenDetails: LoginTokenDetails;

const endpoint = '/issuance/v1/cardholders';

test.describe('Cardholder API', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    tokenHelper = new LoginTokenHelper(request);
    tokenDetails = await tokenHelper.fetchLoginToken();
  });

  test.beforeEach(async ({ request }) => {
    apiClient = new ApiClient(request);
    cardholderApi = new CardholderApi(apiClient);
  });

  test('should create a cardholder successfully', async ({}, testInfo) => {
    const payload = buildCardholderPayload(tokenDetails.orgId);
    await attachRequestDetails(testInfo, tokenDetails.token, payload, 'request-debug-log');

    const response = await cardholderApi.createCardholder(payload as Record<string, any>, tokenDetails.token);
    const body = await safeParseBody(response);

    await attachResponseDetails(testInfo, response.status(), response.headers(), body, 'response-debug-log');

    expect([200, 201, 202]).toContain(response.status());
    expect(body).toBeTruthy();
    expect(typeof body).toBe('object');

    const createdId: string | undefined = body?.cardId ?? body?.cardholderId;
    if (createdId) {
      setCardId(createdId);
      await testInfo.attach('cardholder-id', {
        contentType: 'text/plain',
        body: Buffer.from(createdId, 'utf-8'),
      });
      expect(typeof createdId).toBe('string');
    }
  });

  test('should fail when mobile number is missing', async ({}, testInfo) => {
    const payload = buildCardholderPayload(tokenDetails.orgId, { mobile: null });
    await attachRequestDetails(testInfo, tokenDetails.token, payload);

    const response = await cardholderApi.createCardholder(payload as Record<string, any>, tokenDetails.token);
    const body = await safeParseBody(response);

    await attachResponseDetails(testInfo, response.status(), response.headers(), body);

    expect(response.status()).toBeGreaterThanOrEqual(400);
    expect(response.status()).toBeLessThan(500);
    expect(body).toHaveProperty('message');
  });

  test('should fail when CIF ID is missing', async ({}, testInfo) => {
    const payload = buildCardholderPayload(tokenDetails.orgId, { cifId: null });
    await attachRequestDetails(testInfo, tokenDetails.token, payload);

    const response = await cardholderApi.createCardholder(payload as Record<string, any>, tokenDetails.token);
    const body = await safeParseBody(response);

    await attachResponseDetails(testInfo, response.status(), response.headers(), body);

    expect(response.status()).toBeGreaterThanOrEqual(400);
    expect(response.status()).toBeLessThan(500);
    expect(body).toHaveProperty('message');
  });

  test.describe('Duplicate validations', () => {
    test('should prevent duplicate mobile number', async ({}, testInfo) => {
      test.fail(true, 'Known issue: API currently allows duplicate mobile numbers.');
      const duplicateMobile = TestDataGenerator.generateValidMobileNumber();

      const firstPayload = buildCardholderPayload(tokenDetails.orgId, { mobile: duplicateMobile });
      await attachRequestDetails(testInfo, tokenDetails.token, firstPayload, 'initial-mobile-request-log');
      const firstResponse = await cardholderApi.createCardholder(firstPayload as Record<string, any>, tokenDetails.token);
      const firstBody = await firstResponse.json();
      await attachResponseDetails(
        testInfo,
        firstResponse.status(),
        firstResponse.headers(),
        firstBody,
        'initial-mobile-response-log'
      );

      // Keep latest created card ID available if needed
      if (firstResponse.ok() && firstBody?.cardholderId) setCardId(firstBody.cardholderId);

      const duplicatePayload = buildCardholderPayload(tokenDetails.orgId, { mobile: duplicateMobile });
      await attachRequestDetails(testInfo, tokenDetails.token, duplicatePayload, 'duplicate-mobile-request-log');

      const duplicateResponse = await cardholderApi.createCardholder(duplicatePayload as Record<string, any>, tokenDetails.token);
      const duplicateBody = await duplicateResponse.json();

      await attachResponseDetails(
        testInfo,
        duplicateResponse.status(),
        duplicateResponse.headers(),
        duplicateBody,
        'duplicate-mobile-response-log'
      );

      expect(duplicateResponse.status()).toBeGreaterThanOrEqual(400);
      expect(duplicateBody).toHaveProperty('message');
    });

    test('should prevent duplicate CIF ID', async ({}, testInfo) => {
      test.fail(true, 'Known issue: API currently allows duplicate CIF IDs.');
      const duplicateCifIdPayload = buildCardholderPayload(tokenDetails.orgId);

      await attachRequestDetails(testInfo, tokenDetails.token, duplicateCifIdPayload, 'initial-cifid-request-log');
      const firstResponse = await cardholderApi.createCardholder(duplicateCifIdPayload as Record<string, any>, tokenDetails.token);
      const firstBody = await firstResponse.json();
      await attachResponseDetails(
        testInfo,
        firstResponse.status(),
        firstResponse.headers(),
        firstBody,
        'initial-cifid-response-log'
      );

      if (firstResponse.ok() && firstBody?.cardholderId) setCardId(firstBody.cardholderId);

      const duplicatePayload = buildCardholderPayload(tokenDetails.orgId, {
        cifId: duplicateCifIdPayload.cifId as string,
      });
      await attachRequestDetails(testInfo, tokenDetails.token, duplicatePayload, 'duplicate-cifid-request-log');

      const duplicateResponse = await cardholderApi.createCardholder(duplicatePayload as Record<string, any>, tokenDetails.token);
      const duplicateBody = await duplicateResponse.json();

      await attachResponseDetails(
        testInfo,
        duplicateResponse.status(),
        duplicateResponse.headers(),
        duplicateBody,
        'duplicate-cifid-response-log'
      );

      expect(duplicateResponse.status()).toBeGreaterThanOrEqual(400);
      expect(duplicateBody).toHaveProperty('message');
    });

    test('should prevent duplicate mobile number and CIF ID together', async ({}, testInfo) => {
      test.fail(true, 'Known issue: API currently allows duplicate mobile + CIF combinations.');
      const duplicateMobile = TestDataGenerator.generateValidMobileNumber();
      const duplicateCifId = TestDataGenerator.generateRandomString(14);

      const initialPayload = buildCardholderPayload(tokenDetails.orgId, {
        mobile: duplicateMobile,
        cifId: duplicateCifId,
      });
      await attachRequestDetails(testInfo, tokenDetails.token, initialPayload, 'initial-mobile-cif-request-log');

      const initialResponse = await cardholderApi.createCardholder(initialPayload as Record<string, any>, tokenDetails.token);
      const initialBody = await initialResponse.json();
      await attachResponseDetails(
        testInfo,
        initialResponse.status(),
        initialResponse.headers(),
        initialBody,
        'initial-mobile-cif-response-log'
      );

      if (initialResponse.ok() && initialBody?.cardholderId) setCardId(initialBody.cardholderId);

      const duplicatePayload = buildCardholderPayload(tokenDetails.orgId, {
        mobile: duplicateMobile,
        cifId: duplicateCifId,
      });
      await attachRequestDetails(testInfo, tokenDetails.token, duplicatePayload, 'duplicate-mobile-cif-request-log');

      const duplicateResponse = await cardholderApi.createCardholder(duplicatePayload as Record<string, any>, tokenDetails.token);
      const duplicateBody = await duplicateResponse.json();
      await attachResponseDetails(
        testInfo,
        duplicateResponse.status(),
        duplicateResponse.headers(),
        duplicateBody,
        'duplicate-mobile-cif-response-log'
      );

      expect(duplicateResponse.status()).toBeGreaterThanOrEqual(400);
      expect(duplicateBody).toHaveProperty('message');
    });
  });
});

async function attachRequestDetails(
  testInfo: import('@playwright/test').TestInfo,
  token: string,
  payload: Record<string, unknown>,
  attachmentName = 'request-debug-log'
) {
  const baseURL = testInfo.project.use?.baseURL ?? process.env.BASE_URL ?? 'not-set';
  const debugLog = [
    `Request URL: ${baseURL}${endpoint}`,
    `Authorization Header: Bearer ${token.substring(0, 20)}...`,
    `Request Payload: ${JSON.stringify(payload, null, 2)}`,
  ].join('\n');

  await testInfo.attach(attachmentName, {
    contentType: 'text/plain',
    body: Buffer.from(debugLog, 'utf-8'),
  });
}

async function attachResponseDetails(
  testInfo: import('@playwright/test').TestInfo,
  status: number,
  headers: Record<string, string>,
  body: any,
  attachmentName = 'response-debug-log'
) {
  const debugLog = [
    `Response Status: ${status}`,
    `Response Headers: ${JSON.stringify(headers, null, 2)}`,
    `Response Body: ${JSON.stringify(body, null, 2)}`,
  ].join('\n');

  await testInfo.attach(attachmentName, {
    contentType: 'text/plain',
    body: Buffer.from(debugLog, 'utf-8'),
  });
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
