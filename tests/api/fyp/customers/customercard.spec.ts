// ENV={qa,sb} npx playwright test tests/api/fyp/customers/customercard.spec.ts
// Creates one customer per KYC type for FYP GPR and TCC GPR programs.
// Persists card IDs to constants/fyp/defaults.json for use by downstream tests.
// Pre-requisites: run tests/api/fyp/orgs/orgs.spec.ts first.

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    ORG_ID,
    CARD_PROGRAM_ID,
    CARD_PROGRAM_WALLET_ID,
    TCC_GPR_CARD_PROGRAM_ID,
    TCC_GPR_WALLET_ID,
} from '../../../../constants/fyp/org.constants';
import {
    setFypGprMinKycCardId,
    setFypGprFullKycCardId,
    setFypGprEkycCardId,
    setTccGprMinKycCardId,
    setTccGprFullKycCardId,
    setTccGprEkycCardId,
} from '../../../../constants/fyp/cardholder.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildFypCustomerPayload,
    buildFypCardholderPayload,
} from './payloads';
import { extractCardId, extractCustomerId } from '../orgs/payloads';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let customerApi: CustomerApi;
let customerKycApi: CustomerKycApi;
let cardholderApi: CardholderApi;
let tokenDetails: LoginTokenDetails;

// Resolved IDs (from runtime state or defaults.json)
let orgId: string;
let fypGprCardProgramId: string;
let fypGprWalletId: string;
let tccGprCardProgramId: string;
let tccGprWalletId: string;

test.describe('FYP Customer & Card Setup', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

        const defaults = DefaultsManager.getDefaults(ENV, 'fyp') as any;
        orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        fypGprCardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
        fypGprWalletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        tccGprCardProgramId = TCC_GPR_CARD_PROGRAM_ID || defaults.DEFAULT_TCC_GPR_CARD_PROGRAM_ID;
        tccGprWalletId = TCC_GPR_WALLET_ID || defaults.DEFAULT_TCC_GPR_WALLET_ID;

        if (!orgId) throw new Error('ORG_ID not found. Run fyp/orgs/orgs.spec.ts first.');
        if (!fypGprCardProgramId) throw new Error('FYP GPR CARD_PROGRAM_ID not found. Run fyp/orgs/orgs.spec.ts first.');
        if (!fypGprWalletId) throw new Error('FYP GPR WALLET_ID not found. Run fyp/orgs/orgs.spec.ts first.');
        if (!tccGprCardProgramId) throw new Error('TCC GPR CARD_PROGRAM_ID not found. Run fyp/orgs/orgs.spec.ts first.');
        if (!tccGprWalletId) throw new Error('TCC GPR WALLET_ID not found. Run fyp/orgs/orgs.spec.ts first.');
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        customerApi = new CustomerApi(apiClient);
        customerKycApi = new CustomerKycApi(apiClient);
        cardholderApi = new CardholderApi(apiClient);
    });

    // ── FYP GPR ─────────────────────────────────────────────────────────────

    test('Positive : FYP GPR Min KYC — should create customer, update KYC, and create card', async ({ }, testInfo) => {
        let mobile: string;
        let fullName: string;
        let email: string;

        await test.step('Create customer', async () => {
            const payload = buildFypCustomerPayload(orgId, fypGprCardProgramId);
            mobile = payload.mobile as string;
            fullName = payload.fullName as string;
            email = payload.email as string;

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/orgs/customers',
                token: tokenDetails.token,
                payload,
                name: 'fyp-gpr-min-customer-request',
            });
            const response = await customerApi.createCustomer(payload, tokenDetails.token);
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: 'fyp-gpr-min-customer-response',
            });
            expect(response.status()).toBe(200);

            const customerId = extractCustomerId(body);
            if (customerId) {
                await testInfo.attach('fyp-gpr-min-customer-id', {
                    contentType: 'text/plain',
                    body: Buffer.from(customerId, 'utf-8'),
                });
            }
        });

        await test.step('Update KYC to FYP_MINIMUM', async () => {
            const mobileWithCountry = mobile.length === 10 ? `91${mobile}` : mobile;
            const kycPayload = CustomerKycApi.buildFypKycPayload(mobileWithCountry, 'FYP_MINIMUM');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/customers/updateKYC',
                token: tokenDetails.token,
                payload: kycPayload,
                name: 'fyp-gpr-min-kyc-request',
            });
            const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
            const kycBody = await safeParseBody(kycResponse);
            await attachJsonResponse(testInfo, {
                status: kycResponse.status(),
                headers: kycResponse.headers(),
                body: kycBody,
                name: 'fyp-gpr-min-kyc-response',
            });
            expect([200, 201]).toContain(kycResponse.status());
        });

        await test.step('Create card', async () => {
            const cardPayload = buildFypCardholderPayload(orgId, fypGprCardProgramId, fypGprWalletId, fullName, mobile, email, 'FYP Min KYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: tokenDetails.token,
                payload: cardPayload,
                name: 'fyp-gpr-min-card-request',
            });
            const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
            const cardBody = await safeParseBody(cardResponse);
            await attachJsonResponse(testInfo, {
                status: cardResponse.status(),
                headers: cardResponse.headers(),
                body: cardBody,
                name: 'fyp-gpr-min-card-response',
            });
            expect([200, 201]).toContain(cardResponse.status());

            const cardId = extractCardId(cardBody);
            if (cardId) {
                setFypGprMinKycCardId(cardId);
                DefaultsManager.updateDefaults(ENV, { DEFAULT_FYP_GPR_MIN_KYC_CARD_ID: cardId }, 'fyp');
                await testInfo.attach('fyp-gpr-min-card-id', {
                    contentType: 'text/plain',
                    body: Buffer.from(cardId, 'utf-8'),
                });
            }
            expect(cardId).toBeTruthy();
        });
    });

    test('Positive : FYP GPR Full KYC — should create customer, update KYC, and create card', async ({ }, testInfo) => {
        let mobile: string;
        let fullName: string;
        let email: string;

        await test.step('Create customer', async () => {
            const payload = buildFypCustomerPayload(orgId, fypGprCardProgramId);
            mobile = payload.mobile as string;
            fullName = payload.fullName as string;
            email = payload.email as string;

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/orgs/customers',
                token: tokenDetails.token,
                payload,
                name: 'fyp-gpr-full-customer-request',
            });
            const response = await customerApi.createCustomer(payload, tokenDetails.token);
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: 'fyp-gpr-full-customer-response',
            });
            expect(response.status()).toBe(200);
        });

        await test.step('Update KYC to FYP_FULL_KYC', async () => {
            const mobileWithCountry = mobile.length === 10 ? `91${mobile}` : mobile;
            const kycPayload = CustomerKycApi.buildFypKycPayload(mobileWithCountry, 'FYP_FULL_KYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/customers/updateKYC',
                token: tokenDetails.token,
                payload: kycPayload,
                name: 'fyp-gpr-full-kyc-request',
            });
            const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
            const kycBody = await safeParseBody(kycResponse);
            await attachJsonResponse(testInfo, {
                status: kycResponse.status(),
                headers: kycResponse.headers(),
                body: kycBody,
                name: 'fyp-gpr-full-kyc-response',
            });
            expect([200, 201]).toContain(kycResponse.status());
        });

        await test.step('Create card', async () => {
            const cardPayload = buildFypCardholderPayload(orgId, fypGprCardProgramId, fypGprWalletId, fullName, mobile, email, 'FYP Full KYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: tokenDetails.token,
                payload: cardPayload,
                name: 'fyp-gpr-full-card-request',
            });
            const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
            const cardBody = await safeParseBody(cardResponse);
            await attachJsonResponse(testInfo, {
                status: cardResponse.status(),
                headers: cardResponse.headers(),
                body: cardBody,
                name: 'fyp-gpr-full-card-response',
            });
            expect([200, 201]).toContain(cardResponse.status());

            const cardId = extractCardId(cardBody);
            if (cardId) {
                setFypGprFullKycCardId(cardId);
                DefaultsManager.updateDefaults(ENV, { DEFAULT_FYP_GPR_FULL_KYC_CARD_ID: cardId }, 'fyp');
                await testInfo.attach('fyp-gpr-full-card-id', {
                    contentType: 'text/plain',
                    body: Buffer.from(cardId, 'utf-8'),
                });
            }
            expect(cardId).toBeTruthy();
        });
    });

    test('Positive : FYP GPR EKYC — should create customer, update KYC, and create card', async ({ }, testInfo) => {
        let mobile: string;
        let fullName: string;
        let email: string;

        await test.step('Create customer', async () => {
            const payload = buildFypCustomerPayload(orgId, fypGprCardProgramId);
            mobile = payload.mobile as string;
            fullName = payload.fullName as string;
            email = payload.email as string;

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/orgs/customers',
                token: tokenDetails.token,
                payload,
                name: 'fyp-gpr-ekyc-customer-request',
            });
            const response = await customerApi.createCustomer(payload, tokenDetails.token);
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: 'fyp-gpr-ekyc-customer-response',
            });
            expect(response.status()).toBe(200);
        });

        await test.step('Update KYC to FYP_E_KYC', async () => {
            const mobileWithCountry = mobile.length === 10 ? `91${mobile}` : mobile;
            const kycPayload = CustomerKycApi.buildFypKycPayload(mobileWithCountry, 'FYP_EKYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/customers/updateKYC',
                token: tokenDetails.token,
                payload: kycPayload,
                name: 'fyp-gpr-ekyc-kyc-request',
            });
            const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
            const kycBody = await safeParseBody(kycResponse);
            await attachJsonResponse(testInfo, {
                status: kycResponse.status(),
                headers: kycResponse.headers(),
                body: kycBody,
                name: 'fyp-gpr-ekyc-kyc-response',
            });
            expect([200, 201]).toContain(kycResponse.status());
        });

        await test.step('Create card', async () => {
            const cardPayload = buildFypCardholderPayload(orgId, fypGprCardProgramId, fypGprWalletId, fullName, mobile, email, 'FYP EKYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: tokenDetails.token,
                payload: cardPayload,
                name: 'fyp-gpr-ekyc-card-request',
            });
            const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
            const cardBody = await safeParseBody(cardResponse);
            await attachJsonResponse(testInfo, {
                status: cardResponse.status(),
                headers: cardResponse.headers(),
                body: cardBody,
                name: 'fyp-gpr-ekyc-card-response',
            });
            expect([200, 201]).toContain(cardResponse.status());

            const cardId = extractCardId(cardBody);
            if (cardId) {
                setFypGprEkycCardId(cardId);
                DefaultsManager.updateDefaults(ENV, { DEFAULT_FYP_GPR_EKYC_CARD_ID: cardId }, 'fyp');
                await testInfo.attach('fyp-gpr-ekyc-card-id', {
                    contentType: 'text/plain',
                    body: Buffer.from(cardId, 'utf-8'),
                });
            }
            expect(cardId).toBeTruthy();
        });
    });

    // ── TCC GPR ──────────────────────────────────────────────────────────────

    test('Positive : TCC GPR Min KYC — should create customer, update KYC, and create card', async ({ }, testInfo) => {
        let mobile: string;
        let fullName: string;
        let email: string;

        await test.step('Create customer', async () => {
            const payload = buildFypCustomerPayload(orgId, tccGprCardProgramId);
            mobile = payload.mobile as string;
            fullName = payload.fullName as string;
            email = payload.email as string;

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/orgs/customers',
                token: tokenDetails.token,
                payload,
                name: 'tcc-gpr-min-customer-request',
            });
            const response = await customerApi.createCustomer(payload, tokenDetails.token);
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: 'tcc-gpr-min-customer-response',
            });
            expect(response.status()).toBe(200);
        });

        await test.step('Update KYC to FYP_MINIMUM', async () => {
            const mobileWithCountry = mobile.length === 10 ? `91${mobile}` : mobile;
            const kycPayload = CustomerKycApi.buildFypKycPayload(mobileWithCountry, 'FYP_MINIMUM');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/customers/updateKYC',
                token: tokenDetails.token,
                payload: kycPayload,
                name: 'tcc-gpr-min-kyc-request',
            });
            const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
            const kycBody = await safeParseBody(kycResponse);
            await attachJsonResponse(testInfo, {
                status: kycResponse.status(),
                headers: kycResponse.headers(),
                body: kycBody,
                name: 'tcc-gpr-min-kyc-response',
            });
            expect([200, 201]).toContain(kycResponse.status());
        });

        await test.step('Create card', async () => {
            const cardPayload = buildFypCardholderPayload(orgId, tccGprCardProgramId, tccGprWalletId, fullName, mobile, email, 'TCC Min KYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: tokenDetails.token,
                payload: cardPayload,
                name: 'tcc-gpr-min-card-request',
            });
            const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
            const cardBody = await safeParseBody(cardResponse);
            await attachJsonResponse(testInfo, {
                status: cardResponse.status(),
                headers: cardResponse.headers(),
                body: cardBody,
                name: 'tcc-gpr-min-card-response',
            });
            expect([200, 201]).toContain(cardResponse.status());

            const cardId = extractCardId(cardBody);
            if (cardId) {
                setTccGprMinKycCardId(cardId);
                DefaultsManager.updateDefaults(ENV, { DEFAULT_TCC_GPR_MIN_KYC_CARD_ID: cardId }, 'fyp');
                await testInfo.attach('tcc-gpr-min-card-id', {
                    contentType: 'text/plain',
                    body: Buffer.from(cardId, 'utf-8'),
                });
            }
            expect(cardId).toBeTruthy();
        });
    });

    test('Positive : TCC GPR Full KYC — should create customer, update KYC, and create card', async ({ }, testInfo) => {
        let mobile: string;
        let fullName: string;
        let email: string;

        await test.step('Create customer', async () => {
            const payload = buildFypCustomerPayload(orgId, tccGprCardProgramId);
            mobile = payload.mobile as string;
            fullName = payload.fullName as string;
            email = payload.email as string;

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/orgs/customers',
                token: tokenDetails.token,
                payload,
                name: 'tcc-gpr-full-customer-request',
            });
            const response = await customerApi.createCustomer(payload, tokenDetails.token);
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: 'tcc-gpr-full-customer-response',
            });
            expect(response.status()).toBe(200);
        });

        await test.step('Update KYC to FYP_FULL_KYC', async () => {
            const mobileWithCountry = mobile.length === 10 ? `91${mobile}` : mobile;
            const kycPayload = CustomerKycApi.buildFypKycPayload(mobileWithCountry, 'FYP_FULL_KYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/customers/updateKYC',
                token: tokenDetails.token,
                payload: kycPayload,
                name: 'tcc-gpr-full-kyc-request',
            });
            const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
            const kycBody = await safeParseBody(kycResponse);
            await attachJsonResponse(testInfo, {
                status: kycResponse.status(),
                headers: kycResponse.headers(),
                body: kycBody,
                name: 'tcc-gpr-full-kyc-response',
            });
            expect([200, 201]).toContain(kycResponse.status());
        });

        await test.step('Create card', async () => {
            const cardPayload = buildFypCardholderPayload(orgId, tccGprCardProgramId, tccGprWalletId, fullName, mobile, email, 'TCC Full KYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: tokenDetails.token,
                payload: cardPayload,
                name: 'tcc-gpr-full-card-request',
            });
            const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
            const cardBody = await safeParseBody(cardResponse);
            await attachJsonResponse(testInfo, {
                status: cardResponse.status(),
                headers: cardResponse.headers(),
                body: cardBody,
                name: 'tcc-gpr-full-card-response',
            });
            expect([200, 201]).toContain(cardResponse.status());

            const cardId = extractCardId(cardBody);
            if (cardId) {
                setTccGprFullKycCardId(cardId);
                DefaultsManager.updateDefaults(ENV, { DEFAULT_TCC_GPR_FULL_KYC_CARD_ID: cardId }, 'fyp');
                await testInfo.attach('tcc-gpr-full-card-id', {
                    contentType: 'text/plain',
                    body: Buffer.from(cardId, 'utf-8'),
                });
            }
            expect(cardId).toBeTruthy();
        });
    });

    test('Positive : TCC GPR EKYC — should create customer, update KYC, and create card', async ({ }, testInfo) => {
        let mobile: string;
        let fullName: string;
        let email: string;

        await test.step('Create customer', async () => {
            const payload = buildFypCustomerPayload(orgId, tccGprCardProgramId);
            mobile = payload.mobile as string;
            fullName = payload.fullName as string;
            email = payload.email as string;

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/orgs/customers',
                token: tokenDetails.token,
                payload,
                name: 'tcc-gpr-ekyc-customer-request',
            });
            const response = await customerApi.createCustomer(payload, tokenDetails.token);
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: 'tcc-gpr-ekyc-customer-response',
            });
            expect(response.status()).toBe(200);
        });

        await test.step('Update KYC to FYP_E_KYC', async () => {
            const mobileWithCountry = mobile.length === 10 ? `91${mobile}` : mobile;
            const kycPayload = CustomerKycApi.buildFypKycPayload(mobileWithCountry, 'FYP_EKYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/customers/updateKYC',
                token: tokenDetails.token,
                payload: kycPayload,
                name: 'tcc-gpr-ekyc-kyc-request',
            });
            const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
            const kycBody = await safeParseBody(kycResponse);
            await attachJsonResponse(testInfo, {
                status: kycResponse.status(),
                headers: kycResponse.headers(),
                body: kycBody,
                name: 'tcc-gpr-ekyc-kyc-response',
            });
            expect([200, 201]).toContain(kycResponse.status());
        });

        await test.step('Create card', async () => {
            const cardPayload = buildFypCardholderPayload(orgId, tccGprCardProgramId, tccGprWalletId, fullName, mobile, email, 'TCC EKYC');
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: tokenDetails.token,
                payload: cardPayload,
                name: 'tcc-gpr-ekyc-card-request',
            });
            const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
            const cardBody = await safeParseBody(cardResponse);
            await attachJsonResponse(testInfo, {
                status: cardResponse.status(),
                headers: cardResponse.headers(),
                body: cardBody,
                name: 'tcc-gpr-ekyc-card-response',
            });
            expect([200, 201]).toContain(cardResponse.status());

            const cardId = extractCardId(cardBody);
            if (cardId) {
                setTccGprEkycCardId(cardId);
                DefaultsManager.updateDefaults(ENV, { DEFAULT_TCC_GPR_EKYC_CARD_ID: cardId }, 'fyp');
                await testInfo.attach('tcc-gpr-ekyc-card-id', {
                    contentType: 'text/plain',
                    body: Buffer.from(cardId, 'utf-8'),
                });
            }
            expect(cardId).toBeTruthy();
        });
    });
});
