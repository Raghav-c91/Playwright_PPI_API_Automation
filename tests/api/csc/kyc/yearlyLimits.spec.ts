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
import { CSC_LIMITS } from '../../../../constants/csc/limit.constants';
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
            undefined,
            undefined,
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

    test(`FULL KYC: Yearly ECOM Limit (₹${CSC_LIMITS.FULL_KYC.ECOM.YEARLY.toLocaleString()})`, async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.FULL_KYC.ECOM.YEARLY;
        const dailyLimit = CSC_LIMITS.FULL_KYC.ECOM.DAILY;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.ECOM.PER_TXN;
        const walletMax = CSC_LIMITS.FULL_KYC.MAX_BALANCE;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const { cardId: fullKycCardId } = await createFreshFullKycCard(request, 'ECOM');

        console.log(`\n=== FULL KYC Yearly ECOM Limit Test (₹${limit.toLocaleString()}) ===`);
        console.log(`Per Txn: ₹${perTxnLimit.toLocaleString()}`);

        let totalYearlyEcom = 0;
        const LOAD_AMOUNT = walletMax; // Or PER_TXN load? Used wallet max for efficiency here. 
        // Logic: 200k load -> 4 * 50k txns.
        // Dynamic: Load max wallet. Spend using perTxnLimit until wallet empty.

        const txnsPerWalletFill = Math.floor(walletMax / perTxnLimit);
        const spendPerCycle = txnsPerWalletFill * perTxnLimit;
        const CYCLES = Math.ceil(limit / spendPerCycle);

        // Perform load-transact cycles
        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load & spend (₹${spendPerCycle.toLocaleString()})`, async () => {
                console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);

                // 1. Load wallet max (or multiples of perTxnLimit)
                // Use perTxn load limit logic? CSC defaults 50k.
                // To fill 2L, need 4 loads.
                const loadPerTxn = CSC_LIMITS.FULL_KYC.LOAD.PER_TXN;
                const loadsNeeded = walletMax / loadPerTxn;

                for (let l = 1; l <= loadsNeeded; l++) {
                    const loadPayload = {
                        cardId: fullKycCardId,
                        wallets: [{ walletId, amount: loadPerTxn.toString() }],
                        narration: `Cycle ${cycle} Load ${l}`,
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                    };
                    const r = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                        headers: { Authorization: `Bearer ${tokenDetails.token}` }
                    });
                    expect(r.status()).toBeLessThan(400);
                    await new Promise(res => setTimeout(res, 200));
                }
                console.log(`  Loaded wallet (approx ₹${walletMax.toLocaleString()})`);

                // 2. Backdate load
                const loadBackdateHours = randomBackdateHours(20, 60);
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(
                    loadBackdateHours,
                    `Cycle ${cycle} Load Backdate`
                );
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);

                // 3. Perform Transactions
                const txnIds: string[] = [];
                for (let i = 1; i <= txnsPerWalletFill; i++) {
                    if (totalYearlyEcom >= limit) break; // Don't overspend yet

                    const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', perTxnLimit.toString());
                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00');

                    if (txnBody?.txnId) {
                        txnIds.push(txnBody.txnId);
                    }

                    totalYearlyEcom += perTxnLimit;
                    await new Promise(resolve => setTimeout(resolve, 300));
                }
                console.log(`  Transactions: ${txnIds.length} × ₹${perTxnLimit.toLocaleString()}`);

                // 4. Backdate all transactions
                for (const txnId of txnIds) {
                    const txnBackdatePayload = CardBackdateApi.buildBackdatePayload(
                        35 * 24,
                        `Cycle ${cycle} ECOM Backdate`
                    );
                    await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnId, txnBackdatePayload, tokenDetails.token);
                }

                console.log(`  Cycle ${cycle} Complete. Total: ₹${totalYearlyEcom.toLocaleString()}`);
            });
        }

        // Verify Yearly ECOM limit (₹60L) is enforced
        await test.step(`Verify Yearly ECOM Limit Exceeded (₹${limit.toLocaleString()})`, async () => {
            console.log(`\n=== Verifying Yearly ECOM Limit ===`);
            console.log(`Total ECOM spent: ₹${totalYearlyEcom.toLocaleString()}`);
            console.log(`Yearly limit: ₹${limit.toLocaleString()}`);
            console.log(`Attempting 61st lakh transaction (should fail)...\n`);

            // Load final amount for limit test
            const loadPerTxn = CSC_LIMITS.FULL_KYC.LOAD.PER_TXN;
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: loadPerTxn.toString() }],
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
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', perTxnLimit.toString());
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

    test(`FULL KYC: Yearly ATM Limit (₹${CSC_LIMITS.FULL_KYC.ATM.YEARLY.toLocaleString()})`, async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.FULL_KYC.ATM.YEARLY;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const { cardId: fullKycCardId } = await createFreshFullKycCard(request, 'ATM');

        console.log(`\n=== FULL KYC Yearly ATM Limit Test (₹${limit.toLocaleString()}) ===`);
        console.log('Strategy: Load ₹10k per cycle, perform 5 × ₹2k ATM txns');
        console.log('Backdating: Loads 20-60 days, Txns 35 days (stays in current FY)');
        console.log('Target: Reach limit, then verify limit enforcement\n');

        let totalYearlyAtm = 0;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.ATM.PER_TXN;
        const dailyLimit = CSC_LIMITS.FULL_KYC.ATM.DAILY;

        // We load daily limit to fill wallet for the day
        const loadAmount = dailyLimit;

        const txnsPerCycle = dailyLimit / perTxnLimit;
        const CYCLES = Math.ceil(limit / dailyLimit);

        // Perform 12 load-transact cycles to reach ₹1.2 lakhs
        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹10k & spend ₹10k (5 × ₹2k ATM)`, async () => {
                console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);

                // 1. Load ₹10k
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: loadAmount.toString() }],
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
                for (let i = 1; i <= txnsPerCycle; i++) {
                    const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', perTxnLimit.toString());
                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00');

                    if (txnBody?.txnId) {
                        txnIds.push(txnBody.txnId);
                    }

                    totalYearlyAtm += perTxnLimit;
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

        // Verify Yearly ATM limit (₹1.2L) is enforced
        await test.step(`Verify Yearly ATM Limit Exceeded (₹${limit.toLocaleString()})`, async () => {
            console.log(`\n=== Verifying Yearly ATM Limit ===`);
            console.log(`Total ATM spent: ₹${totalYearlyAtm.toLocaleString()}`);
            console.log(`Yearly limit: ₹${limit.toLocaleString()}`);
            console.log(`Attempting extra ATM transaction (should fail)...\n`);

            // Load ₹2k for limit test
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: perTxnLimit.toString() }],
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
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', perTxnLimit.toString());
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

    test(`FULL KYC: Yearly TAP Limit (₹${CSC_LIMITS.FULL_KYC.TAP.YEARLY.toLocaleString()})`, async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.FULL_KYC.TAP.YEARLY;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const { cardId: fullKycCardId } = await createFreshFullKycCard(request, 'TAP');

        console.log(`\n=== FULL KYC Yearly TAP Limit Test (₹${limit.toLocaleString()}) ===`);
        console.log('Strategy: Load ₹10k per cycle, perform 2 × ₹5k TAP txns');
        console.log('Backdating: Loads 20-60 days, Txns 35 days (distributes across months)');
        console.log('Target: Reach limit, then verify limit enforcement\n');

        let totalYearlyTap = 0;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.TAP.PER_TXN;
        const dailyLimit = CSC_LIMITS.FULL_KYC.TAP.DAILY;

        const loadAmount = dailyLimit;
        const txnsPerCycle = dailyLimit / perTxnLimit;
        const CYCLES = Math.ceil(limit / dailyLimit);

        // Perform 180 load-transact cycles to reach ₹18 lakhs
        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹10k & spend ₹10k (2 × ₹5k TAP)`, async () => {
                if (cycle % 20 === 1 || cycle === CYCLES) {
                    console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);
                }

                // 1. Load ₹10k
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: loadAmount.toString() }],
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
                for (let i = 1; i <= txnsPerCycle; i++) {
                    const txnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', perTxnLimit.toString());
                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00');

                    if (txnBody?.txnId) {
                        txnIds.push(txnBody.txnId);
                    }

                    totalYearlyTap += perTxnLimit;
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

        // Verify Yearly TAP limit (₹18L) is enforced
        await test.step(`Verify Yearly TAP Limit Exceeded (₹${limit.toLocaleString()})`, async () => {
            console.log(`\n=== Verifying Yearly TAP Limit ===`);
            console.log(`Total TAP spent: ₹${totalYearlyTap.toLocaleString()}`);
            console.log(`Yearly limit: ₹${limit.toLocaleString()}`);
            console.log(`Attempting extra TAP transaction (should fail)...\n`);

            // Load ₹5k for limit test
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: perTxnLimit.toString() }],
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
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', perTxnLimit.toString());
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

    test(`FULL KYC: Yearly POS Limit (₹${CSC_LIMITS.FULL_KYC.POS.YEARLY.toLocaleString()})`, async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.FULL_KYC.POS.YEARLY;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const { cardId: fullKycCardId } = await createFreshFullKycCard(request, 'POS');

        console.log(`\n=== FULL KYC Yearly POS Limit Test (₹${limit.toLocaleString()}) ===`);
        console.log('Strategy: Load ₹50k per cycle, perform 1 × ₹50k POS txn (daily limit ₹50k)');
        console.log('Backdating: Loads 20-60 days, Txns 35 days (stays in current FY)');
        console.log('Target: Reach limit, then verify limit enforcement\n');

        let totalYearlyPos = 0;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.POS.PER_TXN;
        const dailyLimit = CSC_LIMITS.FULL_KYC.POS.DAILY;

        const loadAmount = dailyLimit;
        const txnsPerCycle = dailyLimit / perTxnLimit;
        const CYCLES = Math.ceil(limit / dailyLimit);

        // Perform 120 load-transact cycles to reach ₹60 lakhs
        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹50k & spend ₹50k (1 × ₹50k POS)`, async () => {
                if (cycle % 20 === 1 || cycle === CYCLES) {
                    console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);
                }

                // 1. Load ₹50k
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: loadAmount.toString() }],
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
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', perTxnLimit.toString());
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00');

                totalYearlyPos += perTxnLimit;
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

        // Verify Yearly POS limit (₹60L) is enforced
        await test.step(`Verify Yearly POS Limit Exceeded (₹${limit.toLocaleString()})`, async () => {
            console.log(`\n=== Verifying Yearly POS Limit ===`);
            console.log(`Total POS spent: ₹${totalYearlyPos.toLocaleString()}`);
            console.log(`Yearly limit: ₹${limit.toLocaleString()}`);
            console.log(`Attempting 121st cycle transaction (should fail)...\n`);

            // Load ₹50k for limit test
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: loadAmount.toString() }],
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
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', perTxnLimit.toString());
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

    test(`MIN KYC: Yearly Load Limit (₹${CSC_LIMITS.MIN_KYC.LOAD.YEARLY.toLocaleString()})`, async ({ request }) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        const cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.MIN_KYC.LOAD.YEARLY; // 1,20,000

        if (!orgId || !cardProgramId || !walletId) throw new Error('Missing IDs');

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const customerApi = new CustomerApi(apiClient);
        const customerKycApi = new CustomerKycApi(apiClient);
        const cardholderApi = new CardholderApi(apiClient);

        // Create MIN KYC Card
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '0');
        await customerApi.createCustomer(customerPayload, tokenDetails.token);

        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload((customerPayload as any).mobile, 'CSC_MIN_KYC', docValue, (customerPayload as any).fullName);
        await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        await new Promise(resolve => setTimeout(resolve, 3000));

        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, (customerPayload as any).fullName, (customerPayload as any).mobile, (customerPayload as any).email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        const cardId = extractCardId(cardBody);
        if (!cardId) throw new Error('Failed to extract card ID');

        // Enable ECOM
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobile = (customerPayload as any).mobile;
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const auth = await cardholderAuthHelper.authenticateCardholder(
            mobileWithCountryCode,
            undefined,
            undefined,
            { useCache: false }
        );
        const cardFlagsApi = new CardFlagsApi(apiClient);
        await cardFlagsApi.updateCardFlags(CardFlagsApi.buildCustomFlagsPayload(cardId, { ECOM_ENABLED: true, ATM_ENABLED: false, POS_ENABLED: false, CL_ENABLED: false }), auth.token);

        console.log(`\n=== MIN KYC Yearly Load Limit Test (₹${limit.toLocaleString()}) ===`);

        let totalLoaded = 0;
        const monthlyLoad = CSC_LIMITS.MIN_KYC.LOAD.MONTHLY;
        const maxMonths = Math.ceil(limit / monthlyLoad);

        for (let month = 1; month <= maxMonths; month++) {
            await test.step(`Month ${month}: Load ₹10,000 & Spend`, async () => {
                // Load
                const loadPayload = {
                    cardId,
                    wallets: [{ walletId, amount: monthlyLoad.toString() }],
                    narration: `Month ${month} Load`,
                    refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                };
                const loadResp = await apiClient.post('/issuance/v1/card/load', loadPayload, { headers: { Authorization: `Bearer ${tokenDetails.token}` } });
                expect([200, 201, 202]).toContain(loadResp.status());
                totalLoaded += monthlyLoad;

                // Spend (ECOM)
                const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', monthlyLoad.toString());
                const txnResp = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                expect(txnResp.status()).toBe(200);

                // Backdate load & txn by 35 days (move to previous month)
                if (month < maxMonths) {
                    const backdateHours = 35 * 24;
                    const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(backdateHours, `Month ${month} Load Backdate`);
                    await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, tokenDetails.token);

                    const txnBody = await safeParseBody(txnResp);
                    if (txnBody?.txnId) {
                        const txnBackdatePayload = CardBackdateApi.buildBackdatePayload(backdateHours, `Month ${month} Txn Backdate`);
                        await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, txnBackdatePayload, tokenDetails.token);
                    }
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
            });
        }

        // Verify limit exceeded
        await test.step('Verify Yearly Load Limit Exceeded', async () => {
            const loadPayload = {
                cardId,
                wallets: [{ walletId, amount: '10000' }],
                narration: 'Excess Load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };
            const response = await apiClient.post('/issuance/v1/card/load', loadPayload, { headers: { Authorization: `Bearer ${tokenDetails.token}` } });
            const body = await safeParseBody(response);
            expect(response.status() >= 400 || body?.failedWallets > 0).toBeTruthy();
            console.log('✅ Yearly load limit enforced');
        });
    });
});
