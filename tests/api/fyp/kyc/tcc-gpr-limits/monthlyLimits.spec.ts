//ENV={qa,sb} npx playwright test tests/api/fyp/kyc/tcc-gpr-limits/monthlyLimits.spec.ts --workers=3
// NOTE: Use --workers=3 to avoid rate limiting when creating cards in parallel.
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
import {
    createFreshFypKycCard,
    fetchFypCardPrepaidBalance,
    loadFypCard,
    performDemoTxnWithRetry,
    performChannelTxnWithRetry,
} from './fypKycHelpers';
import type { FypKycType } from '../../../../../apis/customerKyc';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let tokenDetails: LoginTokenDetails;

test.describe('TCC GPR · KYC monthly limits (FYP issuer)', () => {
    test.describe.configure({ mode: 'parallel', timeout: 600000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    function pickSpendChannelToEmptyWallet(
        kycType: FypKycType,
        testedChannel: TxnType
    ): { channel: TxnType; perTxn: number } {
        const emptyChannel: TxnType = testedChannel === 'ECOM' ? 'POS' : 'ECOM';
        if (kycType === 'FYP_FULL_KYC') {
            return {
                channel: emptyChannel,
                perTxn: emptyChannel === 'POS' ? FYP_LIMITS.FULL_KYC.POS.PER_TXN : FYP_LIMITS.FULL_KYC.ECOM.PER_TXN,
            };
        }
        if (kycType === 'FYP_EKYC') {
            return {
                channel: emptyChannel,
                perTxn: emptyChannel === 'POS' ? FYP_LIMITS.EKYC.POS.PER_TXN : FYP_LIMITS.EKYC.ECOM.PER_TXN,
            };
        }
        return {
            channel: emptyChannel,
            perTxn: emptyChannel === 'POS' ? FYP_LIMITS.MIN_KYC.POS.PER_TXN : FYP_LIMITS.MIN_KYC.ECOM.PER_TXN,
        };
    }

    async function spendDownWalletViaChannel(
        apiClient: ApiClient,
        demoTxnApi: DemoTransactionApi,
        cardId: string,
        adminToken: string,
        spendChannel: TxnType,
        spendPerTxn: number,
        testInfo: any,
        attachmentPrefix: string
    ): Promise<void> {
        let bal = await fetchFypCardPrepaidBalance(apiClient, cardId, adminToken);
        let n = 0;
        
        // Use alternate channels to avoid daily velocity limits (RC 61/69) while draining large balances
        const channels: TxnType[] = [spendChannel, spendChannel === 'ECOM' ? 'POS' : 'ECOM', 'TAP'];

        while (bal > 0) {
            n += 1;
            // Drain in secure chunks to avoid per-txn bounds 
            const chunkLimit = Math.min(spendPerTxn, 50000); 
            const amt = Math.min(bal, chunkLimit);
            
            const currentChannel = channels[n % channels.length];
            const spendPayload = buildDemoTxnPayload(cardId, currentChannel, amt.toString());

            const { txnBody: spendBody, skipped } = await performDemoTxnWithRetry(
                demoTxnApi, spendPayload as any, adminToken, testInfo,
                `${attachmentPrefix}-empty-${n}`
            );

            if (skipped) {
                // RC 69 — txn never occurred, balance unchanged, just retry next iteration
                await new Promise(r => setTimeout(r, 2000));
                // Refresh balance to confirm it hasn't changed
                bal = await fetchFypCardPrepaidBalance(apiClient, cardId, adminToken);
                continue;
            }
            
            if (spendBody?.rc === '00' && spendBody?.txnId) {
                // Backdate the empty txn by 35 days so it doesn't artificially hit the monthly channel limits
                const cardBackdateApi = new CardBackdateApi(apiClient);
                const backdatePayload = CardBackdateApi.buildBackdatePayload(35 * 24, `${attachmentPrefix} empty backdate`);
                await attachJsonRequest(testInfo, { url: '/issuance/v1/cardholder/card-txn-entries', token: adminToken, payload: backdatePayload, name: `${attachmentPrefix}-empty-bd-${n}-req` });
                const bdResp = await cardBackdateApi.backdateCardTransaction(cardId, spendBody?.txnId as string, backdatePayload, adminToken);
                await attachJsonResponse(testInfo, { status: bdResp.status(), headers: bdResp.headers(), body: await safeParseBody(bdResp), name: `${attachmentPrefix}-empty-bd-${n}-res` });
            } else if (spendBody?.rc === '61') {
                // If velocity still complains, wait and retry! Backdated txns might need time to clear in velocity cache.
                await new Promise(r => setTimeout(r, 2000));
            } else {
                expect(spendBody?.rc).toBe('00');
            }

            bal = await fetchFypCardPrepaidBalance(apiClient, cardId, adminToken);
        }
    }

    /**
     * Monthly load test: simulate multiple days of loading within a month.
     * Strategy: Each "day" loads up to daily limit, then backdates loads 35 days
     * to move them out of the current day's window but keep them in the same month's accounting.
     */
    async function testMonthlyLoadLimit(
        request: any,
        testInfo: any,
        kycType: FypKycType,
        loadLimits: { PER_TXN: number; DAILY: number; MONTHLY: number },
        maxBalance: number,
        ecomPerTxn: number
    ) {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, kycType, undefined, testInfo);
        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        const monthlyLimit = loadLimits.MONTHLY;
        const dailyLimit = loadLimits.DAILY;
        const perTxnLimit = loadLimits.PER_TXN;

        console.log(`\n=== ${kycType} Monthly Load Limit (₹${monthlyLimit.toLocaleString()}) ===`);
        console.log(`Daily: ₹${dailyLimit.toLocaleString()}, Per Txn: ₹${perTxnLimit.toLocaleString()}`);

        let totalMonthlyLoad = 0;
        const daysToRun = Math.ceil(monthlyLimit / dailyLimit);
        const loadsPerDay = Math.ceil(dailyLimit / perTxnLimit);

        for (let day = 1; day <= daysToRun; day++) {
            await test.step(`Day ${day}/${daysToRun}: Load ₹${dailyLimit.toLocaleString()}`, async () => {
                console.log(`\n--- Day ${day} ---`);
                const remainingInMonth = monthlyLimit - totalMonthlyLoad;
                const todayTarget = Math.min(dailyLimit, remainingInMonth);
                const todayLoads = Math.ceil(todayTarget / perTxnLimit);

                for (let i = 1; i <= todayLoads; i++) {
                    const amount = Math.min(perTxnLimit, todayTarget - ((i - 1) * perTxnLimit));
                    if (amount <= 0) break;

                    // Spend to free up wallet if at max balance
                    if (totalMonthlyLoad > 0 && totalMonthlyLoad % maxBalance === 0) {
                        const spendAmount = Math.min(maxBalance, totalMonthlyLoad);
                        if (spendAmount > 0) {
                            const spendPayload = buildDemoTxnPayload(cardId, 'ECOM', spendAmount.toString());
                            const { txnBody: spendBody } = await performDemoTxnWithRetry(
                                demoTxnApi, spendPayload as any, tokenDetails.token, testInfo, `day-${day}-spend`
                            );

                            if (spendBody?.rc === '00') {
                                if (spendBody?.txnId) {
                                    const backdatePayload = CardBackdateApi.buildBackdatePayload(35 * 24, 'Backdate spend');
                                    await attachJsonRequest(testInfo, { url: 'backdateCardTransaction', token: tokenDetails.token, payload: backdatePayload, name: `day-${day}-backdate-spend-req` });
                                    const bdResp = await cardBackdateApi.backdateCardTransaction(cardId, spendBody.txnId as string, backdatePayload, tokenDetails.token);
                                    await attachJsonResponse(testInfo, { status: bdResp.status(), headers: bdResp.headers(), body: await safeParseBody(bdResp), name: `day-${day}-backdate-spend-res` });
                                }
                            }
                        }
                    }

                    const loadPayload = {
                        cardId,
                        wallets: [{ walletId, amount: amount.toString() }],
                        narration: `Day ${day} Load ${i}`,
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
                    };

                    await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload: loadPayload, name: `day-${day}-load-${i}-req` });

                    const response = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                        timeout: 60000,
                        headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
                    });
                    const body = await safeParseBody(response);

                    await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: `day-${day}-load-${i}-res` });
                    expect([200, 201, 202]).toContain(response.status());
                    totalMonthlyLoad += amount;
                }

                // Backdate day's loads to move them out of today's daily window
                const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Day ${day} backdate`);
                await attachJsonRequest(testInfo, { url: 'backdateCardLoadEntries', token: tokenDetails.token, payload: backdatePayload, name: `day-${day}-backdate-load-req` });
                const bdResp = await cardBackdateApi.backdateCardLoadEntries(cardId, backdatePayload, tokenDetails.token);
                await attachJsonResponse(testInfo, { status: bdResp.status(), headers: bdResp.headers(), body: await safeParseBody(bdResp), name: `day-${day}-backdate-load-res` });

                console.log(`  Day ${day}: Total monthly load = ₹${totalMonthlyLoad.toLocaleString()}`);
                await new Promise(r => setTimeout(r, 1000));
            });
        }

        await test.step('Empty wallet via ECOM (else over-load fails on max holding, not monthly load cap)', async () => {
            await spendDownWalletViaChannel(
                apiClient,
                demoTxnApi,
                cardId,
                tokenDetails.token,
                'ECOM',
                ecomPerTxn,
                testInfo,
                `monthly-load-${kycType}`
            );
        });

        await test.step('Attempt load over monthly limit (should fail)', async () => {
            const overPayload = {
                cardId,
                wallets: [{ walletId, amount: perTxnLimit.toString() }],
                narration: 'Over monthly limit',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
            };

            await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload: overPayload, name: 'monthly-fail-req' });

            const response = await apiClient.post('/issuance/v1/card/load', overPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'monthly-fail-res' });
            expect(response.status() >= 400 || body?.failedWallets > 0).toBeTruthy();
            expect(String(body?.message ?? '')).not.toMatch(/max holding amount exceeded/i);
            console.log('Monthly load limit enforced');
        });
    }

    /**
     * Monthly channel test: load-spend-backdate cycles across simulated days.
     * Each cycle: load wallet (backdate load) -> channel txn -> backdate txn to spread across month.
     */
    async function testMonthlyChannelLimit(
        request: any,
        testInfo: any,
        kycType: FypKycType,
        channel: TxnType,
        channelLimits: { PER_TXN: number; DAILY: number; MONTHLY: number },
        loadLimits: { PER_TXN: number },
        maxBalance: number
    ) {
        const { cardId, walletId, accId } = await createFreshFypKycCard(request, tokenDetails.token, kycType, undefined, testInfo);
        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        const monthlyLimit = channelLimits.MONTHLY;
        const dailyLimit = channelLimits.DAILY;
        const perTxnLimit = channelLimits.PER_TXN;

        console.log(`\n=== ${kycType} Monthly ${channel} Limit (₹${monthlyLimit.toLocaleString()}) ===`);
        console.log(`Daily: ₹${dailyLimit.toLocaleString()}, Per Txn: ₹${perTxnLimit.toLocaleString()}`);

        let totalMonthlySpend = 0;
        const targetSpendPerDay = Math.min(dailyLimit, maxBalance);
        const totalDays = Math.ceil(monthlyLimit / targetSpendPerDay);

        for (let day = 1; day <= totalDays; day++) {
            const remainingInMonth = monthlyLimit - totalMonthlySpend;
            const todayTarget = Math.min(targetSpendPerDay, remainingInMonth);

            await test.step(`Day ${day}/${totalDays}: ${channel} ₹${todayTarget.toLocaleString()}`, async () => {
                // Load wallet (backdated by 35 days to bypass monthly load limit)
                await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, todayTarget, loadLimits.PER_TXN, true, 35 * 24, testInfo);

                const txnIds: string[] = [];
                const dailyIterations = Math.ceil(todayTarget / perTxnLimit);
                let spentThisDay = 0;

                for (let i = 1; i <= dailyIterations; i++) {
                    const amt = Math.min(perTxnLimit, todayTarget - spentThisDay);
                    if (amt <= 0) break;

                    const { txnBody, skipped } = await performChannelTxnWithRetry(
                        apiClient, tokenDetails.token, cardId, accId, walletId, channel, amt.toString(), testInfo,
                        `day-${day}-${channel.toLowerCase()}-${i}`
                    );

                    if (skipped) {
                        console.log(`[RC 69] Skipping day-${day} txn ${i} from totals.`);
                        await new Promise(r => setTimeout(r, 300));
                        continue;
                    }

                    expect(txnBody?.rc).toBe('00');
                    if (txnBody?.txnId) txnIds.push(txnBody.txnId as string);

                    spentThisDay += amt;
                    totalMonthlySpend += amt;
                    await new Promise(r => setTimeout(r, 300));
                }

                // Backdate all transactions for this "day"
                for (const txnId of txnIds) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Day ${day} ${channel} backdate`);
                    await attachJsonRequest(testInfo, { url: 'backdateCardTransaction', token: tokenDetails.token, payload: backdatePayload, name: `day-${day}-${channel.toLowerCase()}-backdate-req` });
                    const bdResp = await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, tokenDetails.token);
                    await attachJsonResponse(testInfo, { status: bdResp.status(), headers: bdResp.headers(), body: await safeParseBody(bdResp), name: `day-${day}-${channel.toLowerCase()}-backdate-res` });
                }

                if (day % 5 === 0 || day === totalDays) {
                    console.log(`  Day ${day}: Monthly ${channel} total = ₹${totalMonthlySpend.toLocaleString()}`);
                }

                await new Promise(r => setTimeout(r, 500));
            });
        }

        await test.step(`Attempt ${channel} over monthly limit (should fail)`, async () => {
            const { channel: emptyCh, perTxn: emptyPer } = pickSpendChannelToEmptyWallet(kycType, channel);
            await spendDownWalletViaChannel(
                apiClient,
                demoTxnApi,
                cardId,
                tokenDetails.token,
                emptyCh,
                emptyPer,
                testInfo,
                `monthly-${channel}-${kycType}`
            );

            // Load balance for failing transaction and backdate clearly out of monthly scope
            await loadFypCard(
                apiClient, tokenDetails.token, cardId, walletId, perTxnLimit, loadLimits.PER_TXN, true, 35 * 24, testInfo
            );

            const { txnBody } = await performChannelTxnWithRetry(
                apiClient, tokenDetails.token, cardId, accId, walletId, channel, perTxnLimit.toString(), testInfo,
                `${channel.toLowerCase()}-monthly-fail`, 0
            );

            expect(txnBody?.rc).not.toBe('00');
            console.log(`Monthly ${channel} limit enforced (rc=${txnBody?.rc})`);
        });
    }

    // ──────────────────── FULL_KYC ────────────────────

    test(`Positive : FULL KYC monthly load limit (₹${FYP_LIMITS.FULL_KYC.LOAD.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyLoadLimit(
            request,
            testInfo,
            'FYP_FULL_KYC',
            FYP_LIMITS.FULL_KYC.LOAD,
            FYP_LIMITS.FULL_KYC.MAX_BALANCE,
            FYP_LIMITS.FULL_KYC.ECOM.PER_TXN
        );
    });

    test(`Positive : FULL KYC monthly POS limit (₹${FYP_LIMITS.FULL_KYC.POS.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_FULL_KYC',
            'POS',
            FYP_LIMITS.FULL_KYC.POS,
            FYP_LIMITS.FULL_KYC.LOAD,
            FYP_LIMITS.FULL_KYC.MAX_BALANCE
        );
    });

    test(`Positive : FULL KYC monthly ECOM limit (₹${FYP_LIMITS.FULL_KYC.ECOM.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_FULL_KYC',
            'ECOM',
            FYP_LIMITS.FULL_KYC.ECOM,
            FYP_LIMITS.FULL_KYC.LOAD,
            FYP_LIMITS.FULL_KYC.MAX_BALANCE
        );
    });

    test(`Positive : FULL KYC monthly DIRECT limit (₹${FYP_LIMITS.FULL_KYC.DIRECT.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_FULL_KYC',
            'DIRECT',
            FYP_LIMITS.FULL_KYC.DIRECT,
            FYP_LIMITS.FULL_KYC.LOAD,
            FYP_LIMITS.FULL_KYC.MAX_BALANCE
        );
    });

    test(`Positive : FULL KYC monthly TAP limit (₹${FYP_LIMITS.FULL_KYC.TAP.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_FULL_KYC',
            'TAP',
            FYP_LIMITS.FULL_KYC.TAP,
            FYP_LIMITS.FULL_KYC.LOAD,
            FYP_LIMITS.FULL_KYC.MAX_BALANCE
        );
    });

    test.skip(`Negative : FULL KYC monthly ATM - channel disabled`, async () => {
        // ATM is disabled for FULL_KYC in FYP.
    });

    // ──────────────────── EKYC ────────────────────

    test(`Positive : EKYC monthly load limit (₹${FYP_LIMITS.EKYC.LOAD.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyLoadLimit(
            request,
            testInfo,
            'FYP_EKYC',
            FYP_LIMITS.EKYC.LOAD,
            FYP_LIMITS.EKYC.MAX_BALANCE,
            FYP_LIMITS.EKYC.ECOM.PER_TXN
        );
    });

    test(`Positive : EKYC monthly POS limit (₹${FYP_LIMITS.EKYC.POS.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_EKYC',
            'POS',
            FYP_LIMITS.EKYC.POS,
            FYP_LIMITS.EKYC.LOAD,
            FYP_LIMITS.EKYC.MAX_BALANCE
        );
    });

    test(`Positive : EKYC monthly ECOM limit (₹${FYP_LIMITS.EKYC.ECOM.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_EKYC',
            'ECOM',
            FYP_LIMITS.EKYC.ECOM,
            FYP_LIMITS.EKYC.LOAD,
            FYP_LIMITS.EKYC.MAX_BALANCE
        );
    });

    test(`Positive : EKYC monthly DIRECT limit (₹${FYP_LIMITS.EKYC.DIRECT.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_EKYC',
            'DIRECT',
            FYP_LIMITS.EKYC.DIRECT,
            FYP_LIMITS.EKYC.LOAD,
            FYP_LIMITS.EKYC.MAX_BALANCE
        );
    });

    test(`Positive : EKYC monthly TAP limit (₹${FYP_LIMITS.EKYC.TAP.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_EKYC',
            'TAP',
            FYP_LIMITS.EKYC.TAP,
            FYP_LIMITS.EKYC.LOAD,
            FYP_LIMITS.EKYC.MAX_BALANCE
        );
    });

    test.skip(`Negative : EKYC monthly ATM - channel disabled`, async () => {
        // ATM is disabled for EKYC in FYP.
    });

    // ──────────────────── MIN_KYC ────────────────────

    test(`Positive : MIN KYC monthly load limit (₹${FYP_LIMITS.MIN_KYC.LOAD.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyLoadLimit(
            request,
            testInfo,
            'FYP_MINIMUM',
            FYP_LIMITS.MIN_KYC.LOAD,
            FYP_LIMITS.MIN_KYC.MAX_BALANCE,
            FYP_LIMITS.MIN_KYC.ECOM.PER_TXN
        );
    });

    test(`Positive : MIN KYC monthly POS limit (₹${FYP_LIMITS.MIN_KYC.POS.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_MINIMUM',
            'POS',
            FYP_LIMITS.MIN_KYC.POS,
            FYP_LIMITS.MIN_KYC.LOAD,
            FYP_LIMITS.MIN_KYC.MAX_BALANCE
        );
    });

    test(`Positive : MIN KYC monthly ECOM limit (₹${FYP_LIMITS.MIN_KYC.ECOM.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_MINIMUM',
            'ECOM',
            FYP_LIMITS.MIN_KYC.ECOM,
            FYP_LIMITS.MIN_KYC.LOAD,
            FYP_LIMITS.MIN_KYC.MAX_BALANCE
        );
    });

    test(`Positive : MIN KYC monthly DIRECT limit (₹${FYP_LIMITS.MIN_KYC.DIRECT.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_MINIMUM',
            'DIRECT',
            FYP_LIMITS.MIN_KYC.DIRECT,
            FYP_LIMITS.MIN_KYC.LOAD,
            FYP_LIMITS.MIN_KYC.MAX_BALANCE
        );
    });

    test(`Positive : MIN KYC monthly TAP limit (₹${FYP_LIMITS.MIN_KYC.TAP.MONTHLY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testMonthlyChannelLimit(
            request,
            testInfo,
            'FYP_MINIMUM',
            'TAP',
            FYP_LIMITS.MIN_KYC.TAP,
            FYP_LIMITS.MIN_KYC.LOAD,
            FYP_LIMITS.MIN_KYC.MAX_BALANCE
        );
    });

    test.skip(`Negative : MIN KYC monthly ATM - not allowed`, async () => {
        // ATM is not allowed for MIN_KYC in FYP.
    });
});
