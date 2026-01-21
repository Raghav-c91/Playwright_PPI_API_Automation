// ENV=sb npx playwright test tests/api/ausf/kyc/monthlyLimits.spec.ts --workers=5
//chnage logs to print sucess and RC of each txn (Up changes)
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

const MONTHLY_LOAD_LIMIT = 200; // 200 units (₹20,000)
const MONTHLY_TXN_LIMIT = 99; // 99 transactions per type
const DAILY_TXN_LIMIT = 25; // Daily transaction limit
const LOAD_AMOUNT_PER_UNIT = 100; // ₹100 per unit
const TXN_AMOUNT = 100; // ₹100 per transaction

test.describe('AUSF Monthly Limits', () => {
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
    });

    /**
     * Helper function to create and setup a fresh card
     */
    async function setupCard(request: any, testInfo: any, needsAtmPin: boolean = false): Promise<{ cardId: string, mobile: string, walletId: string }> {
        const apiClient = new ApiClient(request);
        const cardholderApi = new CardholderApi(apiClient);
        const cardFlagsApi = new CardFlagsApi(apiClient);
        const cardsApi = new CardsApi(apiClient);

        // 1. Create Cardholder
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
        }
        const payload = buildCardholderPayload(ORG_ID ?? undefined, { clientId: CLIENT_ID ?? defaults.DEFAULT_CLIENT_ID });

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: adminToken,
            payload,
            name: 'create-cardholder-request'
        });

        const response = await cardholderApi.createAusfCardholder(payload, adminToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'create-cardholder-response'
        });

        expect(response.status()).toBe(200);

        // Extract cardId
        const cardId = (body as any).cardId ||
            (body as any).cardholderId ||
            (body as any).id ||
            (body as any).card?.id;
        const mobile = payload.mobile as string;

        if (!cardId) {
            console.error('Failed to extract Card ID. Response body:', JSON.stringify(body, null, 2));
            throw new Error('Failed to extract Card ID');
        }

        console.log(`✅ Created Cardholder: ${mobile}, Card ID: ${cardId}`);

        // Wait for card propagation
        await new Promise(resolve => setTimeout(resolve, 10000));

        // 2. Enable all card flags
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/flags`,
            token: adminToken,
            payload: flagsPayload,
            name: 'enable-flags-request'
        });

        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, adminToken);
        const flagsBody = await safeParseBody(flagsResponse);

        await attachJsonResponse(testInfo, {
            status: flagsResponse.status(),
            headers: flagsResponse.headers(),
            body: flagsBody,
            name: 'enable-flags-response'
        });

        expect(flagsResponse.status()).toBe(200);
        console.log(`✅ Enabled all card flags`);

        // 3. Set ATM PIN if needed (for ATM/POS/TAP tests)
        if (needsAtmPin) {
            const atmPinHelper = new AtmPinHelper();
            await atmPinHelper.setAtmPin(mobile, '111111', '111111');
            console.log(`✅ Set ATM PIN for ${mobile}`);
        }

        // 4. Get wallet ID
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
     * Helper function to get current card balance
     */
    async function getCardBalance(request: any, cardId: string): Promise<number> {
        const apiClient = new ApiClient(request);
        const cardsApi = new CardsApi(apiClient);
        const cardDetails = await cardsApi.fetchCardDetails(cardId, adminToken);
        const cardData = await safeParseBody(cardDetails);
        return Number((cardData as any).wallets?.prepaidBalance ?? 0);
    }

    test('Monthly Load Limit: 200 units (₹20,000)', async ({ request }, testInfo) => {
        test.setTimeout(1200000); // 10 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, false);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly Load Limit Test (200 loads) ===');
        console.log('Strategy: Perform 20 loads of ₹100 each per day for 10 days');
        console.log('Total: 200 loads = ₹20,000 (well under ₹185,000 wallet limit)');


        let totalMonthlyLoaded = 0;

        // Simulate 10 days of loading (10 × 20 units = 200 units)
        for (let day = 1; day <= 10; day++) {
            await test.step(`Day ${day}: Load 20 units`, async () => {
                console.log(`
--- Day ${day} ---`);

                // Perform 20 loads of ₹100 each (to hit 200 load count limit)
                for (let loadNum = 1; loadNum <= 20; loadNum++) {
                    const loadAmount = LOAD_AMOUNT_PER_UNIT; // ₹100 per load
                    const loadPayload = buildCardLoadPayload(cardId, walletId, loadAmount.toString());

                    if (loadNum === 1 || loadNum === 20) {
                        await attachJsonRequest(testInfo, {
                            url: '/issuance/v1/card/load/via-account',
                            token: issuerToken,
                            payload: loadPayload,
                            name: `day-${day}-load-${loadNum}-request`
                        });
                    }

                    const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                    const loadBody = await safeParseBody(loadResponse);

                    if (loadNum === 1 || loadNum === 20) {
                        await attachJsonResponse(testInfo, {
                            status: loadResponse.status(),
                            headers: loadResponse.headers(),
                            body: loadBody,
                            name: `day-${day}-load-${loadNum}-response`
                        });
                    }

                    if (loadNum % 5 === 0) {
                        console.log(`  Load ${loadNum}/20: ₹${loadAmount} - Status ${loadResponse.status()}`);
                    }
                    expect([200, 201, 202]).toContain(loadResponse.status());
                    totalMonthlyLoaded++;

                    await new Promise(resolve => setTimeout(resolve, 500));
                }

                console.log(`✅ Day ${day}: Completed 20 loads of ₹100 each`);
                await new Promise(resolve => setTimeout(resolve, 1000));

                // Backdate ALL load entries for this day to clear daily load limit
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(24 * day, `Day ${day} Load Backdate`);
                await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);
                console.log(`Monthly total: ${totalMonthlyLoaded} units`);

                await new Promise(resolve => setTimeout(resolve, 3000));
            });
        }

        // Verify monthly limit (201st unit should fail)
        await test.step('Verify Monthly Limit: Load #201 should fail', async () => {
            console.log(`
=== Verifying Monthly Limit ===`);
            console.log(`Total loads this month: ${totalMonthlyLoaded}`);
            console.log(`Attempting load #${totalMonthlyLoaded + 1} (should fail)...`);

            const overLimitPayload = buildCardLoadPayload(cardId, walletId, LOAD_AMOUNT_PER_UNIT.toString());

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
            console.log(`
✅ Monthly load limit (200 loads) enforced successfully`);
        });
    });

    test('Monthly POS Transaction Limit: 99 transactions', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, true);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly POS Transaction Limit Test (99 transactions) ===');
        console.log('Strategy: 25 txns/day for 4 days, backdate to bypass daily limits');

        // Load initial balance for ALL 100 transactions (will test 99 + 1 extra)
        const totalLoadAmount = 100 * TXN_AMOUNT;
        const loadPayload = buildCardLoadPayload(cardId, walletId, totalLoadAmount.toString());

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'initial-load-request'
        });

        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);

        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'initial-load-response'
        });

        await new Promise(resolve => setTimeout(resolve, 3000));
        console.log(`✅ Loaded ₹${totalLoadAmount} for testing`);

        let totalMonthlyTxns = 0;
        const days = 4; // 25 × 4 = 100 transactions

        for (let day = 1; day <= days; day++) {
            await test.step(`Day ${day}: Perform 25 POS transactions`, async () => {
                console.log(`\n--- Day ${day} ---`);

                const txnsPerDay = day === days ? 24 : 25; // Last day only 24 to reach 99
                const txnIds: string[] = [];

                for (let i = 1; i <= txnsPerDay; i++) {
                    const txnPayload = buildDemoTxnPayload(cardId, 'POS', TXN_AMOUNT.toString());

                    if (i === 1 || i === txnsPerDay) {
                        await attachJsonRequest(testInfo, {
                            url: '/issuance/v1/demoTxn',
                            token: adminToken,
                            payload: txnPayload,
                            name: `day-${day}-pos-${i}-request`
                        });
                    }

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                    const txnBody = await safeParseBody(txnResponse);

                    if (i === 1 || i === txnsPerDay) {
                        await attachJsonResponse(testInfo, {
                            status: txnResponse.status(),
                            headers: txnResponse.headers(),
                            body: txnBody,
                            name: `day-${day}-pos-${i}-response`
                        });
                    }

                    if (txnResponse.status() === 200 && txnBody?.rc === '00') {
                        totalMonthlyTxns++;
                        if (txnBody?.txnId) {
                            txnIds.push(txnBody.txnId);
                        }
                    }

                    if (i % 5 === 0) await new Promise(resolve => setTimeout(resolve, 500));
                }

                console.log(`Day ${day} completed: ${txnIds.length} POS transactions`);
                console.log(`Monthly total: ${totalMonthlyTxns} transactions`);

                // Backdate transactions by day * 2 days to clear daily limit
                for (const txnId of txnIds) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * day * 2, `Day ${day} POS Backdate`);
                    await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, adminToken);
                }

                await new Promise(resolve => setTimeout(resolve, 3000));
            });
        }

        // Verify monthly limit (100th transaction should fail)
        await test.step('Verify Monthly Limit: Transaction #100 should fail', async () => {
            console.log(`\n=== Verifying Monthly Limit ===`);
            console.log(`Total POS transactions this month: ${totalMonthlyTxns}`);
            console.log(`Attempting transaction #100 (should fail)...`);

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'POS', TXN_AMOUNT.toString());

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

            // Should fail - monthly limit exceeded
            const txnFailed = limitTxnResponse.status() >= 400 || limitTxnBody?.rc !== '00';
            expect(txnFailed).toBeTruthy();
            console.log(`\n✅ Monthly POS limit (99 transactions) enforced successfully`);
        });
    });

    test('Monthly ATM Transaction Limit: 99 transactions', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, true);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly ATM Transaction Limit Test (99 transactions) ===');
        console.log('Strategy: Backdate card to bypass cooling period, then 25 txns/day for 4 days');

        // Backdate card activation and load to bypass 6-hour ATM cooling period
        console.log('Backdating card activation and loads to bypass cooling period...');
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

        // Load initial balance for ALL 100 transactions
        const totalLoadAmount = 100 * TXN_AMOUNT;
        const loadPayload = buildCardLoadPayload(cardId, walletId, totalLoadAmount.toString());

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'initial-load-request'
        });

        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);

        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'initial-load-response'
        });

        await new Promise(resolve => setTimeout(resolve, 3000));

        // Backdate load entries to complete cooling period bypass
        await cardBackdateApi.backdateCardLoadEntries(cardId, backdatePayload, adminToken);
        await new Promise(resolve => setTimeout(resolve, 3000));
        console.log(`✅ Loaded ₹${totalLoadAmount} and bypassed cooling period`);

        let totalMonthlyTxns = 0;
        const days = 4;

        for (let day = 1; day <= days; day++) {
            await test.step(`Day ${day}: Perform 25 ATM transactions`, async () => {
                console.log(`\n--- Day ${day} ---`);

                const txnsPerDay = day === days ? 24 : 25;
                const txnIds: string[] = [];

                for (let i = 1; i <= txnsPerDay; i++) {
                    const txnPayload = buildDemoTxnPayload(cardId, 'ATM', TXN_AMOUNT.toString());

                    if (i === 1 || i === txnsPerDay) {
                        await attachJsonRequest(testInfo, {
                            url: '/issuance/v1/demoTxn',
                            token: adminToken,
                            payload: txnPayload,
                            name: `day-${day}-atm-${i}-request`
                        });
                    }

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                    const txnBody = await safeParseBody(txnResponse);

                    if (i === 1 || i === txnsPerDay) {
                        await attachJsonResponse(testInfo, {
                            status: txnResponse.status(),
                            headers: txnResponse.headers(),
                            body: txnBody,
                            name: `day-${day}-atm-${i}-response`
                        });
                    }

                    if (txnResponse.status() === 200 && txnBody?.rc === '00') {
                        totalMonthlyTxns++;
                        if (txnBody?.txnId) {
                            txnIds.push(txnBody.txnId);
                        }
                    }

                    if (i % 5 === 0) await new Promise(resolve => setTimeout(resolve, 500));
                }

                console.log(`Day ${day} completed: ${txnIds.length} ATM transactions`);
                console.log(`Monthly total: ${totalMonthlyTxns} transactions`);

                // Backdate transactions
                for (const txnId of txnIds) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * day * 2, `Day ${day} ATM Backdate`);
                    await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, adminToken);
                }

                await new Promise(resolve => setTimeout(resolve, 3000));
            });
        }

        // Verify monthly limit
        await test.step('Verify Monthly Limit: Transaction #100 should fail', async () => {
            console.log(`\n=== Verifying Monthly Limit ===`);
            console.log(`Total ATM transactions this month: ${totalMonthlyTxns}`);
            console.log(`Attempting transaction #100 (should fail)...`);

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'ATM', TXN_AMOUNT.toString());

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
            console.log(`\n✅ Monthly ATM limit (99 transactions) enforced successfully`);
        });
    });

    test('Monthly ECOM Transaction Limit: 99 transactions', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, false);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly ECOM Transaction Limit Test (99 transactions) ===');
        console.log('Strategy: 25 txns/day for 4 days, backdate to bypass daily limits');

        // Load initial balance
        const totalLoadAmount = 100 * TXN_AMOUNT;
        const loadPayload = buildCardLoadPayload(cardId, walletId, totalLoadAmount.toString());

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'initial-load-request'
        });

        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);

        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'initial-load-response'
        });

        await new Promise(resolve => setTimeout(resolve, 3000));
        console.log(`✅ Loaded ₹${totalLoadAmount} for testing`);

        let totalMonthlyTxns = 0;
        const days = 4;

        for (let day = 1; day <= days; day++) {
            await test.step(`Day ${day}: Perform 25 ECOM transactions`, async () => {
                console.log(`\n--- Day ${day} ---`);

                const txnsPerDay = day === days ? 24 : 25;
                const txnIds: string[] = [];

                for (let i = 1; i <= txnsPerDay; i++) {
                    const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', TXN_AMOUNT.toString());

                    if (i === 1 || i === txnsPerDay) {
                        await attachJsonRequest(testInfo, {
                            url: '/issuance/v1/demoTxn',
                            token: adminToken,
                            payload: txnPayload,
                            name: `day-${day}-ecom-${i}-request`
                        });
                    }

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                    const txnBody = await safeParseBody(txnResponse);

                    if (i === 1 || i === txnsPerDay) {
                        await attachJsonResponse(testInfo, {
                            status: txnResponse.status(),
                            headers: txnResponse.headers(),
                            body: txnBody,
                            name: `day-${day}-ecom-${i}-response`
                        });
                    }

                    if (txnResponse.status() === 200 && txnBody?.rc === '00') {
                        totalMonthlyTxns++;
                        if (txnBody?.txnId) {
                            txnIds.push(txnBody.txnId);
                        }
                    }

                    if (i % 5 === 0) await new Promise(resolve => setTimeout(resolve, 500));
                }

                console.log(`Day ${day} completed: ${txnIds.length} ECOM transactions`);
                console.log(`Monthly total: ${totalMonthlyTxns} transactions`);

                // Backdate transactions
                for (const txnId of txnIds) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * day * 2, `Day ${day} ECOM Backdate`);
                    await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, adminToken);
                }

                await new Promise(resolve => setTimeout(resolve, 3000));
            });
        }

        // Verify monthly limit
        await test.step('Verify Monthly Limit: Transaction #100 should fail', async () => {
            console.log(`\n=== Verifying Monthly Limit ===`);
            console.log(`Total ECOM transactions this month: ${totalMonthlyTxns}`);
            console.log(`Attempting transaction #100 (should fail)...`);

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'ECOM', TXN_AMOUNT.toString());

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
            console.log(`\n✅ Monthly ECOM limit (99 transactions) enforced successfully`);
        });
    });

    test('Monthly TAP Transaction Limit: 99 transactions', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        const { cardId, walletId } = await setupCard(request, testInfo, true);
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        console.log('\n=== Monthly TAP Transaction Limit Test (99 transactions) ===');
        console.log('Strategy: 25 txns/day for 4 days, backdate to bypass daily limits');

        // Load initial balance
        const totalLoadAmount = 100 * TXN_AMOUNT;
        const loadPayload = buildCardLoadPayload(cardId, walletId, totalLoadAmount.toString());

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'initial-load-request'
        });

        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);

        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'initial-load-response'
        });

        await new Promise(resolve => setTimeout(resolve, 3000));
        console.log(`✅ Loaded ₹${totalLoadAmount} for testing`);

        let totalMonthlyTxns = 0;
        const days = 4;

        for (let day = 1; day <= days; day++) {
            await test.step(`Day ${day}: Perform 25 TAP transactions`, async () => {
                console.log(`\n--- Day ${day} ---`);

                const txnsPerDay = day === days ? 24 : 25;
                const txnIds: string[] = [];

                for (let i = 1; i <= txnsPerDay; i++) {
                    const txnPayload = buildDemoTxnPayload(cardId, 'TAP', TXN_AMOUNT.toString());

                    if (i === 1 || i === txnsPerDay) {
                        await attachJsonRequest(testInfo, {
                            url: '/issuance/v1/demoTxn',
                            token: adminToken,
                            payload: txnPayload,
                            name: `day-${day}-tap-${i}-request`
                        });
                    }

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                    const txnBody = await safeParseBody(txnResponse);

                    if (i === 1 || i === txnsPerDay) {
                        await attachJsonResponse(testInfo, {
                            status: txnResponse.status(),
                            headers: txnResponse.headers(),
                            body: txnBody,
                            name: `day-${day}-tap-${i}-response`
                        });
                    }

                    if (txnResponse.status() === 200 && txnBody?.rc === '00') {
                        totalMonthlyTxns++;
                        if (txnBody?.txnId) {
                            txnIds.push(txnBody.txnId);
                        }
                    }

                    if (i % 5 === 0) await new Promise(resolve => setTimeout(resolve, 500));
                }

                console.log(`Day ${day} completed: ${txnIds.length} TAP transactions`);
                console.log(`Monthly total: ${totalMonthlyTxns} transactions`);

                // Backdate transactions
                for (const txnId of txnIds) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24 * day * 2, `Day ${day} TAP Backdate`);
                    await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, adminToken);
                }

                await new Promise(resolve => setTimeout(resolve, 3000));
            });
        }

        // Verify monthly limit
        await test.step('Verify Monthly Limit: Transaction #100 should fail', async () => {
            console.log(`\n=== Verifying Monthly Limit ===`);
            console.log(`Total TAP transactions this month: ${totalMonthlyTxns}`);
            console.log(`Attempting transaction #100 (should fail)...`);

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'TAP', TXN_AMOUNT.toString());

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
            console.log(`\n✅ Monthly TAP limit (99 transactions) enforced successfully`);
        });
    });
});
