//ENV={qa,sb} npx playwright test tests/api/ausf/kyc/yearlyAmountLimits.spec.ts --workers=1
// NOTE: Use --workers=1 for sequential execution during long tests
// Amount limit tests: ~1 hour each (total ~5 hours for all 4)

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';
import { buildCardholderPayload, buildCardLoadPayload } from '../cardholders/payloadBuilder';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import { ORG_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/ausf/org.constants';
import { DEFAULT_WALLET_ID } from '../../../../constants/ausf/defaults';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';

const ENV = process.env.ENV || 'qa';

test.describe('AUSF FULL_KYC Yearly Amount Limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 7200000 }); // 2 hours per test

    let tokenDetails: { token: string };
    let issuerToken: string;

    test.beforeAll(async ({ request }) => {
        // Get admin token
        const loginHelper = new LoginTokenHelper(request);
        tokenDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });

        // Get issuer token for card loading
        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });
        issuerToken = issuerDetails.token;
    });

    /**
     * Helper function to create a fresh AUSF FULL_KYC card
     */
    async function createFreshAusfCard(request: any, testInfo: any, txnType: 'ECOM' | 'ATM' | 'POS' | 'TAP'): Promise<{ cardId: string, mobile: string }> {
        const apiClient = new ApiClient(request);
        const cardholderApi = new CardholderApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);

        // Create cardholder with FULL KYC
        // Load Default Client ID
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
        }

        // Create cardholder with FULL KYC
        const payload = buildCardholderPayload(ORG_ID ?? undefined, { clientId: CLIENT_ID ?? defaults.DEFAULT_CLIENT_ID });
        const mobile = payload.mobile as string;

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/AUSF/cards',
            token: tokenDetails.token,
            payload,
            name: 'create-cardholder-yearly-limit-request'
        });

        const response = await cardholderApi.createAusfCardholder(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'create-cardholder-response'
        });

        expect(response.status()).toBe(200);

        // Extract cardId - try multiple paths
        const cardId = (body as any).cardId ||
            (body as any).cardholderId ||
            (body as any).id ||
            (body as any).card?.id ||
            (body as any).card?.cardId ||
            (body as any).data?.cardId;

        if (!cardId) {
            console.error('Failed to extract Card ID. Response body:', JSON.stringify(body, null, 2));
            throw new Error('Failed to extract card ID');
        }

        console.log(`✅ Created fresh AUSF FULL_KYC card: ${cardId}`);
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Enable all flags using admin token
        const cardFlagsApi = new CardFlagsApi(apiClient);
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/flags`,
            token: tokenDetails.token,
            payload: flagsPayload,
            name: 'enable-flags-request'
        });

        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, tokenDetails.token);
        const flagsBody = await safeParseBody(flagsResponse);

        await attachJsonResponse(testInfo, {
            status: flagsResponse.status(),
            headers: flagsResponse.headers(),
            body: flagsBody,
            name: 'enable-flags-response'
        });

        if (flagsResponse.status() !== 200 && flagsResponse.status() !== 403) {
            throw new Error(`Failed to enable flags with status ${flagsResponse.status()}`);
        }

        console.log(`✅ Enabled ${txnType} flag for AUSF card`);
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Set ATM PIN for ATM/POS/TAP (not needed for ECOM)
        if (txnType !== 'ECOM') {
            const atmPinHelper = new AtmPinHelper();
            await atmPinHelper.setAtmPin(mobile, '111111', '111111', '1111');
            console.log(`✅ ATM PIN set for ${txnType} transactions`);
            await new Promise(resolve => setTimeout(resolve, 2000));
        }

        // Load initial balance to prevent RC='51' (Insufficient Funds)
        const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;
        const initialLoadPayload = buildCardLoadPayload(cardId, walletId, '100000'); // ₹1 lakh initial

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: initialLoadPayload,
            name: 'initial-load-request'
        });

        const loadResponse = await cardLoadApi.loadCard(initialLoadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);

        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'initial-load-response'
        });

        if (loadResponse.status() !== 200) {
            console.warn(`⚠️ Initial load returned status ${loadResponse.status()}`);
        } else {
            console.log(`✅ Loaded initial balance: ₹1,00,000`);
        }

        await new Promise(resolve => setTimeout(resolve, 3000)); // Wait for balance propagation

        return { cardId, mobile };
    }

    /**
     * Generate random backdate hours within range
     */
    function randomBackdateHours(minDays: number, maxDays: number): number {
        const randomDays = Math.floor(Math.random() * (maxDays - minDays + 1)) + minDays;
        return randomDays * 24;
    }

    test('FULL_KYC: Yearly POS Amount Limit (₹60,00,000)', async ({ request }, testInfo) => {
        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const { cardId } = await createFreshAusfCard(request, testInfo, 'POS');

        console.log('\n=== AUSF Yearly POS Amount Limit Test (₹60,00,000) ===');
        console.log('Strategy: Load ₹50k per cycle, perform 1 × ₹50k POS txn');
        console.log('Backdating: Loads 20-60 days, Txns 35 days (stays in current FY)');
        console.log('Target: 120 cycles = ₹60 lakhs, then verify limit enforcement\n');

        let totalYearlyPos = 0;
        const CYCLES = 120;
        const LOAD_AMOUNT = 50000;
        const TXN_AMOUNT = 50000;
        const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;

        // Perform 120 load-transact cycles to reach ₹60 lakhs
        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹50k & spend ₹50k POS`, async () => {
                if (cycle % 20 === 1 || cycle === CYCLES) {
                    console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);
                }

                // 1. Load ₹50k
                const loadPayload = buildCardLoadPayload(cardId, walletId, LOAD_AMOUNT.toString());

                // Attach every 20th cycle, first, and last
                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/card/load/via-account',
                        token: issuerToken,
                        payload: loadPayload,
                        name: `cycle-${cycle}-load-request`
                    });
                }

                const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                const loadBody = await safeParseBody(loadResponse);

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonResponse(testInfo, {
                        status: loadResponse.status(),
                        headers: loadResponse.headers(),
                        body: loadBody,
                        name: `cycle-${cycle}-load-response`
                    });
                }

                expect([200, 201, 202]).toContain(loadResponse.status());
                await new Promise(resolve => setTimeout(resolve, 500));

                // 2. Backdate load
                const loadBackdateHours = 35 * 24; // Fixed 35 days to push loads to previous month
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(
                    loadBackdateHours,
                    `Cycle ${cycle} Load`
                );
                await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, tokenDetails.token);
                await new Promise(resolve => setTimeout(resolve, 500));

                // 3. Perform POS transaction
                const txnPayload = buildDemoTxnPayload(cardId, 'POS', TXN_AMOUNT.toString());

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: tokenDetails.token,
                        payload: txnPayload,
                        name: `cycle-${cycle}-pos-txn-request`
                    });
                }

                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonResponse(testInfo, {
                        status: txnResponse.status(),
                        headers: txnResponse.headers(),
                        body: txnBody,
                        name: `cycle-${cycle}-pos-txn-response`
                    });
                }

                expect([200, 201, 202]).toContain(txnResponse.status());
                expect(txnBody?.rc).toBe('00');

                totalYearlyPos += TXN_AMOUNT;
                await new Promise(resolve => setTimeout(resolve, 300));

                // 4. Backdate transaction
                if (txnBody?.txnId) {
                    const txnBackdatePayload = CardBackdateApi.buildBackdatePayload(
                        35 * 24,
                        `Cycle ${cycle} POS`
                    );
                    await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, txnBackdatePayload, tokenDetails.token);
                }

                if (cycle % 20 === 0 || cycle === CYCLES) {
                    console.log(`  Completed ${cycle} cycles: ₹${totalYearlyPos.toLocaleString()}`);
                }

                await new Promise(resolve => setTimeout(resolve, 500));
            });
        }

        // Verify yearly amount limit
        await test.step('Verify Yearly POS Amount Limit Exceeded', async () => {
            console.log(`\n=== Verifying Yearly POS Amount Limit ===`);
            console.log(`Total POS spent: ₹${totalYearlyPos.toLocaleString()}`);
            console.log(`Yearly limit: ₹60,00,000`);

            // Load for limit test
            const loadPayload = buildCardLoadPayload(cardId, walletId, TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'limit-verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'limit-verification-load-response'
            });

            await new Promise(resolve => setTimeout(resolve, 2000));

            // Attempt limit-exceeding transaction
            const limitTxnPayload = buildDemoTxnPayload(cardId, 'POS', TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: limitTxnPayload,
                name: 'limit-verification-txn-request'
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: 'limit-verification-txn-response'
            });

            console.log(`Transaction Result:`);
            console.log(`  HTTP Status: ${limitTxnResponse.status()}`);
            console.log(`  Response Code: ${limitTxnBody?.rc || 'N/A'}`);

            expect(limitTxnResponse.status()).toBe(200);
            expect(limitTxnBody?.rc).not.toBe('00');

            console.log(`\n✅ Yearly POS Amount Limit (₹60,00,000) enforced with RC='${limitTxnBody?.rc}'`);
        });
    });

    test('FULL_KYC: Yearly ATM Amount Limit (₹60,00,000)', async ({ request }, testInfo) => {
        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const { cardId } = await createFreshAusfCard(request, testInfo, 'ATM');

        console.log('\n=== AUSF Yearly ATM Amount Limit Test (₹60,00,000) ===');
        console.log('Target: 120 cycles = ₹60 lakhs\n');

        let totalYearlyAtm = 0;
        const CYCLES = 120;
        const LOAD_AMOUNT = 50000;
        const TXN_AMOUNT = 50000;
        const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;

        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹50k & spend ₹50k ATM`, async () => {
                if (cycle % 20 === 1 || cycle === CYCLES) {
                    console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);
                }

                const loadPayload = buildCardLoadPayload(cardId, walletId, LOAD_AMOUNT.toString());

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/card/load/via-account',
                        token: issuerToken,
                        payload: loadPayload,
                        name: `cycle-${cycle}-load-request`
                    });
                }

                const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                const loadBody = await safeParseBody(loadResponse);

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonResponse(testInfo, {
                        status: loadResponse.status(),
                        headers: loadResponse.headers(),
                        body: loadBody,
                        name: `cycle-${cycle}-load-response`
                    });
                }

                await new Promise(resolve => setTimeout(resolve, 500));

                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(35 * 24, `Cycle ${cycle}`); // Fixed 35 days
                await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, tokenDetails.token);
                await new Promise(resolve => setTimeout(resolve, 500));

                const txnPayload = buildDemoTxnPayload(cardId, 'ATM', TXN_AMOUNT.toString());

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: tokenDetails.token,
                        payload: txnPayload,
                        name: `cycle-${cycle}-atm-txn-request`
                    });
                }

                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonResponse(testInfo, {
                        status: txnResponse.status(),
                        headers: txnResponse.headers(),
                        body: txnBody,
                        name: `cycle-${cycle}-atm-txn-response`
                    });
                }

                expect(txnBody?.rc).toBe('00');
                totalYearlyAtm += TXN_AMOUNT;

                if (txnBody?.txnId) {
                    await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId,
                        CardBackdateApi.buildBackdatePayload(35 * 24, `Cycle ${cycle}`), tokenDetails.token);
                }

                if (cycle % 20 === 0) console.log(`  Completed ${cycle} cycles: ₹${totalYearlyAtm.toLocaleString()}`);
                await new Promise(resolve => setTimeout(resolve, 500));
            });
        }

        await test.step('Verify Yearly ATM Amount Limit Exceeded', async () => {
            const loadPayload = buildCardLoadPayload(cardId, walletId, TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'limit-verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'limit-verification-load-response'
            });

            await new Promise(resolve => setTimeout(resolve, 2000));

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'ATM', TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: limitTxnPayload,
                name: 'limit-verification-txn-request'
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: 'limit-verification-txn-response'
            });

            expect(limitTxnBody?.rc).not.toBe('00');
            console.log(`\n✅ Yearly ATM Amount Limit (₹60,00,000) enforced with RC='${limitTxnBody?.rc}'`);
        });
    });

    test('FULL_KYC: Yearly ECOM Amount Limit (₹60,00,000)', async ({ request }, testInfo) => {
        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const { cardId } = await createFreshAusfCard(request, testInfo, 'ECOM');

        console.log('\n=== AUSF Yearly ECOM Amount Limit Test (₹60,00,000) ===');
        console.log('Target: 120 cycles = ₹60 lakhs\n');

        let totalYearlyEcom = 0;
        const CYCLES = 120;
        const LOAD_AMOUNT = 50000;
        const TXN_AMOUNT = 50000;
        const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;

        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹50k & spend ₹50k ECOM`, async () => {
                if (cycle % 20 === 1 || cycle === CYCLES) {
                    console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);
                }

                const loadPayload = buildCardLoadPayload(cardId, walletId, LOAD_AMOUNT.toString());

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/card/load/via-account',
                        token: issuerToken,
                        payload: loadPayload,
                        name: `cycle-${cycle}-load-request`
                    });
                }

                const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                const loadBody = await safeParseBody(loadResponse);

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonResponse(testInfo, {
                        status: loadResponse.status(),
                        headers: loadResponse.headers(),
                        body: loadBody,
                        name: `cycle-${cycle}-load-response`
                    });
                }

                await new Promise(resolve => setTimeout(resolve, 500));

                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(35 * 24, `Cycle ${cycle}`); // Fixed 35 days
                await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, tokenDetails.token);
                await new Promise(resolve => setTimeout(resolve, 500));

                const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', TXN_AMOUNT.toString());

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: tokenDetails.token,
                        payload: txnPayload,
                        name: `cycle-${cycle}-ecom-txn-request`
                    });
                }

                const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                const txnBody = await safeParseBody(txnResponse);

                if (cycle === 1 || cycle % 20 === 0 || cycle === CYCLES) {
                    await attachJsonResponse(testInfo, {
                        status: txnResponse.status(),
                        headers: txnResponse.headers(),
                        body: txnBody,
                        name: `cycle-${cycle}-ecom-txn-response`
                    });
                }

                expect(txnBody?.rc).toBe('00');
                totalYearlyEcom += TXN_AMOUNT;

                if (txnBody?.txnId) {
                    await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId,
                        CardBackdateApi.buildBackdatePayload(35 * 24, `Cycle ${cycle}`), tokenDetails.token);
                }

                if (cycle % 20 === 0) console.log(`  Completed ${cycle} cycles: ₹${totalYearlyEcom.toLocaleString()}`);
                await new Promise(resolve => setTimeout(resolve, 500));
            });
        }

        await test.step('Verify Yearly ECOM Amount Limit Exceeded', async () => {
            const loadPayload = buildCardLoadPayload(cardId, walletId, TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'limit-verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'limit-verification-load-response'
            });

            await new Promise(resolve => setTimeout(resolve, 2000));

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'ECOM', TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: limitTxnPayload,
                name: 'limit-verification-txn-request'
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: 'limit-verification-txn-response'
            });

            expect(limitTxnBody?.rc).not.toBe('00');
            console.log(`\n✅ Yearly ECOM Amount Limit (₹60,00,000) enforced with RC='${limitTxnBody?.rc}'`);
        });
    });

    test('FULL_KYC: Yearly TAP Amount Limit (₹18,00,000)', async ({ request }, testInfo) => {
        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const { cardId } = await createFreshAusfCard(request, testInfo, 'TAP');

        console.log('\n=== AUSF Yearly TAP Amount Limit Test (₹18,00,000) ===');
        console.log('Optimized: 180 cycles (Load ₹10k & spend ₹5k×2 TAP)');
        console.log('Target: 180 cycles × ₹10k = ₹18 lakhs\n');

        let totalYearlyTap = 0;
        const CYCLES = 180;              // Reduced from 360
        const LOAD_AMOUNT = 10000;       // Increased from 5000
        const TXN_AMOUNT = 5000;
        const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;

        for (let cycle = 1; cycle <= CYCLES; cycle++) {
            await test.step(`Cycle ${cycle}/${CYCLES}: Load ₹10k & spend ₹5k×2 TAP`, async () => {
                if (cycle % 30 === 1 || cycle === CYCLES) {
                    console.log(`\n--- Cycle ${cycle}/${CYCLES} ---`);
                }

                // 1. Load ₹10k (reduced from 2 loads of ₹5k)
                const loadPayload = buildCardLoadPayload(cardId, walletId, LOAD_AMOUNT.toString());

                if (cycle === 1 || cycle % 30 === 0 || cycle === CYCLES) {
                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/card/load/via-account',
                        token: issuerToken,
                        payload: loadPayload,
                        name: `cycle-${cycle}-load-request`
                    });
                }

                const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
                const loadBody = await safeParseBody(loadResponse);

                if (cycle === 1 || cycle % 30 === 0 || cycle === CYCLES) {
                    await attachJsonResponse(testInfo, {
                        status: loadResponse.status(),
                        headers: loadResponse.headers(),
                        body: loadBody,
                        name: `cycle-${cycle}-load-response`
                    });
                }

                await new Promise(resolve => setTimeout(resolve, 500));

                // 2. Backdate load
                const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(35 * 24, `Cycle ${cycle}`); // Fixed 35 days
                await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, tokenDetails.token);
                await new Promise(resolve => setTimeout(resolve, 500));

                // 3. Perform 2 × ₹5k TAP transactions
                const txnIds: string[] = [];

                for (let txnNum = 1; txnNum <= 2; txnNum++) {
                    const txnPayload = buildDemoTxnPayload(cardId, 'TAP', TXN_AMOUNT.toString());

                    if ((cycle === 1 || cycle % 30 === 0 || cycle === CYCLES) && txnNum === 1) {
                        await attachJsonRequest(testInfo, {
                            url: '/issuance/v1/demoTxn',
                            token: tokenDetails.token,
                            payload: txnPayload,
                            name: `cycle-${cycle}-tap-txn-${txnNum}-request`
                        });
                    }

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);

                    if ((cycle === 1 || cycle % 30 === 0 || cycle === CYCLES) && txnNum === 1) {
                        await attachJsonResponse(testInfo, {
                            status: txnResponse.status(),
                            headers: txnResponse.headers(),
                            body: txnBody,
                            name: `cycle-${cycle}-tap-txn-${txnNum}-response`
                        });
                    }

                    expect(txnBody?.rc).toBe('00');
                    totalYearlyTap += TXN_AMOUNT;

                    if (txnBody?.txnId) {
                        txnIds.push(txnBody.txnId);
                    }

                    await new Promise(resolve => setTimeout(resolve, 300));
                }

                // 4. Backdate both transactions
                for (const txnId of txnIds) {
                    await cardBackdateApi.backdateCardTransaction(cardId, txnId,
                        CardBackdateApi.buildBackdatePayload(35 * 24, `Cycle ${cycle}`), tokenDetails.token);
                }

                if (cycle % 30 === 0 || cycle === CYCLES) {
                    console.log(`  Completed ${cycle} cycles: ₹${totalYearlyTap.toLocaleString()} (${totalYearlyTap / LOAD_AMOUNT} transactions)`);
                }

                await new Promise(resolve => setTimeout(resolve, 500));
            });
        }

        await test.step('Verify Yearly TAP Amount Limit Exceeded', async () => {
            console.log(`\n=== Verifying Yearly TAP Amount Limit ===`);
            console.log(`Total TAP spent: ₹${totalYearlyTap.toLocaleString()}`);
            console.log(`Yearly limit: ₹18,00,000`);

            const loadPayload = buildCardLoadPayload(cardId, walletId, TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'limit-verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'limit-verification-load-response'
            });

            await new Promise(resolve => setTimeout(resolve, 2000));

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'TAP', TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: tokenDetails.token,
                payload: limitTxnPayload,
                name: 'limit-verification-txn-request'
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, tokenDetails.token);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: 'limit-verification-txn-response'
            });

            expect(limitTxnBody?.rc).not.toBe('00');
            console.log(`\n✅ Yearly TAP Amount Limit (₹18,00,000) enforced with RC='${limitTxnBody?.rc}'`);
        });
    });

});
