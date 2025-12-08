//ENV={qa,sb} npx playwright test tests/api/csc/kyc/monthlyLimits.spec.ts --workers=3
// NOTE: Use --workers=3 (not 5) to avoid rate limiting when creating cards ingrep parallel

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
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { ORG_ID, CARD_PROGRAM_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/csc/org.constants';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { buildCustomerPayload, buildCardholderPayload, extractCardId } from '../orgs/payloads';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let tokenDetails: LoginTokenDetails;

test.describe('CSC FULL KYC Monthly Limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 600000 }); // 10 minutes per test

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    /**
     * Helper function to create a fresh FULL KYC customer and card
     */
    async function createFreshFullKycCard(request: any): Promise<string> {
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
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '0');
        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;

        const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
        expect(customerResponse.status()).toBe(200);

        // Update to FULL KYC
        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_FULL_KYC', docValue, fullName);
        const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        expect([200, 201]).toContain(kycResponse.status());

        await new Promise(resolve => setTimeout(resolve, 3000));

        // Create card
        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        expect([200, 201, 202]).toContain(cardResponse.status());

        const cardId = extractCardId(cardBody);
        if (!cardId) throw new Error('Failed to extract card ID');

        console.log(`✅ Created fresh FULL KYC card: ${cardId}`);
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Authenticate cardholder for card flags
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const cardholderAuth = await cardholderAuthHelper.authenticateCardholder(
            mobileWithCountryCode,
            '111111',
            '111111',
            { useCache: false }
        );

        // Enable all flags
        const cardFlagsApi = new CardFlagsApi(tempClient);
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);

        if (flagsResponse.status() !== 200) {
            throw new Error(`Failed to enable card flags with status ${flagsResponse.status()}`);
        }

        console.log(`✅ Enabled all flags for FULL KYC card`);
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Set ATM PIN (required for ATM/POS/TAP transactions)
        const atmPinHelper = new AtmPinHelper();
        await atmPinHelper.setAtmPin(mobile);
        console.log(`✅ ATM PIN set for card`);

        return cardId;
    }

    async function getCardBalance(request: any, cardId: string): Promise<number> {
        const tempClient = new ApiClient(request);
        const tempCardsApi = new CardsApi(tempClient);
        const balanceResponse = await tempCardsApi.fetchCardDetails(cardId, tokenDetails.token);
        const balanceBody = await safeParseBody(balanceResponse);
        return parseFloat(balanceBody?.wallets?.prepaidBalance || balanceBody?.wallets?.appBalances?.[0]?.balance || '0');
    }


    test('FULL KYC: Monthly Load Limit (₹50,00,000)', async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await createFreshFullKycCard(request);

        console.log('\n=== FULL KYC Monthly Load Limit Test (₹50,00,000) ===');
        console.log('Strategy: Load ₹2L × 5 cycles per day for 5 days (₹10L/day)');
        console.log('Note: Wallet max is ₹2L, so we empty with ECOM after each load');

        let totalMonthlyLoad = 0;

        // Simulate 5 days of loading (5 × ₹10L = ₹50L monthly limit)
        for (let day = 1; day <= 5; day++) {
            await test.step(`Day ${day}: Load ₹10,00,000 (daily limit)`, async () => {
                console.log(`\n--- Day ${day} ---`);

                // Load ₹10L in 5 cycles of ₹2L each (daily limit is ₹10L)
                for (let cycle = 1; cycle <= 5; cycle++) {
                    // Load ₹2L (wallet max)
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

                    console.log(`  Cycle ${cycle}/5: Load ₹2,00,000 - Status ${loadResponse.status()}`);
                    expect([200, 201, 202]).toContain(loadResponse.status());
                    expect(loadBody?.successfulWallets).toBe(1);

                    totalMonthlyLoad += 200000;
                    await new Promise(resolve => setTimeout(resolve, 1000));

                    // Empty wallet with 4 × ₹50k ECOM transactions
                    // We backdate these ECOM txns to avoid hitting ECOM limits (we only care about load limits here)
                    const ecomTxnIds: string[] = [];
                    for (let i = 1; i <= 4; i++) {
                        const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', '50000');
                        const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                        const txnBody = await safeParseBody(txnResponse);

                        expect([200, 201, 202]).toContain(txnResponse.status());
                        expect(txnBody?.rc).toBe('00');

                        if (txnBody?.txnId) {
                            ecomTxnIds.push(txnBody.txnId);
                        }

                        await new Promise(resolve => setTimeout(resolve, 500));
                    }

                    // Backdate ECOM transactions to previous month (35 days) to avoid ECOM limits
                    for (const txnId of ecomTxnIds) {
                        const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * 35, `Day ${day} Cycle ${cycle} ECOM Backdate`);
                        await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnId, backdatePayload, tokenDetails.token);
                    }
                }

                console.log(`Day ${day} total loaded: ₹10,00,000`);
                console.log(`Monthly cumulative: ₹${totalMonthlyLoad.toLocaleString()}`);

                // Backdate loads by 1 day to clear daily limit (stays in current month)
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24, `Day ${day} Load Backdate`);
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);
                console.log(`Backdated Day ${day} loads by 1 day`);

                await new Promise(resolve => setTimeout(resolve, 3000));
            });
        }

        // Verify monthly load limit (₹50L) is enforced
        await test.step('Verify Monthly Load Limit Exceeded', async () => {
            console.log(`\n=== Verifying Monthly Load Limit ===`);
            console.log(`Total loaded this month: ₹${totalMonthlyLoad.toLocaleString()}`);
            console.log(`Attempting 51st lakh load (should fail)...`);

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

            console.log(`Status: ${monthlyLimitResponse.status()}, failedWallets: ${monthlyLimitBody?.failedWallets}`);
            expect(monthlyLimitResponse.status() >= 400 || monthlyLimitBody?.failedWallets > 0).toBeTruthy();
            console.log(`✅ Monthly Load Limit (₹50,00,000) enforced successfully`);
        });
    });

    test('FULL KYC: Monthly ECOM Limit (₹10,00,000)', async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await createFreshFullKycCard(request);

        console.log('\n=== FULL KYC Monthly ECOM Limit Test (₹10,00,000) ===');
        console.log('Strategy: Do ₹50k ECOM transactions, backdate to stay in same month');

        let totalMonthlyEcom = 0;

        // Do 20 ECOM transactions of ₹50k each = ₹10L
        for (let i = 1; i <= 20; i++) {
            await test.step(`ECOM Transaction ${i}/20 (₹50,000)`, async () => {
                // Load ₹50k
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: '50000' }],
                    narration: `ECOM ${i} Load`,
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
                expect([200, 201, 202]).toContain(loadResponse.status());
                expect(loadBody?.successfulWallets).toBe(1);

                await new Promise(resolve => setTimeout(resolve, 1000));

                // ECOM transaction
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', '50000');
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                console.log(`  ${i}/20: Status ${txnResponse.status()}, RC: ${txnBody?.rc}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00');

                totalMonthlyEcom += 50000;

                // Backdate transaction by 1 day to clear daily limit (stays in current month)
                if (txnBody?.txnId) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `ECOM ${i} Backdate`);
                    await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnBody.txnId, backdatePayload, tokenDetails.token);
                }

                // Backdate load by 1 day as well
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24, `ECOM ${i} Load Backdate`);
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);

                await new Promise(resolve => setTimeout(resolve, 1000));
            });
        }

        // Verify monthly ECOM limit
        await test.step('Verify Monthly ECOM Limit Exceeded', async () => {
            console.log(`\n=== Verifying Monthly ECOM Limit ===`);
            console.log(`Total ECOM spent: ₹${totalMonthlyEcom.toLocaleString()}`);
            console.log(`Attempting 21st transaction (should fail)...`);

            // Load ₹50k
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: '50000' }],
                narration: 'ECOM Limit Test Load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };
            const preloadResponse = await apiClient.post('/issuance/v1/card/load', preloadPayload, {
                timeout: 60000,
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            expect([200, 201, 202]).toContain(preloadResponse.status());
            await new Promise(resolve => setTimeout(resolve, 2000));

            // Attempt 21st ECOM transaction
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', '50000');
            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            console.log(`Status: ${limitTxnResponse.status()}, RC: ${limitTxnBody?.rc}`);
            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).toBe('61'); // Monthly Limit Exceeded
            console.log(`✅ Monthly ECOM Limit (₹10,00,000) enforced (RC='61')`);
        });
    });

    test('FULL KYC: Monthly POS Limit (₹5,00,000)', async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await createFreshFullKycCard(request);

        console.log('\n=== FULL KYC Monthly POS Limit Test (₹5,00,000) ===');

        let totalMonthlyPos = 0;

        // Simulate 10 days of ₹50k POS transactions (10 × ₹50k = ₹5L monthly limit)
        for (let day = 1; day <= 10; day++) {
            await test.step(`Day ${day}: ₹50,000 POS transaction`, async () => {
                // Load ₹50k for the day
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: '50000' }],
                    narration: `Day ${day} Load`,
                    refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                };

                const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                    timeout: 60000,
                    headers: {
                        Authorization: `Bearer ${tokenDetails.token}`,
                        'Content-Type': 'application/json',
                    },
                });
                expect([200, 201]).toContain(loadResponse.status());
                await new Promise(resolve => setTimeout(resolve, 1000));

                // POS ₹50k
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', '50000');
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                console.log(`Day ${day} POS ₹50k: Status ${txnResponse.status()}, RC: ${txnBody?.rc}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00');

                totalMonthlyPos += 50000;

                // Backdate transaction by 1 day (clears daily limit, stays in current month)
                if (txnBody?.txnId) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Day ${day} POS Txn - 1 day back`);
                    await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnBody.txnId, backdatePayload, tokenDetails.token);
                }
                await new Promise(resolve => setTimeout(resolve, 2000));
            });
        }

        // Verify Monthly POS Limit (₹5L)
        await test.step('Verify Monthly POS Limit (₹5,00,000)', async () => {
            console.log('\n=== Verifying Monthly POS Limit ===');
            console.log(`Monthly POS spend so far: ₹${totalMonthlyPos.toLocaleString()}`);
            console.log('Attempting 11th POS transaction (should fail)...');

            // Load ₹50k
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: '50000' }],
                narration: 'Day 11 Load',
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

            // Attempt 11th POS transaction
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', '50000');
            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            console.log(`Status: ${limitTxnResponse.status()}, RC: ${limitTxnBody?.rc}`);
            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).toBe('61'); // Monthly Limit Exceeded
            console.log(`✅ Monthly POS Limit (₹5,00,000) enforced (RC='61')`);
        });
    });

    test('FULL KYC: Monthly ATM Limit (₹10,000)', async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await createFreshFullKycCard(request);

        console.log('\n=== FULL KYC Monthly ATM Limit Test (₹10,000) ===');

        // Day 1: Load ₹10k and perform 5 × ₹2k ATM transactions
        await test.step('Day 1: Perform ₹10,000 ATM transactions', async () => {
            // Load ₹10k for Day 1
            const loadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: '10000' }],
                narration: 'Day 1 Load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                timeout: 60000,
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            expect([200, 201]).toContain(loadResponse.status());
            await new Promise(resolve => setTimeout(resolve, 2000));

            const txnIds: string[] = [];

            // Perform 5 × ₹2k ATM transactions (₹10k total - hits daily AND monthly limit)
            for (let i = 1; i <= 5; i++) {
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', '2000');
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                console.log(`  ATM Transaction ${i}/5: ₹2,000 - Status ${txnResponse.status()}, RC: ${txnBody?.rc}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00');

                if (txnBody?.txnId) {
                    txnIds.push(txnBody.txnId);
                }
                await new Promise(resolve => setTimeout(resolve, 1000));
            }

            console.log(`✅ Day 1 Complete: ₹10,000 spent (${txnIds.length} transactions)`);

            // Backdate all Day 1 transactions by 1 day (clears daily limit, stays in current month)
            for (const txnId of txnIds) {
                const backdatePayload = CardBackdateApi.buildBackdatePayload(24, 'Day 1 ATM Txn - 1 day back');
                await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnId, backdatePayload, tokenDetails.token);
            }
            console.log(`✅ Backdated ${txnIds.length} Day 1 transactions by 1 day`);
            await new Promise(resolve => setTimeout(resolve, 3000));
        });

        // Day 2: Verify Monthly Limit (₹10k already spent, should block new transaction)
        await test.step('Day 2: Verify Monthly ATM Limit (₹10,000)', async () => {
            console.log('\n=== Verifying Monthly ATM Limit ===');
            console.log('Monthly ATM spend so far: ₹10,000');
            console.log('Attempting 6th transaction (should fail)...');

            // Load ₹2k for Day 2
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: '2000' }],
                narration: 'Day 2 Load',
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

            // Attempt 6th ATM transaction (should fail - monthly limit ₹10k already hit)
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', '2000');
            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            console.log(`Status: ${limitTxnResponse.status()}, RC: ${limitTxnBody?.rc}`);
            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).toBe('61'); // Monthly Limit Exceeded
            console.log(`✅ Monthly ATM Limit (₹10,000) enforced (RC='61')`);
        });
    });

    test('FULL KYC: Monthly TAP Limit (₹1,50,000)', async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await createFreshFullKycCard(request);

        console.log('\n=== FULL KYC Monthly TAP Limit Test (₹1,50,000) ===');

        let totalMonthlyTap = 0;

        // Simulate 15 days of ₹10k TAP transactions (15 × ₹10k = ₹1.5L monthly limit)
        // Each day: 2 × ₹5k TAP = ₹10k (daily limit)
        for (let day = 1; day <= 15; day++) {
            await test.step(`Day ${day}: ₹10,000 TAP transactions`, async () => {
                // Load ₹10k for the day
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: '10000' }],
                    narration: `Day ${day} Load`,
                    refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                };

                const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                    timeout: 60000,
                    headers: {
                        Authorization: `Bearer ${tokenDetails.token}`,
                        'Content-Type': 'application/json',
                    },
                });
                expect([200, 201]).toContain(loadResponse.status());
                await new Promise(resolve => setTimeout(resolve, 1000));

                // TAP ₹10k (2 txns × ₹5k)
                for (let i = 1; i <= 2; i++) {
                    const txnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', '5000');
                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    console.log(`Day ${day} TAP ₹5k (${i}/2): Status ${txnResponse.status()}, RC: ${txnBody?.rc}`);
                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00');

                    // Backdate transaction by 1 day (clears daily limit, stays in current month)
                    if (txnBody?.txnId) {
                        const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Day ${day} TAP Txn ${i} - 1 day back`);
                        await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnBody.txnId, backdatePayload, tokenDetails.token);
                    }
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }

                totalMonthlyTap += 10000;
                console.log(`Day ${day}: ₹10k spent (Total: ₹${totalMonthlyTap.toLocaleString()})`);
            });
        }

        // Verify Monthly TAP Limit (₹1.5L)
        await test.step('Verify Monthly TAP Limit (₹1,50,000)', async () => {
            console.log('\n=== Verifying Monthly TAP Limit ===');
            console.log(`Monthly TAP spend so far: ₹${totalMonthlyTap.toLocaleString()}`);
            console.log('Attempting 16th TAP transaction (should fail)...');

            // Load ₹5k for next transaction
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: '5000' }],
                narration: 'Day 16 Load',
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

            // Try TAP transaction (should fail - monthly limit hit)
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', '5000');
            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            console.log(`Status: ${limitTxnResponse.status()}, RC: ${limitTxnBody?.rc}`);
            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).toBe('61'); // Monthly Limit Exceeded
            console.log(`✅ Monthly TAP Limit (₹1,50,000) enforced (RC='61')`);
        });
    });
});
