//ENV={qa,sb} npx playwright test tests/api/csc/kyc/loadLimits.spec.ts --workers=4

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { MIN_KYC_CARD_ID, FULL_KYC_CARD_ID } from '../../../../constants/csc/cardholder.constants';
import { ORG_ID, CARD_PROGRAM_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/csc/org.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { buildCustomerPayload, buildCardholderPayload, extractCardId } from '../orgs/payloads';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let cardLoadApi: CardLoadApi;
let cardsApi: CardsApi;
let tokenDetails: LoginTokenDetails;

test.describe('CSC KYC Load Limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardLoadApi = new CardLoadApi(apiClient);
        cardsApi = new CardsApi(apiClient);
    });

    /**
     * Helper function to create a fresh customer and card with specified KYC level
     * @param request - Playwright request context
     * @param kycType - 'CSC_MIN_KYC' or 'CSC_FULL_KYC'
     * @returns cardId of the created card
     */
    async function createFreshCard(request: any, kycType: 'CSC_MIN_KYC' | 'CSC_FULL_KYC'): Promise<string> {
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

        // Create customer with 0 balance to ensure we can load full limits later
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '0');
        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;

        const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
        expect(customerResponse.status()).toBe(200);

        // Update KYC
        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, kycType, docValue, fullName);
        const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        expect([200, 201]).toContain(kycResponse.status());

        // Wait for backend propagation
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Create card
        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        expect([200, 201, 202]).toContain(cardResponse.status());

        const cardId = extractCardId(cardBody);
        if (!cardId) throw new Error('Failed to extract card ID');

        console.log(`✅ Created fresh ${kycType} card: ${cardId}`);

        // Wait for card creation to propagate
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Authenticate cardholder to get token for card flags (CSC requires cardholder auth, not admin)
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const cardholderAuth = await cardholderAuthHelper.authenticateCardholder(
            mobileWithCountryCode,
            '111111',  // MPIN
            '111111',  // OTP
            { useCache: false }
        );
        console.log(`✅ Cardholder authenticated for card flags`);

        // Enable card flags using cardholder token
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

        console.log(`Setting flags for ${kycType}. Payload:`, JSON.stringify(flagsPayload, null, 2));

        // Update flags using cardholder token (admin token will get 403 for CSC)
        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);

        if (flagsResponse.status() !== 200) {
            const flagsBody = await safeParseBody(flagsResponse);
            console.log(`⚠️ Failed to enable card flags: ${flagsResponse.status()}`);
            console.log(`   Response: ${JSON.stringify(flagsBody)}`);
            throw new Error(`Failed to enable card flags with status ${flagsResponse.status()}`);
        }

        console.log(`✅ Enabled flags for ${kycType}`);
        await new Promise(resolve => setTimeout(resolve, 3000)); // Wait for propagation

        return cardId;
    }

    async function getCardBalance(request: any, cardId: string): Promise<number> {
        const tempClient = new ApiClient(request);
        const tempCardsApi = new CardsApi(tempClient);
        const balanceResponse = await tempCardsApi.fetchCardDetails(cardId, tokenDetails.token);
        const balanceBody = await safeParseBody(balanceResponse);
        return parseFloat(balanceBody?.wallets?.prepaidBalance || balanceBody?.wallets?.appBalances?.[0]?.balance || '0');
    }

    test('FULL KYC: Per-transaction load limit (Max ₹2,00,000)', async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        if (!walletId) throw new Error('CARD_PROGRAM_WALLET_ID not set and not found in defaults.');

        // Create fresh FULL KYC card for this test
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');

        console.log('\n=== FULL KYC Per-Transaction Load Limit Test ===');

        // Test 1: Attempt to load >200,000 (should fail)
        await test.step('Attempt to load ₹2,00,001 (should fail)', async () => {
            const overLimitPayload = {
                cardId: fullKycCardId,
                wallets: [{
                    walletId,
                    amount: '200001'
                }],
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
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            const overLimitBody = await safeParseBody(overLimitResponse);

            await attachJsonResponse(testInfo, {
                status: overLimitResponse.status(),
                headers: overLimitResponse.headers(),
                body: overLimitBody,
                name: 'full-kyc-over-limit-response'
            });

            console.log(`Over-limit (₹2,00,001) Response Status: ${overLimitResponse.status()}`);
            console.log(`Response Body:`, JSON.stringify(overLimitBody, null, 2));

            // Should fail - expect error status or failed wallets
            expect(overLimitResponse.status() >= 400 || overLimitBody?.failedWallets > 0).toBeTruthy();
            expect(overLimitBody?.failedWallets).toBe(1);
            console.log('✅ Per-transaction limit enforced');
        });

        // Test 2: Load exactly 200,000 (should succeed)
        await test.step('Load ₹2,00,000 (should succeed)', async () => {
            const validPayload = {
                cardId: fullKycCardId,
                wallets: [{
                    walletId,
                    amount: '200000'
                }],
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
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            const validBody = await safeParseBody(validResponse);

            await attachJsonResponse(testInfo, {
                status: validResponse.status(),
                headers: validResponse.headers(),
                body: validBody,
                name: 'full-kyc-valid-load-response'
            });

            console.log(`Valid load (₹2,00,000) Status: ${validResponse.status()}`);

            // Should succeed with 200/201/202
            expect([200, 201, 202]).toContain(validResponse.status());

            // Check response body for successful wallet load
            const loadedWallet = validBody?.wallets?.[0];
            console.log(`Response:`, JSON.stringify(validBody, null, 2));

            const expectedAmount = '200000';
            const actualAmount = loadedWallet?.amount || '0';
            const actualBalance = parseFloat(loadedWallet?.balance || '0');
            const expectedBalance = 200000;

            // Log expected vs actual
            console.log(`\n=== FULL KYC Load Verification ===`);
            console.log(`Expected Amount: ${expectedAmount}`);
            console.log(`Actual Amount: ${actualAmount}`);
            console.log(`Expected Balance: >= ${expectedBalance}`);
            console.log(`Actual Balance: ${actualBalance}`);

            // Assert expectations
            expect(actualAmount).toBe(expectedAmount);
            expect(actualBalance).toBeGreaterThanOrEqual(expectedBalance);
            console.log('✅ Valid amount loaded successfully');
        });
    });

    test('MIN KYC: Per-transaction load limit (Max ₹10,000)', async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        if (!walletId) throw new Error('CARD_PROGRAM_WALLET_ID not set and not found in defaults.');

        // Create fresh MIN KYC card for this test
        const minKycCardId = await createFreshCard(request, 'CSC_MIN_KYC');

        console.log('\n=== MIN KYC Per-Transaction Load Limit Test ===');

        // Test 1: Attempt to load >10,000 (should fail)
        await test.step('Attempt to load ₹10,001 (should fail)', async () => {
            const overLimitPayload = {
                cardId: minKycCardId,
                wallets: [{
                    walletId,
                    amount: '10001'
                }],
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
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            const overLimitBody = await safeParseBody(overLimitResponse);

            await attachJsonResponse(testInfo, {
                status: overLimitResponse.status(),
                headers: overLimitResponse.headers(),
                body: overLimitBody,
                name: 'min-kyc-over-limit-response'
            });

            console.log(`Over-limit (₹10,001) Response Status: ${overLimitResponse.status()}`);
            console.log(`Response Body:`, JSON.stringify(overLimitBody, null, 2));

            // Should fail - expect error status or failed wallets
            expect(overLimitResponse.status() >= 400 || overLimitBody?.failedWallets > 0).toBeTruthy();
            expect(overLimitBody?.failedWallets).toBe(1);
            console.log('✅ Per-transaction limit enforced');
        });

        // Test 2: Load exactly 10,000 (should succeed)
        await test.step('Load ₹10,000 (should succeed)', async () => {
            const validPayload = {
                cardId: minKycCardId,
                wallets: [{
                    walletId,
                    amount: '10000'
                }],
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
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            const validBody = await safeParseBody(validResponse);

            await attachJsonResponse(testInfo, {
                status: validResponse.status(),
                headers: validResponse.headers(),
                body: validBody,
                name: 'min-kyc-valid-load-response'
            });

            console.log(`Valid load (₹10,000) Status: ${validResponse.status()}`);

            // Should succeed with 200/201/202
            expect([200, 201, 202]).toContain(validResponse.status());

            // Check response body for successful wallet load
            const loadedWallet = validBody?.wallets?.[0];
            console.log(`Response:`, JSON.stringify(validBody, null, 2));

            const expectedAmount = '10000';
            const actualAmount = loadedWallet?.amount || '0';
            const actualBalance = parseFloat(loadedWallet?.balance || '0');
            const expectedBalance = 10000;

            expect(actualAmount).toBe(expectedAmount);
            expect(actualBalance).toBeGreaterThanOrEqual(expectedBalance);
            console.log('✅ Valid amount loaded successfully');
        });
    });

    // NOTE: FULL KYC monthly limit tests have been moved to monthlyLimits.spec.ts
    // for better parallel execution with --workers=5

    test('MIN KYC: Monthly & Yearly Load Limits (₹1,20,000)', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        if (!walletId) throw new Error('CARD_PROGRAM_WALLET_ID not set and not found in defaults.');

        const apiClient = new ApiClient(request);
        const cardsApi = new CardsApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        // Create fresh card for this test
        const minKycCardId = await createFreshCard(request, 'CSC_MIN_KYC');

        console.log('\n=== MIN KYC Monthly & Yearly Load Limits Test (₹1,20,000) ===');
        console.log('Strategy: Simulate 12 months of ₹10k load & spend.');
        console.log('1. Verify Monthly Load Limit (₹10k) in Month 1.');
        console.log('2. Verify Yearly Load Limit (₹1.2L) after 12 months.');
        console.log('Note: ECOM limits cannot be tested due to load limit conflicts.');

        let totalYearlyLoad = 0;

        // Simulate 12 months
        for (let month = 1; month <= 12; month++) {
            await test.step(`Month ${month}: Load & Spend ₹10,000`, async () => {
                console.log(`\n--- Month ${month} ---`);

                // 1. Load ₹10,000
                const loadPayload = {
                    cardId: minKycCardId,
                    wallets: [{ walletId, amount: '10000' }],
                    narration: `Month ${month} Load`,
                    refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                };

                const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                    timeout: 60000,
                    headers: {
                        Authorization: `Bearer ${tokenDetails.token}`,
                        'Content-Type': 'application/json',
                    },
                });
                const loadBody = await safeParseBody(loadResponse);

                console.log(`Load ₹10,000: Status ${loadResponse.status()}`);
                expect([200, 201, 202]).toContain(loadResponse.status());
                expect(loadBody?.successfulWallets).toBe(1);

                totalYearlyLoad += 10000;

                // 2. If Month 1, Verify Monthly Limit (Try loading another 10k)
                if (month === 1) {
                    console.log(`\nVerifying Monthly Limit (₹10,000) in Month 1...`);
                    const extraLoadPayload = {
                        cardId: minKycCardId,
                        wallets: [{ walletId, amount: '10000' }],
                        narration: 'Extra Load (Should Fail)',
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                    };

                    const extraLoadResponse = await apiClient.post('/issuance/v1/card/load', extraLoadPayload, {
                        timeout: 60000,
                        headers: {
                            Authorization: `Bearer ${tokenDetails.token}`,
                            'Content-Type': 'application/json',
                        },
                    });
                    const extraLoadBody = await safeParseBody(extraLoadResponse);

                    console.log(`Extra Load Status: ${extraLoadResponse.status()}`);
                    expect(extraLoadResponse.status() >= 400 || extraLoadBody?.failedWallets > 0).toBeTruthy();
                    console.log(`✅ Monthly limit verified.`);
                }

                await new Promise(resolve => setTimeout(resolve, 2000));

                // 3. Spend ₹10,000 (ECOM)
                const txnPayload = buildDemoTxnPayload(minKycCardId, 'ECOM', '10000');
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                console.log(`ECOM ₹10,000: Status ${txnResponse.status()}, RC: ${txnBody?.rc || 'N/A'}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00'); // Ensure transaction success

                // Verify transaction success
                if (txnBody?.rc !== '00' && !txnBody?.txnId) {
                    console.log(`  ⚠️ Transaction might have failed. Body:`, JSON.stringify(txnBody));
                }
                expect(txnBody?.rc === '00' || !!txnBody?.txnId).toBeTruthy();

                const txnId = txnBody?.txnId || txnBody?.txn_id;

                await new Promise(resolve => setTimeout(resolve, 1000));

                // 4. Verify Wallet Empty
                const balance = await getCardBalance(request, minKycCardId);
                console.log(`Wallet balance: ₹${balance}`);
                if (balance > 0) throw new Error(`Wallet not empty! Balance: ${balance}`);

                // Note: For MIN KYC, monthly load limit = monthly ECOM limit = ₹10,000
                // and yearly load limit = yearly ECOM limit = ₹1,20,000
                // We can't test yearly ECOM limit because:
                // 1. We've loaded ₹1.2L (12 × ₹10k) - hit yearly load limit
                // 2. We've spent ₹1.2L on ECOM
                // 3. We can't load more money to test ECOM limit (yearly load limit already hit)
                // The yearly LOAD limit is verified separately after this loop (line 789).

                // 5. Backdate Transaction & Load to clear monthly limits
                // Backdate by 35 days (user specified) to move to previous month
                // This assumes the API shifts existing entries or clock cumulatively
                const daysBack = 35;

                if (txnId) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * daysBack, `Month ${month} Txn Backdate`);
                    await cardBackdateApi.backdateCardTransaction(minKycCardId, txnId, backdatePayload, tokenDetails.token);
                }

                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * daysBack, `Month ${month} Load Backdate`);
                await cardBackdateApi.backdateCardLoadEntries(minKycCardId, loadBackdatePayload, tokenDetails.token);

                console.log(`Backdated by ${daysBack} days.`);
                await new Promise(resolve => setTimeout(resolve, 2000));
            });
        }

        // Verify Yearly Load Limit (₹1.2L)
        await test.step('Verify Yearly Load Limit (₹1,20,000 exceeded)', async () => {
            console.log(`\n=== Verifying Yearly Load Limit ===`);
            console.log(`Total loaded this year: ₹${totalYearlyLoad.toLocaleString()}`);
            console.log(`Trying 13th load (should fail)...`);

            const yearlyLimitPayload = {
                cardId: minKycCardId,
                wallets: [{ walletId, amount: '10000' }],
                narration: 'Yearly Limit Test',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            const yearlyLimitResponse = await apiClient.post('/issuance/v1/card/load', yearlyLimitPayload, {
                timeout: 60000,
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            const yearlyLimitBody = await safeParseBody(yearlyLimitResponse);

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: yearlyLimitPayload,
                name: 'yearly-limit-exceeded-request'
            });

            await attachJsonResponse(testInfo, {
                status: yearlyLimitResponse.status(),
                headers: yearlyLimitResponse.headers(),
                body: yearlyLimitBody,
                name: 'yearly-limit-exceeded-response'
            });

            console.log(`Yearly limit load status: ${yearlyLimitResponse.status()}`);
            console.log(`Response:`, JSON.stringify(yearlyLimitBody, null, 2));

            // Should fail - yearly limit exceeded
            expect(yearlyLimitResponse.status() >= 400 || yearlyLimitBody?.failedWallets > 0).toBeTruthy();
            console.log(`✅ Yearly limit (₹1,20,000) enforced successfully`);
        });
    });
});
