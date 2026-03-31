//ENV={qa,sb} npx playwright test tests/api/fyp/kyc/tcc-gpr-limits/dailyLimits.spec.ts --workers=3
// Setup uses createFreshFypKycCard → ATM PIN for FULL_KYC / EKYC / MIN (demo POS/TAP need it; else RC 05).

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../../clients/apiClient';
import { DemoTransactionApi } from '../../../../../apis/demoTransactions';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../../utils/loginTokenHelper';
import { FYP_LIMITS } from '../../../../../constants/fyp/limit.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../../helpers/apiTestUtils';
import { TestDataGenerator } from '../../../../../utils/testDataGenerator';
import { buildDemoTxnPayload, type TxnType } from '../../transactions/payloadBuilder';
import {
    createFreshFypKycCard,
    loadFypCard,
    fetchFypCardPrepaidBalance,
} from './fypKycHelpers';
import type { FypKycType } from '../../../../../apis/customerKyc';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let tokenDetails: LoginTokenDetails;

test.describe('TCC GPR · KYC daily limits (FYP issuer)', () => {
    test.describe.configure({ mode: 'parallel', timeout: 300000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    /** Spend full prepaid balance via ECOM in chunks (wallet must be empty before asserting load-daily-limit, not max-holding). */
    async function spendDownWalletViaEcom(
        apiClient: ApiClient,
        demoTxnApi: DemoTransactionApi,
        cardId: string,
        adminToken: string,
        ecomPerTxn: number,
        testInfo: any,
        attachmentPrefix: string
    ): Promise<void> {
        let bal = await fetchFypCardPrepaidBalance(apiClient, cardId, adminToken);
        let n = 0;
        while (bal > 0) {
            n += 1;
            const amt = Math.min(bal, ecomPerTxn);
            const spendPayload = buildDemoTxnPayload(cardId, 'ECOM', amt.toString());
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: adminToken,
                payload: spendPayload,
                name: `${attachmentPrefix}-empty-${n}-req`,
            });
            const spendResponse = await demoTxnApi.performTransaction(spendPayload, adminToken);
            const spendBody = await safeParseBody(spendResponse);
            await attachJsonResponse(testInfo, {
                status: spendResponse.status(),
                headers: spendResponse.headers(),
                body: spendBody,
                name: `${attachmentPrefix}-empty-${n}-res`,
            });
            expect(spendBody?.rc).toBe('00');
            bal = await fetchFypCardPrepaidBalance(apiClient, cardId, adminToken);
        }
    }

    /**
     * Load card and attempt one more load beyond daily limit, expecting failure.
     */
    async function testDailyLoadLimit(
        request: any,
        testInfo: any,
        kycType: FypKycType,
        limits: { PER_TXN: number; DAILY: number },
        maxBalance: number,
        ecomPerTxn: number
    ) {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, kycType, undefined, testInfo);
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const dailyLimit = limits.DAILY;
        const perTxnLimit = limits.PER_TXN;

        console.log(`\n=== ${kycType} Daily Load Limit (₹${dailyLimit.toLocaleString()}) ===`);

        let totalDailyLoad = 0;

        // If daily limit > max balance, we need load-spend-backdate cycles
        if (dailyLimit > maxBalance) {
            const spendPerCycle = maxBalance;
            const loadsPerCycle = Math.ceil(maxBalance / perTxnLimit);
            const cycles = Math.ceil(dailyLimit / spendPerCycle);

            for (let cycle = 1; cycle <= cycles; cycle++) {
                await test.step(`Cycle ${cycle}/${cycles}: Load ₹${spendPerCycle.toLocaleString()}`, async () => {
                    for (let i = 1; i <= loadsPerCycle; i++) {
                        const remainingToday = dailyLimit - totalDailyLoad;
                        const chunk = Math.min(perTxnLimit, maxBalance - ((i - 1) * perTxnLimit), remainingToday);
                        if (chunk <= 0) break;

                        const loadPayload = {
                            cardId,
                            wallets: [{ walletId, amount: chunk.toString() }],
                            narration: `Cycle ${cycle} Load ${i}`,
                            refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
                        };
                        await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload: loadPayload, name: `cycle-${cycle}-load-${i}-req` });

                        const response = await apiClient.post('/issuance/v1/card/load', loadPayload, {
                            timeout: 60000,
                            headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
                        });
                        const body = await safeParseBody(response);
                        await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: `cycle-${cycle}-load-${i}-res` });

                        expect([200, 201, 202]).toContain(response.status());
                        totalDailyLoad += chunk;
                    }

                    // Spend to free up wallet balance (except last cycle)
                    if (cycle < cycles) {
                        const spendPayload = buildDemoTxnPayload(cardId, 'ECOM', spendPerCycle.toString());
                        await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: spendPayload, name: `cycle-${cycle}-spend-req` });

                        const spendResponse = await demoTxnApi.performTransaction(spendPayload, tokenDetails.token);
                        const spendBody = await safeParseBody(spendResponse);
                        await attachJsonResponse(testInfo, { status: spendResponse.status(), headers: spendResponse.headers(), body: spendBody, name: `cycle-${cycle}-spend-res` });

                        expect(spendBody?.rc).toBe('00');
                    }

                    console.log(`  Cycle ${cycle}: Total daily load = ₹${totalDailyLoad.toLocaleString()}`);
                });
            }
        } else {
            // Simple case: daily limit <= max balance, just load
            const iterations = Math.floor(dailyLimit / perTxnLimit);
            for (let i = 1; i <= iterations; i++) {
                await test.step(`Load ${i}/${iterations}`, async () => {
                    const payload = {
                        cardId,
                        wallets: [{ walletId, amount: perTxnLimit.toString() }],
                        narration: `Load ${i}`,
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
                    };
                    await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload, name: `load-${i}-req` });

                    const response = await apiClient.post('/issuance/v1/card/load', payload, {
                        timeout: 60000,
                        headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
                    });
                    const body = await safeParseBody(response);
                    await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: `load-${i}-res` });

                    expect([200, 201, 202]).toContain(response.status());
                    totalDailyLoad += perTxnLimit;
                });
            }

            // Load remaining amount if daily limit is not evenly divisible
            const remaining = dailyLimit - totalDailyLoad;
            if (remaining > 0) {
                await test.step(`Load remaining ₹${remaining.toLocaleString()}`, async () => {
                    const payload = {
                        cardId,
                        wallets: [{ walletId, amount: remaining.toString() }],
                        narration: 'Load remaining',
                        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
                    };
                    await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload, name: 'load-remaining-req' });

                    const response = await apiClient.post('/issuance/v1/card/load', payload, {
                        timeout: 60000,
                        headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
                    });
                    const body = await safeParseBody(response);
                    await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'load-remaining-res' });

                    expect([200, 201, 202]).toContain(response.status());
                    totalDailyLoad += remaining;
                });
            }
        }

        await test.step('Empty wallet via ECOM (else next load fails on max holding, not daily load cap)', async () => {
            await spendDownWalletViaEcom(
                apiClient,
                demoTxnApi,
                cardId,
                tokenDetails.token,
                ecomPerTxn,
                testInfo,
                `daily-load-${kycType}`
            );
        });

        await test.step('Attempt load over daily limit (should fail)', async () => {
            const overPayload = {
                cardId,
                wallets: [{ walletId, amount: perTxnLimit.toString() }],
                narration: 'Over daily limit',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
            };
            await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload: overPayload, name: 'daily-limit-fail-req' });

            const response = await apiClient.post('/issuance/v1/card/load', overPayload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'daily-limit-fail-res' });

            expect(response.status() >= 400 || body?.failedWallets > 0).toBeTruthy();
            expect(String(body?.message ?? '')).not.toMatch(/max holding amount exceeded/i);
            console.log('Daily load limit enforced');
        });
    }

    /**
     * Test daily channel limit: load (backdated) -> txns to daily cap -> extra txn fails.
     */
    async function testDailyChannelLimit(
        request: any,
        testInfo: any,
        kycType: FypKycType,
        channel: TxnType,
        channelLimits: { PER_TXN: number; DAILY: number },
        loadLimits: { PER_TXN: number },
        maxBalance: number
    ) {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, kycType, undefined, testInfo);
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        const dailyLimit = channelLimits.DAILY;
        const perTxnLimit = channelLimits.PER_TXN;

        console.log(`\n=== ${kycType} Daily ${channel} Limit (₹${dailyLimit.toLocaleString()}) ===`);

        let spent = 0;

        // Preload only if wallet can hold daily spend plus one per-txn for the final "over limit" attempt (chunked loads cannot exceed MAX_BALANCE).
        const canPreloadChannelAndOverTxn = dailyLimit + perTxnLimit <= maxBalance;
        if (canPreloadChannelAndOverTxn) {
            await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, dailyLimit + perTxnLimit, loadLimits.PER_TXN, true, 35 * 24, testInfo);

            const iterations = Math.ceil(dailyLimit / perTxnLimit);
            for (let i = 1; i <= iterations; i++) {
                const amt = Math.min(perTxnLimit, dailyLimit - spent);
                if (amt <= 0) break;
                await test.step(`${channel} Txn ${i}/${iterations} (₹${amt.toLocaleString()})`, async () => {
                    const txnPayload = buildDemoTxnPayload(cardId, channel, amt.toString());
                    await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: `${channel.toLowerCase()}-txn-${i}-req` });

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);
                    await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: `${channel.toLowerCase()}-txn-${i}-res` });

                    expect(txnBody?.rc).toBe('00');
                    spent += amt;
                    console.log(`  Spent: ₹${spent.toLocaleString()}`);
                });
            }
        } else {
            // Daily limit > max balance: load-spend cycles. Stagger load backdates when LOAD.MONTHLY equals channel MONTHLY
            // (else all loads land in one past month and the next load hits "Monthly … exceeded").
            const iterations = Math.ceil(dailyLimit / perTxnLimit);
            for (let i = 1; i <= iterations; i++) {
                const amt = Math.min(perTxnLimit, dailyLimit - spent);
                if (amt <= 0) break;
                await test.step(`Iteration ${i}/${iterations}: Load & ${channel} ₹${amt.toLocaleString()}`, async () => {
                    await loadFypCard(
                        apiClient, tokenDetails.token, cardId, walletId, amt, loadLimits.PER_TXN, true, 35 * 24, testInfo
                    );

                    const txnPayload = buildDemoTxnPayload(cardId, channel, amt.toString());
                    await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: `${channel.toLowerCase()}-txn-${i}-req` });

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
                    const txnBody = await safeParseBody(txnResponse);
                    await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: `${channel.toLowerCase()}-txn-${i}-res` });

                    expect(txnBody?.rc).toBe('00');
                    spent += amt;
                    console.log(`  Spent: ₹${spent.toLocaleString()}`);
                });
            }
        }

        const overLimitIdx = Math.ceil(dailyLimit / perTxnLimit) + 1;
        await test.step(`Negative : ${channel} Txn ${overLimitIdx} - over daily limit ₹${dailyLimit.toLocaleString()} (should fail)`, async () => {
            if (!canPreloadChannelAndOverTxn) {
                await loadFypCard(
                    apiClient, tokenDetails.token, cardId, walletId, perTxnLimit, loadLimits.PER_TXN, true, 35 * 24, testInfo
                );
            }

            const txnPayload = buildDemoTxnPayload(cardId, channel, perTxnLimit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: `${channel.toLowerCase()}-txn-${overLimitIdx}-req` });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: `${channel.toLowerCase()}-txn-${overLimitIdx}-res` });

            expect(txnBody?.rc).not.toBe('00');
            console.log(`Daily ${channel} limit enforced at txn ${overLimitIdx} (rc=${txnBody?.rc})`);
        });
    }

    // ──────────────────── FULL_KYC ────────────────────

    test(`Positive : FULL KYC daily load limit (₹${FYP_LIMITS.FULL_KYC.LOAD.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyLoadLimit(
            request,
            testInfo,
            'FYP_FULL_KYC',
            FYP_LIMITS.FULL_KYC.LOAD,
            FYP_LIMITS.FULL_KYC.MAX_BALANCE,
            FYP_LIMITS.FULL_KYC.ECOM.PER_TXN
        );
    });

    test(`Positive : FULL KYC daily POS limit (₹${FYP_LIMITS.FULL_KYC.POS.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyChannelLimit(request, testInfo, 'FYP_FULL_KYC', 'POS', FYP_LIMITS.FULL_KYC.POS, FYP_LIMITS.FULL_KYC.LOAD, FYP_LIMITS.FULL_KYC.MAX_BALANCE);
    });

    test(`Positive : FULL KYC daily ECOM limit (₹${FYP_LIMITS.FULL_KYC.ECOM.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyChannelLimit(request, testInfo, 'FYP_FULL_KYC', 'ECOM', FYP_LIMITS.FULL_KYC.ECOM, FYP_LIMITS.FULL_KYC.LOAD, FYP_LIMITS.FULL_KYC.MAX_BALANCE);
    });

    test(`Positive : FULL KYC daily TAP limit (₹${FYP_LIMITS.FULL_KYC.TAP.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyChannelLimit(request, testInfo, 'FYP_FULL_KYC', 'TAP', FYP_LIMITS.FULL_KYC.TAP, FYP_LIMITS.FULL_KYC.LOAD, FYP_LIMITS.FULL_KYC.MAX_BALANCE);
    });

    test.skip(`Negative : FULL KYC daily ATM - channel disabled`, async () => {
        // ATM is disabled for FULL_KYC in FYP. Enable this test when ATM is enabled.
    });

    // ──────────────────── EKYC ────────────────────

    test(`Positive : EKYC daily load limit (₹${FYP_LIMITS.EKYC.LOAD.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyLoadLimit(
            request,
            testInfo,
            'FYP_EKYC',
            FYP_LIMITS.EKYC.LOAD,
            FYP_LIMITS.EKYC.MAX_BALANCE,
            FYP_LIMITS.EKYC.ECOM.PER_TXN
        );
    });

    test(`Positive : EKYC daily POS limit (₹${FYP_LIMITS.EKYC.POS.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyChannelLimit(request, testInfo, 'FYP_EKYC', 'POS', FYP_LIMITS.EKYC.POS, FYP_LIMITS.EKYC.LOAD, FYP_LIMITS.EKYC.MAX_BALANCE);
    });

    test(`Positive : EKYC daily ECOM limit (₹${FYP_LIMITS.EKYC.ECOM.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyChannelLimit(request, testInfo, 'FYP_EKYC', 'ECOM', FYP_LIMITS.EKYC.ECOM, FYP_LIMITS.EKYC.LOAD, FYP_LIMITS.EKYC.MAX_BALANCE);
    });

    test(`Positive : EKYC daily TAP limit (₹${FYP_LIMITS.EKYC.TAP.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyChannelLimit(request, testInfo, 'FYP_EKYC', 'TAP', FYP_LIMITS.EKYC.TAP, FYP_LIMITS.EKYC.LOAD, FYP_LIMITS.EKYC.MAX_BALANCE);
    });

    test.skip(`Negative : EKYC daily ATM - channel disabled`, async () => {
        // ATM is disabled for EKYC in FYP. Enable this test when ATM is enabled.
    });

    // ──────────────────── MIN_KYC ────────────────────

    test(`Positive : MIN KYC daily load limit (₹${FYP_LIMITS.MIN_KYC.LOAD.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyLoadLimit(
            request,
            testInfo,
            'FYP_MINIMUM',
            FYP_LIMITS.MIN_KYC.LOAD,
            FYP_LIMITS.MIN_KYC.MAX_BALANCE,
            FYP_LIMITS.MIN_KYC.ECOM.PER_TXN
        );
    });

    test(`Positive : MIN KYC daily POS limit (₹${FYP_LIMITS.MIN_KYC.POS.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyChannelLimit(request, testInfo, 'FYP_MINIMUM', 'POS', FYP_LIMITS.MIN_KYC.POS, FYP_LIMITS.MIN_KYC.LOAD, FYP_LIMITS.MIN_KYC.MAX_BALANCE);
    });

    test(`Positive : MIN KYC daily ECOM limit (₹${FYP_LIMITS.MIN_KYC.ECOM.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyChannelLimit(request, testInfo, 'FYP_MINIMUM', 'ECOM', FYP_LIMITS.MIN_KYC.ECOM, FYP_LIMITS.MIN_KYC.LOAD, FYP_LIMITS.MIN_KYC.MAX_BALANCE);
    });

    test(`Positive : MIN KYC daily TAP limit (₹${FYP_LIMITS.MIN_KYC.TAP.DAILY.toLocaleString()})`, async ({ request }, testInfo) => {
        await testDailyChannelLimit(request, testInfo, 'FYP_MINIMUM', 'TAP', FYP_LIMITS.MIN_KYC.TAP, FYP_LIMITS.MIN_KYC.LOAD, FYP_LIMITS.MIN_KYC.MAX_BALANCE);
    });

    test.skip(`Negative : MIN KYC daily ATM - not allowed`, async () => {
        // ATM is not allowed for MIN_KYC in FYP.
    });
});
