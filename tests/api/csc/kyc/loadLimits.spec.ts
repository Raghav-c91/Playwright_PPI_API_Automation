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
        await new Promise(resolve => setTimeout(resolve, 10000));

        // Enable card flags with retry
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

        let flagsEnabled = false;
        const maxRetries = 10;
        for (let i = 0; i < maxRetries; i++) {
            const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, tokenDetails.token);
            if (flagsResponse.status() === 200) {
                console.log(`✅ Enabled flags for ${kycType}`);
                flagsEnabled = true;
                break;
            }

            const flagsBody = await safeParseBody(flagsResponse);
            console.log(`⚠️ Failed to enable card flags (Attempt ${i + 1}/${maxRetries}): ${flagsResponse.status()}`);
            console.log(`   Response: ${JSON.stringify(flagsBody)}`);

            await new Promise(resolve => setTimeout(resolve, 3000));
        }

        if (!flagsEnabled) {
            throw new Error(`Failed to enable card flags after ${maxRetries} attempts`);
        }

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

    test('FULL KYC: Monthly load limit (₹50,00,000)', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        if (!walletId) throw new Error('CARD_PROGRAM_WALLET_ID not set and not found in defaults.');

        const apiClient = new ApiClient(request);
        const cardsApi = new CardsApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        // Create fresh card for this test
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');

        console.log('\n=== FULL KYC Monthly Load Limit Test (₹50,00,000) ===');
        console.log('Strategy: Load ₹10L per day for 5 days, then verify monthly limit');

        let totalMonthlyLoad = 0;

        // Simulate 5 days of loading (5 × ₹10L = ₹50L monthly limit)
        for (let day = 1; day <= 5; day++) {
            await test.step(`Day ${day}: Load ₹10,00,000 (daily limit)`, async () => {
                console.log(`\n--- Day ${day} ---`);
                let dailyLoadAmount = 0;

                // Load and empty wallet 5 times per day (5 × ₹2L = ₹10L daily)
                for (let cycle = 1; cycle <= 5; cycle++) {
                    console.log(`\nCycle ${cycle}/5:`);

                    // Load ₹2,00,000
                    const loadPayload = {
                        cardId: fullKycCardId,
                        wallets: [{ walletId, amount: '200000' }],
                        narration: `Day ${day} Cycle ${cycle} Load`,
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

                    console.log(`  Load ₹2,00,000: Status ${loadResponse.status()}`);
                    if (loadBody?.successfulWallets !== 1) {
                        console.log(`  Load Failed Body:`, JSON.stringify(loadBody, null, 2));
                    }
                    expect([200, 201, 202]).toContain(loadResponse.status());
                    expect(loadBody?.successfulWallets).toBe(1);

                    dailyLoadAmount += 200000;
                    await new Promise(resolve => setTimeout(resolve, 2000));

                    // Empty wallet with 4 × ₹50,000 ECOM transactions
                    const txnIds: string[] = [];
                    for (let i = 1; i <= 4; i++) {
                        const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', '50000');
                        const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                        const txnBody = await safeParseBody(txnResponse);

                        console.log(`  ECOM ₹50,000 (${i}/4): Status ${txnResponse.status()}`);
                        expect([200, 201, 202]).toContain(txnResponse.status());

                        // Verify transaction was actually successful
                        if (txnBody?.rc !== '00' && !txnBody?.txnId) {
                            console.log(`  ⚠️ Transaction might have failed despite 200 OK. Body:`, JSON.stringify(txnBody));
                        }
                        expect(txnBody?.rc === '00' || !!txnBody?.txnId).toBeTruthy();

                        // Extract txn_id for backdating
                        if (txnBody?.txnId) {
                            txnIds.push(txnBody.txnId);
                        }

                        await new Promise(resolve => setTimeout(resolve, 1000));
                    }

                    // Verify wallet is empty
                    const balance = await getCardBalance(request, fullKycCardId);
                    console.log(`  Wallet balance after cycle ${cycle}: ₹${balance.toLocaleString()}`);

                    if (balance > 0) {
                        throw new Error(`Wallet not empty after transactions! Balance: ${balance}. Transactions failed to deduct amount.`);
                    }

                    // If this is Day 5, Cycle 5, we've now spent ₹10L total in ECOM this month
                    // Verify Monthly ECOM Limit (₹10L) by attempting one more transaction
                    if (day === 5 && cycle === 5) {
                        console.log(`\n  === Verifying Monthly ECOM Limit (₹10,00,000) ===`);
                        console.log(`  Total ECOM spent so far: ₹10,00,000`);
                        console.log(`  Attempting 21st ECOM transaction (should fail)...`);

                        // Need to load ₹50k first to have balance for the transaction
                        const preloadPayload = {
                            cardId: fullKycCardId,
                            wallets: [{ walletId, amount: '50000' }],
                            narration: 'ECOM Limit Test Preload',
                            refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                        };
                        await apiClient.post('/issuance/v1/card/load', preloadPayload, {
                            timeout: 60000,
                            headers: {
                                Authorization: `Bearer ${tokenDetails.token}`,
                                'Content-Type': 'application/json',
                            },
                        });

                        await new Promise(resolve => setTimeout(resolve, 2000));

                        const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', '50000');
                        const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
                        const limitTxnBody = await safeParseBody(limitTxnResponse);

                        console.log(`  Limit Test Transaction Status: ${limitTxnResponse.status()}`);
                        console.log(`  Response:`, JSON.stringify(limitTxnBody, null, 2));

                        // Should fail - monthly ECOM limit exceeded
                        const txnFailed = limitTxnResponse.status() >= 400 ||
                            limitTxnBody?.rc !== '00' ||
                            !limitTxnBody?.txnId;
                        expect(txnFailed).toBeTruthy();
                        console.log(`  ✅ Monthly ECOM Limit enforced successfully`);

                        // Empty the pre-loaded ₹50k (use a different transaction type or wait for it to expire)
                        // For now, we'll just proceed - it won't affect the load limit test
                    }

                    // Backdate all transactions in this cycle
                    // We backdate transactions by 35 days to move them to the previous month.
                    // This is necessary because the Monthly ECOM Transaction Limit is ₹10,00,000.
                    // To test the Monthly Load Limit of ₹50,00,000, we need to bypass the transaction limit
                    // by shifting the "spend" history to the previous month, while keeping "loads" in the current month.
                    for (const txnId of txnIds) {
                        const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * 35, `Day ${day} Txn Backdate (Prev Month)`);
                        const backdateResponse = await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnId, backdatePayload, tokenDetails.token);
                        expect(backdateResponse.status()).toBe(200);
                    }

                    // Wait for backdating to propagate
                    await new Promise(resolve => setTimeout(resolve, 3000));
                }

                totalMonthlyLoad += dailyLoadAmount;
                console.log(`Day ${day} total loaded: ₹${dailyLoadAmount.toLocaleString()}`);
                console.log(`Monthly cumulative: ₹${totalMonthlyLoad.toLocaleString()}`);

                // Try 6th load (should fail - daily limit ₹10L exceeded)
                console.log(`\nTrying 6th load on Day ${day} (should fail)...`);
                const extraLoadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: '200000' }],
                    narration: `Day ${day} Extra Load (Should Fail)`,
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

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/card/load',
                    token: tokenDetails.token,
                    payload: extraLoadPayload,
                    name: `day-${day}-extra-load-request`
                });

                await attachJsonResponse(testInfo, {
                    status: extraLoadResponse.status(),
                    headers: extraLoadResponse.headers(),
                    body: extraLoadBody,
                    name: `day-${day}-extra-load-response`
                });

                console.log(`6th load status: ${extraLoadResponse.status()}`);
                console.log(`Failed wallets: ${extraLoadBody?.failedWallets}`);
                expect(extraLoadResponse.status() >= 400 || extraLoadBody?.failedWallets > 0).toBeTruthy();

                // Backdate all loads for this day
                // We backdate loads by 'day' days (e.g., 1 to 5 days) to clear the Daily Load Limit.
                // This keeps the loads within the CURRENT month, so they still count towards the Monthly Load Limit.
                console.log(`Backdating Day ${day} loads...`);
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * day, `Day ${day} Load Backdate`);
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);

                await new Promise(resolve => setTimeout(resolve, 3000)); // Wait for backend processing
            });
        }

        // Verify monthly limit (₹50L) is enforced
        await test.step('Verify Monthly Limit (₹50,00,000 exceeded)', async () => {
            console.log(`\n=== Verifying Monthly Limit ===`);
            console.log(`Total loaded this month: ₹${totalMonthlyLoad.toLocaleString()}`);

            // Try to load more (should fail - monthly limit exceeded)
            console.log(`\nTrying additional load (should fail - monthly limit reached)...`);

            const monthlyLimitPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: '200000' }],
                narration: 'Monthly Limit Test',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            const monthlyLimitResponse = await apiClient.post('/issuance/v1/card/load', monthlyLimitPayload, {
                timeout: 60000,
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            const monthlyLimitBody = await safeParseBody(monthlyLimitResponse);

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: monthlyLimitPayload,
                name: 'monthly-limit-exceeded-request'
            });

            await attachJsonResponse(testInfo, {
                status: monthlyLimitResponse.status(),
                headers: monthlyLimitResponse.headers(),
                body: monthlyLimitBody,
                name: 'monthly-limit-exceeded-response'
            });

            console.log(`Monthly limit load status: ${monthlyLimitResponse.status()}`);
            console.log(`Response:`, JSON.stringify(monthlyLimitBody, null, 2));

            // Should fail - monthly limit exceeded
            expect(monthlyLimitResponse.status() >= 400 || monthlyLimitBody?.failedWallets > 0).toBeTruthy();

            console.log(`\n✅ Monthly limit (₹50,00,000) enforced successfully`);
        });
    });

    test('MIN KYC: Monthly & Yearly Load/ECOM Limits (₹1,20,000)', async ({ request }, testInfo) => {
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

        console.log('\n=== MIN KYC Monthly & Yearly Load/ECOM Limits Test (₹1,20,000) ===');
        console.log('Strategy: Simulate 12 months of ₹10k load & spend.');
        console.log('1. Verify Monthly Limit (₹10k) in Month 1.');
        console.log('2. Verify Yearly Load Limit (₹1.2L) after 12 months.');
        console.log('3. Verify Yearly ECOM Limit (₹1.2L) allowed throughout.');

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

                console.log(`ECOM ₹10,000: Status ${txnResponse.status()}`);
                expect([200, 201, 202]).toContain(txnResponse.status());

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

                // Verify ECOM Limits before backdating
                if (month === 1) {
                    // Month 1: Verify Monthly ECOM Limit (₹10k)
                    console.log(`\n=== Verifying Monthly ECOM Limit (₹10,000) ===`);
                    console.log(`Total ECOM spent this month: ₹10,000`);
                    console.log(`Attempting 2nd ECOM transaction (should fail)...`);

                    // Load ₹10k to have balance
                    const preloadPayload = {
                        cardId: minKycCardId,
                        wallets: [{ walletId, amount: '10000' }],
                        narration: 'Monthly ECOM Limit Test',
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                    };
                    await apiClient.post('/issuance/v1/card/load', preloadPayload, {
                        timeout: 60000,
                        headers: {
                            Authorization: `Bearer ${tokenDetails.token}`,
                            'Content-Type': 'application/json',
                        },
                    });
                    await new Promise(resolve => setTimeout(resolve, 2000));

                    const limitTxnPayload = buildDemoTxnPayload(minKycCardId, 'ECOM', '10000');
                    const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
                    const limitTxnBody = await safeParseBody(limitTxnResponse);

                    console.log(`Status: ${limitTxnResponse.status()}`);
                    console.log(`Response:`, JSON.stringify(limitTxnBody, null, 2));

                    const txnFailed = limitTxnResponse.status() >= 400 ||
                        limitTxnBody?.rc !== '00' ||
                        !limitTxnBody?.txnId;
                    expect(txnFailed).toBeTruthy();
                    console.log(`✅ Monthly ECOM Limit enforced`);

                    // Empty the wallet before backdating
                    // (The extra ₹10k will remain, but won't affect yearly limits since it's in month 1)
                }

                if (month === 12) {
                    // Month 12: Verify Yearly ECOM Limit (₹1.2L)
                    console.log(`\n=== Verifying Yearly ECOM Limit (₹1,20,000) ===`);
                    console.log(`Total ECOM spent this year: ₹1,20,000`);
                    console.log(`Attempting 13th ECOM transaction (should fail)...`);

                    // Load ₹10k to have balance
                    const preloadPayload = {
                        cardId: minKycCardId,
                        wallets: [{ walletId, amount: '10000' }],
                        narration: 'Yearly ECOM Limit Test',
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                    };
                    await apiClient.post('/issuance/v1/card/load', preloadPayload, {
                        timeout: 60000,
                        headers: {
                            Authorization: `Bearer ${tokenDetails.token}`,
                            'Content-Type': 'application/json',
                        },
                    });
                    await new Promise(resolve => setTimeout(resolve, 2000));

                    const limitTxnPayload = buildDemoTxnPayload(minKycCardId, 'ECOM', '10000');
                    const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
                    const limitTxnBody = await safeParseBody(limitTxnResponse);

                    console.log(`Status: ${limitTxnResponse.status()}`);
                    console.log(`Response:`, JSON.stringify(limitTxnBody, null, 2));

                    const txnFailed = limitTxnResponse.status() >= 400 ||
                        limitTxnBody?.rc !== '00' ||
                        !limitTxnBody?.txnId;
                    expect(txnFailed).toBeTruthy();
                    console.log(`✅ Yearly ECOM Limit enforced`);
                }

                // 5. Backdate Transaction & Load to previous months
                // We backdate by 30 * month days to distribute them across the year
                const daysBack = 30 * month;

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
