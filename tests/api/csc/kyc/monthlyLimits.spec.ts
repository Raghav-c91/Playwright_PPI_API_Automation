//ENV={qa,sb} npx playwright test tests/api/csc/kyc/monthlyLimits.spec.ts --workers=3
// Optional: reuse an existing FULL KYC card (skips customer/KYC/card/flags/ATM PIN setup):
//   CSC_MONTHLY_LIMITS_CARD_ID=260323121717886ID1CARD0305064 ENV=qa npx playwright test tests/api/csc/kyc/monthlyLimits.spec.ts --workers=1
// NOTE: Use --workers=3 (not 5) to avoid rate limiting when creating cards in parallel.
// With CSC_MONTHLY_LIMITS_CARD_ID, use --workers=1 so tests do not share one card.
//
// TOKENS USED IN THIS FILE
// - adminLoginDetails (LoginTokenHelper): platform admin email/password — customer/KYC/cardholder,
//   card details, demoTxn, backdate, direct /card/load calls, etc.
// - Per-card customer token: only inside createFreshFullKycCard via CardholderAuthHelper
//   (cardholderAuth.token) for updateCardFlags. If CSC_MONTHLY_LIMITS_CARD_ID is set,
//   fresh card setup is skipped and no cardholder token is used in this file.
// - No IssuerTokenHelper / issuer token in this spec.
// See tests/api/csc/TOKENS.md for how to spot admin vs issuer vs customer across CSC specs.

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
import { CSC_LIMITS } from '../../../../constants/csc/limit.constants';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { buildCustomerPayload, buildCardholderPayload, extractCardId } from '../orgs/payloads';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';

const ENV = process.env.ENV || 'qa';

/** When set, FULL KYC tests in this file use this card and skip customer/KYC/card/flags/ATM PIN setup. */
function getFixedFullKycCardIdFromEnv(): string | undefined {
    const id = process.env.CSC_MONTHLY_LIMITS_CARD_ID?.trim();
    return id || undefined;
}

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
            undefined,
            undefined,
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

    async function resolveFullKycCardId(request: any): Promise<string> {
        const fixed = getFixedFullKycCardIdFromEnv();
        if (fixed) {
            console.log(`Using CSC_MONTHLY_LIMITS_CARD_ID (skipping fresh card setup): ${fixed}`);
            return fixed;
        }
        return createFreshFullKycCard(request);
    }

    async function getCardBalance(request: any, cardId: string): Promise<number> {
        const tempClient = new ApiClient(request);
        const tempCardsApi = new CardsApi(tempClient);
        const balanceResponse = await tempCardsApi.fetchCardDetails(cardId, tokenDetails.token);
        const balanceBody = await safeParseBody(balanceResponse);
        return parseFloat(balanceBody?.wallets?.prepaidBalance || balanceBody?.wallets?.appBalances?.[0]?.balance || '0');
    }


    test(`FULL KYC: Monthly Load Limit (₹${CSC_LIMITS.FULL_KYC.LOAD.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const monthlyLimit = CSC_LIMITS.FULL_KYC.LOAD.MONTHLY;
        const dailyLimit = CSC_LIMITS.FULL_KYC.LOAD.DAILY;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.LOAD.PER_TXN;
        const walletMax = CSC_LIMITS.FULL_KYC.MAX_BALANCE;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await resolveFullKycCardId(request);

        console.log(`\n=== FULL KYC Monthly Load Limit Test (₹${monthlyLimit.toLocaleString()}) ===`);
        console.log(`Per Txn Limit: ₹${perTxnLimit.toLocaleString()}`);
        console.log(`Daily Limit: ₹${dailyLimit.toLocaleString()}`);

        let totalMonthlyLoad = 0;
        const daysToRun = monthlyLimit / dailyLimit;
        const loadsPerDay = dailyLimit / perTxnLimit;

        // Simulate days of loading
        for (let day = 1; day <= daysToRun; day++) {
            await test.step(`Day ${day}: Load ₹${dailyLimit.toLocaleString()} (daily limit)`, async () => {
                console.log(`\n--- Day ${day} ---`);

                // Perform loads to reach daily limit
                for (let i = 1; i <= loadsPerDay; i++) {
                    const loadPayload = {
                        cardId: fullKycCardId,
                        wallets: [{ walletId, amount: perTxnLimit.toString() }],
                        narration: `Day ${day} Load ${i}`,
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                    };

                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/card/load',
                        token: tokenDetails.token,
                        payload: loadPayload,
                        name: `day-${day}-load-${i}-request`
                    });

                    const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                        timeout: 60000,
                        headers: {
                            Authorization: `Bearer ${tokenDetails.token}`,
                            'Content-Type': 'application/json',
                        },
                    });
                    const loadBody = await safeParseBody(loadResponse);

                    await attachJsonResponse(testInfo, {
                        status: loadResponse.status(),
                        headers: loadResponse.headers(),
                        body: loadBody,
                        name: `day-${day}-load-${i}-response`
                    });

                    console.log(`  Load ${i}/${loadsPerDay}: ₹${perTxnLimit.toLocaleString()} - Status ${loadResponse.status()}`);
                    expect([200, 201, 202]).toContain(loadResponse.status());
                    expect(loadBody?.successfulWallets).toBe(1);

                    totalMonthlyLoad += perTxnLimit;
                    await new Promise(resolve => setTimeout(resolve, 500));
                }

                // Empty wallet with ECOM transactions (backdate to avoid ECOM limits)
                // Use ECOM per-txn limit (50k) to split the 100k daily spend
                const ecomPerTxn = CSC_LIMITS.FULL_KYC.ECOM.PER_TXN;
                const ecomTxns = dailyLimit / ecomPerTxn;
                const ecomTxnIds: string[] = [];

                console.log(`  Spending ₹${dailyLimit.toLocaleString()} in ${ecomTxns} transactions of ₹${ecomPerTxn.toLocaleString()}...`);

                for (let j = 1; j <= ecomTxns; j++) {
                    const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', ecomPerTxn.toString());

                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: tokenDetails.token,
                        payload: txnPayload,
                        name: `day-${day}-spend-${j}-request`
                    });

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    await attachJsonResponse(testInfo, {
                        status: txnResponse.status(),
                        headers: txnResponse.headers(),
                        body: txnBody,
                        name: `day-${day}-spend-${j}-response`
                    });

                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00');

                    if (txnBody?.txnId) {
                        ecomTxnIds.push(txnBody.txnId);
                    }
                    await new Promise(resolve => setTimeout(resolve, 500));
                }

                // Backdate ECOM transactions to previous month (35 days) to avoid ECOM limits
                for (const txnId of ecomTxnIds) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * 35, `Day ${day} ECOM Backdate`);
                    await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnId, backdatePayload, tokenDetails.token);
                }

                console.log(`Day ${day} total loaded: ₹${dailyLimit.toLocaleString()}`);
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
                wallets: [{ walletId, amount: perTxnLimit.toString() }],
                narration: 'Monthly Limit Test',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: monthlyLimitPayload,
                name: 'monthly-load-limit-fail-request'
            });

            const monthlyLimitResponse = await apiClient.post('/issuance/v1/card/load', monthlyLimitPayload, {
                timeout: 60000,
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            const monthlyLimitBody = await safeParseBody(monthlyLimitResponse);

            await attachJsonResponse(testInfo, {
                status: monthlyLimitResponse.status(),
                headers: monthlyLimitResponse.headers(),
                body: monthlyLimitBody,
                name: 'monthly-load-limit-fail-response'
            });

            console.log(`Status: ${monthlyLimitResponse.status()}, failedWallets: ${monthlyLimitBody?.failedWallets}`);
            expect(monthlyLimitResponse.status() >= 400 || monthlyLimitBody?.failedWallets > 0).toBeTruthy();
            console.log(`✅ Monthly Load Limit (₹50,00,000) enforced successfully`);
        });
    });

    test(`MIN KYC: Monthly Load Limit (₹${CSC_LIMITS.MIN_KYC.LOAD.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        const cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.MIN_KYC.LOAD.MONTHLY;

        if (!orgId || !cardProgramId || !walletId) throw new Error('Missing required IDs');

        const apiClient = new ApiClient(request);
        const customerApi = new CustomerApi(apiClient);
        const customerKycApi = new CustomerKycApi(apiClient);
        const cardholderApi = new CardholderApi(apiClient);

        // Create fresh MIN KYC card
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '0');
        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;

        await customerApi.createCustomer(customerPayload, tokenDetails.token);

        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_MIN_KYC', docValue, fullName);
        await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        await new Promise(resolve => setTimeout(resolve, 3000));

        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, (customerPayload as any).email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        const cardId = extractCardId(cardBody);
        if (!cardId) throw new Error('Failed to extract card ID');

        // Enable card flags
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const cardholderAuth = await cardholderAuthHelper.authenticateCardholder(
            mobileWithCountryCode,
            undefined,
            undefined,
            { useCache: false }
        );
        const cardFlagsApi = new CardFlagsApi(apiClient);
        await cardFlagsApi.updateCardFlags(CardFlagsApi.buildCustomFlagsPayload(cardId, { ECOM_ENABLED: true, ATM_ENABLED: false, POS_ENABLED: false, CL_ENABLED: false }), cardholderAuth.token);
        await new Promise(resolve => setTimeout(resolve, 3000));

        console.log(`\n=== MIN KYC Monthly Load Limit Test (₹${limit.toLocaleString()}) ===`);

        // 1. Load limit amount (₹10,000)
        await test.step(`Load ₹${limit} (should succeed)`, async () => {
            const loadPayload = {
                cardId,
                wallets: [{ walletId, amount: limit.toString() }],
                narration: 'Monthly Limit Test',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: loadPayload,
                name: 'min-kyc-load-limit-request'
            });

            const response = await apiClient.post('/issuance/v1/card/load', loadPayload, { headers: { Authorization: `Bearer ${tokenDetails.token}` } });
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body: body,
                name: 'min-kyc-load-limit-response'
            });

            expect([200, 201, 202]).toContain(response.status());
            console.log('✅ Loaded monthly limit amount');
        });

        // 2. Try loading more (should fail)
        await test.step('Attempt excess load (should fail)', async () => {
            const loadPayload = {
                cardId,
                wallets: [{ walletId, amount: '1000' }],
                narration: 'Excess Load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: loadPayload,
                name: 'min-kyc-excess-load-request'
            });

            const response = await apiClient.post('/issuance/v1/card/load', loadPayload, { headers: { Authorization: `Bearer ${tokenDetails.token}` } });
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body: body,
                name: 'min-kyc-excess-load-response'
            });

            expect(response.status() >= 400 || body?.failedWallets > 0).toBeTruthy();
            console.log('✅ Monthly limit enforced');
        });
    });

    test(`FULL KYC: Monthly ECOM Limit (₹${CSC_LIMITS.FULL_KYC.ECOM.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.FULL_KYC.ECOM.MONTHLY;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.ECOM.PER_TXN;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await resolveFullKycCardId(request);

        console.log(`\n=== FULL KYC Monthly ECOM Limit Test (₹${limit.toLocaleString()}) ===`);
        console.log(`Strategy: Do ECOM transactions (${perTxnLimit}), backdate to stay in same month`);

        let totalMonthlyEcom = 0;
        const iterations = limit / perTxnLimit;

        // Perform transactions to hit limit
        for (let i = 1; i <= iterations; i++) {
            await test.step(`ECOM Transaction ${i}/${iterations} (₹${perTxnLimit.toLocaleString()})`, async () => {
                // Load per transaction amount
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: perTxnLimit.toString() }],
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
                // ECOM transaction
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', perTxnLimit.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/demoTxn',
                    token: tokenDetails.token,
                    payload: txnPayload,
                    name: `ecom-txn-${i}-request`
                });

                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                await attachJsonResponse(testInfo, {
                    status: txnResponse.status(),
                    headers: txnResponse.headers(),
                    body: txnBody,
                    name: `ecom-txn-${i}-response`
                });

                console.log(`  ${i}/${iterations}: Status ${txnResponse.status()}, RC: ${txnBody?.rc}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00');

                totalMonthlyEcom += perTxnLimit;

                // Backdate transaction by 1 day to clear daily limit (stays in current month)
                if (txnBody?.txnId) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `ECOM ${i} Backdate`);
                    await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnBody.txnId, backdatePayload, tokenDetails.token);
                }

                // Backdate load by 35+ days (840 hours) to avoid counting toward monthly LOAD limit
                // This ensures loads fall into previous month, allowing us to test ECOM monthly txn limit without hitting load limit
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 35, `ECOM ${i} Load Backdate - Previous Month`);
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

            console.log(`Loading ₹50,000 for 21st transaction attempt...`);

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: preloadPayload,
                name: 'ecom-txn-21-preload-request'
            });

            const preloadResponse = await apiClient.post('/issuance/v1/card/load', preloadPayload, {
                timeout: 60000,
                headers: {
                    Authorization: `Bearer ${tokenDetails.token}`,
                    'Content-Type': 'application/json',
                },
            });
            const preloadBody = await safeParseBody(preloadResponse);

            await attachJsonResponse(testInfo, {
                status: preloadResponse.status(),
                headers: preloadResponse.headers(),
                body: preloadBody,
                name: 'ecom-txn-21-preload-response'
            });

            console.log(`Preload status: ${preloadResponse.status()}, failedWallets: ${preloadBody?.failedWallets || 0}`);
            if (preloadResponse.status() >= 400 || preloadBody?.failedWallets > 0) {
                console.error(`⚠️ Preload failed. This might affect the 21st transaction test.`);
                console.error(`Preload response:`, JSON.stringify(preloadBody, null, 2));
            }
            expect([200, 201, 202]).toContain(preloadResponse.status());
            await new Promise(resolve => setTimeout(resolve, 2000));

            // Attempt 21st ECOM transaction
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', perTxnLimit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: limitTxnPayload,
                name: `ecom-txn-${iterations + 1}-limit-fail-request`
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: `ecom-txn-${iterations + 1}-limit-fail-response`
            });

            console.log(`Status: ${limitTxnResponse.status()}, RC: ${limitTxnBody?.rc}`);
            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).toBe('61'); // Monthly Limit Exceeded
            console.log(`✅ Monthly ECOM Limit (₹10,00,000) enforced (RC='61')`);
        });
    });

    test(`FULL KYC: Monthly POS Limit (₹${CSC_LIMITS.FULL_KYC.POS.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.FULL_KYC.POS.MONTHLY;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.POS.PER_TXN;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await resolveFullKycCardId(request);

        console.log(`\n=== FULL KYC Monthly POS Limit Test (₹${limit.toLocaleString()}) ===`);

        let totalMonthlyPos = 0;
        const iterations = limit / perTxnLimit;

        // Simulate days of POS transactions
        for (let day = 1; day <= iterations; day++) {
            await test.step(`Day ${day}: ₹${perTxnLimit.toLocaleString()} POS transaction`, async () => {
                // Load
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: perTxnLimit.toString() }],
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

                // Backdate load by 35+ days to avoid monthly LOAD limit interference
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 35, `Day ${day} POS Load - Previous Month`);
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);

                await new Promise(resolve => setTimeout(resolve, 1000));

                // POS
                // POS
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', perTxnLimit.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/demoTxn',
                    token: tokenDetails.token,
                    payload: txnPayload,
                    name: `pos-txn-${day}-request`
                });

                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                await attachJsonResponse(testInfo, {
                    status: txnResponse.status(),
                    headers: txnResponse.headers(),
                    body: txnBody,
                    name: `pos-txn-${day}-response`
                });

                console.log(`Day ${day} POS ₹${perTxnLimit.toLocaleString()}: Status ${txnResponse.status()}, RC: ${txnBody?.rc}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00');

                totalMonthlyPos += perTxnLimit;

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
            // Attempt 11th POS transaction
            // Attempt 11th POS transaction
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', perTxnLimit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: limitTxnPayload,
                name: `pos-txn-${iterations + 1}-limit-fail-request`
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: `pos-txn-${iterations + 1}-limit-fail-response`
            });

            console.log(`Status: ${limitTxnResponse.status()}, RC: ${limitTxnBody?.rc}`);
            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).toBe('61'); // Monthly Limit Exceeded
            console.log(`✅ Monthly POS Limit (₹5,00,000) enforced (RC='61')`);
        });
    });

    test(`FULL KYC: Monthly ATM Limit (₹${CSC_LIMITS.FULL_KYC.ATM.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.FULL_KYC.ATM.MONTHLY;
        const dailyLimit = CSC_LIMITS.FULL_KYC.ATM.DAILY;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.ATM.PER_TXN;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await resolveFullKycCardId(request);

        console.log(`\n=== FULL KYC Monthly ATM Limit Test (₹${limit.toLocaleString()}) ===`);

        const days = limit / dailyLimit;
        const txnsPerDay = dailyLimit / perTxnLimit;

        // Day 1: Load and perform ATM transactions
        await test.step(`Day 1: Perform ₹${limit.toLocaleString()} ATM transactions`, async () => {
            // Load daily limit amount
            const loadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: dailyLimit.toString() }],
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

            // Backdate load by 35+ days to avoid monthly LOAD limit interference
            const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 35, 'Day 1 ATM Load - Previous Month');
            await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);

            await new Promise(resolve => setTimeout(resolve, 2000));

            const txnIds: string[] = [];

            // Perform ATM transactions
            for (let i = 1; i <= txnsPerDay; i++) {
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', perTxnLimit.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/demoTxn',
                    token: tokenDetails.token,
                    payload: txnPayload,
                    name: `atm-txn-${i}-request`
                });

                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                await attachJsonResponse(testInfo, {
                    status: txnResponse.status(),
                    headers: txnResponse.headers(),
                    body: txnBody,
                    name: `atm-txn-${i}-response`
                });

                console.log(`  ATM Transaction ${i}/${txnsPerDay}: ₹${perTxnLimit.toLocaleString()} - Status ${txnResponse.status()}, RC: ${txnBody?.rc}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00');

                if (txnBody?.txnId) {
                    txnIds.push(txnBody.txnId);
                }
                await new Promise(resolve => setTimeout(resolve, 1000));
            }

            console.log(`✅ Day 1 Complete: ₹${dailyLimit.toLocaleString()} spent (${txnIds.length} transactions)`);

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

            // Load per txn amount
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: perTxnLimit.toString() }],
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

            // Attempt extra ATM transaction (should fail - monthly limit already hit)
            // Attempt extra ATM transaction (should fail - monthly limit already hit)
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', perTxnLimit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: limitTxnPayload,
                name: `atm-txn-limit-fail-request`
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: `atm-txn-limit-fail-response`
            });

            console.log(`Status: ${limitTxnResponse.status()}, RC: ${limitTxnBody?.rc}`);
            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).toBe('61'); // Monthly Limit Exceeded
            console.log(`✅ Monthly ATM Limit (₹10,000) enforced (RC='61')`);
        });
    });

    test(`FULL KYC: Monthly TAP Limit (₹${CSC_LIMITS.FULL_KYC.TAP.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;
        const limit = CSC_LIMITS.FULL_KYC.TAP.MONTHLY;
        const dailyLimit = CSC_LIMITS.FULL_KYC.TAP.DAILY;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.TAP.PER_TXN;

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const fullKycCardId = await resolveFullKycCardId(request);

        console.log(`\n=== FULL KYC Monthly TAP Limit Test (₹${limit.toLocaleString()}) ===`);
        console.log(`Monthly Limit: ₹${limit.toLocaleString()}, Daily Limit: ₹${dailyLimit.toLocaleString()}, Per Txn: ₹${perTxnLimit.toLocaleString()}`);

        let totalMonthlyTap = 0;
        const days = limit / dailyLimit;
        const txnsPerDay = dailyLimit / perTxnLimit;

        console.log(`Calculated days to run: ${days} (${limit} / ${dailyLimit})`);

        // Simulate days of TAP transactions
        // Each day: Hit daily limit
        for (let day = 1; day <= days; day++) {
            await test.step(`Day ${day}: ₹${dailyLimit.toLocaleString()} TAP transactions`, async () => {
                // Load daily limit amount
                const loadPayload = {
                    cardId: fullKycCardId,
                    wallets: [{ walletId, amount: dailyLimit.toString() }],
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

                // Backdate load by 35+ days to avoid monthly LOAD limit interference
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 35, `Day ${day} TAP Load - Previous Month`);
                await cardBackdateApi.backdateCardLoadEntries(fullKycCardId, loadBackdatePayload, tokenDetails.token);

                await new Promise(resolve => setTimeout(resolve, 1000));

                // Perform TAP transactions
                // Perform TAP transactions
                for (let i = 1; i <= txnsPerDay; i++) {
                    const txnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', perTxnLimit.toString());

                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: tokenDetails.token,
                        payload: txnPayload,
                        name: `tap-txn-${day}-${i}-request`
                    });

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    await attachJsonResponse(testInfo, {
                        status: txnResponse.status(),
                        headers: txnResponse.headers(),
                        body: txnBody,
                        name: `tap-txn-${day}-${i}-response`
                    });

                    console.log(`Day ${day} TAP ${i}: Status ${txnResponse.status()}, RC: ${txnBody?.rc}`);
                    expect([200, 201, 202]).toContain(txnResponse.status());

                    if (txnBody?.rc !== '00') {
                        console.error(`❌ Day ${day} Txn ${i} FAILED: RC=${txnBody?.rc}. Total spent: ₹${totalMonthlyTap.toLocaleString()}. Limit may be ₹${totalMonthlyTap.toLocaleString()} not ₹${limit.toLocaleString()}`);
                    }
                    expect(txnBody?.rc).toBe('00');

                    // Backdate transaction by 1 day (clears daily limit, stays in current month)
                    if (txnBody?.txnId) {
                        const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Day ${day} TAP Txn ${i} - 1 day back`);
                        await cardBackdateApi.backdateCardTransaction(fullKycCardId, txnBody.txnId, backdatePayload, tokenDetails.token);
                    }
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }

                totalMonthlyTap += dailyLimit;
                console.log(`Day ${day}: ₹${dailyLimit.toLocaleString()} spent (Total: ₹${totalMonthlyTap.toLocaleString()})`);
            });
        }

        // Verify Monthly TAP Limit (₹1.5L)
        await test.step('Verify Monthly TAP Limit (₹1,50,000)', async () => {
            console.log('\n=== Verifying Monthly TAP Limit ===');
            console.log(`Monthly TAP spend so far: ₹${totalMonthlyTap.toLocaleString()}`);
            console.log('Attempting 16th TAP transaction (should fail)...');

            // Load
            const preloadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: perTxnLimit.toString() }],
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
            const limitTxnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', perTxnLimit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: limitTxnPayload,
                name: `tap-txn-limit-fail-request`
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: `tap-txn-limit-fail-response`
            });

            console.log(`Status: ${limitTxnResponse.status()}, RC: ${limitTxnBody?.rc}`);
            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).toBe('61'); // Monthly Limit Exceeded
            console.log(`✅ Monthly TAP Limit (₹1,50,000) enforced (RC='61')`);
        });
    });
});
