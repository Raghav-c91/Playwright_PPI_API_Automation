//ENV={qa,sb} npx playwright test tests/api/csc/kyc/customerIssuerRules.spec.ts --workers=3

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CustomerIssuerRulesApi } from '../../../../apis/customerIssuerRules';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { ORG_ID, CARD_PROGRAM_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/csc/org.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { buildCustomerPayload, buildCardholderPayload, extractCardId, extractCustomerId } from '../orgs/payloads';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let customerIssuerRulesApi: CustomerIssuerRulesApi;
let tokenDetails: LoginTokenDetails;

/**
 * CSC Issuer KYC Limits for FULL_KYC (these are the MAX values we can set custom limits to)
 * Custom limits MUST be LOWER than or equal to these issuer limits
 * 
 * LOADING-RELOADING: Per TXN ₹2,00,000 | Daily ₹10,00,000 | Monthly ₹50,00,000 | Yearly ₹6,00,00,000
 * POS:               Per TXN ₹50,000   | Daily  ₹50,000   | Monthly ₹5,00,000  | Monthly ₹60,00,000
 * ATM:               Per TXN ₹2,000    | Daily ₹10,000    | Monthly ₹10,000    | Yearly ₹1,20,000
 * ECOM:              Per TXN ₹50,000   | Daily ₹2,00,000  | Monthly ₹10,00,000 | Yearly ₹60,00,000
 * TAP (CL):          Per TXN ₹5,000    | Daily ₹10,000    | Monthly ₹1,50,000  | Yearly ₹18,00,000
 */

test.describe('CSC Customer Issuer Rules - Custom Limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 300000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        customerIssuerRulesApi = new CustomerIssuerRulesApi(apiClient);
    });

    /**
     * Helper function to create a fresh customer with completed KYC, cardholder card, and enabled flags
     */
    async function createCustomerWithKycAndCard(
        request: any,
        kycType: 'CSC_MIN_KYC' | 'CSC_FULL_KYC' = 'CSC_FULL_KYC'
    ): Promise<{ customerId: string; cardId: string; mobile: string; walletId: string }> {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        const cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        if (!orgId) throw new Error('ORG_ID not set');
        if (!cardProgramId) throw new Error('CARD_PROGRAM_ID not set');
        if (!walletId) throw new Error('CARD_PROGRAM_WALLET_ID not set');

        const tempClient = new ApiClient(request);
        const customerApi = new CustomerApi(tempClient);
        const customerKycApi = new CustomerKycApi(tempClient);
        const cardholderApi = new CardholderApi(tempClient);

        // Step 1: Create customer
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '0');
        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;

        console.log(`Creating customer with mobile: ${mobile}`);
        const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
        const customerBody = await safeParseBody(customerResponse);
        expect(customerResponse.status()).toBe(200);

        const customerId = extractCustomerId(customerBody);
        if (!customerId) {
            console.log('Customer Response:', JSON.stringify(customerBody, null, 2));
            throw new Error('Failed to extract customerId from response');
        }
        console.log(`✅ Created customer: ${customerId}`);

        // Step 2: Update KYC
        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, kycType, docValue, fullName);
        console.log(`Updating KYC for customer...`);
        const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        expect([200, 201]).toContain(kycResponse.status());
        console.log(`✅ KYC updated to ${kycType}`);

        // Wait for backend propagation
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 3: Create cardholder card
        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
        console.log(`Creating cardholder card...`);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        expect([200, 201, 202]).toContain(cardResponse.status());

        const cardId = extractCardId(cardBody);
        if (!cardId) {
            console.log('Card Response:', JSON.stringify(cardBody, null, 2));
            throw new Error('Failed to extract cardId from response');
        }
        console.log(`✅ Created card: ${cardId}`);

        // Wait for card creation to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Step 4: Enable card flags for transactions
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const cardholderAuth = await cardholderAuthHelper.authenticateCardholder(
            mobileWithCountryCode,
            '111111',  // MPIN
            '111111',  // OTP
            { useCache: false }
        );
        console.log(`✅ Cardholder authenticated`);

        // Enable card flags
        const cardFlagsApi = new CardFlagsApi(tempClient);
        let flagsPayload;

        if (kycType === 'CSC_MIN_KYC') {
            console.log('ℹ️ Enabling only ECOM flag for MIN KYC');
            flagsPayload = CardFlagsApi.buildCustomFlagsPayload(cardId, {
                ECOM_ENABLED: true,
                ATM_ENABLED: false,
                POS_ENABLED: false,
                CL_ENABLED: false
            });
        } else {
            // FULL KYC - Enable all flags
            flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        }

        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);

        if (flagsResponse.status() !== 200) {
            const flagsBody = await safeParseBody(flagsResponse);
            console.log(`⚠️ Failed to enable card flags: ${flagsResponse.status()}`);
            console.log(`   Response: ${JSON.stringify(flagsBody)}`);
        } else {
            console.log(`✅ Card flags enabled`);
        }
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 5: Set ATM PIN (required for ATM, POS, TAP transactions - not needed for ECOM or MIN KYC)
        if (kycType !== 'CSC_MIN_KYC') {
            const atmPinHelper = new AtmPinHelper();
            await atmPinHelper.setAtmPin(mobile);
            console.log(`✅ ATM PIN set`);
        } else {
            console.log(`ℹ️ Skipping ATM PIN for MIN KYC`);
        }

        return { customerId, cardId, mobile, walletId };
    }

    /**
     * Helper to load card with specified amount
     */
    async function loadCard(cardId: string, walletId: string, amount: string): Promise<{ status: number; body: any }> {
        const loadPayload = {
            cardId,
            wallets: [{ walletId, amount }],
            narration: `Load ${amount}`,
            refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
        };

        const response = await apiClient.post('/issuance/v1/card/load', loadPayload, {
            timeout: 60000,
            headers: {
                Authorization: `Bearer ${tokenDetails.token}`,
                'Content-Type': 'application/json',
            },
        });
        const body = await safeParseBody(response);
        return { status: response.status(), body };
    }

    test('should create and verify CARD_LOAD PER_TXN custom limit (reduced from issuer limit)', async ({ request }, testInfo) => {
        // Create a fresh customer with FULL KYC (which has issuer limit of ₹200,000 per txn)
        const { customerId, cardId, walletId } = await createCustomerWithKycAndCard(request, 'CSC_FULL_KYC');

        console.log('\n=== Setting Custom CARD_LOAD PER_TXN Limit ===');
        console.log('Note: Custom limits must be LOWER than issuer KYC limits');

        // Step 1: Set custom per-transaction limit to ₹50,000 (lower than FULL KYC issuer limit of ₹200,000)
        const customLimit = 50000;
        const payload = CustomerIssuerRulesApi.buildCustomRulesPayload(
            customerId,
            'CARD_LOAD',
            [
                {
                    ruleOn: 'PER_TXN',
                    limitType: 'AMOUNT',
                    value: customLimit,
                    message: 'Custom per transaction limit exceeded'
                }
            ],
            'CSC'
        );

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/rules/customer-issuer',
            token: tokenDetails.token,
            payload,
            name: 'set-custom-limit-request'
        });

        const ruleResponse = await customerIssuerRulesApi.createCustomerIssuerRule(payload, tokenDetails.token);
        const ruleBody = await safeParseBody(ruleResponse);

        await attachJsonResponse(testInfo, {
            status: ruleResponse.status(),
            headers: ruleResponse.headers(),
            body: ruleBody,
            name: 'set-custom-limit-response'
        });

        console.log(`Set limit response: ${ruleResponse.status()}`);
        console.log(`Response:`, JSON.stringify(ruleBody, null, 2));

        expect([200, 201]).toContain(ruleResponse.status());
        expect(ruleBody?.success).toBe(true);
        expect(ruleBody?.errorCode).toBe('00');
        console.log(`✅ Custom limit set: ₹${customLimit.toLocaleString()}`);

        // Wait for rule to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Step 2: Try to load ₹75,000 (exceeds custom limit of ₹50,000, but within issuer limit) - should FAIL
        console.log('\n--- Verification: Load ₹75,000 (should FAIL - exceeds custom limit) ---');
        const overLimitResult = await loadCard(cardId, walletId, '75000');

        await attachJsonResponse(testInfo, {
            status: overLimitResult.status,
            headers: {},
            body: overLimitResult.body,
            name: 'over-limit-load-response'
        });

        console.log(`Over-limit load status: ${overLimitResult.status}`);
        console.log(`Response:`, JSON.stringify(overLimitResult.body, null, 2));

        // Should fail - custom limit exceeded
        expect(overLimitResult.status >= 400 || overLimitResult.body?.failedWallets > 0).toBeTruthy();
        console.log(`✅ Custom per-transaction limit enforced - load of ₹75,000 rejected`);

        // Step 3: Load ₹50,000 (within custom limit) - should SUCCEED
        console.log('\n--- Verification: Load ₹50,000 (should SUCCEED) ---');
        const withinLimitResult = await loadCard(cardId, walletId, '50000');

        await attachJsonResponse(testInfo, {
            status: withinLimitResult.status,
            headers: {},
            body: withinLimitResult.body,
            name: 'within-limit-load-response'
        });

        console.log(`Within-limit load status: ${withinLimitResult.status}`);
        console.log(`Response:`, JSON.stringify(withinLimitResult.body, null, 2));

        // Should succeed
        expect([200, 201, 202]).toContain(withinLimitResult.status);
        expect(withinLimitResult.body?.successfulWallets).toBe(1);
        console.log(`✅ Load within custom limit succeeded`);
    });

    test('should create and verify ECOM PER_TXN custom limit via demo transaction', async ({ request }, testInfo) => {
        // Create a FULL KYC customer
        const { customerId, cardId, walletId } = await createCustomerWithKycAndCard(request, 'CSC_FULL_KYC');

        console.log('\n=== Setting Custom ECOM PER_TXN Limit ===');

        // Step 1: First load some balance to perform transactions
        console.log('Loading initial balance...');
        const initialLoadResult = await loadCard(cardId, walletId, '50000');
        expect([200, 201, 202]).toContain(initialLoadResult.status);
        console.log(`✅ Loaded ₹50,000 initial balance`);

        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 2: Set custom ECOM per-transaction limit to ₹5,000 (lower than FULL KYC ECOM issuer limit)
        const customLimit = 5000;
        const payload = CustomerIssuerRulesApi.buildCustomRulesPayload(
            customerId,
            'ECOM',
            [
                {
                    ruleOn: 'PER_TXN',
                    limitType: 'AMOUNT',
                    value: customLimit,
                    message: 'Custom ECOM per transaction limit exceeded'
                }
            ],
            'CSC'
        );

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/rules/customer-issuer',
            token: tokenDetails.token,
            payload,
            name: 'set-ecom-limit-request'
        });

        const ruleResponse = await customerIssuerRulesApi.createCustomerIssuerRule(payload, tokenDetails.token);
        const ruleBody = await safeParseBody(ruleResponse);

        await attachJsonResponse(testInfo, {
            status: ruleResponse.status(),
            headers: ruleResponse.headers(),
            body: ruleBody,
            name: 'set-ecom-limit-response'
        });

        console.log(`Set limit response: ${ruleResponse.status()}`);
        console.log(`Response:`, JSON.stringify(ruleBody, null, 2));

        expect([200, 201]).toContain(ruleResponse.status());
        expect(ruleBody?.success).toBe(true);
        console.log(`✅ Custom ECOM limit set: ₹${customLimit.toLocaleString()}`);

        // Wait for rule to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        const demoTxnApi = new DemoTransactionApi(apiClient);

        // Step 3: Try ECOM transaction of ₹8,000 (exceeds custom limit) - should FAIL
        console.log('\n--- Verification: ECOM ₹8,000 (should FAIL) ---');
        const overLimitTxnPayload = buildDemoTxnPayload(cardId, 'ECOM', '8000');
        const overLimitTxnResponse = await demoTxnApi.performTransaction(overLimitTxnPayload, tokenDetails.token);
        const overLimitTxnBody = await safeParseBody(overLimitTxnResponse);

        await attachJsonResponse(testInfo, {
            status: overLimitTxnResponse.status(),
            headers: overLimitTxnResponse.headers(),
            body: overLimitTxnBody,
            name: 'over-limit-ecom-response'
        });

        console.log(`Over-limit ECOM status: ${overLimitTxnResponse.status()}`);
        console.log(`Response:`, JSON.stringify(overLimitTxnBody, null, 2));

        // Should fail - RC should NOT be '00'
        expect(overLimitTxnBody?.rc).not.toBe('00');
        console.log(`✅ Custom ECOM limit enforced - transaction rejected with RC: ${overLimitTxnBody?.rc}`);

        // Step 4: Try ECOM transaction of ₹5,000 (within custom limit) - should SUCCEED
        console.log('\n--- Verification: ECOM ₹5,000 (should SUCCEED) ---');
        const withinLimitTxnPayload = buildDemoTxnPayload(cardId, 'ECOM', '5000');
        const withinLimitTxnResponse = await demoTxnApi.performTransaction(withinLimitTxnPayload, tokenDetails.token);
        const withinLimitTxnBody = await safeParseBody(withinLimitTxnResponse);

        await attachJsonResponse(testInfo, {
            status: withinLimitTxnResponse.status(),
            headers: withinLimitTxnResponse.headers(),
            body: withinLimitTxnBody,
            name: 'within-limit-ecom-response'
        });

        console.log(`Within-limit ECOM status: ${withinLimitTxnResponse.status()}`);
        console.log(`Response:`, JSON.stringify(withinLimitTxnBody, null, 2));

        // Should succeed - RC should be '00'
        expect([200, 201, 202]).toContain(withinLimitTxnResponse.status());
        expect(withinLimitTxnBody?.rc).toBe('00');
        console.log(`✅ ECOM within custom limit succeeded`);
    });

    test('should create and verify ATM PER_TXN custom limit via demo transaction', async ({ request }, testInfo) => {
        // Create a FULL KYC customer
        const { customerId, cardId, walletId } = await createCustomerWithKycAndCard(request, 'CSC_FULL_KYC');

        console.log('\n=== Setting Custom ATM PER_TXN Limit (₹1,000) ===');

        // Step 1: First load some balance to perform transactions
        console.log('Loading initial balance...');
        const initialLoadResult = await loadCard(cardId, walletId, '20000');
        expect([200, 201, 202]).toContain(initialLoadResult.status);
        console.log(`✅ Loaded ₹20,000 initial balance`);

        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 2: Set custom ATM per-transaction limit to ₹1,000 (Issuer limit is ₹2,000)
        const customLimit = 1000;
        const payload = CustomerIssuerRulesApi.buildCustomRulesPayload(
            customerId,
            'ATM',
            [
                {
                    ruleOn: 'PER_TXN',
                    limitType: 'AMOUNT',
                    value: customLimit,
                    message: 'Custom ATM per transaction limit exceeded'
                }
            ],
            'CSC'
        );

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/rules/customer-issuer',
            token: tokenDetails.token,
            payload,
            name: 'set-atm-limit-request'
        });

        const ruleResponse = await customerIssuerRulesApi.createCustomerIssuerRule(payload, tokenDetails.token);
        const ruleBody = await safeParseBody(ruleResponse);

        await attachJsonResponse(testInfo, {
            status: ruleResponse.status(),
            headers: ruleResponse.headers(),
            body: ruleBody,
            name: 'set-atm-limit-response'
        });

        console.log(`Set limit response: ${ruleResponse.status()}`);
        console.log(`Response:`, JSON.stringify(ruleBody, null, 2));

        expect([200, 201]).toContain(ruleResponse.status());
        expect(ruleBody?.success).toBe(true);
        console.log(`✅ Custom ATM limit set: ₹${customLimit.toLocaleString()}`);

        // Wait for rule to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        const demoTxnApi = new DemoTransactionApi(apiClient);

        // Step 3: Try ATM transaction of ₹1,500 (exceeds custom limit of ₹1,000) - should FAIL
        console.log('\n--- Verification: ATM ₹1,500 (should FAIL) ---');
        const overLimitTxnPayload = buildDemoTxnPayload(cardId, 'ATM', '1500');
        const overLimitTxnResponse = await demoTxnApi.performTransaction(overLimitTxnPayload, tokenDetails.token);
        const overLimitTxnBody = await safeParseBody(overLimitTxnResponse);

        await attachJsonResponse(testInfo, {
            status: overLimitTxnResponse.status(),
            headers: overLimitTxnResponse.headers(),
            body: overLimitTxnBody,
            name: 'over-limit-atm-response'
        });

        console.log(`Over-limit ATM status: ${overLimitTxnResponse.status()}`);
        console.log(`Response:`, JSON.stringify(overLimitTxnBody, null, 2));

        // Should fail - RC should NOT be '00'
        expect(overLimitTxnBody?.rc).not.toBe('00');
        console.log(`✅ Custom ATM limit enforced - transaction rejected with RC: ${overLimitTxnBody?.rc}`);

        // Step 4: Try ATM transaction of ₹500 (within custom limit) - should SUCCEED
        console.log('\n--- Verification: ATM ₹500 (should SUCCEED) ---');
        const withinLimitTxnPayload = buildDemoTxnPayload(cardId, 'ATM', '500');
        const withinLimitTxnResponse = await demoTxnApi.performTransaction(withinLimitTxnPayload, tokenDetails.token);
        const withinLimitTxnBody = await safeParseBody(withinLimitTxnResponse);

        await attachJsonResponse(testInfo, {
            status: withinLimitTxnResponse.status(),
            headers: withinLimitTxnResponse.headers(),
            body: withinLimitTxnBody,
            name: 'within-limit-atm-response'
        });

        console.log(`Within-limit ATM status: ${withinLimitTxnResponse.status()}`);
        console.log(`Response:`, JSON.stringify(withinLimitTxnBody, null, 2));

        // Should succeed - RC should be '00'
        expect([200, 201, 202]).toContain(withinLimitTxnResponse.status());
        expect(withinLimitTxnBody?.rc).toBe('00');
        console.log(`✅ ATM within custom limit succeeded`);
    });

    test('should create and verify POS PER_TXN custom limit via demo transaction', async ({ request }, testInfo) => {
        // Create a FULL KYC customer
        const { customerId, cardId, walletId } = await createCustomerWithKycAndCard(request, 'CSC_FULL_KYC');

        console.log('\n=== Setting Custom POS PER_TXN Limit (₹2,000) ===');

        // Step 1: First load some balance to perform transactions
        console.log('Loading initial balance...');
        const initialLoadResult = await loadCard(cardId, walletId, '20000');
        expect([200, 201, 202]).toContain(initialLoadResult.status);
        console.log(`✅ Loaded ₹20,000 initial balance`);

        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 2: Set custom POS per-transaction limit to ₹2,000
        const customLimit = 2000;
        const payload = CustomerIssuerRulesApi.buildCustomRulesPayload(
            customerId,
            'POS',
            [
                {
                    ruleOn: 'PER_TXN',
                    limitType: 'AMOUNT',
                    value: customLimit,
                    message: 'Custom POS per transaction limit exceeded'
                }
            ],
            'CSC'
        );

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/rules/customer-issuer',
            token: tokenDetails.token,
            payload,
            name: 'set-pos-limit-request'
        });

        const ruleResponse = await customerIssuerRulesApi.createCustomerIssuerRule(payload, tokenDetails.token);
        const ruleBody = await safeParseBody(ruleResponse);

        await attachJsonResponse(testInfo, {
            status: ruleResponse.status(),
            headers: ruleResponse.headers(),
            body: ruleBody,
            name: 'set-pos-limit-response'
        });

        console.log(`Set limit response: ${ruleResponse.status()}`);
        console.log(`Response:`, JSON.stringify(ruleBody, null, 2));

        expect([200, 201]).toContain(ruleResponse.status());
        expect(ruleBody?.success).toBe(true);
        console.log(`✅ Custom POS limit set: ₹${customLimit.toLocaleString()}`);

        // Wait for rule to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        const demoTxnApi = new DemoTransactionApi(apiClient);

        // Step 3: Try POS transaction of ₹4,000 (exceeds custom limit) - should FAIL
        console.log('\n--- Verification: POS ₹4,000 (should FAIL) ---');
        const overLimitTxnPayload = buildDemoTxnPayload(cardId, 'POS', '4000');
        const overLimitTxnResponse = await demoTxnApi.performTransaction(overLimitTxnPayload, tokenDetails.token);
        const overLimitTxnBody = await safeParseBody(overLimitTxnResponse);

        await attachJsonResponse(testInfo, {
            status: overLimitTxnResponse.status(),
            headers: overLimitTxnResponse.headers(),
            body: overLimitTxnBody,
            name: 'over-limit-pos-response'
        });

        console.log(`Over-limit POS status: ${overLimitTxnResponse.status()}`);
        console.log(`Response:`, JSON.stringify(overLimitTxnBody, null, 2));

        // Should fail - RC should NOT be '00'
        expect(overLimitTxnBody?.rc).not.toBe('00');
        console.log(`✅ Custom POS limit enforced - transaction rejected with RC: ${overLimitTxnBody?.rc}`);

        // Step 4: Try POS transaction of ₹2,000 (within custom limit) - should SUCCEED
        console.log('\n--- Verification: POS ₹2,000 (should SUCCEED) ---');
        const withinLimitTxnPayload = buildDemoTxnPayload(cardId, 'POS', '2000');
        const withinLimitTxnResponse = await demoTxnApi.performTransaction(withinLimitTxnPayload, tokenDetails.token);
        const withinLimitTxnBody = await safeParseBody(withinLimitTxnResponse);

        await attachJsonResponse(testInfo, {
            status: withinLimitTxnResponse.status(),
            headers: withinLimitTxnResponse.headers(),
            body: withinLimitTxnBody,
            name: 'within-limit-pos-response'
        });

        console.log(`Within-limit POS status: ${withinLimitTxnResponse.status()}`);
        console.log(`Response:`, JSON.stringify(withinLimitTxnBody, null, 2));

        // Should succeed - RC should be '00'
        expect([200, 201, 202]).toContain(withinLimitTxnResponse.status());
        expect(withinLimitTxnBody?.rc).toBe('00');
        console.log(`✅ POS within custom limit succeeded`);
    });

    test('should create and verify TAP (Contactless) PER_TXN custom limit via demo transaction', async ({ request }, testInfo) => {
        // Create a FULL KYC customer
        const { customerId, cardId, walletId } = await createCustomerWithKycAndCard(request, 'CSC_FULL_KYC');

        console.log('\n=== Setting Custom TAP PER_TXN Limit (₹2,000) ===');

        // Step 1: First load some balance to perform transactions
        console.log('Loading initial balance...');
        const initialLoadResult = await loadCard(cardId, walletId, '20000');
        expect([200, 201, 202]).toContain(initialLoadResult.status);
        console.log(`✅ Loaded ₹20,000 initial balance`);

        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 2: Set custom TAP per-transaction limit to ₹2,000 (Issuer limit is ₹5,000)
        const customLimit = 2000;
        const payload = CustomerIssuerRulesApi.buildCustomRulesPayload(
            customerId,
            'CL',  // CL = Contactless (TAP) for rules API
            [
                {
                    ruleOn: 'PER_TXN',
                    limitType: 'AMOUNT',
                    value: customLimit,
                    message: 'Custom TAP per transaction limit exceeded'
                }
            ],
            'CSC'
        );

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/rules/customer-issuer',
            token: tokenDetails.token,
            payload,
            name: 'set-tap-limit-request'
        });

        const ruleResponse = await customerIssuerRulesApi.createCustomerIssuerRule(payload, tokenDetails.token);
        const ruleBody = await safeParseBody(ruleResponse);

        await attachJsonResponse(testInfo, {
            status: ruleResponse.status(),
            headers: ruleResponse.headers(),
            body: ruleBody,
            name: 'set-tap-limit-response'
        });

        console.log(`Set limit response: ${ruleResponse.status()}`);
        console.log(`Response:`, JSON.stringify(ruleBody, null, 2));

        expect([200, 201]).toContain(ruleResponse.status());
        expect(ruleBody?.success).toBe(true);
        console.log(`✅ Custom TAP limit set: ₹${customLimit.toLocaleString()}`);

        // Wait for rule to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        const demoTxnApi = new DemoTransactionApi(apiClient);

        // Step 3: Try TAP transaction of ₹3,000 (exceeds custom limit of ₹2,000) - should FAIL
        console.log('\n--- Verification: TAP ₹3,000 (should FAIL) ---');
        const overLimitTxnPayload = buildDemoTxnPayload(cardId, 'TAP', '3000');
        const overLimitTxnResponse = await demoTxnApi.performTransaction(overLimitTxnPayload, tokenDetails.token);
        const overLimitTxnBody = await safeParseBody(overLimitTxnResponse);

        await attachJsonResponse(testInfo, {
            status: overLimitTxnResponse.status(),
            headers: overLimitTxnResponse.headers(),
            body: overLimitTxnBody,
            name: 'over-limit-tap-response'
        });

        console.log(`Over-limit TAP status: ${overLimitTxnResponse.status()}`);
        console.log(`Response:`, JSON.stringify(overLimitTxnBody, null, 2));

        // Should fail - RC should NOT be '00'
        expect(overLimitTxnBody?.rc).not.toBe('00');
        console.log(`✅ Custom TAP limit enforced - transaction rejected with RC: ${overLimitTxnBody?.rc}`);

        // Step 4: Try TAP transaction of ₹1,000 (within custom limit) - should SUCCEED
        console.log('\n--- Verification: TAP ₹1,000 (should SUCCEED) ---');
        const withinLimitTxnPayload = buildDemoTxnPayload(cardId, 'TAP', '1000');
        const withinLimitTxnResponse = await demoTxnApi.performTransaction(withinLimitTxnPayload, tokenDetails.token);
        const withinLimitTxnBody = await safeParseBody(withinLimitTxnResponse);

        await attachJsonResponse(testInfo, {
            status: withinLimitTxnResponse.status(),
            headers: withinLimitTxnResponse.headers(),
            body: withinLimitTxnBody,
            name: 'within-limit-tap-response'
        });

        console.log(`Within-limit TAP status: ${withinLimitTxnResponse.status()}`);
        console.log(`Response:`, JSON.stringify(withinLimitTxnBody, null, 2));

        // Should succeed - RC should be '00'
        expect([200, 201, 202]).toContain(withinLimitTxnResponse.status());
        expect(withinLimitTxnBody?.rc).toBe('00');
        console.log(`✅ TAP within custom limit succeeded`);
    });

    // NOTE: HOLDING_AMOUNT test skipped - backend doesn't seem to enforce holding amount limits via custom rules
    // The test showed that even after setting a ₹25,000 holding limit, 
    // loading ₹10,000 after a ₹20,000 balance (total ₹30,000) still succeeded.
    // This may need backend investigation.
    test('should create and verify CARD_LOAD HOLDING_AMOUNT custom limit', async ({ request }, testInfo) => {
        // Create a FULL KYC customer
        const { customerId, cardId, walletId } = await createCustomerWithKycAndCard(request, 'CSC_FULL_KYC');

        console.log('\n=== Setting Custom HOLDING_AMOUNT Limit (₹25,000) ===');

        // Step 1: First load some balance (£20,000)
        console.log('Loading initial balance...');
        const initialLoadResult = await loadCard(cardId, walletId, '20000');
        expect([200, 201, 202]).toContain(initialLoadResult.status);
        console.log(`✅ Loaded ₹20,000 initial balance`);

        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 2: Set custom HOLDING_AMOUNT limit to ₹25,000
        // (Current balance 20k, so can only load 5k more)
        const holdingLimit = 25000;
        const payload = CustomerIssuerRulesApi.buildCardLoadRulesPayload(
            customerId,
            'CSC',
            { holdingAmount: holdingLimit }
        );

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/rules/customer-issuer',
            token: tokenDetails.token,
            payload,
            name: 'set-holding-limit-request'
        });

        const ruleResponse = await customerIssuerRulesApi.createCustomerIssuerRule(payload, tokenDetails.token);
        const ruleBody = await safeParseBody(ruleResponse);

        await attachJsonResponse(testInfo, {
            status: ruleResponse.status(),
            headers: ruleResponse.headers(),
            body: ruleBody,
            name: 'set-holding-limit-response'
        });

        expect([200, 201]).toContain(ruleResponse.status());
        expect(ruleBody?.success).toBe(true);
        console.log(`✅ Custom holding limit set: ₹${holdingLimit.toLocaleString()}`);

        // Wait for rule to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Step 3: Load ₹10,000 (total would be ₹30,000 > ₹25,000) - should FAIL
        console.log('\n--- Verification: Load ₹10,000 more (should FAIL - exceeds holding limit) ---');
        const overHoldingResult = await loadCard(cardId, walletId, '10000');

        await attachJsonResponse(testInfo, {
            status: overHoldingResult.status,
            headers: {},
            body: overHoldingResult.body,
            name: 'over-holding-load-response'
        });

        console.log(`Over-holding load status: ${overHoldingResult.status}`);
        console.log(`Response:`, JSON.stringify(overHoldingResult.body, null, 2));

        // Should fail - either non-200 status or failedWallets > 0
        expect(overHoldingResult.status >= 400 || overHoldingResult.body?.failedWallets > 0).toBeTruthy();
        console.log(`✅ Custom holding limit enforced - additional load rejected`);

        // Step 4: Load ₹5,000 (total would be ₹25,000, exactly at limit) - should SUCCEED
        console.log('\n--- Verification: Load ₹5,000 (should SUCCEED) ---');
        const withinHoldingResult = await loadCard(cardId, walletId, '5000');

        await attachJsonResponse(testInfo, {
            status: withinHoldingResult.status,
            headers: {},
            body: withinHoldingResult.body,
            name: 'within-holding-load-response'
        });

        expect([200, 201, 202]).toContain(withinHoldingResult.status);
        console.log(`✅ Load within custom holding limit succeeded`);
    });

    test.describe('CSC - MIN KYC Custom Limits', () => {
        test('should create and verify MIN KYC CARD_LOAD PER_TXN custom limit', async ({ request }, testInfo) => {
            // Create a MIN KYC customer
            const { customerId, cardId, walletId } = await createCustomerWithKycAndCard(request, 'CSC_MIN_KYC');

            console.log('\n=== Setting Custom MIN KYC CARD_LOAD PER_TXN Limit (₹5,000) ===');
            // Issuer Limit for MIN KYC Load is ₹10,000

            // Step 1: Set custom limit to ₹5,000
            const customLimit = 5000;
            const payload = CustomerIssuerRulesApi.buildCardLoadRulesPayload(
                customerId,
                'CSC',
                {
                    perTxn: customLimit,
                    holdingAmount: 10000,
                    perDay: 10000,
                    perMonth: 10000,
                    perYear: 10000
                }
            );

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/rules/customer-issuer',
                token: tokenDetails.token,
                payload,
                name: 'set-min-kyc-load-limit-request'
            });

            const ruleResponse = await customerIssuerRulesApi.createCustomerIssuerRule(payload, tokenDetails.token);
            const ruleBody = await safeParseBody(ruleResponse);

            await attachJsonResponse(testInfo, {
                status: ruleResponse.status(),
                headers: ruleResponse.headers(),
                body: ruleBody,
                name: 'set-min-kyc-load-limit-response'
            });

            expect([200, 201]).toContain(ruleResponse.status());
            expect(ruleBody?.success).toBe(true);
            console.log(`✅ Custom MIN KYC load limit set: ₹${customLimit.toLocaleString()}`);

            // Wait for rule to propagate
            await new Promise(resolve => setTimeout(resolve, 5000));

            // Step 2: Load ₹6,000 (exceeds custom limit) - should FAIL
            console.log('\n--- Verification: Load ₹6,000 (should FAIL) ---');
            const overLimitResult = await loadCard(cardId, walletId, '6000');

            await attachJsonResponse(testInfo, {
                status: overLimitResult.status,
                headers: {},
                body: overLimitResult.body,
                name: 'over-limit-min-kyc-load-response'
            });

            // Expect failure (either non-200 or failedWallets > 0)
            expect(overLimitResult.status >= 400 || overLimitResult.body?.failedWallets > 0).toBeTruthy();
            console.log(`✅ Custom limit enforced - load of ₹6,000 rejected`);

            // Step 3: Load ₹4,000 (within custom limit) - should SUCCEED
            console.log('\n--- Verification: Load ₹4,000 (should SUCCEED) ---');
            const withinLimitResult = await loadCard(cardId, walletId, '4000');

            await attachJsonResponse(testInfo, {
                status: withinLimitResult.status,
                headers: {},
                body: withinLimitResult.body,
                name: 'within-limit-min-kyc-load-response'
            });

            expect([200, 201, 202]).toContain(withinLimitResult.status);
            expect(withinLimitResult.body?.successfulWallets).toBe(1);
            console.log(`✅ Load within custom limit succeeded`);
        });

        test('should create and verify MIN KYC ECOM PER_TXN custom limit', async ({ request }, testInfo) => {
            // Create a MIN KYC customer
            // Need to set PIN for any transaction? ECOM usually requires logic similar to full KYC
            const { customerId, cardId, walletId, mobile } = await createCustomerWithKycAndCard(request, 'CSC_MIN_KYC');

            console.log('\n=== Setting Custom MIN KYC ECOM PER_TXN Limit (₹2,000) ===');
            // Issuer Limit for MIN KYC ECOM is ₹10,000

            // Step 1: Load balance for transaction
            console.log('Loading initial balance...');
            const initialLoadResult = await loadCard(cardId, walletId, '5000');
            expect([200, 201, 202]).toContain(initialLoadResult.status);
            console.log(`✅ Loaded ₹5,000 initial balance`);

            // Step 2: Set custom limit to ₹2,000
            const customLimit = 2000;
            const payload = CustomerIssuerRulesApi.buildCustomRulesPayload(
                customerId,
                'ECOM',
                [
                    {
                        ruleOn: 'PER_TXN',
                        limitType: 'AMOUNT',
                        value: customLimit,
                        message: 'Custom MIN KYC ECOM limit exceeded'
                    }
                ],
                'CSC'
            );

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/rules/customer-issuer',
                token: tokenDetails.token,
                payload,
                name: 'set-min-kyc-ecom-limit-request'
            });

            const ruleResponse = await customerIssuerRulesApi.createCustomerIssuerRule(payload, tokenDetails.token);
            const ruleBody = await safeParseBody(ruleResponse);

            await attachJsonResponse(testInfo, {
                status: ruleResponse.status(),
                headers: ruleResponse.headers(),
                body: ruleBody,
                name: 'set-min-kyc-ecom-limit-response'
            });

            expect([200, 201]).toContain(ruleResponse.status());
            expect(ruleBody?.success).toBe(true);
            console.log(`✅ Custom MIN KYC ECOM limit set: ₹${customLimit.toLocaleString()}`);

            // Wait for rule to propagate
            await new Promise(resolve => setTimeout(resolve, 5000));

            const demoTxnApi = new DemoTransactionApi(apiClient);

            // Step 3: ECOM Txn ₹3,000 (exceeds custom limit) - should FAIL
            console.log('\n--- Verification: ECOM ₹3,000 (should FAIL) ---');
            const overLimitTxnPayload = buildDemoTxnPayload(cardId, 'ECOM', '3000');
            const overLimitTxnResponse = await demoTxnApi.performTransaction(overLimitTxnPayload, tokenDetails.token);
            const overLimitTxnBody = await safeParseBody(overLimitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: overLimitTxnResponse.status(),
                headers: overLimitTxnResponse.headers(),
                body: overLimitTxnBody,
                name: 'over-limit-min-kyc-ecom-response'
            });

            // Should fail - RC should NOT be '00'
            expect(overLimitTxnBody?.rc).not.toBe('00');
            console.log(`✅ Custom limit enforced - transaction rejected with RC: ${overLimitTxnBody?.rc}`);

            // Step 4: ECOM Txn ₹1,000 (within custom limit) - should SUCCEED
            console.log('\n--- Verification: ECOM ₹1,000 (should SUCCEED) ---');
            const withinLimitTxnPayload = buildDemoTxnPayload(cardId, 'ECOM', '1000');
            const withinLimitTxnResponse = await demoTxnApi.performTransaction(withinLimitTxnPayload, tokenDetails.token);
            const withinLimitTxnBody = await safeParseBody(withinLimitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: withinLimitTxnResponse.status(),
                headers: withinLimitTxnResponse.headers(),
                body: withinLimitTxnBody,
                name: 'within-limit-min-kyc-ecom-response'
            });

            // Should succeed - RC should be '00'
            expect(withinLimitTxnBody?.rc).toBe('00');
            console.log(`✅ ECOM within custom limit succeeded`);
        });
    });
});


