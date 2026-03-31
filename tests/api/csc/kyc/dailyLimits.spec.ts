//ENV={qa,sb} npx playwright test tests/api/csc/kyc/dailyLimits.spec.ts --workers=3
// min KYC inclusion pending

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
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
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { buildCustomerPayload, buildCardholderPayload, extractCardId } from '../orgs/payloads';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let cardLoadApi: CardLoadApi;
let demoTxnApi: DemoTransactionApi;
let tokenDetails: LoginTokenDetails;

test.describe('CSC KYC Daily Limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 300000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardLoadApi = new CardLoadApi(apiClient);
        demoTxnApi = new DemoTransactionApi(apiClient);
    });

    function getYesterdayDate(): string {
        const date = new Date();
        date.setDate(date.getDate() - 1);
        return date.toISOString().replace('T', ' ').substring(0, 19);
    }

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

        // Create customer with 0 balance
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

        await new Promise(resolve => setTimeout(resolve, 3000));

        // Create card
        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        expect([200, 201, 202]).toContain(cardResponse.status());

        const cardId = extractCardId(cardBody);
        if (!cardId) throw new Error('Failed to extract card ID');

        console.log(`✅ Created fresh ${kycType} card: ${cardId}`);
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Authenticate cardholder
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const cardholderAuth = await cardholderAuthHelper.authenticateCardholder(
            mobileWithCountryCode,
            undefined,
            undefined,
            { useCache: false }
        );

        // Enable card flags
        const cardFlagsApi = new CardFlagsApi(tempClient);
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);
        expect(flagsResponse.status()).toBe(200);
        console.log(`✅ Enabled all flags for ${kycType}`);

        await new Promise(resolve => setTimeout(resolve, 3000));

        if (kycType !== 'CSC_MIN_KYC') {
            const atmPinHelper = new AtmPinHelper();
            await atmPinHelper.setAtmPin(mobile);
            console.log(`✅ ATM PIN set`);
        }

        return cardId;
    }

    async function loadCard(cardId: string, walletId: string, amount: string, testInfo: any, backdate: boolean = false) {
        const loadLimit = CSC_LIMITS.FULL_KYC.LOAD.PER_TXN;
        const totalAmount = parseInt(amount);

        // Split load if amount > loadLimit
        if (totalAmount > loadLimit) {
            let remaining = totalAmount;
            while (remaining > 0) {
                const chunk = Math.min(remaining, loadLimit);
                await loadCard(cardId, walletId, chunk.toString(), testInfo, backdate);
                remaining -= chunk;
            }
            return;
        }

        const loadPayload = {
            cardId,
            wallets: [{ walletId, amount }],
            narration: `Load ${amount}`,
            refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
        };

        if (testInfo) {
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: loadPayload,
                name: 'card-load-request'
            });
        }

        const response = await apiClient.post('/issuance/v1/card/load', loadPayload, {
            timeout: 60000,
            headers: { Authorization: `Bearer ${tokenDetails.token}` }
        });
        const body = await safeParseBody(response);

        if (testInfo) {
            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body: body,
                name: 'card-load-response'
            });
        }

        expect([200, 201, 202]).toContain(response.status());

        if (backdate) {
            const cardBackdateApi = new CardBackdateApi(apiClient);
            const backdatePayload = CardBackdateApi.buildBackdatePayload(24, 'Backdating Load for Daily Limit');

            const backdateResponse = await cardBackdateApi.backdateCardLoadEntries(cardId, backdatePayload, tokenDetails.token);
            expect(backdateResponse.status()).toBe(200);
            console.log(`✅ Backdated load entries for card ${cardId} to bypass daily limits`);
        }
    }

    test(`FULL KYC: Daily Load Limit (Max ₹${CSC_LIMITS.FULL_KYC.LOAD.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.LOAD.DAILY; // 10,00,000
        const perTxnLimit = CSC_LIMITS.FULL_KYC.LOAD.PER_TXN; // 50,000
        const walletId = require('../../../../constants/csc/defaults.json')[ENV]?.DEFAULT_WALLET_ID;

        console.log('\n=== FULL KYC Daily Load Limit Test ===');

        // We need to load 10L. 
        // 10,00,000 / 50,000 = 20 iterations.
        const iterations = limit / perTxnLimit;

        for (let i = 1; i <= iterations; i++) {
            await test.step(`Load ${i}/${iterations}`, async () => {
                await loadCard(fullKycCardId, walletId, perTxnLimit.toString(), testInfo);
            });
        }

        await test.step('Attempt Load over Daily Limit (should fail)', async () => {
            // Try to load 1 more txn
            const loadPayload = {
                cardId: fullKycCardId,
                wallets: [{ walletId, amount: perTxnLimit.toString() }],
                narration: `Load Over Limit`,
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: tokenDetails.token,
                payload: loadPayload,
                name: 'load-daily-limit-fail-request'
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
                name: 'load-daily-limit-fail-response'
            });

            expect(response.status()).toBe(500); // Expect failure
            console.log('✅ Daily Load limit enforced');
        });
    });

    test(`FULL KYC: ATM Daily limit (Max ₹${CSC_LIMITS.FULL_KYC.ATM.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.ATM.DAILY;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.ATM.PER_TXN;
        const walletId = require('../../../../constants/csc/defaults.json')[ENV]?.DEFAULT_WALLET_ID;

        // Load sufficient balance for limit + 1 txn
        await loadCard(fullKycCardId, walletId, (limit + perTxnLimit).toString(), testInfo);

        console.log('\n=== FULL KYC ATM Daily Limit Test ===');

        let spent = 0;
        const iterations = limit / perTxnLimit;

        for (let i = 1; i <= iterations; i++) {
            await test.step(`ATM Txn ${i}/${iterations} (Amount: ₹${perTxnLimit})`, async () => {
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

                if (txnBody?.rc !== '00') {
                    console.error(`Txn failed: ${JSON.stringify(txnBody)}`);
                }
                expect(txnBody?.rc).toBe('00');
                spent += perTxnLimit;
                console.log(`  Spent: ₹${spent.toLocaleString()}`);
            });
        }

        await test.step('Attempt ATM over Daily Limit (should fail)', async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ATM', perTxnLimit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'atm-daily-limit-fail-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'atm-daily-limit-fail-response'
            });

            expect(txnBody?.rc).not.toBe('00');
            console.log('✅ Daily ATM limit enforced');
        });
    });

    test(`FULL KYC: POS Daily limit (Max ₹${CSC_LIMITS.FULL_KYC.POS.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.POS.DAILY;
        const perTxnLimit = CSC_LIMITS.FULL_KYC.POS.PER_TXN;
        const walletId = require('../../../../constants/csc/defaults.json')[ENV]?.DEFAULT_WALLET_ID;

        // POS Daily: 50k, Per Txn: 25k -> 2 iterations to reach limit. 3rd txn to fail. Total needed: 75k.
        await loadCard(fullKycCardId, walletId, (limit + perTxnLimit + 5000).toString(), testInfo);

        console.log('\n=== FULL KYC POS Daily Limit Test ===');
        console.log(`Daily Limit: ₹${limit}, Per Txn: ₹${perTxnLimit}`);

        let spent = 0;
        const iterations = limit / perTxnLimit;

        for (let i = 1; i <= iterations; i++) {
            await test.step(`POS Txn ${i}/${iterations} (Amount: ₹${perTxnLimit})`, async () => {
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', perTxnLimit.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/demoTxn',
                    token: tokenDetails.token,
                    payload: txnPayload,
                    name: `pos-txn-${i}-request`
                });

                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                await attachJsonResponse(testInfo, {
                    status: txnResponse.status(),
                    headers: txnResponse.headers(),
                    body: txnBody,
                    name: `pos-txn-${i}-response`
                });

                expect(txnBody?.rc).toBe('00');
                spent += perTxnLimit;
                console.log(`  Spent: ₹${spent.toLocaleString()} (Total: ₹${spent.toLocaleString()})`);
            });
        }

        await test.step('Attempt POS over Daily Limit (should fail)', async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'POS', perTxnLimit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'pos-daily-limit-fail-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'pos-daily-limit-fail-response'
            });
            expect(txnBody?.rc).not.toBe('00');
            console.log('✅ Daily POS limit enforced');
        });
    });


    test(`FULL KYC: ECOM Daily limit (Max ₹${CSC_LIMITS.FULL_KYC.ECOM.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.ECOM.DAILY; // 2,00,000
        const perTxnLimit = CSC_LIMITS.FULL_KYC.ECOM.PER_TXN; // 50,000
        const walletId = require('../../../../constants/csc/defaults.json')[ENV]?.DEFAULT_WALLET_ID;

        console.log('\n=== FULL KYC ECOM Daily Limit Test ===');
        console.log(`Daily Limit: ₹${limit}, Per Txn: ₹${perTxnLimit}`);

        let spent = 0;
        const iterations = limit / perTxnLimit; // 4 iterations

        // Strategy: Load -> Spend (Total 4 times)
        // Each time we load 50k, we MUST backdate the LOAD entry so it doesn't count towards the Daily Load Limit (1L).
        // Since we spend immediately, the wallet balance stays low (0 -> 50k -> 0), so we don't hit the 2L Max Wallet Balance.

        for (let i = 1; i <= iterations; i++) {
            await test.step(`Iteration ${i}/${iterations}: Load & Spend ₹${perTxnLimit}`, async () => {

                // 1. Load 50k (backdated)
                await loadCard(fullKycCardId, walletId, perTxnLimit.toString(), testInfo, true);

                // 2. Spend 50k (Today)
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

                expect(txnBody?.rc).toBe('00');
                spent += perTxnLimit;
                console.log(`  Spent: ₹${spent.toLocaleString()} (Total: ₹${spent.toLocaleString()})`);
            });
        }

        await test.step('Attempt ECOM over Daily Limit (should fail)', async () => {
            // Load one more time to have balance for the failing txn
            await loadCard(fullKycCardId, walletId, perTxnLimit.toString(), testInfo, true);

            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'ECOM', perTxnLimit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'ecom-daily-limit-fail-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'ecom-daily-limit-fail-response'
            });
            expect(txnBody?.rc).not.toBe('00');
            console.log('✅ Daily ECOM limit enforced');
        });
    });

    test(`FULL KYC: TAP Daily limit (Max ₹${CSC_LIMITS.FULL_KYC.TAP.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        const fullKycCardId = await createFreshCard(request, 'CSC_FULL_KYC');
        const limit = CSC_LIMITS.FULL_KYC.TAP.DAILY; // 10,000
        const perTxnLimit = CSC_LIMITS.FULL_KYC.TAP.PER_TXN; // 5,000
        const walletId = require('../../../../constants/csc/defaults.json')[ENV]?.DEFAULT_WALLET_ID;

        await loadCard(fullKycCardId, walletId, (limit + 1000).toString(), testInfo);

        console.log('\n=== FULL KYC TAP Daily Limit Test ===');

        let spent = 0;
        const iterations = limit / perTxnLimit; // 2 iterations

        for (let i = 1; i <= iterations; i++) {
            await test.step(`TAP Txn ${i}/${iterations} (Amount: ₹${perTxnLimit})`, async () => {
                const txnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', perTxnLimit.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/demoTxn',
                    token: tokenDetails.token,
                    payload: txnPayload,
                    name: `tap-txn-${i}-request`
                });

                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                await attachJsonResponse(testInfo, {
                    status: txnResponse.status(),
                    headers: txnResponse.headers(),
                    body: txnBody,
                    name: `tap-txn-${i}-response`
                });
                expect(txnBody?.rc).toBe('00');
                spent += perTxnLimit;
                console.log(`  Spent: ₹${spent.toLocaleString()}`);
            });
        }

        await test.step('Attempt TAP over Daily Limit (should fail)', async () => {
            const txnPayload = buildDemoTxnPayload(fullKycCardId, 'TAP', perTxnLimit.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'tap-daily-limit-fail-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'tap-daily-limit-fail-response'
            });
            expect(txnBody?.rc).not.toBe('00');
            console.log('✅ Daily TAP limit enforced');
        });
    });
});
