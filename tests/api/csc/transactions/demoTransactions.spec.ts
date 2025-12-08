// ENV={qa,sb} npx playwright test tests/api/csc/transactions/demoTransactions.spec.ts --workers=4
// npx playwright test tests/api/csc/transactions/demoTransactions.spec.ts --grep "Monthly Limit"
// Test Structure:
// - Setup (Serial): Creates 4 FULL KYC + 1 MIN KYC cards (shared by tests 1-5)
// - Tests 1-5: Use pre-created cards (run in parallel after Setup completes)
// - Tests 6-8: Monthly limits (create own cards, fully independent, start immediately)
// 
// Optimal: --workers=4 (3 monthly tests run immediately, 5 daily tests run after Setup)

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CustomerApi } from '../../../../apis/customers';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { CardsApi } from '../../../../apis/cards';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { ORG_ID, CARD_PROGRAM_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/csc/org.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildCustomerPayload,
    buildCardholderPayload,
    extractCardId,
} from '../orgs/payloads';
import { buildDemoTxnPayload } from './payloadBuilder';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let customerApi: CustomerApi;
let customerKycApi: CustomerKycApi;
let cardholderApi: CardholderApi;
let cardFlagsApi: CardFlagsApi;
let demoTxnApi: DemoTransactionApi;
let cardsApi: CardsApi;
let cardLoadApi: CardLoadApi;
let cardBackdateApi: CardBackdateApi;
let tokenDetails: LoginTokenDetails;
let atmPinHelper: AtmPinHelper;

// Card and mobile storage
let fullKycCards: string[] = [];
let fullKycMobiles: string[] = [];
let minKycCard: string = '';
let minKycMobile: string = '';

test.describe('CSC Demo Transactions', () => {
    // Setup tests will run first, then transaction tests can run in parallel

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
        atmPinHelper = new AtmPinHelper();
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        customerApi = new CustomerApi(apiClient);
        customerKycApi = new CustomerKycApi(apiClient);
        cardholderApi = new CardholderApi(apiClient);
        cardFlagsApi = new CardFlagsApi(apiClient);
        demoTxnApi = new DemoTransactionApi(apiClient);
        cardsApi = new CardsApi(apiClient);
        cardLoadApi = new CardLoadApi(apiClient);
        cardBackdateApi = new CardBackdateApi(apiClient);
    });

    // Setup tests run serially
    test.describe.serial('Setup', () => {
        test('Create 4 FULL KYC cards and 1 MIN KYC card', async ({ }, testInfo) => {
            const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
            const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
            const cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
            const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

            if (!orgId || !cardProgramId || !walletId) {
                throw new Error('ORG_ID, CARD_PROGRAM_ID, or WALLET_ID not set');
            }

            // Create 4 FULL KYC cards
            for (let i = 1; i <= 4; i++) {
                await test.step(`Create FULL KYC Card ${i}`, async () => {
                    // Create customer
                    const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '100');
                    const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
                    expect(customerResponse.status()).toBe(200);

                    const mobile = (customerPayload as any).mobile;
                    const fullName = (customerPayload as any).fullName;
                    const email = (customerPayload as any).email;

                    // Update to FULL KYC
                    const docValue = TestDataGenerator.generateRandomDigits(12);
                    const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_FULL_KYC', docValue, fullName);
                    const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
                    expect([200, 201]).toContain(kycResponse.status());

                    // Create card
                    const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email, fullName);  // Use same name
                    const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
                    const cardBody = await safeParseBody(cardResponse);

                    // Log response for debugging
                    if (cardResponse.status() >= 400) {
                        console.error(`Card creation failed for FULL KYC Card ${i}:`);
                        console.error(`Status: ${cardResponse.status()}`);
                        console.error(`Response:`, JSON.stringify(cardBody, null, 2));
                    }

                    expect([200, 201]).toContain(cardResponse.status());

                    const cardId = extractCardId(cardBody);
                    if (cardId) {
                        fullKycCards.push(cardId);
                        fullKycMobiles.push(mobile);
                        console.log(`✓ FULL KYC Card ${i} created: ${cardId} (Mobile: ${mobile})`);
                    }
                });
            }

            // Create 1 MIN KYC card
            await test.step('Create MIN KYC Card', async () => {
                // Create customer
                const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '100');
                const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
                expect(customerResponse.status()).toBe(200);

                const mobile = (customerPayload as any).mobile;
                const fullName = (customerPayload as any).fullName;
                const email = (customerPayload as any).email;

                // Update to MIN KYC
                const docValue = TestDataGenerator.generateRandomDigits(12);
                const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_MIN_KYC', docValue, fullName);
                const kycResponse = await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
                expect([200, 201]).toContain(kycResponse.status());

                // Create card
                const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email, fullName);  // Use same name
                const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
                const cardBody = await safeParseBody(cardResponse);
                expect([200, 201]).toContain(cardResponse.status());

                const cardId = extractCardId(cardBody);
                if (cardId) {
                    minKycCard = cardId;
                    minKycMobile = mobile;
                    console.log(`✓ MIN KYC Card created: ${cardId} (Mobile: ${mobile})`);
                }
            });

            console.log(`\n=== Cards Created ===`);
            console.log(`FULL KYC Cards: ${fullKycCards.length}`);
            console.log(`MIN KYC Card: ${minKycCard ? '1' : '0'}`);
        });

        test('Enable card flags', async ({ }, testInfo) => {
            // Enable all flags for FULL KYC cards
            for (let i = 0; i < fullKycCards.length; i++) {
                await test.step(`Enable flags for FULL KYC Card ${i + 1}`, async () => {
                    const cardId = fullKycCards[i];
                    const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);

                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/card/card-profile',
                        token: tokenDetails.token,
                        payload: flagsPayload,
                        name: `full-kyc-card-${i + 1}-flags-request`
                    });

                    const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, tokenDetails.token);
                    const flagsBody = await safeParseBody(flagsResponse);

                    await attachJsonResponse(testInfo, {
                        status: flagsResponse.status(),
                        headers: flagsResponse.headers(),
                        body: flagsBody,
                        name: `full-kyc-card-${i + 1}-flags-response`
                    });

                    if (flagsResponse.status() === 403 || flagsResponse.status() >= 400) {
                        console.warn(`⚠ Card flags returned ${flagsResponse.status()} for card ${cardId}`);
                    } else {
                        console.log(`✓ Flags enabled for FULL KYC Card ${i + 1}`);
                    }
                });
            }

            // Enable ECOM flag for MIN KYC card
            await test.step('Enable ECOM flag for MIN KYC Card', async () => {
                const flagsPayload = CardFlagsApi.buildCustomFlagsPayload(minKycCard, {
                    ECOM_ENABLED: true,
                    ATM_ENABLED: false,
                    POS_ENABLED: false,
                    CL_ENABLED: false
                });

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/card/card-profile',
                    token: tokenDetails.token,
                    payload: flagsPayload,
                    name: 'min-kyc-card-flags-request'
                });

                const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, tokenDetails.token);
                const flagsBody = await safeParseBody(flagsResponse);

                await attachJsonResponse(testInfo, {
                    status: flagsResponse.status(),
                    headers: flagsResponse.headers(),
                    body: flagsBody,
                    name: 'min-kyc-card-flags-response'
                });

                if (flagsResponse.status() === 403 || flagsResponse.status() >= 400) {
                    console.warn(`⚠ Card flags returned ${flagsResponse.status()} for MIN KYC card`);
                } else {
                    console.log(`✓ ECOM flag enabled for MIN KYC Card`);
                }
            });
        });

        test('Set ATM PIN for FULL KYC cards', async ({ }, testInfo) => {
            test.setTimeout(900000); // 15 minutes for 4 cards
            for (let i = 0; i < fullKycCards.length; i++) {
                await test.step(`Set ATM PIN for FULL KYC Card ${i + 1}`, async () => {
                    const mobile = fullKycMobiles[i];
                    const cardId = fullKycCards[i];
                    try {
                        await atmPinHelper.setAtmPin(mobile);
                        console.log(`✓ ATM PIN set for FULL KYC Card ${i + 1} (Mobile: ${mobile})`);
                    } catch (error) {
                        console.warn(`⚠ Failed to set ATM PIN for Card ${i + 1} (Mobile: ${mobile}):`, error);
                    }
                });
            }
        });

        test('Load cards with initial balance', async ({ }, testInfo) => {
            // Wait for backend propagation after card creation
            console.log('Waiting 5 seconds for backend propagation...');
            await new Promise(resolve => setTimeout(resolve, 5000));

            const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
            const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

            // Load FULL KYC cards with ₹2,00,000
            for (let i = 0; i < fullKycCards.length; i++) {
                await test.step(`Load FULL KYC Card ${i + 1} with ₹2,00,000`, async () => {
                    const cardId = fullKycCards[i];
                    const loadPayload = {
                        cardId,
                        wallets: [{
                            walletId,
                            amount: '200000'
                        }],
                        narration: 'Initial load for testing',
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

                    console.log(`Load status for FULL KYC Card ${i + 1}: ${loadResponse.status()}`);
                    expect([200, 201, 202]).toContain(loadResponse.status());
                    expect(loadBody?.successfulWallets).toBe(1);

                    // Verify balance
                    const balanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
                    const balanceBody = await safeParseBody(balanceResponse);
                    const balance = parseFloat(balanceBody?.wallets?.prepaidBalance || balanceBody?.wallets?.appBalances?.[0]?.balance || '0');
                    console.log(`✓ FULL KYC Card ${i + 1} loaded with ₹2,00,000. Current balance: ₹${balance.toLocaleString()}`);
                    expect(balance).toBe(200000);
                });
            }

            // Load MIN KYC card with ₹10,000
            if (minKycCard) {
                await test.step('Load MIN KYC Card with ₹10,000', async () => {
                    const loadPayload = {
                        cardId: minKycCard,
                        wallets: [{
                            walletId,
                            amount: '10000'
                        }],
                        narration: 'Initial load for testing',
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

                    console.log(`Load status for MIN KYC Card: ${loadResponse.status()}`);
                    expect([200, 201, 202]).toContain(loadResponse.status());
                    expect(loadBody?.successfulWallets).toBe(1);

                    // Verify balance
                    const balanceResponse = await cardsApi.fetchCardDetails(minKycCard, tokenDetails.token);
                    const balanceBody = await safeParseBody(balanceResponse);
                    const balance = parseFloat(balanceBody?.wallets?.prepaidBalance || balanceBody?.wallets?.appBalances?.[0]?.balance || '0');
                    console.log(`✓ MIN KYC Card loaded with ₹10,000. Current balance: ₹${balance.toLocaleString()}`);
                    expect(balance).toBe(10000);
                });
            }

            console.log(`\n✓ All cards loaded successfully with verified balances`);
        });
    }); // End of Setup describe.serial

    // Transaction tests below can run in parallel
    test('MIN KYC: ECOM transaction (₹10,000 limit)', async ({ }, testInfo) => {
        if (!minKycCard) {
            console.log('MIN KYC card not available. Skipping test.');
            test.skip();
            return;
        }

        await test.step('ECOM ₹10,001 (should fail - exceeds limit)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(minKycCard, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(minKycCard, 'ECOM', '10001');

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'min-kyc-ecom-10001-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'min-kyc-ecom-10001-response'
            });

            console.log(`MIN KYC ECOM ₹10,001: Status ${txnResponse.status()}`);

            // Verify balance did NOT change (transaction should have failed)
            const finalBalanceResponse = await cardsApi.fetchCardDetails(minKycCard, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Balance should remain unchanged at ₹${initialBalance.toLocaleString()}`);
            expect(finalBalance).toBe(initialBalance); // Balance should NOT change
        });

        await test.step('ECOM ₹10,000 (should succeed)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(minKycCard, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(minKycCard, 'ECOM', '10000');

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: txnPayload,
                name: 'min-kyc-ecom-10000-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'min-kyc-ecom-10000-response'
            });

            console.log(`MIN KYC ECOM ₹10,000: Status ${txnResponse.status()}`);

            // Verify balance decreased by transaction amount
            const finalBalanceResponse = await cardsApi.fetchCardDetails(minKycCard, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            const expectedBalance = initialBalance - 10000;

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Expected balance: ₹${expectedBalance.toLocaleString()}`);
            expect(finalBalance).toBe(expectedBalance); // Balance should decrease
        });
    });

    test('FULL KYC: POS transactions (₹50,000 per txn, ₹50,000 daily)', async ({ }, testInfo) => {
        if (fullKycCards.length === 0) {
            console.log('No FULL KYC cards available. Skipping test.');
            test.skip();
            return;
        }

        const cardId = fullKycCards[0];

        await test.step('POS ₹50,001 (should fail - exceeds per txn limit)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'POS', '50001');

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`FULL KYC POS ₹50,001: Status ${txnResponse.status()}`);

            // Verify balance did NOT change
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Balance should remain unchanged at ₹${initialBalance.toLocaleString()}`);
            expect(finalBalance).toBe(initialBalance);
        });

        await test.step('POS ₹50,000 (should succeed)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'POS', '50000');

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`FULL KYC POS ₹50,000: Status ${txnResponse.status()}`);

            // Verify balance decreased
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            const expectedBalance = initialBalance - 50000;

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Expected balance: ₹${expectedBalance.toLocaleString()}`);
            expect(finalBalance).toBe(expectedBalance);
        });

        await test.step('Verify Daily Limit (₹50,000)', async () => {
            // We already performed 1 successful transaction of ₹50,000.
            // Daily limit is ₹50,000, so the 2nd transaction should fail.

            // Capture pre-failure balance
            const preFailBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const preFailBalanceBody = await safeParseBody(preFailBalanceResponse);
            const preFailBalance = parseFloat(preFailBalanceBody?.wallets?.prepaidBalance || preFailBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Pre-failure balance: ₹${preFailBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'POS', '50000');
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`POS Txn 2 (should fail): Status ${txnResponse.status()}`);

            // Verify balance did NOT change
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);

            expect(finalBalance).toBe(preFailBalance);
        });
    });

    test('FULL KYC: ATM transactions (₹2,000 per txn, ₹10,000 daily)', async ({ }, testInfo) => {
        if (fullKycCards.length < 2) {
            console.log('Not enough FULL KYC cards. Skipping test.');
            test.skip();
            return;
        }

        const cardId = fullKycCards[1];

        await test.step('ATM ₹2,001 (should fail - exceeds per txn limit)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'ATM', '2001');

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`FULL KYC ATM ₹2,001: Status ${txnResponse.status()}`);

            // Verify balance did NOT change
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Balance should remain unchanged at ₹${initialBalance.toLocaleString()}`);
            expect(finalBalance).toBe(initialBalance);
        });

        await test.step('ATM ₹2,000 (should succeed)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'ATM', '2000');

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`FULL KYC ATM ₹2,000: Status ${txnResponse.status()}`);

            // Verify balance decreased
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            const expectedBalance = initialBalance - 2000;

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Expected balance: ₹${expectedBalance.toLocaleString()}`);
            expect(finalBalance).toBe(expectedBalance);
        });

        await test.step('Verify Daily Limit (₹10,000)', async () => {
            // We already performed 1 successful transaction of ₹2,000.
            // We need to perform 4 more to reach ₹10,000.
            for (let i = 0; i < 4; i++) {
                const txnPayload = buildDemoTxnPayload(cardId, 'ATM', '2000');
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                console.log(`Daily Limit ATM Txn ${i + 2}/5: Status ${txnResponse.status()}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
            }

            // Try 6th transaction (should fail)
            // Capture pre-failure balance
            const preFailBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const preFailBalanceBody = await safeParseBody(preFailBalanceResponse);
            const preFailBalance = parseFloat(preFailBalanceBody?.wallets?.prepaidBalance || preFailBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Pre-failure balance: ₹${preFailBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'ATM', '2000');
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`ATM Txn 6 (should fail): Status ${txnResponse.status()}`);

            // Verify balance did NOT change
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);

            expect(finalBalance).toBe(preFailBalance);
        });
    });

    test('FULL KYC: ECOM transactions (₹50,000 per txn, ₹2,00,000 daily)', async ({ }, testInfo) => {
        if (fullKycCards.length < 3) {
            console.log('Not enough FULL KYC cards. Skipping test.');
            test.skip();
            return;
        }

        const cardId = fullKycCards[2];

        await test.step('ECOM ₹50,001 (should fail - exceeds per txn limit)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', '50001');

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`FULL KYC ECOM ₹50,001: Status ${txnResponse.status()}`);

            // Verify balance did NOT change
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Balance should remain unchanged at ₹${initialBalance.toLocaleString()}`);
            expect(finalBalance).toBe(initialBalance);
        });

        await test.step('ECOM ₹50,000 (should succeed)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', '50000');

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`FULL KYC ECOM ₹50,000: Status ${txnResponse.status()}`);

            // Verify balance decreased
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            const expectedBalance = initialBalance - 50000;

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Expected balance: ₹${expectedBalance.toLocaleString()}`);
            expect(finalBalance).toBe(expectedBalance);
        });

        await test.step('Verify Daily Limit (₹2,00,000)', async () => {
            const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
            const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

            // We already performed 1 successful transaction of ₹50,000.
            // We need to perform 3 more to reach ₹2,00,000.
            for (let i = 0; i < 3; i++) {
                // Check balance
                const balanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
                const balanceBody = await safeParseBody(balanceResponse);
                const balance = parseFloat(balanceBody?.wallets?.prepaidBalance || balanceBody?.wallets?.appBalances?.[0]?.balance || '0');

                if (balance < 50000) {
                    console.log(`Balance low (₹${balance}). Loading ₹2,00,000...`);
                    const loadPayload = {
                        cardId,
                        wallets: [{ walletId, amount: '200000' }],
                        narration: 'Daily limit test load',
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                    };
                    const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                        timeout: 60000,
                        headers: { Authorization: `Bearer ${tokenDetails.token}` }
                    });
                    console.log(`Load Response Status: ${loadResponse.status()}`);
                    expect([200, 201, 202]).toContain(loadResponse.status());
                    await new Promise(resolve => setTimeout(resolve, 5000)); // Wait for propagation
                }

                const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', '50000');
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                console.log(`Daily Limit ECOM Txn ${i + 2}/4: Status ${txnResponse.status()}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
            }

            // Try 5th transaction (should fail)
            // Ensure balance is sufficient
            const balanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const balanceBody = await safeParseBody(balanceResponse);
            const balance = parseFloat(balanceBody?.wallets?.prepaidBalance || balanceBody?.wallets?.appBalances?.[0]?.balance || '0');

            if (balance < 50000) {
                console.log(`Balance low (₹${balance}). Loading ₹2,00,000 for final failure test...`);
                const loadPayload = {
                    cardId,
                    wallets: [{ walletId, amount: '200000' }],
                    narration: 'Daily limit test load final',
                    refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                };
                const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                    timeout: 60000,
                    headers: { Authorization: `Bearer ${tokenDetails.token}` }
                });
                console.log(`Load Response Status: ${loadResponse.status()}`);
                await new Promise(resolve => setTimeout(resolve, 5000));
            }

            // Capture pre-failure balance
            const preFailBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const preFailBalanceBody = await safeParseBody(preFailBalanceResponse);
            const preFailBalance = parseFloat(preFailBalanceBody?.wallets?.prepaidBalance || preFailBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Pre-failure balance: ₹${preFailBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', '50000');
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`ECOM Txn 5 (should fail): Status ${txnResponse.status()}`);

            // Verify balance did NOT change
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);

            expect(finalBalance).toBe(preFailBalance);
        });
    });

    test('FULL KYC: TAP transactions (₹5,000 per txn, ₹10,000 daily)', async ({ }, testInfo) => {
        if (fullKycCards.length < 4) {
            console.log('Not enough FULL KYC cards. Skipping test.');
            test.skip();
            return;
        }

        const cardId = fullKycCards[3];

        await test.step('TAP ₹5,001 (should fail - exceeds per txn limit)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', '5001');

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`FULL KYC TAP ₹5,001: Status ${txnResponse.status()}`);

            // Verify balance did NOT change
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Balance should remain unchanged at ₹${initialBalance.toLocaleString()}`);
            expect(finalBalance).toBe(initialBalance);
        });

        await test.step('TAP ₹5,000 (should succeed)', async () => {
            // Get initial balance
            const initialBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const initialBalanceBody = await safeParseBody(initialBalanceResponse);
            const initialBalance = parseFloat(initialBalanceBody?.wallets?.prepaidBalance || initialBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Initial balance: ₹${initialBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', '5000');

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`FULL KYC TAP ₹5,000: Status ${txnResponse.status()}`);

            // Verify balance decreased
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            const expectedBalance = initialBalance - 5000;

            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);
            console.log(`Expected balance: ₹${expectedBalance.toLocaleString()}`);
            expect(finalBalance).toBe(expectedBalance);
        });

        await test.step('Verify Daily Limit (₹10,000)', async () => {
            // We already performed 1 successful transaction of ₹5,000.
            // We need to perform 1 more to reach ₹10,000.
            for (let i = 0; i < 1; i++) {
                const txnPayload = buildDemoTxnPayload(cardId, 'TAP', '5000');
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                console.log(`Daily Limit TAP Txn ${i + 2}/2: Status ${txnResponse.status()}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
            }

            // Try 3rd transaction (should fail)
            // Capture pre-failure balance
            const preFailBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const preFailBalanceBody = await safeParseBody(preFailBalanceResponse);
            const preFailBalance = parseFloat(preFailBalanceBody?.wallets?.prepaidBalance || preFailBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Pre-failure balance: ₹${preFailBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', '5000');
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            console.log(`TAP Txn 3 (should fail): Status ${txnResponse.status()}`);

            // Verify balance did NOT change
            const finalBalanceResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
            const finalBalanceBody = await safeParseBody(finalBalanceResponse);
            const finalBalance = parseFloat(finalBalanceBody?.wallets?.prepaidBalance || finalBalanceBody?.wallets?.appBalances?.[0]?.balance || '0');
            console.log(`Final balance: ₹${finalBalance.toLocaleString()}`);

            expect(finalBalance).toBe(preFailBalance);
        });
    });

    // ========================================
    // MONTHLY TRANSACTION LIMIT TESTS
    // ========================================

    test('FULL KYC: ATM Monthly Limit (₹10,000)', async ({ request }, testInfo) => {
        test.setTimeout(300000); // 5 minutes

        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        const cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        if (!orgId || !cardProgramId || !walletId) throw new Error('Missing required IDs');

        console.log('\n=== ATM Monthly Limit Test (₹10,000) ===');

        // Create fresh FULL KYC card
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '100');
        const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
        const customerBody = await safeParseBody(customerResponse);
        const customerId = customerBody?.customerId;

        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;

        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_FULL_KYC', docValue, fullName);
        await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        await new Promise(resolve => setTimeout(resolve, 3000));

        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        const cardId = extractCardId(cardBody);

        // Enable all flags
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        await cardFlagsApi.updateCardFlags(flagsPayload, tokenDetails.token);
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Set ATM PIN
        await atmPinHelper.setAtmPin(mobile);
        console.log(`✅ Card created: ${cardId}, ATM PIN set`);

        // Load ₹10,000
        const initialLoadPayload = { cardId, wallets: [{ walletId, amount: '10000' }], narration: 'Initial Load', refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '') };
        console.log('Initial Load Request:', JSON.stringify(initialLoadPayload, null, 2));

        const initialLoadResponse = await apiClient.post('/issuance/v1/card/load', initialLoadPayload, {
            timeout: 60000,
            headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' }
        });
        const initialLoadBody = await safeParseBody(initialLoadResponse);

        console.log(`Initial Load Response Status: ${initialLoadResponse.status()}`);
        console.log('Initial Load Response Body:', JSON.stringify(initialLoadBody, null, 2));
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Day 1: Perform 5 × ₹2k ATM transactions (₹10k total - hits daily limit)
        await test.step('Day 1: Perform ₹10,000 ATM transactions', async () => {
            console.log('\n--- Day 1: Testing Daily Limit ---');

            // Load ₹10k for Day 1
            const loadPayload = {
                cardId,
                wallets: [{ walletId, amount: '10000' }],
                narration: 'Day 1 Load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
            };

            console.log('Day 1 Load Request:', JSON.stringify(loadPayload, null, 2));
            const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' }
            });
            const loadBody = await safeParseBody(loadResponse);

            console.log(`Day 1 Load Response Status: ${loadResponse.status()}`);
            console.log('Day 1 Load Response Body:', JSON.stringify(loadBody, null, 2));

            expect([200, 201]).toContain(loadResponse.status());
            await new Promise(resolve => setTimeout(resolve, 2000));

            const txnIds: string[] = [];

            for (let i = 1; i <= 5; i++) {
                const txnPayload = buildDemoTxnPayload(cardId, 'ATM', '2000');
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                console.log(`  ATM Transaction ${i}/5: ₹2,000`);
                console.log(`  Status: ${txnResponse.status()}`);
                console.log(`  Response Code: ${txnBody?.rc || 'N/A'}`);

                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00'); // Ensure success

                if (txnBody?.txnId) {
                    txnIds.push(txnBody.txnId);
                }
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
            console.log(`✅ Day 1 Complete: ₹10,000 spent (${txnIds.length} transactions)`);

            // Backdate all Day 1 transactions by 1 day to bypass daily limit while staying in current month
            console.log('\n--- Backdating Day 1 Transactions ---');
            for (const txnId of txnIds) {
                const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * 1, 'Day 1 ATM Txn - 1 day back');
                await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, tokenDetails.token);
            }
            console.log(`✅ Backdated ${txnIds.length} Day 1 transactions by 1 day`);
            await new Promise(resolve => setTimeout(resolve, 3000)); // Wait for backend processing
        });

        // Day 2: Verify Monthly Limit (₹10k already spent, should block new transaction)
        await test.step('Day 2: Verify Monthly Limit (₹10,000)', async () => {
            console.log('\n--- Day 2: Testing Monthly Limit ---');
            console.log('Monthly ATM spend so far: ₹10,000 (from Day 1)');
            console.log('Monthly limit: ₹10,000');
            console.log('Attempting 1st ATM transaction of Day 2 (₹2,000)...\n');

            // Load ₹2k for Day 2
            const loadPayload2 = {
                cardId,
                wallets: [{ walletId, amount: '2000' }],
                narration: 'Day 2 Load',
                refId: TestDataGenerator.generateRandomString(10)
            };
            await apiClient.post('/issuance/v1/card/load', loadPayload2, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' }
            });
            await new Promise(resolve => setTimeout(resolve, 2000));

            // Try ATM transaction (should fail - monthly limit ₹10k already hit)
            const preFailBalance = await getBalance(cardId);
            console.log(`Balance before transaction: ₹${preFailBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'ATM', '2000');
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            const finalBalance = await getBalance(cardId);

            console.log(`\nTransaction Result:`);
            console.log(`  HTTP Status: ${txnResponse.status()}`);
            console.log(`  Response Code: ${txnBody?.rc || 'N/A'}`);
            console.log(`  Response:`, JSON.stringify(txnBody, null, 2));
            console.log(`  Balance before: ₹${preFailBalance.toLocaleString()}`);
            console.log(`  Balance after:  ₹${finalBalance.toLocaleString()}`);
            console.log(`  Balance changed: ${finalBalance !== preFailBalance ? '❌ YES (unexpected!)' : '✅ NO (expected)'}`);

            // Should fail with RC 61 (Monthly Limit Exceeded)
            expect(txnBody?.rc).toBe('61');
            expect(finalBalance).toBe(preFailBalance); // Balance should not change
            console.log('\n✅ Monthly ATM limit (₹10,000) enforced successfully');
        });

        async function getBalance(cId: string): Promise<number> {
            const response = await cardsApi.fetchCardDetails(cId, tokenDetails.token);
            const body = await safeParseBody(response);
            return parseFloat(body?.wallets?.prepaidBalance || body?.wallets?.appBalances?.[0]?.balance || '0');
        }
    });

    test('FULL KYC: POS Monthly Limit (₹5,00,000)', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        const cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        if (!orgId || !cardProgramId || !walletId) throw new Error('Missing required IDs');

        console.log('\n=== POS Monthly Limit Test (₹5,00,000) ===');

        // Create fresh FULL KYC card
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '100');
        const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
        const customerBody = await safeParseBody(customerResponse);
        const customerId = customerBody?.customerId;

        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;

        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_FULL_KYC', docValue, fullName);
        await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        await new Promise(resolve => setTimeout(resolve, 3000));

        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        const cardId = extractCardId(cardBody);

        // Enable all flags
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        await cardFlagsApi.updateCardFlags(flagsPayload, tokenDetails.token);
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Set ATM PIN (required for POS)
        await atmPinHelper.setAtmPin(mobile);
        console.log(`✅ Card created: ${cardId}, PIN set`);

        // Simulate 10 days of ₹50k POS transactions (10 × ₹50k = ₹5L monthly limit)
        // Day 1-10: Perform ₹50k POS transactions (₹5L total)
        let totalSpent = 0;
        for (let day = 1; day <= 10; day++) {
            await test.step(`Day ${day}: ₹50,000 POS transaction`, async () => {
                // Load ₹50k for the day
                const loadPayload = {
                    cardId,
                    wallets: [{ walletId, amount: '50000' }],
                    narration: `Day ${day} Load`,
                    refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                };
                const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                    timeout: 60000,
                    headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' }
                });
                expect([200, 201]).toContain(loadResponse.status());
                await new Promise(resolve => setTimeout(resolve, 1000));

                // POS ₹50k
                const txnPayload = buildDemoTxnPayload(cardId, 'POS', '50000');
                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                console.log(`Day ${day} POS ₹50k: Status ${txnResponse.status()}, RC: ${txnBody?.rc || 'N/A'}`);
                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00'); // Ensure success

                totalSpent += 50000;

                // Backdate transaction by 1 day to bypass daily limit while staying in current month
                if (txnBody?.txnId) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * 1, `Day ${day} POS Txn - 1 day back`);
                    await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, backdatePayload, tokenDetails.token);
                }
                await new Promise(resolve => setTimeout(resolve, 2000));
            });
        }

        // Verify Monthly Limit (₹5L)
        await test.step('Verify Monthly Limit (₹5,00,000)', async () => {
            console.log('\n--- Verifying Monthly POS Limit ---');
            console.log(`Monthly POS spend so far: ₹${totalSpent.toLocaleString()}`);
            console.log(`Monthly limit: ₹5,00,000`);
            console.log(`Attempting 11th POS transaction (₹50,000)...\n`);

            // Load ₹50k
            const loadPayload = { cardId, wallets: [{ walletId, amount: '50000' }], narration: 'Limit Test Load', refId: TestDataGenerator.generateRandomString(10) };
            const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' }
            });
            expect([200, 201]).toContain(loadResponse.status());
            await new Promise(resolve => setTimeout(resolve, 2000));

            // Try 11th POS transaction (should fail)
            const preFailBalance = await getBalance(cardId);
            console.log(`Balance before transaction: ₹${preFailBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'POS', '50000');
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            const finalBalance = await getBalance(cardId);

            console.log(`\nTransaction Result:`);
            console.log(`  HTTP Status: ${txnResponse.status()}`);
            console.log(`  Response Code: ${txnBody?.rc || 'N/A'}`);
            console.log(`  Response:`, JSON.stringify(txnBody, null, 2));
            console.log(`  Balance before: ₹${preFailBalance.toLocaleString()}`);
            console.log(`  Balance after:  ₹${finalBalance.toLocaleString()}`);
            console.log(`  Balance changed: ${finalBalance !== preFailBalance ? '❌ YES (unexpected!)' : '✅ NO (expected)'}`);

            // Should fail with RC 61 (Monthly Limit Exceeded)
            expect(txnBody?.rc).toBe('61');
            expect(finalBalance).toBe(preFailBalance); // Balance should not change
            console.log('\n✅ Monthly POS limit (₹5,00,000) enforced successfully');
        });

        async function getBalance(cId: string): Promise<number> {
            const response = await cardsApi.fetchCardDetails(cId, tokenDetails.token);
            const body = await safeParseBody(response);
            return parseFloat(body?.wallets?.prepaidBalance || body?.wallets?.appBalances?.[0]?.balance || '0');
        }
    });

    test('FULL KYC: TAP Monthly Limit (₹1,50,000)', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const defaults = require('../../../../constants/csc/defaults.json')[ENV] || {};
        const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
        const cardProgramId = CARD_PROGRAM_ID || defaults.DEFAULT_CARD_PROGRAM_ID;
        const walletId = CARD_PROGRAM_WALLET_ID || defaults.DEFAULT_WALLET_ID;

        if (!orgId || !cardProgramId || !walletId) throw new Error('Missing required IDs');

        console.log('\n=== TAP Monthly Limit Test (₹1,50,000) ===');

        // Create fresh FULL KYC card
        const customerPayload = buildCustomerPayload(orgId, cardProgramId, walletId, '100');
        const customerResponse = await customerApi.createCustomer(customerPayload, tokenDetails.token);
        const customerBody = await safeParseBody(customerResponse);
        const customerId = customerBody?.customerId;

        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;

        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_FULL_KYC', docValue, fullName);
        await customerKycApi.updateKyc(kycPayload, tokenDetails.token);
        await new Promise(resolve => setTimeout(resolve, 3000));

        const cardPayload = buildCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
        const cardResponse = await cardholderApi.createCardholder(cardPayload, tokenDetails.token);
        const cardBody = await safeParseBody(cardResponse);
        const cardId = extractCardId(cardBody);

        // Wait for card propagation
        await new Promise(resolve => setTimeout(resolve, 3000));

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

        // Enable all flags using cardholder token (including CL for TAP/contactless)
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, cardholderAuth.token);
        console.log(`Card flags update status: ${flagsResponse.status()}`);
        expect([200, 201, 202]).toContain(flagsResponse.status());

        // Wait for flag propagation
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Verify CL flag is enabled
        const cardDetailsResponse = await cardsApi.fetchCardDetails(cardId, tokenDetails.token);
        const cardDetailsBody = await safeParseBody(cardDetailsResponse);
        console.log(`Card flags after update:`, cardDetailsBody?.cardFlags);
        console.log(`CL_ENABLED: ${cardDetailsBody?.cardFlags?.CL_ENABLED}`);

        // Set ATM PIN (required for TAP/CL)
        await atmPinHelper.setAtmPin(mobile);
        console.log(`✅ Card created: ${cardId}, PIN set, CL flag enabled`);



        // Simulate 15 days of ₹10k TAP transactions (15 × ₹10k = ₹1.5L monthly limit)
        // Each day: 2 × ₹5k TAP = ₹10k (daily limit)
        // Day 1-15: Perform 2 × ₹5k TAP transactions (₹1.5L total)
        let totalSpent = 0;
        for (let day = 1; day <= 15; day++) {
            await test.step(`Day ${day}: ₹10,000 TAP transactions`, async () => {
                // Load ₹10k for the day
                const loadPayload = {
                    cardId,
                    wallets: [{ walletId, amount: '10000' }],
                    narration: `Day ${day} Load`,
                    refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '')
                };
                const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                    timeout: 60000,
                    headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' }
                });
                expect([200, 201]).toContain(loadResponse.status());
                await new Promise(resolve => setTimeout(resolve, 1000));

                // TAP ₹10k (2 txns)
                for (let i = 1; i <= 2; i++) {
                    const txnPayload = buildDemoTxnPayload(cardId, 'TAP', '5000');
                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    console.log(`Day ${day} TAP ₹5k (${i}/2): Status ${txnResponse.status()}, RC: ${txnBody?.rc || 'N/A'}`);
                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00'); // Ensure transaction success

                    // Backdate transaction by 1 day to bypass daily limit while staying in current month
                    if (txnBody?.txnId) {
                        const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * 1, `Day ${day} TAP Txn ${i} - 1 day back`);
                        await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, backdatePayload, tokenDetails.token);
                    }
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }

                totalSpent += 10000;
                console.log(`Day ${day}: ₹10k spent (Total: ₹${totalSpent.toLocaleString()})`);
            });
        }

        // Verify Monthly Limit (₹1.5L)
        await test.step('Verify Monthly Limit (₹1,50,000)', async () => {
            console.log('\n--- Verifying Monthly TAP Limit ---');
            console.log(`Monthly TAP spend so far: ₹${totalSpent.toLocaleString()}`);
            console.log(`Monthly limit: ₹1,50,000`);
            console.log(`Attempting 16th TAP transaction (₹5,000)...\n`);

            // Load ₹5k
            const loadPayload = { cardId, wallets: [{ walletId, amount: '5000' }], narration: 'Limit Test Load', refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, '') };
            const loadResponse = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' }
            });
            expect([200, 201]).toContain(loadResponse.status());
            await new Promise(resolve => setTimeout(resolve, 2000));

            // Try TAP transaction (should fail)
            const preFailBalance = await getBalance(cardId);
            console.log(`Balance before transaction: ₹${preFailBalance.toLocaleString()}`);

            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', '5000');
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            const finalBalance = await getBalance(cardId);

            console.log(`\nTransaction Result:`);
            console.log(`  HTTP Status: ${txnResponse.status()}`);
            console.log(`  Response Code: ${txnBody?.rc || 'N/A'}`);
            console.log(`  Response:`, JSON.stringify(txnBody, null, 2));
            console.log(`  Balance before: ₹${preFailBalance.toLocaleString()}`);
            console.log(`  Balance after:  ₹${finalBalance.toLocaleString()}`);
            console.log(`  Balance changed: ${finalBalance !== preFailBalance ? '❌ YES (unexpected!)' : '✅ NO (expected)'}`);

            // Should fail with RC 61 (Monthly Limit Exceeded)
            expect(txnBody?.rc).toBe('61');
            expect(finalBalance).toBe(preFailBalance); // Balance should not change
            console.log('\n✅ Monthly TAP limit (₹1,50,000) enforced successfully');
        });

        async function getBalance(cId: string): Promise<number> {
            const response = await cardsApi.fetchCardDetails(cId, tokenDetails.token);
            const body = await safeParseBody(response);
            return parseFloat(body?.wallets?.prepaidBalance || body?.wallets?.appBalances?.[0]?.balance || '0');
        }
    });
});
