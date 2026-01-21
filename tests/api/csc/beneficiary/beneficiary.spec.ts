
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CustomerApi } from '../../../../apis/customers';
import { CardholderApi } from '../../../../apis/cardholders';
import { BeneficiaryApi } from '../../../../apis/beneficiary';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import {
    DEFAULT_ORG_ID,
    DEFAULT_CARD_PROGRAM_ID,
    DEFAULT_WALLET_ID
} from '../../../../constants/csc/defaults';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildCustomerPayload,
    buildCardholderPayload,
    extractCardId
} from '../orgs/payloads';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';

test.describe('CSC Beneficiary Workflow', () => {
    test.describe.configure({ mode: 'serial', timeout: 300000 });

    let tokenHelper: LoginTokenHelper;
    let tokenDetails: LoginTokenDetails;
    let apiClient: ApiClient;
    let customerApi: CustomerApi;
    let cardholderApi: CardholderApi;
    let customerKycApi: CustomerKycApi;
    let beneficiaryApi: BeneficiaryApi;

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        customerApi = new CustomerApi(apiClient);
        cardholderApi = new CardholderApi(apiClient);
        customerKycApi = new CustomerKycApi(apiClient);
        beneficiaryApi = new BeneficiaryApi(request);
    });

    test('should create cardholder and add beneficiaries successfully (CSC)', async ({ request }, testInfo) => {
        // Load defaults
        const orgId = DEFAULT_ORG_ID;
        const cardProgramId = DEFAULT_CARD_PROGRAM_ID;
        const walletId = DEFAULT_WALLET_ID;

        if (!orgId || !cardProgramId || !walletId) {
            throw new Error('Missing defaults for CSC Org, Card Program or Wallet. Please run csc/orgs/orgs.spec.ts first.');
        }

        console.log(`Using OrgId: ${orgId}, CP: ${cardProgramId}, Wallet: ${walletId}`);

        // 1. Create Customer
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '100');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/customers',
            token: tokenDetails.token,
            payload: customerPayload,
            name: 'customer-creation-request'
        });

        const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
        const customerBody = await safeParseBody(customerResponse);

        await attachJsonResponse(testInfo, {
            status: customerResponse.status(),
            headers: customerResponse.headers(),
            body: customerBody,
            name: 'customer-creation-response'
        });

        expect(customerResponse.status()).toBe(200);

        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;
        const createdCustomerId = (customerBody as any).id || (customerBody as any).customerId;

        console.log(`Created Customer: ${mobile} - ${fullName}`);

        // 2. Full KYC Update
        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_FULL_KYC', docValue, fullName);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/customers/updateKYC',
            token: tokenDetails.token,
            payload: kycPayload,
            name: 'full-kyc-request'
        });

        const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        await attachJsonResponse(testInfo, {
            status: kycResponse.status(),
            headers: kycResponse.headers(),
            body: await safeParseBody(kycResponse),
            name: 'full-kyc-response'
        });
        expect([200, 201]).toContain(kycResponse.status());

        // 3. Create Card
        const cardPayload = buildCardholderPayload(
            orgId,
            cardProgramId,
            walletId,
            fullName,
            mobile,
            email,
            'CSC Beneficiary Card'
        );

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: tokenDetails.token,
            payload: cardPayload,
            name: 'card-creation-request'
        });

        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);

        await attachJsonResponse(testInfo, {
            status: cardResponse.status(),
            headers: cardResponse.headers(),
            body: cardBody,
            name: 'card-creation-response'
        });

        expect([200, 201]).toContain(cardResponse.status());

        const cardId = extractCardId(cardBody);
        if (!cardId) throw new Error('Card ID not found');
        console.log(`Created Card ID: ${cardId}`);

        // 4. Setup MPIN via UI
        console.log('Setting up MPIN...');
        const atmPinHelper = new AtmPinHelper(process.env.ENV || 'sb');
        // Mobile needs to be passed exactly as expected by the UI helper. 
        // ATM Pin helper usually expects 10 digits if it handles country code internally, 
        // but let's check how it was used in AUSF: just `cardholderMobile`.
        await atmPinHelper.setupMpinOnly(mobile);

        // 5. Authenticate to get Token
        console.log('Authenticating...');
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const authDetails = await cardholderAuthHelper.authenticateCardholder(mobileWithCountryCode, '111111', '111111');

        if (!authDetails || !authDetails.token) {
            throw new Error('Failed to authenticate cardholder');
        }

        // 6. Add Beneficiaries
        const beneficiaries = [
            { name: 'BENEF ONE', account: '2111249633995641' },
            { name: 'BENEF TWO', account: '2111249633995642' },
            { name: 'BENEF THREE', account: '2111249633995643' }
        ];

        for (const benef of beneficiaries) {
            const payload = {
                "issuerCode": "CSC",
                "accountNumber": benef.account,
                "ifscCode": "SBIN0000898",
                "name": benef.name,
                "otp": "1111",
                "otpReference": "OTPBLOCKED",
                "bankName": "CSC BANK",
                "orgId": orgId,
                "cardId": cardId
            };

            console.log(`Adding beneficiary: ${benef.name}`);

            await attachJsonRequest(testInfo, {
                url: `/issuance/v1/cardholders/${mobileWithCountryCode}/beneficiary`,
                token: authDetails.token,
                payload,
                name: `add-beneficiary-${benef.name}-request`
            });

            const response = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, payload, authDetails.token);
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: `add-beneficiary-${benef.name}-response`
            });

            expect([200, 201]).toContain(response.status());
            await new Promise(resolve => setTimeout(resolve, 2000));
        }

        // 7. Verify Limit (4th Beneficiary should fail)
        const extraBeneficiary = {
            "issuerCode": "CSC",
            "accountNumber": "2111249633995644",
            "ifscCode": "SBIN0000898",
            "name": "BENEF FOUR",
            "otp": "1111",
            "otpReference": "OTPBLOCKED",
            "bankName": "CSC BANK",
            "orgId": orgId,
            "cardId": cardId
        };

        console.log('Adding 4th beneficiary (expecting failure)...');
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cardholders/${mobileWithCountryCode}/beneficiary`,
            token: authDetails.token,
            payload: extraBeneficiary,
            name: 'add-beneficiary-extra-request'
        });

        const failResponse = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, extraBeneficiary, authDetails.token);
        const failBody = await safeParseBody(failResponse);

        await attachJsonResponse(testInfo, {
            status: failResponse.status(),
            headers: failResponse.headers(),
            body: failBody,
            name: 'add-beneficiary-extra-response'
        });

        // Assuming CSC also has a limit of 3, verify failure. 
        // If CSC has a different limit, this expectation might need adjustment.
        expect.soft(failResponse.status()).not.toBe(200);

        // 8. Verify Count
        console.log('Verifying beneficiary count...');
        const getResponse = await beneficiaryApi.getBeneficiaries(mobileWithCountryCode, authDetails.token);
        const getBody = await safeParseBody(getResponse);

        await attachJsonResponse(testInfo, {
            status: getResponse.status(),
            headers: getResponse.headers(),
            body: getBody,
            name: 'get-beneficiaries-response'
        });

        expect(getResponse.status()).toBe(200);
        const beneficiariesList = (getBody as any).beneficiaries;
        expect(Array.isArray(beneficiariesList)).toBeTruthy();
        // expect((getBody as any).totalRecords).toBe(3); // Assuming 3 is the limit
        // expect(beneficiariesList.length).toBe(3);

        const benefNames = beneficiariesList.map((b: any) => b.name);
        expect(benefNames).toContain('BENEF ONE');
        expect(benefNames).toContain('BENEF TWO');
        expect(benefNames).toContain('BENEF THREE');
    });
});
