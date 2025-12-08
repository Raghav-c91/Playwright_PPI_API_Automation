//ENV={qa,sb} npx playwright test tests/api/csc/kyc/yearlyLimits.spec.ts --workers=1
// NOTE: Use --workers=1 to avoid conflicts when backdating transactions

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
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

test.describe('CSC FULL KYC Yearly Limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 1800000 }); // 30 minutes per test

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    /**
     * Helper function to create a fresh FULL KYC customer and card
     * @param request - Playwright request context
     * @param txnType - Transaction type to enable ('ECOM', 'ATM', 'POS', 'TAP')
     * @returns Object with cardId and mobile number
     */
    async function createFreshFullKycCard(request: any, txnType: 'ECOM' | 'ATM' | 'POS' | 'TAP'): Promise<{ cardId: string, mobile: string }> {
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

        // Enable appropriate flag based on transaction type
        const cardFlagsApi = new CardFlagsApi(tempClient);
        const flagsPayload = CardFlagsApi.buildCustomFlagsPayload(cardId, {
            ECOM_ENABLED: txnType === 'ECOM',
            ATM_ENABLED: txnType === 'ATM',
            POS_ENABLED: txnType === 'POS',
            CL_ENABLED: txnType === 'TAP'
        });
        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);

        if (flagsResponse.status() !== 200) {
            throw new Error(`Failed to enable ${txnType} flag with status ${flagsResponse.status()}`);
        }

        console.log(`✅ Enabled ${txnType} flag for FULL KYC card`);
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Set ATM PIN for ATM/POS/TAP transactions (ECOM doesn't need it)
        if (txnType !== 'ECOM') {
            const atmPinHelper = new AtmPinHelper();
            await atmPinHelper.setAtmPin(mobile);
            console.log(`✅ ATM PIN set for ${txnType} transactions`);
            await new Promise(resolve => setTimeout(resolve, 2000));
        }

        return { cardId, mobile };
    }

    /**
     * Generate random backdate hours between min and max days
     */
    function randomBackdateHours(minDays: number, maxDays: number): number {
        const randomDays = Math.floor(Math.random() * (maxDays - minDays + 1)) + minDays;
        return randomDays * 24;
    }

    test('FULL KYC: Yearly ECOM Limit - Monthly ₹60,00,000 Enforcement', async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const { cardId: fullKycCardId } = await createFreshFullKycCard(request, 'ECOM');

        console.log('\n=== FULL KYC Yearly ECOM Limit Test (₹60,00,000 Monthly) ===');
        console.log('Strategy: Load ₹2L per cycle, perform 4 × ₹50k ECOM txns');
        console.log('Backdating: Loads 20-60 days, Txns 35 days (stays in current FY)');
        console.log('Target: 30 cycles = ₹60 lakhs, then verify limit enforcement\n');

        let totalYearlyEcom = 0;
        const CYCLES = 30; // 30 cycles × ₹2L = ₹60L
        const LOAD_AMOUNT = 200000; // ₹2 lakh
        const TXN_AMOUNT = 50000; // ₹50k per transaction
        const TXNS_PER_CYCLE = 4; // 4 × ₹50k = ₹2L

        // Perform 30 load-transact cycles to reach ₹60 lakhs
        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹2L & spend ₹2L (4 × ₹50k ECOM)`, async () => {
                console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);

                // 1. Load ₹2 lakh
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: LOAD_AMOUNT.toString() }],
                    narration: `Cycle ${cycle} Load`,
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

                console.log(`  Load: ₹2,00,000 - Status ${loadResponse.status()}`);
                expect([200, 201, 202]).toContain(loadResponse.status());
                expect(loadBody?.successfulWallets).toBe(1);

                await new Promise(resolve => setTimeout(resolve, 1000));

                // 2. Backdate load (random 20-60 days to distribute across FY)
                const loadBackdateHours = randomBackdateHours(20, 60);
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(
                    loadBackdateHours,
                    `Cycle ${cycle} Load - ${Math.floor(loadBackdateHours / 24)} days back`
                );
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);
                console.log(`  Load backdated: ${Math.floor(loadBackdateHours / 24)} days`);

                await new Promise(resolve => setTimeout(resolve, 1000));

                // 3. Perform 4 × ₹50k ECOM transactions
                const txnIds: string[] = [];
                for (let i = 1; i <= TXNS_PER_CYCLE; i++) {
                    const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', TXN_AMOUNT.toString());
                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00');

                    if (txnBody?.txnId) {
                        txnIds.push(txnBody.txnId);
                    }

                    totalYearlyEcom += TXN_AMOUNT;
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                console.log(`  ECOM: 4 × ₹50,000 completed (all RC='00')`);

                // 4. Backdate all transactions (35 days to stay in current FY, clear monthly limits)
                for (const txnId of txnIds) {
                    const txnBackdatePayload = CardBackdateApi.buildBackdatePayload(
                        35 * 24,
                        `Cycle ${cycle} ECOM - 35 days back`
                    );
                    await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnId, txnBackdatePayload, tokenDetails.token);
                }
                console.log(`  Transactions backdated: 35 days`);

                console.log(`  Cycle ${cycle} Complete: ₹2,00,000 spent`);
                console.log(`  Yearly Total: ₹${totalYearlyEcom.toLocaleString()}`);

                await new Promise(resolve => setTimeout(resolve, 2000));
            });
        }

        // Verify monthly ECOM limit (₹60L) is enforced
        await test.step('Verify Monthly ECOM Limit Exceeded (₹60,00,000)', async () => {
            console.log(`\n=== Verifying Monthly ECOM Limit ===`);
            console.log(`Total ECOM spent: ₹${totalYearlyEcom.toLocaleString()}`);
            console.log(`Monthly limit: ₹60,00,000`);
            console.log(`Attempting 61st lakh transaction (should fail)...\n`);

            // Load final ₹2L for limit test
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: LOAD_AMOUNT.toString() }],
                narration: 'Monthly Limit Test Load',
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

            // Attempt 61st lakh ECOM transaction (should fail)
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', TXN_AMOUNT.toString());
            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            console.log(`Transaction Result:`);
            console.log(`  HTTP Status: ${limitTxnResponse.status()}`);
            console.log(`  Response Code: ${limitTxnBody?.rc || 'N/A'}`);
            console.log(`  Response:`, JSON.stringify(limitTxnBody, null, 2));

            // Verify transaction failed
            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).not.toBe('00'); // Should NOT be success

            // Most likely RC='61' (Monthly Limit Exceeded)
            if (limitTxnBody?.rc === '61') {
                console.log(`\n✅ Monthly ECOM Limit (₹60,00,000) enforced with RC='61' (Monthly Limit Exceeded)`);
            } else {
                console.log(`\n✅ Monthly ECOM Limit (₹60,00,000) enforced with RC='${limitTxnBody?.rc}'`);
            }
        });
    });

    test('FULL KYC: Yearly ATM Limit - Monthly ₹1,20,000 Enforcement', async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const { cardId: fullKycCardId } = await createFreshFullKycCard(request, 'ATM');

        console.log('\n=== FULL KYC Yearly ATM Limit Test (₹1,20,000 Monthly) ===');
        console.log('Strategy: Load ₹10k per cycle, perform 5 × ₹2k ATM txns');
        console.log('Backdating: Loads 20-60 days, Txns 35 days (stays in current FY)');
        console.log('Target: 12 cycles = ₹1.2 lakhs, then verify limit enforcement\n');

        let totalYearlyAtm = 0;
        const CYCLES = 12; // 12 cycles × ₹10k = ₹1.2L
        const LOAD_AMOUNT = 10000; // ₹10k
        const TXN_AMOUNT = 2000; // ₹2k per transaction
        const TXNS_PER_CYCLE = 5; // 5 × ₹2k = ₹10k

        // Perform 12 load-transact cycles to reach ₹1.2 lakhs
        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹10k & spend ₹10k (5 × ₹2k ATM)`, async () => {
                console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);

                // 1. Load ₹10k
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: LOAD_AMOUNT.toString() }],
                    narration: `Cycle ${cycle} Load`,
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

                console.log(`  Load: ₹10,000 - Status ${loadResponse.status()}`);
                expect([200, 201, 202]).toContain(loadResponse.status());
                expect(loadBody?.successfulWallets).toBe(1);

                await new Promise(resolve => setTimeout(resolve, 1000));

                // 2. Backdate load
                const loadBackdateHours = randomBackdateHours(20, 60);
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(
                    loadBackdateHours,
                    `Cycle ${cycle} Load - ${Math.floor(loadBackdateHours / 24)} days back`
                );
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);
                console.log(`  Load backdated: ${Math.floor(loadBackdateHours / 24)} days`);

                await new Promise(resolve => setTimeout(resolve, 1000));

                // 3. Perform 5 × ₹2k ATM transactions
                const txnIds: string[] = [];
                for (let i = 1; i <= TXNS_PER_CYCLE; i++) {
                    const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', TXN_AMOUNT.toString());
                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00');

                    if (txnBody?.txnId) {
                        txnIds.push(txnBody.txnId);
                    }

                    totalYearlyAtm += TXN_AMOUNT;
                    await new Promise(resolve => setTimeout(resolve, 500));
                }
                console.log(`  ATM: 5 × ₹2,000 completed (all RC='00')`);

                // 4. Backdate all transactions (35 days)
                for (const txnId of txnIds) {
                    const txnBackdatePayload = CardBackdateApi.buildBackdatePayload(
                        35 * 24,
                        `Cycle ${cycle} ATM - 35 days back`
                    );
                    await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnId, txnBackdatePayload, tokenDetails.token);
                }
                console.log(`  Transactions backdated: 35 days`);

                console.log(`  Cycle ${cycle} Complete: ₹10,000 spent`);
                console.log(`  Yearly Total: ₹${totalYearlyAtm.toLocaleString()}`);

                await new Promise(resolve => setTimeout(resolve, 2000));
            });
        }

        // Verify monthly ATM limit (₹1.2L) is enforced
        await test.step('Verify Monthly ATM Limit Exceeded (₹1,20,000)', async () => {
            console.log(`\n=== Verifying Monthly ATM Limit ===`);
            console.log(`Total ATM spent: ₹${totalYearlyAtm.toLocaleString()}`);
            console.log(`Monthly limit: ₹1,20,000`);
            console.log(`Attempting extra ATM transaction (should fail)...\n`);

            // Load ₹2k for limit test
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: TXN_AMOUNT.toString() }],
                narration: 'Monthly Limit Test Load',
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

            // Attempt extra ATM transaction (should fail)
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', TXN_AMOUNT.toString());
            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            console.log(`Transaction Result:`);
            console.log(`  HTTP Status: ${limitTxnResponse.status()}`);
            console.log(`  Response Code: ${limitTxnBody?.rc || 'N/A'}`);

            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).not.toBe('00');

            if (limitTxnBody?.rc === '61') {
                console.log(`\n✅ Monthly ATM Limit (₹1,20,000) enforced with RC='61'`);
            } else {
                console.log(`\n✅ Monthly ATM Limit (₹1,20,000) enforced with RC='${limitTxnBody?.rc}'`);
            }
        });
    });

    test('FULL KYC: Yearly TAP Limit - Monthly ₹18,00,000 Enforcement', async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const { cardId: fullKycCardId } = await createFreshFullKycCard(request, 'TAP');

        console.log('\n=== FULL KYC Yearly TAP Limit Test (₹18,00,000 Yearly) ===');
        console.log('Note: TAP monthly limit is ₹1.5L, yearly limit is ₹18L (12 months × ₹1.5L)');
        console.log('Strategy: Load ₹10k per cycle, perform 2 × ₹5k TAP txns');
        console.log('Backdating: Loads 20-60 days, Txns 35 days (distributes across months)');
        console.log('Target: 180 cycles = ₹18 lakhs, then verify yearly limit enforcement\n');

        let totalYearlyTap = 0;
        const CYCLES = 180; // 180 cycles × ₹10k = ₹18L
        const LOAD_AMOUNT = 10000; // ₹10k
        const TXN_AMOUNT = 5000; // ₹5k per transaction
        const TXNS_PER_CYCLE = 2; // 2 × ₹5k = ₹10k

        // Perform 180 load-transact cycles to reach ₹18 lakhs
        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹10k & spend ₹10k (2 × ₹5k TAP)`, async () => {
                if (cycle % 20 === 1 || cycle === CYCLES) {
                    console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);
                }

                // 1. Load ₹10k
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: LOAD_AMOUNT.toString() }],
                    narration: `Cycle ${cycle} Load`,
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

                await new Promise(resolve => setTimeout(resolve, 500));

                // 2. Backdate load
                const loadBackdateHours = randomBackdateHours(20, 60);
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(
                    loadBackdateHours,
                    `Cycle ${cycle} Load - ${Math.floor(loadBackdateHours / 24)} days back`
                );
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);

                await new Promise(resolve => setTimeout(resolve, 500));

                // 3. Perform 2 × ₹5k TAP transactions
                const txnIds: string[] = [];
                for (let i = 1; i <= TXNS_PER_CYCLE; i++) {
                    const txnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', TXN_AMOUNT.toString());
                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00');

                    if (txnBody?.txnId) {
                        txnIds.push(txnBody.txnId);
                    }

                    totalYearlyTap += TXN_AMOUNT;
                    await new Promise(resolve => setTimeout(resolve, 300));
                }

                // 4. Backdate all transactions (35 days)
                for (const txnId of txnIds) {
                    const txnBackdatePayload = CardBackdateApi.buildBackdatePayload(
                        35 * 24,
                        `Cycle ${cycle} TAP - 35 days back`
                    );
                    await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnId, txnBackdatePayload, tokenDetails.token);
                }

                if (cycle % 20 === 0 || cycle === CYCLES) {
                    console.log(`  Completed ${cycle} cycles: ₹${totalYearlyTap.toLocaleString()}`);
                }

                await new Promise(resolve => setTimeout(resolve, 500));
            });
        }

        // Verify monthly TAP limit (₹18L) is enforced
        await test.step('Verify Monthly TAP Limit Exceeded (₹18,00,000)', async () => {
            console.log(`\n=== Verifying Monthly TAP Limit ===`);
            console.log(`Total TAP spent: ₹${totalYearlyTap.toLocaleString()}`);
            console.log(`Monthly limit: ₹18,00,000`);
            console.log(`Attempting extra TAP transaction (should fail)...\n`);

            // Load ₹5k for limit test
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: TXN_AMOUNT.toString() }],
                narration: 'Monthly Limit Test Load',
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

            // Attempt extra TAP transaction (should fail)
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', TXN_AMOUNT.toString());
            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            console.log(`Transaction Result:`);
            console.log(`  HTTP Status: ${limitTxnResponse.status()}`);
            console.log(`  Response Code: ${limitTxnBody?.rc || 'N/A'}`);

            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).not.toBe('00');

            if (limitTxnBody?.rc === '61') {
                console.log(`\n✅ Monthly TAP Limit (₹18,00,000) enforced with RC='61'`);
            } else {
                console.log(`\n✅ Monthly TAP Limit (₹18,00,000) enforced with RC='${limitTxnBody?.rc}'`);
            }
        });
    });

    test('FULL KYC: Yearly POS Limit - Monthly ₹60,00,000 Enforcement', async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const { cardId: fullKycCardId } = await createFreshFullKycCard(request, 'POS');

        console.log('\n=== FULL KYC Yearly POS Limit Test (₹60,00,000 Monthly) ===');
        console.log('Strategy: Load ₹50k per cycle, perform 1 × ₹50k POS txn (daily limit ₹50k)');
        console.log('Backdating: Loads 20-60 days, Txns 35 days (stays in current FY)');
        console.log('Target: 120 cycles = ₹60 lakhs, then verify limit enforcement\n');

        let totalYearlyPos = 0;
        const CYCLES = 120; // 120 cycles × ₹50k = ₹60L
        const LOAD_AMOUNT = 50000; // ₹50k
        const TXN_AMOUNT = 50000; // ₹50k per transaction
        const TXNS_PER_CYCLE = 1; // 1 × ₹50k (daily limit)

        // Perform 120 load-transact cycles to reach ₹60 lakhs
        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹50k & spend ₹50k (1 × ₹50k POS)`, async () => {
                if (cycle % 20 === 1 || cycle === CYCLES) {
                    console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);
                }

                // 1. Load ₹50k
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: LOAD_AMOUNT.toString() }],
                    narration: `Cycle ${cycle} Load`,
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

                await new Promise(resolve => setTimeout(resolve, 500));

                // 2. Backdate load
                const loadBackdateHours = randomBackdateHours(20, 60);
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(
                    loadBackdateHours,
                    `Cycle ${cycle} Load - ${Math.floor(loadBackdateHours / 24)} days back`
                );
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);

                await new Promise(resolve => setTimeout(resolve, 500));

                // 3. Perform 1 × ₹50k POS transaction (daily limit)
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', TXN_AMOUNT.toString());
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00');

                totalYearlyPos += TXN_AMOUNT;
                await new Promise(resolve => setTimeout(resolve, 300));

                // 4. Backdate transaction (35 days)
                if (txnBody?.txnId) {
                    const txnBackdatePayload = CardBackdateApi.buildBackdatePayload(
                        35 * 24,
                        `Cycle ${cycle} POS - 35 days back`
                    );
                    await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnBody.txnId, txnBackdatePayload, tokenDetails.token);
                }

                if (cycle % 20 === 0 || cycle === CYCLES) {
                    console.log(`  Completed ${cycle} cycles: ₹${totalYearlyPos.toLocaleString()}`);
                }

                await new Promise(resolve => setTimeout(resolve, 500));
            });
        }

        // Verify monthly POS limit (₹60L) is enforced
        await test.step('Verify Monthly POS Limit Exceeded (₹60,00,000)', async () => {
            console.log(`\n=== Verifying Monthly POS Limit ===`);
            console.log(`Total POS spent: ₹${totalYearlyPos.toLocaleString()}`);
            console.log(`Monthly limit: ₹60,00,000`);
            console.log(`Attempting 121st cycle transaction (should fail)...\n`);

            // Load ₹50k for limit test
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: LOAD_AMOUNT.toString() }],
                narration: 'Monthly Limit Test Load',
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

            // Attempt extra POS transaction (should fail - 121st cycle > ₹60L)
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', TXN_AMOUNT.toString());
            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            console.log(`Transaction Result:`);
            console.log(`  HTTP Status: ${limitTxnResponse.status()}`);
            console.log(`  Response Code: ${limitTxnBody?.rc || 'N/A'}`);

            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).not.toBe('00');

            if (limitTxnBody?.rc === '61') {
                console.log(`\n✅ Monthly POS Limit (₹60,00,000) enforced with RC='61'`);
            } else {
                console.log(`\n✅ Monthly POS Limit (₹60,00,000) enforced with RC='${limitTxnBody?.rc}'`);
            }
        });
    });
});
