//ENV={qa,sb} npx playwright test tests/api/csc/kyc/perTransactionLimits.spec.ts --workers=3

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { ORG_ID, CARD_PROGRAM_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/csc/org.constants';
import { CSC_LIMITS } from '../../../../constants/csc/limit.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { buildCustomerPayload, buildCardholderPayload, extractCardId } from '../orgs/payloads';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let cardLoadApi: CardLoadApi;
let demoTxnApi: DemoTransactionApi;
let tokenDetails: LoginTokenDetails;

test.describe('CSC KYC Per-Transaction Limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardLoadApi = new CardLoadApi(apiClient);
        demoTxnApi = new DemoTransactionApi(apiClient);
    });

    /**
     * Helper function to create a fresh customer and card with specified KYC level
     */
    async function createFreshCard(request: any, kycType: 'CSC_MIN_KYC' | 'CSC_FULL_KYC'): Promise<string> {
        console.log(`[Setup] Creating fresh ${kycType} card...`);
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

        // Create customer with 0 balance
        console.log('[Setup] Creating customer...');
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '0');
        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;

        const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
        expect(customerResponse.status()).toBe(200);

        // Update KYC
        console.log('[Setup] Updating KYC...');
        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, kycType, docValue, fullName);
        const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        expect([200, 201]).toContain(kycResponse.status());

        // Wait for backend propagation
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Create card
        console.log('[Setup] Creating cardholder...');
        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        expect([200, 201, 202]).toContain(cardResponse.status());

        const cardId = extractCardId(cardBody);
        if (!cardId) throw new Error('Failed to extract card ID');

        console.log(`✅ Created fresh ${kycType} card: ${cardId}`);

        // Wait for card creation to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Authenticate cardholder to get token for card flags
        console.log('[Setup] Authenticating cardholder...');
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const cardholderAuth = await cardholderAuthHelper.authenticateCardholder(
            mobileWithCountryCode,
            '111111',  // MPIN
            '111111',  // OTP
            { useCache: false }
        );

        // Enable card flags
        console.log('[Setup] Updating card flags...');
        const cardFlagsApi = new CardFlagsApi(tempClient);
        let flagsPayload: any;

        if (kycType === 'CSC_MIN_KYC') {
            // For MIN KYC, only enable ECOM
            flagsPayload = CardFlagsApi.buildCustomFlagsPayload(cardId, {
                ECOM_ENABLED: true,
                ATM_ENABLED: false,
                POS_ENABLED: false,
                CL_ENABLED: false
            });
        } else {
            // For FULL KYC, enable all flags
            flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        }

        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);
        expect(flagsResponse.status()).toBe(200);
        console.log(`✅ Enabled flags for ${kycType}`);

        await new Promise(resolve => setTimeout(resolve, 3000));

        if (kycType !== 'CSC_MIN_KYC') {
            console.log('[Setup] Setting ATM PIN...');
            const atmPinHelper = new AtmPinHelper();
            await atmPinHelper.setAtmPin(mobile);
            console.log(`✅ ATM PIN set`);
        }

        console.log('[Setup] Card creation complete.');
        return cardId;
    }

    test(`FULL KYC: Per-transaction load limit (Max ₹${CSC_LIMITS.FULL_KYC.LOAD.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        if (!walletId) throw new Error('CARD_PROGRAM_WALLET_ID not set');

        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.LOAD.PER_TXN;

        console.log('\n=== FULL KYC Per-Transaction Load Limit Test ===');

        // Test 1: Limit + 1 (Should Fail)
        await test.step(`Attempt to load ₹${limit + 1} (should fail)`, async () => {
            const overLimitPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: (limit + 1).toString() }],
                narration: 'Test over limit',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: overLimitPayload,
                name: 'full-kyc-over-limit-request'
            });

            const overLimitResponse = await apiClient.post('/issuance/v1/card/load', overLimitPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const overLimitBody = await safeParseBody(overLimitResponse);

            await attachJsonResponse(testInfo, {
                status: overLimitResponse.status(),
                headers: overLimitResponse.headers(),
                body: overLimitBody,
                name: 'full-kyc-over-limit-response'
            });

            console.log(`Over-limit (₹${limit + 1}) Status: ${overLimitResponse.status()}`);
            expect(overLimitResponse.status() >= 400 || overLimitBody?.failedWallets > 0).toBeTruthy();
            console.log('✅ Per-transaction limit enforced');
        });

        // Test 2: Exact Limit (Should Succeed)
        await test.step(`Load ₹${limit} (should succeed)`, async () => {
            const validPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: limit.toString() }],
                narration: 'Test valid limit',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: validPayload,
                name: 'full-kyc-valid-load-request'
            });

            const validResponse = await apiClient.post('/issuance/v1/card/load', validPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const validBody = await safeParseBody(validResponse);

            await attachJsonResponse(testInfo, {
                status: validResponse.status(),
                headers: validResponse.headers(),
                body: validBody,
                name: 'full-kyc-valid-load-response'
            });

            console.log(`Valid load (₹${limit}) Status: ${validResponse.status()}`);
            expect([200, 201, 202]).toContain(validResponse.status());
            expect(validBody?.successfulWallets).toBe(1);
            console.log('✅ Valid amount loaded successfully');
        });
    });

    test(`MIN KYC: Per-transaction load limit (Max ₹${CSC_LIMITS.MIN_KYC.LOAD.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        if (!walletId) throw new Error('CARD_PROGRAM_WALLET_ID not set');

        const minKycCardId = await createFreshCard(request, 'CSC_MIN_KYC');
        const limit = CSC_LIMITS.MIN_KYC.LOAD.PER_TXN;

        console.log('\n=== MIN KYC Per-Transaction Load Limit Test ===');

        // Test 1: Limit + 1 (Should Fail)
        await test.step(`Attempt to load ₹${limit + 1} (should fail)`, async () => {
            const overLimitPayload = {
                cardId: minKycCardId,
                wallets: [{ walletId, amount: (limit + 1).toString() }],
                narration: 'Test over limit',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: overLimitPayload,
                name: 'min-kyc-over-limit-request'
            });

            const overLimitResponse = await apiClient.post('/issuance/v1/card/load', overLimitPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const overLimitBody = await safeParseBody(overLimitResponse);

            await attachJsonResponse(testInfo, {
                status: overLimitResponse.status(),
                headers: overLimitResponse.headers(),
                body: overLimitBody,
                name: 'min-kyc-over-limit-response'
            });

            console.log(`Over-limit (₹${limit + 1}) Status: ${overLimitResponse.status()}`);
            expect(overLimitResponse.status() >= 400 || overLimitBody?.failedWallets > 0).toBeTruthy();
            console.log('✅ Per-transaction limit enforced');
        });

        // Test 2: Exact Limit (Should Succeed)
        await test.step(`Load ₹${limit} (should succeed)`, async () => {
            const validPayload = {
                cardId: minKycCardId,
                wallets: [{ walletId, amount: limit.toString() }],
                narration: 'Test valid limit',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: validPayload,
                name: 'min-kyc-valid-load-request'
            });

            const validResponse = await apiClient.post('/issuance/v1/card/load', validPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const validBody = await safeParseBody(validResponse);

            await attachJsonResponse(testInfo, {
                status: validResponse.status(),
                headers: validResponse.headers(),
                body: validBody,
                name: 'min-kyc-valid-load-response'
            });

            console.log(`Valid load (₹${limit}) Status: ${validResponse.status()}`);
            expect([200, 201, 202]).toContain(validResponse.status());
            expect(validBody?.successfulWallets).toBe(1);
            console.log('✅ Valid amount loaded successfully');
        });
    });

    async function loadCard(cardId: string, walletId: string, amount: string, testInfo: any) {
        const loadPayload = {
            cardId,
            wallets: [{ walletId, amount }],
            narration: `Load ${amount}`,
            refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
        };

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load',
            token: tokenDetails.token,
            payload: loadPayload,
            name: 'card-load-request'
        });

        const response = await apiClient.post('/issuance/v1/card/load', loadPayload, {
            timeout: 60000,
            headers: { Authorization: `Bearer ${tokenDetails.token}` }
        });
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body: body,
            name: 'card-load-response'
        });

        expect([200, 201, 202]).toContain(response.status());
        return body;
    }

    test(`FULL KYC: ATM Per-transaction limit (Max ₹${CSC_LIMITS.FULL_KYC.ATM.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.ATM.PER_TXN;
        const walletId = require('../../../../constants/csc/defaults.json')[ENV]?.DEFAULT_WALLET_ID;

        // Load sufficient balance
        await loadCard(fullKycCardId, walletId, (limit + 3000).toString(), testInfo);

        console.log('\n=== FULL KYC ATM Per-Transaction Limit Test ===');

        // Test 1: Limit + 1 (Should Fail)
        await test.step(`Attempt ATM ₹${limit + 1} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', (limit + 1).toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'atm-over-limit-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'atm-over-limit-response'
            });

            console.log(`Over-limit ATM Status: ${txnResponse.status()}, RC: ${txnBody?.rc}`);
            // Explicitly expect failure (RC not 00)
            expect(txnBody?.rc).not.toBe('00');
            console.log('✅ ATM Per-transaction limit enforced');
        });

        // Test 2: Exact Limit (Should Succeed)
        await test.step(`ATM ₹${limit} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', limit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'atm-valid-limit-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'atm-valid-limit-response'
            });

            console.log(`Valid ATM Status: ${txnResponse.status()}, RC: ${txnBody?.rc}`);
            expect(txnBody?.rc).toBe('00');
            console.log('✅ Valid ATM amount succeeded');
        });
    });

    test(`FULL KYC: POS Per-transaction limit (Max ₹${CSC_LIMITS.FULL_KYC.POS.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.POS.PER_TXN;
        const walletId = require('../../../../constants/csc/defaults.json')[ENV]?.DEFAULT_WALLET_ID;

        // Load sufficient balance (limit + extra)
        await loadCard(fullKycCardId, walletId, (limit + 2000).toString(), testInfo);

        console.log('\n=== FULL KYC POS Per-Transaction Limit Test ===');

        await test.step(`Attempt POS ₹${limit + 1} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', (limit + 1).toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'pos-over-limit-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'pos-over-limit-response'
            });

            expect(txnBody?.rc).not.toBe('00');
            console.log('✅ POS Per-transaction limit enforced');
        });

        await test.step(`POS ₹${limit} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', limit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'pos-valid-limit-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'pos-valid-limit-response'
            });

            expect(txnBody?.rc).toBe('00');
            console.log('✅ Valid POS amount succeeded');
        });
    });

    test(`FULL KYC: ECOM Per-transaction limit (Max ₹${CSC_LIMITS.FULL_KYC.ECOM.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.ECOM.PER_TXN;
        const walletId = require('../../../../constants/csc/defaults.json')[ENV]?.DEFAULT_WALLET_ID;

        // Load sufficient balance (split to avoid load limits)
        await loadCard(fullKycCardId, walletId, limit.toString(), testInfo);
        await loadCard(fullKycCardId, walletId, '2000', testInfo);

        console.log('\n=== FULL KYC ECOM Per-Transaction Limit Test ===');

        await test.step(`Attempt ECOM ₹${limit + 1} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', (limit + 1).toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'ecom-over-limit-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'ecom-over-limit-response'
            });

            expect(txnBody?.rc).not.toBe('00');
            console.log('✅ ECOM Per-transaction limit enforced');
        });

        await test.step(`ECOM ₹${limit} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', limit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'ecom-valid-limit-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'ecom-valid-limit-response'
            });

            expect(txnBody?.rc).toBe('00');
            console.log('✅ Valid ECOM amount succeeded');
        });
    });

    test(`FULL KYC: TAP Per-transaction limit (Max ₹${CSC_LIMITS.FULL_KYC.TAP.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.TAP.PER_TXN;
        const walletId = require('../../../../constants/csc/defaults.json')[ENV]?.DEFAULT_WALLET_ID;

        await loadCard(fullKycCardId, walletId, (limit + 2000).toString(), testInfo);

        console.log('\n=== FULL KYC TAP Per-Transaction Limit Test ===');

        await test.step(`Attempt TAP ₹${limit + 1} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', (limit + 1).toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'tap-over-limit-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'tap-over-limit-response'
            });

            expect(txnBody?.rc).not.toBe('00');
            console.log('✅ TAP Per-transaction limit enforced');
        });

        await test.step(`TAP ₹${limit} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', limit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'tap-valid-limit-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'tap-valid-limit-response'
            });

            expect(txnBody?.rc).toBe('00');
            console.log('✅ Valid TAP amount succeeded');
        });
    });
});
