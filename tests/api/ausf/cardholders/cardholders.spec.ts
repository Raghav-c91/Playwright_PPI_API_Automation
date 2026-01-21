import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { CARD_ID, setCardId } from '../../../../constants/ausf/cardholder.constants';
import { buildCardholderPayload } from './payloadBuilder';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import { DefaultsManager } from '../../../../utils/defaultsManager';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let cardholderApi: CardholderApi;
let apiClient: ApiClient;
let tokenDetails: LoginTokenDetails;

const endpoint = '/issuance/v1/AUSF/cards';

test.describe('Cardholder API', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeAll(async ({ request }) => {
    tokenHelper = new LoginTokenHelper(request);
    tokenDetails = await tokenHelper.fetchLoginToken();
  });

  test.beforeEach(async ({ request }) => {
    apiClient = new ApiClient(request);
    cardholderApi = new CardholderApi(apiClient);
    // Load Default Client ID if not set
    const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
    const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
    if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
      setClientId(defaults.DEFAULT_CLIENT_ID);
    }
  });

  test('should create cardholder successfully', async ({ }, testInfo) => {
    const payload = buildCardholderPayload();
    await attachJsonRequest(testInfo, {
      url: '/issuance/v1/AUSF/cards',
      token: tokenDetails.token,
      payload,
    });

    const response = await cardholderApi.createAusfCardholder(payload as Record<string, any>, tokenDetails.token);
    const body = await safeParseBody(response);

    await attachJsonResponse(testInfo, {
      status: response.status(),
      headers: response.headers(),
      body,
      name: 'response-debug-log',
    });

    expect([200, 201, 202]).toContain(response.status());
    expect(body).toBeTruthy();
    expect(typeof body).toBe('object');

    const createdId: string | undefined = body?.cardId ?? body?.cardholderId;
    if (createdId) {
      setCardId(createdId);
      DefaultsManager.updateDefaults(ENV, { FALLBACK_CARD_ID: createdId }, 'ausf');
      await testInfo.attach('cardholder-id', {
        contentType: 'text/plain',
        body: Buffer.from(createdId, 'utf-8'),
      });
      expect(typeof createdId).toBe('string');
    }
  });

  test('should fail when mobile number is missing', async ({ }, testInfo) => {
    const payload = buildCardholderPayload(tokenDetails.orgId, { mobile: null });
    await attachJsonRequest(testInfo, {
      url: endpoint,
      token: tokenDetails.token,
      payload,
    });

    const response = await cardholderApi.createAusfCardholder(payload as Record<string, any>, tokenDetails.token);
    const body = await safeParseBody(response);

    await attachJsonResponse(testInfo, {
      status: response.status(),
      headers: response.headers(),
      body,
    });

    expect(response.status()).toBeGreaterThanOrEqual(400);
    expect(response.status()).toBeLessThan(500);
    expect(body).toHaveProperty('message');
  });

  test('should fail when CIF ID is missing', async ({ }, testInfo) => {
    const payload = buildCardholderPayload(tokenDetails.orgId, { cifId: null });
    await attachJsonRequest(testInfo, {
      url: endpoint,
      token: tokenDetails.token,
      payload,
    });

    const response = await cardholderApi.createAusfCardholder(payload as Record<string, any>, tokenDetails.token);
    const body = await safeParseBody(response);

    await attachJsonResponse(testInfo, {
      status: response.status(),
      headers: response.headers(),
      body,
    });

    expect(response.status()).toBeGreaterThanOrEqual(400);
    expect(response.status()).toBeLessThan(500);
    expect(body).toHaveProperty('message');
  });

  test.describe('Duplicate validations', () => {
    test('should prevent duplicate mobile number', async ({ }, testInfo) => {
      //test.fail(true, 'Known issue: API currently allows duplicate mobile numbers.');
      const duplicateMobile = TestDataGenerator.generateValidMobileNumber();

      const firstPayload = buildCardholderPayload(tokenDetails.orgId, { mobile: duplicateMobile });
      await attachJsonRequest(testInfo, {
        url: endpoint,
        token: tokenDetails.token,
        payload: firstPayload,
        name: 'initial-mobile-request-log',
      });
      const firstResponse = await cardholderApi.createAusfCardholder(firstPayload as Record<string, any>, tokenDetails.token);
      const firstBody = await safeParseBody(firstResponse);
      await attachJsonResponse(testInfo, {
        status: firstResponse.status(),
        headers: firstResponse.headers(),
        body: firstBody,
        name: 'initial-mobile-response-log',
      });

      // Keep latest created card ID available if needed
      if (firstResponse.ok() && firstBody?.cardholderId) setCardId(firstBody.cardholderId);

      // Wait 5 seconds for backend propagation
      console.log('Waiting 5 seconds before creating duplicate...');
      await new Promise(resolve => setTimeout(resolve, 5000));

      const duplicatePayload = buildCardholderPayload(tokenDetails.orgId, { mobile: duplicateMobile });
      await attachJsonRequest(testInfo, {
        url: endpoint,
        token: tokenDetails.token,
        payload: duplicatePayload,
        name: 'duplicate-mobile-request-log',
      });

      const duplicateResponse = await cardholderApi.createAusfCardholder(duplicatePayload as Record<string, any>, tokenDetails.token);
      const duplicateBody = await safeParseBody(duplicateResponse);

      await attachJsonResponse(testInfo, {
        status: duplicateResponse.status(),
        headers: duplicateResponse.headers(),
        body: duplicateBody,
        name: 'duplicate-mobile-response-log',
      });

      expect(duplicateResponse.status()).toBeGreaterThanOrEqual(400);
      expect(duplicateBody).toHaveProperty('message');
    });

    test('should prevent duplicate CIF ID', async ({ }, testInfo) => {
      //test.fail(true, 'Known issue: API currently allows duplicate CIF IDs.');
      const duplicateCifIdPayload = buildCardholderPayload(tokenDetails.orgId);

      await attachJsonRequest(testInfo, {
        url: endpoint,
        token: tokenDetails.token,
        payload: duplicateCifIdPayload,
        name: 'initial-cifid-request-log',
      });
      const firstResponse = await cardholderApi.createAusfCardholder(duplicateCifIdPayload as Record<string, any>, tokenDetails.token);
      const firstBody = await safeParseBody(firstResponse);
      await attachJsonResponse(testInfo, {
        status: firstResponse.status(),
        headers: firstResponse.headers(),
        body: firstBody,
        name: 'initial-cifid-response-log',
      });

      if (firstResponse.ok() && firstBody?.cardholderId) setCardId(firstBody.cardholderId);

      const duplicatePayload = buildCardholderPayload(tokenDetails.orgId, {
        cifId: duplicateCifIdPayload.cifId as string,
      });
      await attachJsonRequest(testInfo, {
        url: endpoint,
        token: tokenDetails.token,
        payload: duplicatePayload,
        name: 'duplicate-cifid-request-log',
      });

      const duplicateResponse = await cardholderApi.createAusfCardholder(duplicatePayload as Record<string, any>, tokenDetails.token);
      const duplicateBody = await safeParseBody(duplicateResponse);

      await attachJsonResponse(testInfo, {
        status: duplicateResponse.status(),
        headers: duplicateResponse.headers(),
        body: duplicateBody,
        name: 'duplicate-cifid-response-log',
      });

      expect(duplicateResponse.status()).toBeGreaterThanOrEqual(400);
      expect(duplicateBody).toHaveProperty('message');
    });

    test('should prevent duplicate mobile number and CIF ID together', async ({ }, testInfo) => {
      //test.fail(true, 'Known issue: API currently allows duplicate mobile + CIF combinations.');
      const duplicateMobile = TestDataGenerator.generateValidMobileNumber();
      const duplicateCifId = TestDataGenerator.generateRandomString(14);

      const initialPayload = buildCardholderPayload(tokenDetails.orgId, {
        mobile: duplicateMobile,
        cifId: duplicateCifId,
      });
      await attachJsonRequest(testInfo, {
        url: endpoint,
        token: tokenDetails.token,
        payload: initialPayload,
        name: 'initial-mobile-cif-request-log',
      });

      const initialResponse = await cardholderApi.createAusfCardholder(initialPayload as Record<string, any>, tokenDetails.token);
      const initialBody = await safeParseBody(initialResponse);
      await attachJsonResponse(testInfo, {
        status: initialResponse.status(),
        headers: initialResponse.headers(),
        body: initialBody,
        name: 'initial-mobile-cif-response-log',
      });

      if (initialResponse.ok() && initialBody?.cardholderId) setCardId(initialBody.cardholderId);

      // Wait 5 seconds for backend propagation
      console.log('Waiting 5 seconds before creating duplicate (Mobile + CIF)...');
      await new Promise(resolve => setTimeout(resolve, 5000));

      const duplicatePayload = buildCardholderPayload(tokenDetails.orgId, {
        mobile: duplicateMobile,
        cifId: duplicateCifId,
      });
      await attachJsonRequest(testInfo, {
        url: endpoint,
        token: tokenDetails.token,
        payload: duplicatePayload,
        name: 'duplicate-mobile-cif-request-log',
      });

      const duplicateResponse = await cardholderApi.createAusfCardholder(duplicatePayload as Record<string, any>, tokenDetails.token);
      const duplicateBody = await safeParseBody(duplicateResponse);
      await attachJsonResponse(testInfo, {
        status: duplicateResponse.status(),
        headers: duplicateResponse.headers(),
        body: duplicateBody,
        name: 'duplicate-mobile-cif-response-log',
      });

      expect(duplicateResponse.status()).toBeGreaterThanOrEqual(400);
      expect(duplicateBody).toHaveProperty('message');
    });
  });

  test.describe('KYC validations', () => {
    test('should fail when verifyOnType is duplicated', async ({ }, testInfo) => {
      const duplicateVerifyOnType = TestDataGenerator.generateRandomDigits(12);
      const kycOverrides = {
        response: 'KYC success',
        kycStatus: 'S',
        kycType: 'AUSF_FULL_KYC',
        kycMode: 'AADHAAR',
        verifyOnType: duplicateVerifyOnType,
      };

      const initialPayload = buildCardholderPayload(tokenDetails.orgId, {
        kyc: kycOverrides,
      });
      await attachJsonRequest(testInfo, {
        url: endpoint,
        token: tokenDetails.token,
        payload: initialPayload,
        name: 'initial-kyc-request-log',
      });

      const initialResponse = await cardholderApi.createAusfCardholder(initialPayload as Record<string, any>, tokenDetails.token);
      const initialBody = await safeParseBody(initialResponse);

      await attachJsonResponse(testInfo, {
        status: initialResponse.status(),
        headers: initialResponse.headers(),
        body: initialBody,
        name: 'initial-kyc-response-log',
      });

      expect(initialResponse.ok()).toBeTruthy();

      const duplicatePayload = buildCardholderPayload(tokenDetails.orgId, {
        kyc: {
          ...kycOverrides,
          verifyOnType: duplicateVerifyOnType,
        },
      });
      await attachJsonRequest(testInfo, {
        url: endpoint,
        token: tokenDetails.token,
        payload: duplicatePayload,
        name: 'duplicate-kyc-request-log',
      });

      const duplicateResponse = await cardholderApi.createAusfCardholder(duplicatePayload as Record<string, any>, tokenDetails.token);
      const duplicateBody = await safeParseBody(duplicateResponse);

      await attachJsonResponse(testInfo, {
        status: duplicateResponse.status(),
        headers: duplicateResponse.headers(),
        body: duplicateBody,
        name: 'duplicate-kyc-response-log',
      });

      expect(duplicateResponse.status()).toBe(400);
      expect(duplicateBody).toHaveProperty('message', 'Document already exists for another customer');
    });
  });
});
