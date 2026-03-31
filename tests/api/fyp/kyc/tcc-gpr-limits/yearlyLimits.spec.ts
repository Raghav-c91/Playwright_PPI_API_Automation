//ENV={qa,sb} npx playwright test tests/api/fyp/kyc/tcc-gpr-limits/yearlyLimits.spec.ts --workers=1
// NOTE: Use --workers=1 to avoid conflicts when backdating transactions.
// These tests are long-running; timeout is set to 30 minutes per test.
// Setup uses createFreshFypKycCard → ATM PIN for FULL_KYC / EKYC / MIN (demo POS/TAP need it; else RC 05).

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../../clients/apiClient';
import { CardBackdateApi } from '../../../../../apis/cardBackdate';
import { DemoTransactionApi } from '../../../../../apis/demoTransactions';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../../utils/loginTokenHelper';
import { FYP_LIMITS } from '../../../../../constants/fyp/limit.constants';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../../helpers/apiTestUtils';
import { TestDataGenerator } from '../../../../../utils/testDataGenerator';
import { buildDemoTxnPayload, type TxnType } from '../../transactions/payloadBuilder';
import { createFreshFypKycCard, loadFypCard } from './fypKycHelpers';
import type { FypKycType } from '../../../../../apis/customerKyc';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let tokenDetails: LoginTokenDetails;



test.describe('TCC GPR · KYC yearly limits (FYP issuer)', () => {
    test.describe.configure({ mode: 'parallel', timeout: 1800000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    /**
     * Yearly load test: simulate months of loading across the financial year.
     * Strategy: Each cycle loads up to daily limit, spends to free wallet, backdates both.
     */
    async function testYearlyLoadLimit(
        request: any,
        testInfo: any,
        kycType: FypKycType,
        loadLimits: { PER_TXN: number; DAILY: number; MONTHLY: number; YEARLY: number },
        maxBalance: number
    ) {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, kycType, undefined, testInfo);
        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        const yearlyLimit = loadLimits.YEARLY;
        const monthlyLimit = loadLimits.MONTHLY;
        const perTxnLimit = loadLimits.PER_TXN;

        console.log(`\n=== ${kycType} Yearly Load Limit (₹${yearlyLimit.toLocaleString()}) ===`);

        let totalYearlyLoad = 0;
        const loadPerCycle = Math.min(maxBalance, monthlyLimit);
        const loadsPerCycle = Math.ceil(loadPerCycle / perTxnLimit);
        const totalCycles = Math.ceil(yearlyLimit / loadPerCycle);

        for (let cycle = 1; cycle <= totalCycles; cycle++) {
            await test.step(`Cycle ${cycle}/${totalCycles}: Load ₹${loadPerCycle.toLocaleString()}`, async () => {
                const remainingInYear = yearlyLimit - totalYearlyLoad;
                const cycleTarget = Math.min(loadPerCycle, remainingInYear);
                const cycleLoads = Math.ceil(cycleTarget / perTxnLimit);

                for (let i = 1; i <= cycleLoads; i++) {
                    const amount = Math.min(perTxnLimit, cycleTarget - ((i - 1) * perTxnLimit));
                    if (amount <= 0) break;

                    const loadPayload = {
                        cardId,
                        wallets: [{ walletId, amount: amount.toString() }],
                        narration: `Cycle ${cycle} Load ${i}`,
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
                    };

                    await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload: loadPayload, name: `cycle-${cycle}-load-${i}-req` });

                    const response = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                        timeout: 60000,
                        headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
                    });
                    const loadBody = await safeParseBody(response);
                    await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body: loadBody, name: `cycle-${cycle}-load-${i}-res` });

                    expect([200, 201, 202]).toContain(response.status());
                    totalYearlyLoad += amount;
                    await new Promise(r => setTimeout(r, 200));
                }
                
                const backdateHours = (30 + (cycle % 300)) * 24;
                
                // Spend to free wallet completely before next load or final check
                const spendPayload = buildDemoTxnPayload(cardId, 'ECOM', cycleTarget.toString());
                await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: spendPayload, name: `cycle-${cycle}-spend-req` });

                const spendResp = await demoTxnApi.performTransaction(spendPayload, tokenDetails.token);
                const spendBody = await safeParseBody(spendResp);
                await attachJsonResponse(testInfo, { status: spendResp.status(), headers: spendResp.headers(), body: spendBody, name: `cycle-${cycle}-spend-res` });

                if (spendBody?.rc === '00' && spendBody?.txnId) {
                    const txnBackdate = CardBackdateApi.buildBackdatePayload(backdateHours, `Cycle ${cycle} spend backdate`);
                    await attachJsonRequest(testInfo, { url: 'backdateCardTransaction', token: tokenDetails.token, payload: txnBackdate, name: `cycle-${cycle}-backdate-spend-req` });
                    const bdResp = await cardBackdateApi.backdateCardTransaction(cardId, spendBody.txnId, txnBackdate, tokenDetails.token);
                    await attachJsonResponse(testInfo, { status: bdResp.status(), headers: bdResp.headers(), body: await safeParseBody(bdResp), name: `cycle-${cycle}-backdate-spend-res` });
                }

                // Backdate loads
                const loadBackdate = CardBackdateApi.buildBackdatePayload(backdateHours, `Cycle ${cycle} load backdate`);
                await attachJsonRequest(testInfo, { url: 'backdateCardLoadEntries', token: tokenDetails.token, payload: loadBackdate, name: `cycle-${cycle}-backdate-load-req` });
                const bdResp = await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdate, tokenDetails.token);
                await attachJsonResponse(testInfo, { status: bdResp.status(), headers: bdResp.headers(), body: await safeParseBody(bdResp), name: `cycle-${cycle}-backdate-load-res` });

                if (cycle % 10 === 0 || cycle === totalCycles) {
                    console.log(`  Cycle ${cycle}: Yearly load = ₹${totalYearlyLoad.toLocaleString()}`);
                }

                await new Promise(r => setTimeout(r, 500));
            });
        }

        await test.step('Attempt load over yearly limit (should fail)', async () => {
            const overPayload = {
                cardId,
                wallets: [{ walletId, amount: perTxnLimit.toString() }],
                narration: 'Over yearly limit',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
            };

            await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload: overPayload, name: 'yearly-load-fail-req' });

            const response = await apiClient.post('/issuance/v1/card/load', overPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'yearly-load-fail-res' });
            expect(response.status() >= 400 || body?.failedWallets > 0).toBeTruthy();
            console.log('Yearly load limit enforced');
        });
    }

    /**
     * Yearly channel test: load-transact-backdate cycles spread across financial year.
     * Each cycle: load wallet (backdate) -> channel txns -> backdate txns.
     */
    async function testYearlyChannelLimit(
        request: any,
        testInfo: any,
        kycType: FypKycType,
        channel: TxnType,
        channelLimits: { PER_TXN: number; DAILY: number; MONTHLY: number; YEARLY: number },
        loadLimits: { PER_TXN: number },
        maxBalance: number
    ) {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, kycType, undefined, testInfo);
        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        const yearlyLimit = channelLimits.YEARLY;
        const dailyLimit = channelLimits.DAILY;
        const perTxnLimit = channelLimits.PER_TXN;

        console.log(`\n=== ${kycType} Yearly ${channel} Limit (₹${yearlyLimit.toLocaleString()}) ===`);
        console.log(`Per Txn: ₹${perTxnLimit.toLocaleString()}, Daily: ₹${dailyLimit.toLocaleString()}`);

        let totalYearlySpend = 0;

        const targetSpendPerCycle = Math.min(dailyLimit, maxBalance);
        const totalCycles = Math.ceil(yearlyLimit / targetSpendPerCycle);

        for (let cycle = 1; cycle <= totalCycles; cycle++) {
            const remainingInYear = yearlyLimit - totalYearlySpend;
            const cycleTarget = Math.min(targetSpendPerCycle, remainingInYear);

                const backdateHours = (30 + (cycle % 300)) * 24;
                await test.step(`Cycle ${cycle}/${totalCycles}: ${channel} ₹${cycleTarget.toLocaleString()}`, async () => {
                    // 1. Load wallet (backdated)
                    await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, cycleTarget, loadLimits.PER_TXN, false, undefined, testInfo);

                    // Backdate load entries by 1 year to avoid yearly load limit collision when testing spend limits
                    const loadBackdate = CardBackdateApi.buildBackdatePayload(365 * 24, `Cycle ${cycle} load`);
                    await attachJsonRequest(testInfo, { url: 'backdateCardLoadEntries', token: tokenDetails.token, payload: loadBackdate, name: `cycle-${cycle}-load-backdate-req` });
                    const bdResp = await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdate, tokenDetails.token);
                await attachJsonResponse(testInfo, { status: bdResp.status(), headers: bdResp.headers(), body: await safeParseBody(bdResp), name: `cycle-${cycle}-load-backdate-res` });

                await new Promise(r => setTimeout(r, 500));

                // 2. Perform channel transactions
                const txnIds: string[] = [];
                const txnsThisCycle = Math.ceil(cycleTarget / perTxnLimit);
                let spentThisCycle = 0;

                for (let i = 1; i <= txnsThisCycle; i++) {
                    const amt = Math.min(perTxnLimit, cycleTarget - spentThisCycle);
                    if (amt <= 0) break;

                    const txnPayload = buildDemoTxnPayload(cardId, channel, amt.toString());
                    await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: `cycle-${cycle}-${channel.toLowerCase()}-${i}-req` });

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);
                    await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: `cycle-${cycle}-${channel.toLowerCase()}-${i}-res` });

                    expect([200, 201, 202]).toContain(txnResponse.status());
                    expect(txnBody?.rc).toBe('00');

                    if (txnBody?.txnId) txnIds.push(txnBody.txnId);
                    
                    spentThisCycle += amt;
                    totalYearlySpend += amt;
                    await new Promise(r => setTimeout(r, 300));
                }

                // 3. Backdate all transactions (rotated to avoid daily historic limit blocks)
                for (const txnId of txnIds) {
                    const txnBackdatePayload = CardBackdateApi.buildBackdatePayload((35 + cycle) * 24, `Cycle ${cycle} ${channel} backdate`);
                    await attachJsonRequest(testInfo, { url: 'backdateCardTransaction', token: tokenDetails.token, payload: txnBackdatePayload, name: `cycle-${cycle}-${channel.toLowerCase()}-backdate-req` });
                    const bdResp = await cardBackdateApi.backdateCardTransaction(cardId, txnId, txnBackdatePayload, tokenDetails.token);
                    await attachJsonResponse(testInfo, { status: bdResp.status(), headers: bdResp.headers(), body: await safeParseBody(bdResp), name: `cycle-${cycle}-${channel.toLowerCase()}-backdate-res` });
                }

                if (cycle % 20 === 0 || cycle === totalCycles || cycle === 1) {
                    console.log(`  Cycle ${cycle}/${totalCycles}: ₹${totalYearlySpend.toLocaleString()} / ₹${yearlyLimit.toLocaleString()}`);
                }

                await new Promise(r => setTimeout(r, 500));
            });
        }

        await test.step(`Verify yearly ${channel} limit exceeded (₹${yearlyLimit.toLocaleString()})`, async () => {
            console.log(`Total ${channel} spent: ₹${totalYearlySpend.toLocaleString()}`);

            // Load balance for the failing txn
            await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, perTxnLimit, loadLimits.PER_TXN, false, undefined, testInfo);
            await new Promise(r => setTimeout(r, 2000));

            const txnPayload = buildDemoTxnPayload(cardId, channel, perTxnLimit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: `${channel.toLowerCase()}-yearly-fail-req` });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);

            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: `${channel.toLowerCase()}-yearly-fail-res` });

            expect(txnBody?.rc).not.toBe('00');
            console.log(`Yearly ${channel} limit enforced (rc=${txnBody?.rc})`);
        });
    }

    // ──────────────────── FULL_KYC ────────────────────

    test(`Positive : FULL KYC yearly load limit (₹${FYP_LIMITS.FULL_KYC.LOAD.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyLoadLimit(request, testInfo, 'FYP_FULL_KYC', FYP_LIMITS.FULL_KYC.LOAD, FYP_LIMITS.FULL_KYC.MAX_BALANCE);
    });

    test(`Positive : FULL KYC yearly POS limit (₹${FYP_LIMITS.FULL_KYC.POS.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyChannelLimit(request, testInfo, 'FYP_FULL_KYC', 'POS', FYP_LIMITS.FULL_KYC.POS, FYP_LIMITS.FULL_KYC.LOAD, FYP_LIMITS.FULL_KYC.MAX_BALANCE);
    });

    test(`Positive : FULL KYC yearly ECOM limit (₹${FYP_LIMITS.FULL_KYC.ECOM.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyChannelLimit(request, testInfo, 'FYP_FULL_KYC', 'ECOM', FYP_LIMITS.FULL_KYC.ECOM, FYP_LIMITS.FULL_KYC.LOAD, FYP_LIMITS.FULL_KYC.MAX_BALANCE);
    });

    test(`Positive : FULL KYC yearly TAP limit (₹${FYP_LIMITS.FULL_KYC.TAP.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyChannelLimit(request, testInfo, 'FYP_FULL_KYC', 'TAP', FYP_LIMITS.FULL_KYC.TAP, FYP_LIMITS.FULL_KYC.LOAD, FYP_LIMITS.FULL_KYC.MAX_BALANCE);
    });

    test.skip(`Negative : FULL KYC yearly ATM - channel disabled`, async () => {
        // ATM is disabled for FULL_KYC in FYP.
    });

    // ──────────────────── EKYC ────────────────────

    test(`Positive : EKYC yearly load limit (₹${FYP_LIMITS.EKYC.LOAD.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyLoadLimit(request, testInfo, 'FYP_EKYC', FYP_LIMITS.EKYC.LOAD, FYP_LIMITS.EKYC.MAX_BALANCE);
    });

    test(`Positive : EKYC yearly POS limit (₹${FYP_LIMITS.EKYC.POS.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyChannelLimit(request, testInfo, 'FYP_EKYC', 'POS', FYP_LIMITS.EKYC.POS, FYP_LIMITS.EKYC.LOAD, FYP_LIMITS.EKYC.MAX_BALANCE);
    });

    test(`Positive : EKYC yearly ECOM limit (₹${FYP_LIMITS.EKYC.ECOM.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyChannelLimit(request, testInfo, 'FYP_EKYC', 'ECOM', FYP_LIMITS.EKYC.ECOM, FYP_LIMITS.EKYC.LOAD, FYP_LIMITS.EKYC.MAX_BALANCE);
    });

    test(`Positive : EKYC yearly TAP limit (₹${FYP_LIMITS.EKYC.TAP.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyChannelLimit(request, testInfo, 'FYP_EKYC', 'TAP', FYP_LIMITS.EKYC.TAP, FYP_LIMITS.EKYC.LOAD, FYP_LIMITS.EKYC.MAX_BALANCE);
    });

    test.skip(`Negative : EKYC yearly ATM - channel disabled`, async () => {
        // ATM is disabled for EKYC in FYP.
    });

    // ──────────────────── MIN_KYC ────────────────────

    test(`Positive : MIN KYC yearly load limit (₹${FYP_LIMITS.MIN_KYC.LOAD.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyLoadLimit(request, testInfo, 'FYP_MINIMUM', FYP_LIMITS.MIN_KYC.LOAD, FYP_LIMITS.MIN_KYC.MAX_BALANCE);
    });

    test(`Positive : MIN KYC yearly POS limit (₹${FYP_LIMITS.MIN_KYC.POS.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyChannelLimit(request, testInfo, 'FYP_MINIMUM', 'POS', FYP_LIMITS.MIN_KYC.POS, FYP_LIMITS.MIN_KYC.LOAD, FYP_LIMITS.MIN_KYC.MAX_BALANCE);
    });

    test(`Positive : MIN KYC yearly ECOM limit (₹${FYP_LIMITS.MIN_KYC.ECOM.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyChannelLimit(request, testInfo, 'FYP_MINIMUM', 'ECOM', FYP_LIMITS.MIN_KYC.ECOM, FYP_LIMITS.MIN_KYC.LOAD, FYP_LIMITS.MIN_KYC.MAX_BALANCE);
    });

    test(`Positive : MIN KYC yearly TAP limit (₹${FYP_LIMITS.MIN_KYC.TAP.YEARLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testYearlyChannelLimit(request, testInfo, 'FYP_MINIMUM', 'TAP', FYP_LIMITS.MIN_KYC.TAP, FYP_LIMITS.MIN_KYC.LOAD, FYP_LIMITS.MIN_KYC.MAX_BALANCE);
    });

    test.skip(`Negative : MIN KYC yearly ATM - not allowed`, async () => {
        // ATM is not allowed for MIN_KYC in FYP.
    });
});
