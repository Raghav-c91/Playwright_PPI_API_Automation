import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CustomerApi } from '../../../../apis/customers';
import { CardholderApi } from '../../../../apis/cardholders';
import { BeneficiaryApi } from '../../../../apis/beneficiary';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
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

test.describe('CSC IMPS Transaction Workflow', () => {
    test.describe.configure({ mode: 'Parallel', timeout: 300000 }); // Changed to serial to avoid concurrent issuer token issues

    let tokenHelper: LoginTokenHelper;
    let adminTokenDetails: LoginTokenDetails;
    let issuerToken: string; // Add issuer token like impsLimits.spec.ts
    let apiClient: ApiClient;
    let customerApi: CustomerApi;
    let cardholderApi: CardholderApi;
    let beneficiaryApi: BeneficiaryApi;
    let cardLoadApi: CardLoadApi;
    let cardsApi: CardsApi;

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        adminTokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        customerApi = new CustomerApi(apiClient);
        cardholderApi = new CardholderApi(apiClient);
        beneficiaryApi = new BeneficiaryApi(request);
        cardLoadApi = new CardLoadApi(apiClient);
        cardsApi = new CardsApi(apiClient);
    });

    test('should validate insufficient balance error when attempting IMPS with zero balance', async ({ request }, testInfo) => {
        // Step 1: Create Customer with zero balance
        console.log('=== Step 1: Creating Customer (Zero Balance) ===');

        const customerPayload = buildCustomerPayload(DEFAULT_ORG_ID, DEFAULT_CARD_PROGRAM_ID, DEFAULT_WALLET_ID, '0');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/customers',
            token: adminTokenDetails.token,
            payload: customerPayload,
            name: 'create-customer-request'
        });

        const customerResponse = await customerApi.createCustomer(customerPayload, adminTokenDetails.token);
        const customerBody = await safeParseBody(customerResponse);
        await attachJsonResponse(testInfo, {
            status: customerResponse.status(),
            headers: customerResponse.headers(),
            body: customerBody,
            name: 'create-customer-response'
        });

        expect(customerResponse.status()).toBe(200);

        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;
        const customerAccId = (customerBody as any).accId; // Extract customer account ID

        console.log(`Customer Mobile: ${mobile}`);
        console.log(`Customer AccId: ${customerAccId}`);

        // Step 2: Full KYC Update
        console.log('=== Step 2: Updating KYC ===');
        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_FULL_KYC', docValue, fullName);

        const kycResponse = await new CustomerKycApi(apiClient).updateKyc(kycPayload, adminTokenDetails.token);
        expect([200, 201]).toContain(kycResponse.status());

        // Step 3: Create Card with zero balance
        console.log('=== Step 3: Creating Card (Zero Balance) ===');
        const cardPayload = buildCardholderPayload(
            DEFAULT_ORG_ID,
            DEFAULT_CARD_PROGRAM_ID,
            DEFAULT_WALLET_ID,
            fullName,
            mobile,
            email,
            'CSC IMPS Test Card'
        );

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: adminTokenDetails.token,
            payload: cardPayload,
            name: 'create-cardholder-request'
        });

        const createResponse = await cardholderApi.createCardholder(cardPayload, adminTokenDetails.token);
        const createBody = await safeParseBody(createResponse);
        await attachJsonResponse(testInfo, {
            status: createResponse.status(),
            headers: createResponse.headers(),
            body: createBody,
            name: 'create-cardholder-response'
        });

        expect([200, 201, 202]).toContain(createResponse.status());

        const cardId = extractCardId(createBody);
        if (!cardId) {
            throw new Error('Card ID not found in response');
        }
        console.log('Card ID:', cardId);

        // Step 4: Setup MPIN
        console.log('=== Step 4: Setting up MPIN ===');
        const atmPinHelper = new AtmPinHelper(process.env.ENV || 'sb');
        await atmPinHelper.setupMpinOnly(mobile);
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 5: Authenticate Cardholder
        console.log('=== Step 5: Authenticating Cardholder ===');
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const authDetails = await cardholderAuthHelper.authenticateCardholder(mobileWithCountryCode, '111111', '111111');

        // Step 6: Add Beneficiary
        console.log('=== Step 6: Adding Beneficiary ===');
        const beneficiaryPayload = {
            "issuerCode": "CSC",
            "accountNumber": "2111249633995641",
            "ifscCode": "SBIN0000898",
            "name": "IMPS TEST BENEFICIARY",
            "otp": "1111",
            "otpReference": "OTPBLOCKED",
            "bankName": "CSC BANK",
            "orgId": DEFAULT_ORG_ID
        };

        const beneficiaryResponse = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, beneficiaryPayload, authDetails.token);
        const beneficiaryBody = await safeParseBody(beneficiaryResponse);
        expect([200, 201]).toContain(beneficiaryResponse.status());

        const beneficiaryId = (beneficiaryBody as any)?.beneficiaryId ?? (beneficiaryBody as any)?.id;
        if (!beneficiaryId) {
            throw new Error('Beneficiary ID not found in response');
        }
        console.log('Beneficiary ID:', beneficiaryId);
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Step 7: Attempt IMPS Transfer (Should Fail - Insufficient Balance)
        console.log('=== Step 7: Attempting IMPS Transfer (Expected to Fail) ===');
        const now = new Date();
        const txnDate = now.toISOString().replace('T', ' ').substring(0, 19);
        const transferPayload = {
            "txnId": `REF${TestDataGenerator.generateRandomDigits(10)}`,
            "accId": customerAccId,  // Use customer accId instead of cardId
            "amount": "10",
            "txnType": "TRANSFER",
            "txnCategory": "IMPS",
            "mid": beneficiaryId,
            "txnDate": txnDate,
            "walletId": DEFAULT_WALLET_ID,
            "localDateTime": txnDate,
            "currencyCode": 356
        };

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/customers/txns/create',
            token: adminTokenDetails.token,
            payload: transferPayload,
            name: 'imps-transfer-insufficient-balance-request'
        });

        const transferResponse = await customerApi.createTransaction(transferPayload, adminTokenDetails.token);
        const transferBody = await safeParseBody(transferResponse);

        await attachJsonResponse(testInfo, {
            status: transferResponse.status(),
            headers: transferResponse.headers(),
            body: transferBody,
            name: 'imps-transfer-insufficient-balance-response'
        });

        console.log('IMPS Transfer Response:', JSON.stringify(transferBody, null, 2));

        // Expect 400 Bad Request for insufficient balance
        expect(transferResponse.status()).toBe(400);
        expect(transferBody).toHaveProperty('message');
        expect((transferBody as any).message).toContain('Insufficient Balance');

        console.log('✅ Insufficient balance validation passed');
    });

    test('should perform successful IMPS transfer and verify balance reduction', async ({ request }, testInfo) => {
        // Step 1: Create Customer with zero initial balance
        console.log('=== Step 1: Creating Customer (Zero Initial Balance) ===');
        const customerPayload = buildCustomerPayload(DEFAULT_ORG_ID, DEFAULT_CARD_PROGRAM_ID, DEFAULT_WALLET_ID, '0');

        const customerResponse = await customerApi.createCustomer(customerPayload, adminTokenDetails.token);
        expect(customerResponse.status()).toBe(200);

        const customerBody = await safeParseBody(customerResponse);
        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;
        const customerAccId = (customerBody as any).accId; // Extract customer account ID

        console.log(`Customer Mobile: ${mobile}`);
        console.log(`Customer AccId: ${customerAccId}`);

        // Step 2: Full KYC Update
        console.log('=== Step 2: Updating KYC ===');
        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_FULL_KYC', docValue, fullName);

        const kycResponse = await new CustomerKycApi(apiClient).updateKyc(kycPayload, adminTokenDetails.token);
        expect([200, 201]).toContain(kycResponse.status());

        // Step 3: Create Card
        console.log('=== Step 3: Creating Card ===');
        const cardPayload = buildCardholderPayload(
            DEFAULT_ORG_ID,
            DEFAULT_CARD_PROGRAM_ID,
            DEFAULT_WALLET_ID,
            fullName,
            mobile,
            email,
            'CSC IMPS Success Card'
        );

        const createResponse = await cardholderApi.createCardholder(cardPayload, adminTokenDetails.token);
        const createBody = await safeParseBody(createResponse);
        expect([200, 201, 202]).toContain(createResponse.status());

        const cardId = extractCardId(createBody);
        if (!cardId) throw new Error('Card ID not found');

        console.log('Card ID:', cardId);

        // Step 4: Setup MPIN
        console.log('=== Step 4: Setting up MPIN ===');
        const atmPinHelper = new AtmPinHelper(process.env.ENV || 'sb');
        await atmPinHelper.setupMpinOnly(mobile);
        await new Promise(resolve => setTimeout(resolve, 5000));

        const cardFlagsApi = new CardFlagsApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        // Enable all flags for the card
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        await cardFlagsApi.updateCardFlags(flagsPayload, adminTokenDetails.token);
        console.log(`✅ Enabled all flags for card`);
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Bypass IMPS cooling period (6hrs) by backdating card activation
        console.log('Backdating card to bypass 6hr IMPS cooling period...');
        const backdatePayload = CardBackdateApi.buildBackdatePayload(7, 'IMPS Cooling Period Bypass');
        await cardBackdateApi.backdateCard(cardId, backdatePayload, adminTokenDetails.token);
        await new Promise(resolve => setTimeout(resolve, 2000));
        console.log(`✅ Card backdated by 7 hours`);

        // Step 5: Load Card with ₹20,000
        console.log('=== Step 5: Loading Card with ₹20,000 ===');

        // Use standard load endpoint which works with admin token (avoids 500 error on issuer token)
        const loadPayload = {
            cardId,
            wallets: [{
                walletId: DEFAULT_WALLET_ID,
                amount: '20000'
            }],
            narration: 'CSC IMPS Test Load',
            refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
        };

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load',
            token: adminTokenDetails.token,
            payload: loadPayload,
            name: 'card-load-request'
        });

        const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
            headers: {
                Authorization: `Bearer ${adminTokenDetails.token}`,
                'Content-Type': 'application/json',
            }
        });

        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'card-load-response'
        });

        console.log('Card Load Response Status:', loadResponse.status());
        // console.log('Card Load Response Body:', JSON.stringify(loadBody, null, 2));

        expect([200, 201, 202]).toContain(loadResponse.status());
        console.log('Card loaded successfully');

        // Step 6: Get Initial Balance (with retry logic for balance propagation)
        console.log('=== Step 6: Fetching Initial Balance ===');
        let initialBalance = 0;
        let retries = 10; // Maximum 10 retries (~30 seconds total)

        while (retries > 0 && initialBalance < 20000) {
            await new Promise(resolve => setTimeout(resolve, 3000)); // Wait 3 seconds between checks

            const initialDetailsResponse = await cardsApi.fetchCardDetails(cardId, adminTokenDetails.token);
            const initialDetailsBody = await safeParseBody(initialDetailsResponse);

            // Extract balance from wallets.prepaidBalance or wallets.appBalances array
            initialBalance = parseFloat(
                (initialDetailsBody as any)?.wallets?.prepaidBalance ||
                (initialDetailsBody as any)?.wallets?.appBalances?.[0]?.balance ||
                '0'
            );

            console.log(`Balance check (retries left: ${retries}): ₹${initialBalance}`);
            retries--;
        }

        console.log('Initial Balance:', initialBalance);
        expect(initialBalance).toBeGreaterThanOrEqual(20000);

        // Step 7: Authenticate Cardholder
        console.log('=== Step 7: Authenticating Cardholder ===');
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const authDetails = await cardholderAuthHelper.authenticateCardholder(mobileWithCountryCode, '111111', '111111');

        // Step 8: Add Beneficiary
        console.log('=== Step 8: Adding Beneficiary ===');
        const beneficiaryPayload = {
            "issuerCode": "CSC",
            "accountNumber": "2111249633995642",
            "ifscCode": "SBIN0000898",
            "name": "IMPS SUCCESS TEST",
            "otp": "1111",
            "otpReference": "OTPBLOCKED",
            "bankName": "CSC BANK",
            "orgId": DEFAULT_ORG_ID
        };

        const beneficiaryResponse = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, beneficiaryPayload, authDetails.token);
        const beneficiaryBody = await safeParseBody(beneficiaryResponse);
        expect([200, 201]).toContain(beneficiaryResponse.status());

        const beneficiaryId = (beneficiaryBody as any)?.beneficiaryId ?? (beneficiaryBody as any)?.id;
        if (!beneficiaryId) throw new Error('Beneficiary ID not found');
        console.log('Beneficiary ID:', beneficiaryId);
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Step 9: Perform IMPS Transfer
        console.log('=== Step 9: Performing IMPS Transfer ===');
        const now = new Date();
        const txnDate = now.toISOString().replace('T', ' ').substring(0, 19);
        const transferPayload = {
            "txnId": `REF${TestDataGenerator.generateRandomDigits(10)}`,
            "accId": customerAccId,  // Use customer accId instead of cardId
            "amount": "10",
            "txnType": "TRANSFER",
            "txnCategory": "IMPS",
            "mid": beneficiaryId,
            "txnDate": txnDate,
            "walletId": DEFAULT_WALLET_ID,
            "localDateTime": txnDate,
            "currencyCode": 356
        };

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/customers/txns/create',
            token: adminTokenDetails.token,
            payload: transferPayload,
            name: 'imps-transfer-success-request'
        });

        const transferResponse = await customerApi.createTransaction(transferPayload, adminTokenDetails.token);
        const transferBody = await safeParseBody(transferResponse);

        await attachJsonResponse(testInfo, {
            status: transferResponse.status(),
            headers: transferResponse.headers(),
            body: transferBody,
            name: 'imps-transfer-success-response'
        });

        console.log('IMPS Transfer Response:', JSON.stringify(transferBody, null, 2));
        expect([200, 201]).toContain(transferResponse.status());
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 10: Get Final Balance and Verify Reduction
        console.log('=== Step 10: Verifying Balance Reduction ===');
        const finalDetailsResponse = await cardsApi.fetchCardDetails(cardId, adminTokenDetails.token);
        const finalDetailsBody = await safeParseBody(finalDetailsResponse);

        await attachJsonResponse(testInfo, {
            status: finalDetailsResponse.status(),
            headers: finalDetailsResponse.headers(),
            body: finalDetailsBody,
            name: 'final-card-details-response'
        });

        // Extract balance from wallets.prepaidBalance or wallets.appBalances array
        const finalBalance = parseFloat(
            (finalDetailsBody as any)?.wallets?.prepaidBalance ||
            (finalDetailsBody as any)?.wallets?.appBalances?.[0]?.balance ||
            '0'
        );

        console.log('Final Balance:', finalBalance);
        console.log('Balance Reduction:', initialBalance - finalBalance);

        // Verify balance is reduced (allowing for fees, should be at least ₹10 reduction, but could be more due to fees)
        const balanceReduction = initialBalance - finalBalance;
        expect(balanceReduction).toBeGreaterThanOrEqual(10);
        expect(balanceReduction).toBeLessThanOrEqual(50); // Allowing up to ₹40 in fees

        console.log(`✅ Balance reduced by ₹${balanceReduction}`);

        // Step 11: Verify Transaction History
        console.log('=== Step 11: Verifying Transaction in History ===');
        const txnsResponse = await beneficiaryApi.getBeneficiaryTransactions(beneficiaryId, authDetails.token);
        const txnsBody = await safeParseBody(txnsResponse);

        await attachJsonResponse(testInfo, {
            status: txnsResponse.status(),
            headers: txnsResponse.headers(),
            body: txnsBody,
            name: 'beneficiary-transactions-response'
        });

        expect(txnsResponse.status()).toBe(200);

        const transactions = (txnsBody as any)?.transactions ?? (txnsBody as any)?.data ?? txnsBody;
        if (Array.isArray(transactions)) {
            const impsTransactions = transactions.filter((txn: any) =>
                txn.transferMethod === 'IMPS' ||
                txn.amount === '10' ||
                txn.amount === 10 ||
                txn.narration?.includes('IMPS CSC')
            );

            console.log('Found IMPS transactions:', impsTransactions.length);
            expect(impsTransactions.length).toBeGreaterThan(0);
        }

        console.log('=== ✅ IMPS Transaction Test Completed Successfully ===');
    });
});
