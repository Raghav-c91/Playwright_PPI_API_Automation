import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import {
    ORG_ID,
    CARD_PROGRAM_ID,
    CARD_PROGRAM_WALLET_ID,
} from '../../../../constants/csc/org.constants';
import { setCustomerId } from '../../../../constants/csc/customer.constants';
import { setMinKycCardId, setFullKycCardId } from '../../../../constants/csc/cardholder.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildCustomerPayload,
    buildCardholderPayload,
    extractCustomerId,
    extractCardId,
} from '../orgs/payloads';
import { DefaultsManager } from '../../../../utils/defaultsManager';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let customerApi: CustomerApi;
let customerKycApi: CustomerKycApi;
let cardholderApi: CardholderApi;
let tokenDetails: LoginTokenDetails;

test.describe('CSC Customer & Card API', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        customerApi = new CustomerApi(apiClient);
        customerKycApi = new CustomerKycApi(apiClient);
        cardholderApi = new CardholderApi(apiClient);
    });

    test('should create customers, update KYC, and create cards (CSC specific)', async ({ }, testInfo) => {
        // Load defaults if IDs are not set (when running this test independently)
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        const cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        if (!orgId) throw new Error('ORG_ID not set and not found in defaults.');
        if (!cardProgramId) throw new Error('CARD_PROGRAM_ID not set and not found in defaults.');
        if (!walletId) throw new Error('CARD_PROGRAM_WALLET_ID not set and not found in defaults.');

        let mobile1: string;
        let fullName1: string;
        let email1: string;
        let mobile2: string;
        let fullName2: string;
        let email2: string;

        // 1. Create Customer 1
        await test.step('Create Customer 1', async () => {
            const payload1 = buildCustomerPayload(orgId, cardProgramId, walletId, '100');
            console.log('Creating Customer 1...');
            const response1 = await customerApi.createCustomer(payload1, tokenDetails.token);
            const body1 = await safeParseBody(response1);

            await attachJsonResponse(testInfo, {
                status: response1.status(),
                headers: response1.headers(),
                body: body1,
                name: 'customer-1-creation-response'
            });

            expect(response1.status()).toBe(200);
            mobile1 = (payload1 as any).mobile;
            fullName1 = (payload1 as any).fullName;
            email1 = (payload1 as any).email;
        });

        // 2. Create Customer 2
        await test.step('Create Customer 2', async () => {
            const payload2 = buildCustomerPayload(orgId, cardProgramId, walletId, '100');
            console.log('Creating Customer 2...');
            const response2 = await customerApi.createCustomer(payload2, tokenDetails.token);
            const body2 = await safeParseBody(response2);

            await attachJsonResponse(testInfo, {
                status: response2.status(),
                headers: response2.headers(),
                body: body2,
                name: 'customer-2-creation-response'
            });

            expect(response2.status()).toBe(200);
            mobile2 = (payload2 as any).mobile;
            fullName2 = (payload2 as any).fullName;
            email2 = (payload2 as any).email;

            const createdCustomerId = extractCustomerId(body2);
            if (createdCustomerId) {
                setCustomerId(createdCustomerId);
                await testInfo.attach('created-customer-id-full-kyc', {
                    contentType: 'text/plain',
                    body: Buffer.from(createdCustomerId, 'utf-8'),
                });
            }
        });

        // 3. Update Customer 1 to MIN KYC
        await test.step('Update Customer 1 to MIN KYC', async () => {
            const docValue1 = TestDataGenerator.generateRandomDigits(12);
            const kycPayload1 = CustomerKycApi.buildKycUpdatePayload(mobile1, 'CSC_MIN_KYC', docValue1, fullName1);

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/customers/updateKYC',
                token: tokenDetails.token,
                payload: kycPayload1,
                name: 'customer-1-min-kyc-request'
            });

            const kycResponse1 = await customerKycApi.updateKyc(kycPayload1, tokenDetails.token);
            const kycBody1 = await safeParseBody(kycResponse1);

            await attachJsonResponse(testInfo, {
                status: kycResponse1.status(),
                headers: kycResponse1.headers(),
                body: kycBody1,
                name: 'customer-1-min-kyc-response'
            });

            expect([200, 201]).toContain(kycResponse1.status());
        });

        // 4. Update Customer 2 to FULL KYC
        await test.step('Update Customer 2 to FULL KYC', async () => {
            const docValue2 = TestDataGenerator.generateRandomDigits(12);
            const kycPayload2 = CustomerKycApi.buildKycUpdatePayload(mobile2, 'CSC_FULL_KYC', docValue2, fullName2);

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/customers/updateKYC',
                token: tokenDetails.token,
                payload: kycPayload2,
                name: 'customer-2-full-kyc-request'
            });

            const kycResponse2 = await customerKycApi.updateKyc(kycPayload2, tokenDetails.token);
            const kycBody2 = await safeParseBody(kycResponse2);

            await attachJsonResponse(testInfo, {
                status: kycResponse2.status(),
                headers: kycResponse2.headers(),
                body: kycBody2,
                name: 'customer-2-full-kyc-response'
            });

            expect([200, 201]).toContain(kycResponse2.status());
        });

        // 5. Create Card for Customer 1 (MIN KYC)
        await test.step('Create Card for Customer 1 (MIN KYC)', async () => {
            const cardPayload1 = buildCardholderPayload(
                orgId,
                cardProgramId,
                walletId,
                fullName1,
                mobile1,
                email1,
                'Card One'
            );

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: tokenDetails.token,
                payload: cardPayload1,
                name: 'customer-1-card-creation-request'
            });

            const cardResponse1 = await cardholderApi.createCardholder(cardPayload1, tokenDetails.token);
            const cardBody1 = await safeParseBody(cardResponse1);

            await attachJsonResponse(testInfo, {
                status: cardResponse1.status(),
                headers: cardResponse1.headers(),
                body: cardBody1,
                name: 'customer-1-card-creation-response'
            });

            expect([200, 201]).toContain(cardResponse1.status());
            const cardId1 = extractCardId(cardBody1);
            if (cardId1) {
                setMinKycCardId(cardId1);
                DefaultsManager.updateDefaults(ENV, { MIN_KYC_CARD_ID: cardId1 }, 'csc');
                console.log(`Card created for Customer 1 (MIN KYC): ${cardId1}`);
                await testInfo.attach('created-card-id-min-kyc', {
                    contentType: 'text/plain',
                    body: Buffer.from(cardId1, 'utf-8'),
                });
            }
        });

        // 6. Create Card for Customer 2 (FULL KYC)
        await test.step('Create Card for Customer 2 (FULL KYC)', async () => {
            const cardPayload2 = buildCardholderPayload(
                orgId,
                cardProgramId,
                walletId,
                fullName2,
                mobile2,
                email2,
                'Card Two'
            );

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: tokenDetails.token,
                payload: cardPayload2,
                name: 'customer-2-card-creation-request'
            });

            const cardResponse2 = await cardholderApi.createCardholder(cardPayload2, tokenDetails.token);
            const cardBody2 = await safeParseBody(cardResponse2);

            await attachJsonResponse(testInfo, {
                status: cardResponse2.status(),
                headers: cardResponse2.headers(),
                body: cardBody2,
                name: 'customer-2-card-creation-response'
            });

            expect([200, 201]).toContain(cardResponse2.status());
            const cardId2 = extractCardId(cardBody2);
            if (cardId2) {
                setFullKycCardId(cardId2);
                DefaultsManager.updateDefaults(ENV, { FULL_KYC_CARD_ID: cardId2 }, 'csc');
                console.log(`Card created for Customer 2 (FULL KYC): ${cardId2}`);
                await testInfo.attach('created-card-id-full-kyc', {
                    contentType: 'text/plain',
                    body: Buffer.from(cardId2, 'utf-8'),
                });
            }
        });

        // 7. Create No KYC NCMC Card
        await test.step('Create No KYC NCMC Card', async () => {
            // Refresh defaults to ensure we have the latest NCMC IDs
            const freshDefaults = DefaultsManager.getDefaults(ENV, 'csc');
            const noKycCpId = freshDefaults.DEFAULT_NO_KYC_NCMC_CARD_PROGRAM_ID;
            const noKycWalletId = freshDefaults.DEFAULT_NO_KYC_NCMC_WALLET_ID;

            console.log(`No KYC NCMC Test - Using CP ID: ${noKycCpId}, Wallet ID: ${noKycWalletId}`);

            if (!noKycCpId || !noKycWalletId) {
                throw new Error('Skipping No KYC NCMC Card test: Defaults not found in fresh read');
            }

            // Create a new customer for No KYC
            const payloadNoKyc = buildCustomerPayload(orgId, noKycCpId, noKycWalletId, '100');
            const responseNoKyc = await customerApi.createCustomer(payloadNoKyc, tokenDetails.token);
            const bodyNoKyc = await safeParseBody(responseNoKyc);

            expect(responseNoKyc.status()).toBe(200);

            const mobile = (payloadNoKyc as any).mobile;
            const fullName = (payloadNoKyc as any).fullName;
            const email = (payloadNoKyc as any).email;

            // Skipping Update KYC step intentionally

            const cardPayload = buildCardholderPayload(
                orgId,
                noKycCpId,
                noKycWalletId,
                fullName,
                mobile,
                email,
                'No KYC Card',
                true // isNoKyc = true
            );

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/cardholders',
                token: tokenDetails.token,
                payload: cardPayload,
                name: 'no-kyc-card-creation-request'
            });

            const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
            const cardBody = await safeParseBody(cardResponse);

            await attachJsonResponse(testInfo, {
                status: cardResponse.status(),
                headers: cardResponse.headers(),
                body: cardBody,
                name: 'no-kyc-card-creation-response'
            });

            expect([200, 201]).toContain(cardResponse.status());
            const cardId = extractCardId(cardBody);
            expect(cardId).toBeTruthy();
            if (cardId) {
                await testInfo.attach('created-card-id-no-kyc', {
                    contentType: 'text/plain',
                    body: Buffer.from(cardId, 'utf-8'),
                });
            }
        });
    });
});
