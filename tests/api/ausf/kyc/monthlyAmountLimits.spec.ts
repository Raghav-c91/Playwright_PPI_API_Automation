// ENV=sb npx playwright test tests/api/ausf/kyc/monthlyAmountLimits.spec.ts --workers=5
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { CardsApi } from '../../../../apis/cards';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CardholderApi } from '../../../../apis/cardholders';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { buildCardholderPayload, buildCardLoadPayload } from '../cardholders/payloadBuilder';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import { ORG_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/ausf/org.constants';
import { DEFAULT_WALLET_ID } from '../../../../constants/ausf/defaults';

// Monthly AMOUNT limits
const MONTHLY_LOAD_AMOUNT_LIMIT = 500000; // ₹5L
const MONTHLY_POS_AMOUNT_LIMIT = 500000; // ₹5L
const MONTHLY_ATM_AMOUNT_LIMIT = 500000; // ₹5L
const MONTHLY_ECOM_AMOUNT_LIMIT = 500000; // ₹5L
const MONTHLY_TAP_AMOUNT_LIMIT = 150000; // ₹1.5L

// Per-transaction limits
const LOAD_AMOUNT_PER_TXN = 185000; // ₹185K max per load
const POS_AMOUNT_PER_TXN = 50000; // ₹50K max per POS txn
const ATM_AMOUNT_PER_TXN = 50000; // ₹50K max per ATM txn
const ECOM_AMOUNT_PER_TXN = 50000; // ₹50K max per ECOM txn
const TAP_AMOUNT_PER_TXN = 5000; // ₹5K max per TAP txn

// Wallet limit
const WALLET_LIMIT = 185000; // ₹185K wallet limit

test.describe('AUSF Monthly Amount Limits', () => {
    test.describe.configure({ mode: 'parallel' });

    let adminToken: string;
    let issuerToken: string;

    test.beforeAll(async ({ request }) => {
        const loginHelper = new LoginTokenHelper(request);
        const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = loginDetails.token;

        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });
        issuerToken = issuerDetails.token;

        // Load Default Client ID
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
        }
    });

    /**
     * Helper function to create and setup a fresh card
     */
    async function setupCard(request: any, testInfo: any, needsAtmPin: boolean = false): Promise<{ cardId: string, mobile: string, walletId: string }> {
        const apiClient = new ApiClient(request);
        const cardholderApi = new CardholderApi(apiClient);
        const cardFlagsApi = new CardFlagsApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        // Load Default Client ID
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
        }

        const payload = buildCardholderPayload(ORG_ID ?? undefined, { clientId: CLIENT_ID ?? defaults.DEFAULT_CLIENT_ID });
        let cardId: string | undefined;
        let retries = 0;

        while (!cardId && retries < 3) {
            if (retries > 0) {
                console.log(`⚠️ Card creation failed (Attempt ${retries + 1}/3). Retrying in 5s...`);
                await new Promise(resolve => setTimeout(resolve, 5000));
                const newPayload = buildCardholderPayload(ORG_ID ?? undefined, { clientId: CLIENT_ID ?? defaults.DEFAULT_CLIENT_ID });
                Object.assign(payload, newPayload);
            }

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/AUSF/cards',
                token: adminToken,
                payload,
                name: 'create-cardholder-monthly-limit-request'
            });

            const response = await cardholderApi.createAusfCardholder(payload, adminToken);
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: 'create-cardholder-response'
            });

            cardId = (body as any).cardId ||
                (body as any).cardholderId ||
                (body as any).id ||
                (body as any).card?.id;

            if (cardId) break;
            retries++;
        }

        const mobile = payload.mobile as string;

        if (!cardId) {
            throw new Error('Failed to extract Card ID after 3 attempts');
        }

        console.log(`✅ Created Cardholder: ${mobile}, Card ID: ${cardId}`);
        await new Promise(resolve => setTimeout(resolve, 10000));

        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/flags`,
            token: adminToken,
            payload: flagsPayload,
            name: 'enable-flags-request'
        });

        let flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, adminToken);
        const flagsBody = await safeParseBody(flagsResponse);

        await attachJsonResponse(testInfo, {
            status: flagsResponse.status(),
            headers: flagsResponse.headers(),
            body: flagsBody,
            name: 'enable-flags-response'
        });

        let flagRetries = 0;
        while (flagsResponse.status() !== 200 && flagRetries < 5) {
            console.log(`⚠️ Flag update failed with ${flagsResponse.status()}. Retrying in 2s...`);
            await new Promise(resolve => setTimeout(resolve, 2000));
            flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, adminToken);
            flagRetries++;
        }

        expect(flagsResponse.status()).toBe(200);
        console.log(`✅ Enabled all card flags`);

        if (needsAtmPin) {
            const atmPinHelper = new AtmPinHelper();
            await atmPinHelper.setAtmPin(mobile, '111111', '111111');
            console.log(`✅ Set ATM PIN for ${mobile}`);
        }

        const cardDetails = await cardsApi.fetchCardDetails(cardId, adminToken);
        const cardData = await safeParseBody(cardDetails);

        await attachJsonResponse(testInfo, {
            status: cardDetails.status(),
            headers: cardDetails.headers(),
            body: cardData,
            name: 'card-details-response'
        });

        const wallets = (cardData as any).wallets;
        const walletId = wallets?.walletId || wallets?.appBalances?.[0]?.walletId || CARD_PROGRAM_WALLET_ID || DEFAULT_WALLET_ID;

        if (!walletId) {
            throw new Error('Failed to extract wallet ID');
        }

        return { cardId, mobile, walletId };
    }

    /**
     * Helper to get card balance
     */
    async function getCardBalance(request: any, cardId: string): Promise<number> {
        const apiClient = new ApiClient(request);
        const cardsApi = new CardsApi(apiClient);
        const cardDetails = await cardsApi.fetchCardDetails(cardId, adminToken);
        const cardData = await safeParseBody(cardDetails);
        return Number((cardData as any).wallets?.prepaidBalance ?? 0);
    }

    test('Monthly Load Amount Limit: ₹5,00,000', async ({ request }, testInfo) => {
        test.setTimeout(900000); // 15 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, false);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly Load Amount Limit Test (₹5,00,000) ===');
        console.log('Strategy: Load ₹150K per day for 4 days = ₹600K attempted, ₹500K max');

        let totalMonthlyLoadedAmount = 0;
        const LOAD_AMOUNT = 150000; // ₹150K (less than ₹185K daily limit)

        // Day 1-3: Load ₹150K, empty wallet, backdate (total: ₹450K)
        for (let day = 1; day <= 3; day++) {
            await test.step(`Day ${day}: Load ₹150,000 and empty wallet`, async () => {
                console.log(`\n--- Day ${day} ---`);

                // Load ₹150K
                const loadPayload = buildCardLoadPayload(cardId, walletId, LOAD_AMOUNT.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/card/load/via-account',
                    token: issuerToken,
                    payload: loadPayload,
                    name: `day-${day}-load-request`
                });

                const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                const loadBody = await safeParseBody(loadResponse);

                await attachJsonResponse(testInfo, {
                    status: loadResponse.status(),
                    headers: loadResponse.headers(),
                    body: loadBody,
                    name: `day-${day}-load-response`
                });

                console.log(`Load ₹${LOAD_AMOUNT.toLocaleString()}: Status ${loadResponse.status()}`);
                expect([200, 201, 202]).toContain(loadResponse.status());

                totalMonthlyLoadedAmount += LOAD_AMOUNT;
                await new Promise(resolve => setTimeout(resolve, 2000));

                // Empty wallet with 3 × ₹50K ECOM transactions
                const balance = await getCardBalance(request, cardId);
                console.log(`Balance: ₹${balance}`);

                if (balance >= ECOM_AMOUNT_PER_TXN) {
                    const numTxns = Math.floor(balance / ECOM_AMOUNT_PER_TXN);
                    const txnIds: string[] = [];

                    for (let i = 0; i < numTxns; i++) {
                        const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', ECOM_AMOUNT_PER_TXN.toString());

                        await attachJsonRequest(testInfo, {
                            url: '/issuance/v1/demoTxn',
                            token: adminToken,
                            payload: txnPayload,
                            name: `day-${day}-ecom-${i + 1}-request`
                        });

                        const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                        const txnBody = await safeParseBody(txnResponse);

                        await attachJsonResponse(testInfo, {
                            status: txnResponse.status(),
                            headers: txnResponse.headers(),
                            body: txnBody,
                            name: `day-${day}-ecom-${i + 1}-response`
                        });

                        console.log(`  ECOM ${i + 1}/${numTxns}: Status ${txnResponse.status()}, RC: ${txnBody?.rc}, TxnId: ${txnBody?.txnId || 'N/A'}`);

                        if (txnBody?.txnId) {
                            txnIds.push(txnBody.txnId);
                            // Backdate immediately to bypass daily limit
                            const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * 35, `Day ${day} Wallet Empty ${i}`);
                            await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, backdatePayload, adminToken);
                        } else {
                            console.log(`  ⚠️ Transaction ${i + 1} failed or has no txnId. Response:`, JSON.stringify(txnBody, null, 2));
                        }
                        await new Promise(resolve => setTimeout(resolve, 500));
                    }
                    console.log(`✅ Emptied wallet with ${txnIds.length} × ₹50K ECOM (backdated to Oct)`);
                }

                // Backdate load entries to bypass daily limit
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * day, `Day ${day} Load Backdate`);
                await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);
                console.log(`Total loaded: ₹${totalMonthlyLoadedAmount.toLocaleString()}`);

                await new Promise(resolve => setTimeout(resolve, 3000));
            });
        }

        // Day 4: Load ₹50K (total = ₹500K) and verify next load fails
        await test.step('Day 4: Load ₹50,000 to reach limit, verify excess fails', async () => {
            console.log(`\n--- Day 4 ---`);
            console.log(`Current monthly total: ₹${totalMonthlyLoadedAmount.toLocaleString()}`);

            // Load ₹50K to reach exactly ₹500K
            const finalLoadAmount = 50000;
            console.log(`Loading ₹${finalLoadAmount.toLocaleString()} to reach ₹500K limit...`);

            const loadPayload = buildCardLoadPayload(cardId, walletId, finalLoadAmount.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'day-4-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'day-4-load-response'
            });

            console.log(`Load ₹${finalLoadAmount.toLocaleString()}: Status ${loadResponse.status()}`);
            expect([200, 201, 202]).toContain(loadResponse.status());

            totalMonthlyLoadedAmount += finalLoadAmount;
            console.log(`Total loaded: ₹${totalMonthlyLoadedAmount.toLocaleString()}`);
            await new Promise(resolve => setTimeout(resolve, 2000));

            // Backdate this load
            const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 4, `Day 4 Load Backdate`);
            await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);
            await new Promise(resolve => setTimeout(resolve, 3000));

            // Now verify that any additional load fails (₹500K limit reached)
            console.log(`\nAttempting to load ₹1 more (should fail - monthly limit reached)...`);
            const overLimitPayload = buildCardLoadPayload(cardId, walletId, '1');

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: overLimitPayload,
                name: 'over-limit-load-request'
            });

            const overLimitResponse = await cardLoadApi.loadCard(overLimitPayload, issuerToken);
            const overLimitBody = await safeParseBody(overLimitResponse);

            await attachJsonResponse(testInfo, {
                status: overLimitResponse.status(),
                headers: overLimitResponse.headers(),
                body: overLimitBody,
                name: 'over-limit-load-response'
            });

            console.log(`Status: ${overLimitResponse.status()}`);
            console.log(`Response:`, JSON.stringify(overLimitBody, null, 2));

            // Should fail - monthly limit exceeded
            expect(overLimitResponse.status() >= 400 || (overLimitBody as any)?.failedWallets > 0).toBeTruthy();
            console.log(`\n✅ Monthly load amount limit (₹5,00,000) enforced successfully`);
        });
    });

    test('Monthly POS Transaction Amount Limit: ₹5,00,000', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, true);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly POS Transaction Amount Limit Test (₹5,00,000) ===');
        console.log('Strategy: Loop 5 times (Load ₹100K -> Backdate Load -> 2x ₹50K Txn)');

        let totalMonthlyTxnAmount = 0;
        const BATCH_LOAD_AMOUNT = 100000; // 2 * ₹50K
        const TXNS_PER_BATCH = 2;

        // Perform 5 batches of 2 transactions = 10 transactions = ₹500K
        for (let batch = 1; batch <= 5; batch++) {
            await test.step(`Batch ${batch}: Load ₹100K & Perform 2 POS transactions`, async () => {
                console.log(`\n--- Batch ${batch} ---`);

                // 1. Load ₹100K
                const loadPayload = buildCardLoadPayload(cardId, walletId, BATCH_LOAD_AMOUNT.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/card/load/via-account',
                    token: issuerToken,
                    payload: loadPayload,
                    name: `batch-${batch}-load-request`
                });

                const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                const loadBody = await safeParseBody(loadResponse);

                await attachJsonResponse(testInfo, {
                    status: loadResponse.status(),
                    headers: loadResponse.headers(),
                    body: loadBody,
                    name: `batch-${batch}-load-response`
                });

                console.log(`  Loaded ₹${BATCH_LOAD_AMOUNT.toLocaleString()}: Status ${loadResponse.status()}`);

                // 2. Backdate load to previous month IMMEDIATELY to clear monthly load limit
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 30, `Batch ${batch} Load Backdate`);
                await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);
                console.log(`  Backdated load to previous month`);

                // 3. Wait for balance update (Fixed delay)
                await new Promise(resolve => setTimeout(resolve, 5000));

                // 4. Perform 2 Transactions
                for (let i = 0; i < TXNS_PER_BATCH; i++) {
                    const txnPayload = buildDemoTxnPayload(cardId, 'POS', POS_AMOUNT_PER_TXN.toString());

                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: adminToken,
                        payload: txnPayload,
                        name: `batch-${batch}-pos-${i + 1}-request`
                    });

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                    const txnBody = await safeParseBody(txnResponse);

                    await attachJsonResponse(testInfo, {
                        status: txnResponse.status(),
                        headers: txnResponse.headers(),
                        body: txnBody,
                        name: `batch-${batch}-pos-${i + 1}-response`
                    });

                    console.log(`  POS ${i + 1}/${TXNS_PER_BATCH}: Status ${txnResponse.status()}, RC: ${txnBody?.rc}, TxnId: ${txnBody?.txnId || 'N/A'}`);

                    if (txnResponse.status() === 200 && txnBody?.rc === '00') {
                        totalMonthlyTxnAmount += POS_AMOUNT_PER_TXN;
                        if (txnBody?.txnId) {
                            // Backdate transaction to yesterday to bypass daily limit but keep in current month
                            const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Batch ${batch} POS Backdate ${i}`);
                            await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, backdatePayload, adminToken);
                        }
                    }
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
                console.log(`  Monthly total: ₹${totalMonthlyTxnAmount.toLocaleString()}`);
            });
        }

        // Verify 11th transaction fails
        await test.step('Verify Monthly Limit: Transaction #11 should fail', async () => {
            console.log(`\n=== Verifying Monthly Limit ===`);
            console.log(`Total POS amount this month: ₹${totalMonthlyTxnAmount.toLocaleString()}`);
            console.log(`Attempting one more ₹50K POS transaction (should fail)...`);

            // 1. Load ₹50K for verification
            const verificationLoad = 50000;
            const loadPayload = buildCardLoadPayload(cardId, walletId, verificationLoad.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'verification-load-response'
            });

            console.log(`  Verification Load ₹${verificationLoad.toLocaleString()}: Status ${loadResponse.status()}`);

            // 2. Backdate load to previous month
            const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 30, 'Verification Load Backdate');
            await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);

            // 3. Wait for balance
            await new Promise(resolve => setTimeout(resolve, 5000));

            // 4. Perform Transaction
            const txnPayload = buildDemoTxnPayload(cardId, 'POS', POS_AMOUNT_PER_TXN.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: adminToken,
                payload: txnPayload,
                name: 'limit-verification-txn-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'limit-verification-txn-response'
            });

            console.log(`Status: ${txnResponse.status()}`);
            console.log(`Response:`, JSON.stringify(txnBody, null, 2));

            // Should fail with RC 61 (Monthly Limit Exceeded)
            expect(txnBody?.rc).toBe('61');
            console.log(`✅ Monthly POS Transaction Amount Limit (₹5,00,000) enforced successfully`);
        });
    });

    test('Monthly ATM Transaction Amount Limit: ₹5,00,000', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, true);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly ATM Transaction Amount Limit Test (₹5,00,000) ===');
        console.log('Strategy: Loop 5 times (Load ₹100K -> Backdate Load -> 2x ₹50K Txn)');

        // Backdate card activation to bypass ATM cooling period
        console.log('Backdating card activation to bypass cooling period...');
        const backdatePayload = CardBackdateApi.buildBackdatePayload(24, 'ATM Cooling Period Bypass');

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/date`,
            token: adminToken,
            payload: backdatePayload,
            name: 'backdate-card-request'
        });

        const backdateResponse = await cardBackdateApi.backdateCard(cardId, backdatePayload, adminToken);
        const backdateBody = await safeParseBody(backdateResponse);

        await attachJsonResponse(testInfo, {
            status: backdateResponse.status(),
            headers: backdateResponse.headers(),
            body: backdateBody,
            name: 'backdate-card-response'
        });

        await new Promise(resolve => setTimeout(resolve, 2000));

        let totalMonthlyTxnAmount = 0;
        const BATCH_LOAD_AMOUNT = 100000; // 2 * ₹50K
        const TXNS_PER_BATCH = 2;

        // Perform 5 batches of 2 transactions = 10 transactions = ₹500K
        for (let batch = 1; batch <= 5; batch++) {
            await test.step(`Batch ${batch}: Load ₹100K & Perform 2 ATM transactions`, async () => {
                console.log(`\n--- Batch ${batch} ---`);

                // 1. Load ₹100K
                const loadPayload = buildCardLoadPayload(cardId, walletId, BATCH_LOAD_AMOUNT.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/card/load/via-account',
                    token: issuerToken,
                    payload: loadPayload,
                    name: `batch-${batch}-load-request`
                });

                const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                const loadBody = await safeParseBody(loadResponse);

                await attachJsonResponse(testInfo, {
                    status: loadResponse.status(),
                    headers: loadResponse.headers(),
                    body: loadBody,
                    name: `batch-${batch}-load-response`
                });

                console.log(`  Loaded ₹${BATCH_LOAD_AMOUNT.toLocaleString()}: Status ${loadResponse.status()}`);

                // 2. Backdate load to previous month IMMEDIATELY to clear monthly load limit
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 30, `Batch ${batch} Load Backdate`);
                await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);
                console.log(`  Backdated load to previous month`);

                // 3. Wait for balance update (Fixed delay)
                await new Promise(resolve => setTimeout(resolve, 5000));

                // 4. Perform 2 Transactions
                for (let i = 0; i < TXNS_PER_BATCH; i++) {
                    const txnPayload = buildDemoTxnPayload(cardId, 'ATM', ATM_AMOUNT_PER_TXN.toString());

                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: adminToken,
                        payload: txnPayload,
                        name: `batch-${batch}-atm-${i + 1}-request`
                    });

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                    const txnBody = await safeParseBody(txnResponse);

                    await attachJsonResponse(testInfo, {
                        status: txnResponse.status(),
                        headers: txnResponse.headers(),
                        body: txnBody,
                        name: `batch-${batch}-atm-${i + 1}-response`
                    });

                    console.log(`  ATM ${i + 1}/${TXNS_PER_BATCH}: Status ${txnResponse.status()}, RC: ${txnBody?.rc}, TxnId: ${txnBody?.txnId || 'N/A'}`);

                    if (txnResponse.status() === 200 && txnBody?.rc === '00') {
                        totalMonthlyTxnAmount += ATM_AMOUNT_PER_TXN;
                        if (txnBody?.txnId) {
                            // Backdate transaction to yesterday
                            const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Batch ${batch} ATM Backdate ${i}`);
                            await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, backdatePayload, adminToken);
                        }
                    }
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
                console.log(`  Monthly total: ₹${totalMonthlyTxnAmount.toLocaleString()}`);
            });
        }

        // Verify 11th transaction fails
        await test.step('Verify Monthly Limit: Transaction #11 should fail', async () => {
            console.log(`\n=== Verifying Monthly Limit ===`);
            console.log(`Total ATM amount this month: ₹${totalMonthlyTxnAmount.toLocaleString()}`);
            console.log(`Attempting one more ₹50K ATM transaction (should fail)...`);

            // 1. Load ₹50K for verification
            const verificationLoad = 50000;
            const loadPayload = buildCardLoadPayload(cardId, walletId, verificationLoad.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'verification-load-response'
            });

            console.log(`  Verification Load ₹${verificationLoad.toLocaleString()}: Status ${loadResponse.status()}`);

            // 2. Backdate load to previous month
            const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 30, 'Verification Load Backdate');
            await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);

            // 3. Wait for balance
            await new Promise(resolve => setTimeout(resolve, 5000));

            // 4. Perform Transaction
            const txnPayload = buildDemoTxnPayload(cardId, 'ATM', ATM_AMOUNT_PER_TXN.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: adminToken,
                payload: txnPayload,
                name: 'limit-verification-txn-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'limit-verification-txn-response'
            });

            console.log(`Status: ${txnResponse.status()}`);
            console.log(`Response:`, JSON.stringify(txnBody, null, 2));

            // Should fail with RC 61 (Monthly Limit Exceeded)
            expect(txnBody?.rc).toBe('61');
            console.log(`✅ Monthly ATM Transaction Amount Limit (₹5,00,000) enforced successfully`);
        });
    });

    test('Monthly ECOM Transaction Amount Limit: ₹5,00,000', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, false);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly ECOM Transaction Amount Limit Test (₹5,00,000) ===');
        console.log('Strategy: Loop 5 times (Load ₹100K -> Backdate Load -> 2x ₹50K Txn)');

        let totalMonthlyTxnAmount = 0;
        const BATCH_LOAD_AMOUNT = 100000; // 2 * ₹50K
        const TXNS_PER_BATCH = 2;

        // Perform 5 batches of 2 transactions = 10 transactions = ₹500K
        for (let batch = 1; batch <= 5; batch++) {
            await test.step(`Batch ${batch}: Load ₹100K & Perform 2 ECOM transactions`, async () => {
                console.log(`\n--- Batch ${batch} ---`);

                // 1. Load ₹100K
                const loadPayload = buildCardLoadPayload(cardId, walletId, BATCH_LOAD_AMOUNT.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/card/load/via-account',
                    token: issuerToken,
                    payload: loadPayload,
                    name: `batch-${batch}-load-request`
                });

                const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                const loadBody = await safeParseBody(loadResponse);

                await attachJsonResponse(testInfo, {
                    status: loadResponse.status(),
                    headers: loadResponse.headers(),
                    body: loadBody,
                    name: `batch-${batch}-load-response`
                });

                console.log(`  Loaded ₹${BATCH_LOAD_AMOUNT.toLocaleString()}: Status ${loadResponse.status()}`);

                // 2. Backdate load to previous month IMMEDIATELY to clear monthly load limit
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 30, `Batch ${batch} Load Backdate`);
                await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);
                console.log(`  Backdated load to previous month`);

                // 3. Wait for balance update (Fixed delay)
                await new Promise(resolve => setTimeout(resolve, 5000));

                // 4. Perform 2 Transactions
                for (let i = 0; i < TXNS_PER_BATCH; i++) {
                    const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', ECOM_AMOUNT_PER_TXN.toString());

                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: adminToken,
                        payload: txnPayload,
                        name: `batch-${batch}-ecom-${i + 1}-request`
                    });

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                    const txnBody = await safeParseBody(txnResponse);

                    await attachJsonResponse(testInfo, {
                        status: txnResponse.status(),
                        headers: txnResponse.headers(),
                        body: txnBody,
                        name: `batch-${batch}-ecom-${i + 1}-response`
                    });

                    console.log(`  ECOM ${i + 1}/${TXNS_PER_BATCH}: Status ${txnResponse.status()}, RC: ${txnBody?.rc}, TxnId: ${txnBody?.txnId || 'N/A'}`);

                    if (txnResponse.status() === 200 && txnBody?.rc === '00') {
                        totalMonthlyTxnAmount += ECOM_AMOUNT_PER_TXN;
                        if (txnBody?.txnId) {
                            // Backdate transaction to yesterday
                            const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Batch ${batch} ECOM Backdate ${i}`);
                            await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, backdatePayload, adminToken);
                        }
                    }
                    await new Promise(resolve => setTimeout(resolve, 1000));
                }
                console.log(`  Monthly total: ₹${totalMonthlyTxnAmount.toLocaleString()}`);
            });
        }

        // Verify 11th transaction fails
        await test.step('Verify Monthly Limit: Transaction #11 should fail', async () => {
            console.log(`\n=== Verifying Monthly Limit ===`);
            console.log(`Total ECOM amount this month: ₹${totalMonthlyTxnAmount.toLocaleString()}`);
            console.log(`Attempting one more ₹50K ECOM transaction (should fail)...`);

            // 1. Load ₹50K for verification
            const verificationLoad = 50000;
            const loadPayload = buildCardLoadPayload(cardId, walletId, verificationLoad.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'verification-load-response'
            });

            console.log(`  Verification Load ₹${verificationLoad.toLocaleString()}: Status ${loadResponse.status()}`);

            // 2. Backdate load to previous month
            const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 30, 'Verification Load Backdate');
            await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);

            // 3. Wait for balance
            await new Promise(resolve => setTimeout(resolve, 5000));

            // 4. Perform Transaction
            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', ECOM_AMOUNT_PER_TXN.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: adminToken,
                payload: txnPayload,
                name: 'limit-verification-txn-request'
            });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, {
                status: txnResponse.status(),
                headers: txnResponse.headers(),
                body: txnBody,
                name: 'limit-verification-txn-response'
            });

            console.log(`Status: ${txnResponse.status()}`);
            console.log(`Response:`, JSON.stringify(txnBody, null, 2));

            // Should fail with RC 61 (Monthly Limit Exceeded)
            expect(txnBody?.rc).toBe('61');
            console.log(`✅ Monthly ECOM Transaction Amount Limit (₹5,00,000) enforced successfully`);
        });
    });

    test('Monthly TAP Transaction Amount Limit: ₹1,50,000', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, true);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly TAP Transaction Amount Limit Test (₹1,50,000) ===');
        console.log('Strategy: Perform 30 × ₹5K TAP transactions, verify 31st fails');

        const initialLoad = 150000;
        const loadPayload = buildCardLoadPayload(cardId, walletId, initialLoad.toString());

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'initial-load-request'
        });

        const initialLoadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const initialLoadBody = await safeParseBody(initialLoadResponse);

        await attachJsonResponse(testInfo, {
            status: initialLoadResponse.status(),
            headers: initialLoadResponse.headers(),
            body: initialLoadBody,
            name: 'initial-load-response'
        });

        await new Promise(resolve => setTimeout(resolve, 3000));
        console.log(`✅ Loaded ₹${initialLoad.toLocaleString()} initially`);

        let totalMonthlyTxnAmount = 0;
        const targetAmount = MONTHLY_TAP_AMOUNT_LIMIT; // ₹1.5L
        const txnsNeeded = targetAmount / TAP_AMOUNT_PER_TXN; // 30 transactions

        // Perform 30 × ₹5K = ₹150K in batches
        for (let batch = 1; batch <= 2; batch++) {
            await test.step(`Batch ${batch}: Perform TAP transactions`, async () => {
                console.log(`\n--- Batch ${batch} ---`);

                const txnsInBatch = 15; // 15 + 15 = 30
                const txnIds: string[] = [];

                // For Batch 2, load extra to have balance for verification transaction
                if (batch === 2) {
                    const balance = await getCardBalance(request, cardId);
                    const totalNeeded = 16 * TAP_AMOUNT_PER_TXN; // ₹80K (15 txns + 1 verification)
                    const reloadAmount = totalNeeded - balance;

                    if (reloadAmount > 0) {
                        const reloadPayload = buildCardLoadPayload(cardId, walletId, reloadAmount.toString());

                        await attachJsonRequest(testInfo, {
                            url: '/issuance/v1/card/load/via-account',
                            token: issuerToken,
                            payload: reloadPayload,
                            name: `batch-${batch}-reload-request`
                        });

                        const reloadResponse = await cardLoadApi.loadCard(reloadPayload, issuerToken);
                        const reloadBody = await safeParseBody(reloadResponse);

                        await attachJsonResponse(testInfo, {
                            status: reloadResponse.status(),
                            headers: reloadResponse.headers(),
                            body: reloadBody,
                            name: `batch-${batch}-reload-response`
                        });

                        await new Promise(resolve => setTimeout(resolve, 2000));

                        console.log(`  Loaded ₹${reloadAmount.toLocaleString()} (for 15 txns + 1 verification txn)`);

                        const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 30, `Batch ${batch} Reload - Previous Month`);
                        await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);
                        await new Promise(resolve => setTimeout(resolve, 1000));

                        let retries = 0;
                        while (retries < 30) {
                            const newBalance = await getCardBalance(request, cardId);
                            if (newBalance >= totalNeeded) {
                                console.log(`  Balance confirmed: ₹${newBalance.toLocaleString()}`);
                                break;
                            }
                            await new Promise(resolve => setTimeout(resolve, 2000));
                            retries++;
                        }
                        if (retries === 30) console.log(`⚠️ Balance check timed out after 60s. Proceeding anyway...`);
                    }
                }

                for (let i = 0; i < txnsInBatch; i++) {
                    // For Batch 1, reload per transaction as before
                    if (batch < 2) {
                        // Reload if balance low (Just-In-Time loading)
                        const balance = await getCardBalance(request, cardId);
                        if (balance < TAP_AMOUNT_PER_TXN) {
                            // Load exact amount needed for this transaction
                            const reloadAmount = TAP_AMOUNT_PER_TXN - balance;
                            const reloadPayload = buildCardLoadPayload(cardId, walletId, reloadAmount.toString());
                            await cardLoadApi.loadCard(reloadPayload, issuerToken);
                            await new Promise(resolve => setTimeout(resolve, 2000));

                            console.log(`  Reloaded ₹${reloadAmount.toLocaleString()} (balance was ₹${balance.toLocaleString()})`);

                            // Wait for balance to update
                            let retries = 0;
                            while (retries < 30) {
                                const newBalance = await getCardBalance(request, cardId);
                                if (newBalance >= TAP_AMOUNT_PER_TXN) {
                                    console.log(`  Balance updated: ₹${newBalance.toLocaleString()}`);
                                    break;
                                }
                                await new Promise(resolve => setTimeout(resolve, 2000));
                                retries++;
                            }
                            if (retries === 30) console.log(`⚠️ Balance check timed out after 60s. Proceeding anyway...`);

                            // Backdate this reload
                            const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * batch, `Batch ${batch} Reload Backdate ${i}`);
                            await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);
                            await new Promise(resolve => setTimeout(resolve, 1000));

                            // Verify balance AGAIN after backdating
                            console.log('  Verifying balance after backdating...');
                            retries = 0;
                            while (retries < 30) {
                                const newBalance = await getCardBalance(request, cardId);
                                if (newBalance >= TAP_AMOUNT_PER_TXN) {
                                    console.log(`  Balance confirmed: ₹${newBalance.toLocaleString()}`);
                                    break;
                                }
                                await new Promise(resolve => setTimeout(resolve, 2000));
                                retries++;
                            }
                            if (retries === 30) console.log(`⚠️ Balance check timed out after 60s. Proceeding anyway...`);
                        }
                    }

                    const txnPayload = buildDemoTxnPayload(cardId, 'TAP', TAP_AMOUNT_PER_TXN.toString());

                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: adminToken,
                        payload: txnPayload,
                        name: `batch-${batch}-tap-${i + 1}-request`
                    });

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                    const txnBody = await safeParseBody(txnResponse);

                    await attachJsonResponse(testInfo, {
                        status: txnResponse.status(),
                        headers: txnResponse.headers(),
                        body: txnBody,
                        name: `batch-${batch}-tap-${i + 1}-response`
                    });

                    console.log(`  TAP ${i + 1}/${txnsInBatch}: Status ${txnResponse.status()}, RC: ${txnBody?.rc}, TxnId: ${txnBody?.txnId || 'N/A'}`);

                    if (txnResponse.status() === 200 && txnBody?.rc === '00') {
                        totalMonthlyTxnAmount += TAP_AMOUNT_PER_TXN;
                        if (txnBody?.txnId) {
                            txnIds.push(txnBody.txnId);
                            // Backdate immediately to bypass daily limit
                            const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * batch, `Batch ${batch} TAP Backdate ${i}`);
                            await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, backdatePayload, adminToken);
                        }
                    }

                    if (i % 5 === 0) await new Promise(resolve => setTimeout(resolve, 500));
                }
                console.log(`Batch ${batch} completed: ${txnIds.length} × ₹5K TAP transactions`);
                console.log(`Monthly total: ₹${totalMonthlyTxnAmount.toLocaleString()}`);

                await new Promise(resolve => setTimeout(resolve, 3000));
            });
        }

        // Verify 31st transaction fails
        await test.step('Verify Monthly Limit: Transaction #31 should fail', async () => {
            console.log(`\n=== Verifying Monthly Limit ===`);
            console.log(`Total TAP amount this month: ₹${totalMonthlyTxnAmount.toLocaleString()}`);
            console.log(`Attempting one more ₹5K TAP transaction (should fail)...`);

            const balance = await getCardBalance(request, cardId);
            if (balance < TAP_AMOUNT_PER_TXN) {
                const reloadAmount = Math.min(WALLET_LIMIT - balance, TAP_AMOUNT_PER_TXN);
                const reloadPayload = buildCardLoadPayload(cardId, walletId, reloadAmount.toString());

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/card/load/via-account',
                    token: issuerToken,
                    payload: reloadPayload,
                    name: 'verification-reload-request'
                });

                const loadResponse = await cardLoadApi.loadCard(reloadPayload, issuerToken);
                const loadBody = await safeParseBody(loadResponse);

                await attachJsonResponse(testInfo, {
                    status: loadResponse.status(),
                    headers: loadResponse.headers(),
                    body: loadBody,
                    name: 'verification-reload-response'
                });

                console.log(`  Load Response - Status: ${loadResponse.status()}, Body:`, JSON.stringify(loadBody, null, 2));
                await new Promise(resolve => setTimeout(resolve, 2000));

                // Backdate this load by 1 month to avoid hitting monthly load limit
                console.log(`  Backdating verification load by 1 month...`);
                const verificationBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * 30, 'Verification Load - Previous Month');
                await cardBackdateApi.backdateCardLoadEntries(cardId, verificationBackdatePayload, adminToken);
                await new Promise(resolve => setTimeout(resolve, 1000));

                // Wait for balance to update
                console.log(`  Waiting for balance update (loaded ₹${reloadAmount.toLocaleString()})...`);
                let retries = 0;
                while (retries < 20) {
                    const newBalance = await getCardBalance(request, cardId);
                    if (newBalance >= TAP_AMOUNT_PER_TXN) {
                        console.log(`  ✓ Balance confirmed: ₹${newBalance.toLocaleString()}`);
                        break;
                    }
                    await new Promise(resolve => setTimeout(resolve, 2000));
                    retries++;
                }
                if (retries === 20) console.log(`  ⚠️ Balance check timed out. Current balance: ₹${(await getCardBalance(request, cardId)).toLocaleString()}`);
            }

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'TAP', TAP_AMOUNT_PER_TXN.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: adminToken,
                payload: limitTxnPayload,
                name: 'limit-verification-txn-request'
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, adminToken);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: 'limit-verification-txn-response'
            });

            console.log(`Status: ${limitTxnResponse.status()}`);
            console.log(`Response:`, JSON.stringify(limitTxnBody, null, 2));

            const txnFailed = limitTxnResponse.status() >= 400 || limitTxnBody?.rc !== '00';
            expect(txnFailed).toBeTruthy();
            console.log(`\n✅ Monthly TAP amount limit (₹1,50,000) enforced successfully`);
        });
    });
});
