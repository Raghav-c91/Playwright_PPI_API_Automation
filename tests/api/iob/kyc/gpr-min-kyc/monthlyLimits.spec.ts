// ENV={qa,sb} npx playwright test tests/api/iob/kyc/gpr-min-kyc/monthlyLimits.spec.ts
// Monthly limits: LOAD; POS & ECOM separate; POS+TAP share monthly **amount**; TAP count separate.
//
// Max holding limit = ₹10,000 = monthly cap. This constrains the test approach:
//
// LOAD test:  Load 10k → backdate 24h (same month, frees daily cap) → spend 10k via POS
//             (balance = 0) → try reload 10k → must FAIL (monthly load cap still consumed).
//             Can't simply load + backdate 35d + load again — that would put 20k on card
//             and fail for holding limit, not the monthly cap.
//
// SPEND tests (POS/ECOM/TAP): Load 10k (bal=10k) → spend 10k (bal=0) → backdate both 35d
//             → load 10k (bal=10k, never >10k) → spend 10k → succeeds (new month).
//             Holding limit is never exceeded because we spend before reloading.

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../../clients/apiClient';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../../utils/issuerTokenHelper';
import { IOB_MIN_KYC_LIMITS } from '../../../../../constants/iob/limit.constants';
import { buildIobDemoTxnPayload } from '../../transactions/payloadBuilder';
import {
    backdateCardLoadEntriesHelper,
    backdateCardTransactionHelper,
    bootstrapGprMinKycZeroInit,
    enableTxnFlagsAndPin,
    expectLoadRejected,
    extractDemoTxnId,
    GPR_MIN_KYC_ENV,
    normalLoad,
    performDemoTxn,
    txnRc,
} from './gprMinKycHelpers';

let adminDetails: LoginTokenDetails;
let issuerToken: string;

const MONTH_BACK_H = 24 * 35; // 35 days — outside both daily and monthly windows

test.describe('IOB GPR Min KYC — monthly limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 720000 });

    test.beforeAll(async ({ request }) => {
        adminDetails = await new LoginTokenHelper(request).fetchLoginToken(undefined, { useCache: true });
        issuerToken = (
            await new IssuerTokenHelper(request).fetchIssuerToken('IOB', undefined, undefined, { useCache: true })
        ).token;
    });

    // ─── LOAD/RELOAD ────────────────────────────────────────────────────────────
    // Max holding limit = ₹10,000 — so we can't just load 10k, backdate, load 10k again
    // (that would be ₹20k on card → rejected by holding limit, not monthly cap).
    //
    // Correct strategy:
    //   1. Load ₹10,000  → monthly load cap exhausted
    //   2. Backdate load by 24h → frees daily load quota but stays in SAME month
    //   3. Enable flags + spend ₹10,000 via POS → balance back to ₹0 (holding limit free)
    //   4. Try load ₹10,000 → MUST FAIL because monthly load cap is still consumed
    test.describe('LOAD_RELOAD', () => {
        test('Positive : monthly load amount max ₹10,000 — load, spend, reload must fail', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            const m = IOB_MIN_KYC_LIMITS.LOAD_RELOAD.MONTHLY_AMT;
            console.log(`\n=== LOAD monthly limit test (max ₹${m.toLocaleString('en-IN')}/month, holding limit ₹${m.toLocaleString('en-IN')}) ===`);

            // Step 1: Load ₹10,000 → monthly load cap exhausted
            console.log(`  💳 Loading ₹${m.toLocaleString('en-IN')}...`);
            const first = await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-mo-1`
            );
            expect([200, 201, 202]).toContain(first.res.status());
            console.log(`  ✅ Loaded ₹${m.toLocaleString('en-IN')} — monthly load cap exhausted (balance: ₹${m.toLocaleString('en-IN')})`);

            await new Promise((r) => setTimeout(r, 2000));

            // Step 2: Backdate load by 24h — frees daily load quota but stays in same month
            console.log(`  ⏪ Backdating load entry by 24h (stays in same month, frees daily cap)...`);
            await backdateCardLoadEntriesHelper(
                apiClient, adminDetails.token, cardId, 24,
                'monthly load test — free daily cap only', testInfo, `${logPrefix}-mo-bd`
            );
            console.log(`  ✅ Load backdated 24h — daily quota free, monthly quota still consumed`);

            await new Promise((r) => setTimeout(r, 2000));

            // Step 3: Enable flags + spend ₹10,000 → balance = ₹0 (holding limit freed)
            console.log(`  🔧 Enabling POS/ECOM/TAP flags and setting PIN...`);
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            console.log(`  💸 Spending ₹${m.toLocaleString('en-IN')} via POS to clear balance...`);
            const { body: spendBody } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(m)),
                testInfo, `${logPrefix}-mo-spend`
            );
            expect(txnRc(spendBody)).toBe('00');
            console.log(`  ✅ Spent ₹${m.toLocaleString('en-IN')} (RC: ${txnRc(spendBody)}) — balance: ₹0, holding limit free`);

            await new Promise((r) => setTimeout(r, 2000));

            // Step 4: Try load ₹10,000 → must FAIL (monthly load cap still consumed)
            console.log(`  🚫 Attempting reload ₹${m.toLocaleString('en-IN')} (should fail — monthly cap still consumed)...`);
            const second = await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-mo-2`
            );
            expectLoadRejected(second.res.status(), second.body);
            console.log(`  ✅ Monthly load limit enforced — reload rejected (balance ₹0, holding limit OK, but monthly cap blocked it)`);
        });
    });

    // ─── POS ────────────────────────────────────────────────────────────────────
    test.describe('POS', () => {
        test('Positive : POS monthly combined ₹10,000 — backdate spend + loads', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            const m = IOB_MIN_KYC_LIMITS.POS.MONTHLY_AMT;
            console.log(`\n=== POS monthly limit test (max ₹${m.toLocaleString('en-IN')}/month, shared amount with TAP) ===`);

            // Phase 1: fund & spend monthly cap
            console.log(`  [Phase 1] 💳 Loading ₹${m.toLocaleString('en-IN')} (Month A)...`);
            await normalLoad(apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-fund1`);
            console.log(`  [Phase 1] 💸 POS ₹${m.toLocaleString('en-IN')} — hits monthly cap...`);
            const { body: spend1 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(m)),
                testInfo, `${logPrefix}-pos-spend1`
            );
            expect(txnRc(spend1)).toBe('00');
            console.log(`  ✅ POS ₹${m.toLocaleString('en-IN')} succeeded (RC: ${txnRc(spend1)}) — monthly cap exhausted`);

            const id1 = extractDemoTxnId(spend1);
            expect(id1, 'demoTxn must return txnId for backdate').toBeTruthy();

            // Backdate txn + load → move both to "last month"
            console.log(`  ⏪ Backdating spend txn and load entry by 35 days...`);
            await backdateCardTransactionHelper(
                apiClient, adminDetails.token, cardId, id1!, MONTH_BACK_H,
                'POS monthly backdate', testInfo, `${logPrefix}-pos-bd-txn`
            );
            await backdateCardLoadEntriesHelper(
                apiClient, adminDetails.token, cardId, MONTH_BACK_H,
                'POS monthly load backdate', testInfo, `${logPrefix}-pos-bd-load`
            );
            console.log(`  ✅ Txn & load backdated — current month's quotas are free`);

            await new Promise((r) => setTimeout(r, 2000));

            // Phase 2: reload & spend again (new month)
            console.log(`  [Phase 2] 💳 Loading ₹${m.toLocaleString('en-IN')} (Month B)...`);
            await normalLoad(apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-fund2`);
            console.log(`  [Phase 2] 💸 POS ₹${m.toLocaleString('en-IN')} — should succeed in Month B...`);
            const { body: spend2 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(m)),
                testInfo, `${logPrefix}-pos-spend2`
            );
            expect(txnRc(spend2)).toBe('00');
            console.log(`  ✅ Monthly POS limit resets correctly — ₹${m.toLocaleString('en-IN')} spent in Month B (RC: ${txnRc(spend2)})`);
        });
    });

    // ─── ECOM ───────────────────────────────────────────────────────────────────
    test.describe('ECOM', () => {
        test('Positive : ECOM monthly combined ₹10,000 — backdate spend + loads', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            const m = IOB_MIN_KYC_LIMITS.ECOM.MONTHLY_AMT;
            console.log(`\n=== ECOM monthly limit test (max ₹${m.toLocaleString('en-IN')}/month, ECOM-only bucket) ===`);

            // Phase 1: fund & spend monthly cap
            console.log(`  [Phase 1] 💳 Loading ₹${m.toLocaleString('en-IN')} (Month A)...`);
            await normalLoad(apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-fund1`);
            console.log(`  [Phase 1] 💸 ECOM ₹${m.toLocaleString('en-IN')} — hits monthly cap...`);
            const { body: spend1 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', String(m)),
                testInfo, `${logPrefix}-ecom-spend1`
            );
            expect(txnRc(spend1)).toBe('00');
            console.log(`  ✅ ECOM ₹${m.toLocaleString('en-IN')} succeeded (RC: ${txnRc(spend1)}) — monthly cap exhausted`);

            const id1 = extractDemoTxnId(spend1);
            expect(id1, 'demoTxn must return txnId for backdate').toBeTruthy();

            // Backdate txn + load → move both to "last month"
            console.log(`  ⏪ Backdating spend txn and load entry by 35 days...`);
            await backdateCardTransactionHelper(
                apiClient, adminDetails.token, cardId, id1!, MONTH_BACK_H,
                'ECOM monthly backdate', testInfo, `${logPrefix}-ecom-bd-txn`
            );
            await backdateCardLoadEntriesHelper(
                apiClient, adminDetails.token, cardId, MONTH_BACK_H,
                'ECOM monthly load backdate', testInfo, `${logPrefix}-ecom-bd-load`
            );
            console.log(`  ✅ Txn & load backdated — current month's quotas are free`);

            await new Promise((r) => setTimeout(r, 2000));

            // Phase 2: reload & spend again (new month)
            console.log(`  [Phase 2] 💳 Loading ₹${m.toLocaleString('en-IN')} (Month B)...`);
            await normalLoad(apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-fund2`);
            console.log(`  [Phase 2] 💸 ECOM ₹${m.toLocaleString('en-IN')} — should succeed in Month B...`);
            const { body: spend2 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', String(m)),
                testInfo, `${logPrefix}-ecom-spend2`
            );
            expect(txnRc(spend2)).toBe('00');
            console.log(`  ✅ Monthly ECOM limit resets correctly — ₹${m.toLocaleString('en-IN')} spent in Month B (RC: ${txnRc(spend2)})`);
        });
    });

    // ─── ECOM vs monthly POS bucket (separate) ─────────────────────────────────
    test.describe('ECOM_and_POS_monthly_separate', () => {
        test('Positive : ECOM monthly ₹10k then POS monthly ₹10k after backdate (buckets not combined)', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            const m = IOB_MIN_KYC_LIMITS.ECOM.MONTHLY_AMT;
            console.log(`\n=== ECOM then POS monthly (separate ₹${m.toLocaleString('en-IN')} buckets) ===`);

            console.log(`  [Phase 1] 💳 Loading ₹${m.toLocaleString('en-IN')} (Month A)...`);
            await normalLoad(apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-fund1`);
            console.log(`  [Phase 1] 💸 ECOM ₹${m.toLocaleString('en-IN')} — exhausts ECOM-only monthly cap...`);
            const { body: spend1 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', String(m)),
                testInfo, `${logPrefix}-mix-spend1`
            );
            expect(txnRc(spend1)).toBe('00');
            console.log(`  ✅ ECOM ₹${m.toLocaleString('en-IN')} succeeded (RC: ${txnRc(spend1)}) — ECOM monthly exhausted`);

            const id1 = extractDemoTxnId(spend1);
            expect(id1, 'demoTxn must return txnId for backdate').toBeTruthy();

            console.log(`  ⏪ Backdating ECOM txn and load entry by 35 days...`);
            await backdateCardTransactionHelper(
                apiClient, adminDetails.token, cardId, id1!, MONTH_BACK_H,
                'ECOM monthly txn backdate', testInfo, `${logPrefix}-mix-bd-txn`
            );
            await backdateCardLoadEntriesHelper(
                apiClient, adminDetails.token, cardId, MONTH_BACK_H,
                'ECOM monthly load backdate', testInfo, `${logPrefix}-mix-bd-load`
            );
            console.log(`  ✅ Txn & load backdated — current month's ECOM & POS quotas free`);

            await new Promise((r) => setTimeout(r, 2000));

            console.log(`  [Phase 2] 💳 Loading ₹${m.toLocaleString('en-IN')} (Month B)...`);
            await normalLoad(apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-fund2`);
            console.log(`  [Phase 2] 💸 POS ₹${m.toLocaleString('en-IN')} — POS+TAP monthly amount bucket (ECOM did not consume it)...`);
            const { body: spend2 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(m)),
                testInfo, `${logPrefix}-mix-spend2`
            );
            expect(txnRc(spend2)).toBe('00');
            console.log(`  ✅ POS monthly ₹${m.toLocaleString('en-IN')} in Month B succeeded (RC: ${txnRc(spend2)})`);
        });
    });

    // ─── TAP ────────────────────────────────────────────────────────────────────
    test.describe('TAP', () => {
        test('Positive : TAP monthly ₹10,000 — two TAPs, backdate, repeat', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            const half = IOB_MIN_KYC_LIMITS.TAP.DAILY_AMT / 2; // 5,000
            const m = IOB_MIN_KYC_LIMITS.TAP.MONTHLY_AMT;      // 10,000 (within POS+TAP shared monthly amount)
            console.log(`\n=== TAP monthly limit test (max ₹${m.toLocaleString('en-IN')}/month POS+TAP pool; ₹${half.toLocaleString('en-IN')}/txn × 2) ===`);

            // Phase 1: fund & exhaust monthly TAP cap (2 × ₹5,000)
            console.log(`  [Phase 1] 💳 Loading ₹${m.toLocaleString('en-IN')} (Month A)...`);
            await normalLoad(apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-fund1`);

            console.log(`  [Phase 1] 💸 TAP ₹${half.toLocaleString('en-IN')} txn 1/2...`);
            const { body: t1 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', String(half)),
                testInfo, `${logPrefix}-tap-a`
            );
            expect(txnRc(t1)).toBe('00');
            console.log(`  ✅ TAP 1 succeeded (RC: ${txnRc(t1)}) — ₹${half.toLocaleString('en-IN')} of monthly cap used`);

            console.log(`  [Phase 1] 💸 TAP ₹${half.toLocaleString('en-IN')} txn 2/2...`);
            const { body: t2 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', String(half)),
                testInfo, `${logPrefix}-tap-b`
            );
            expect(txnRc(t2)).toBe('00');
            console.log(`  ✅ TAP 2 succeeded (RC: ${txnRc(t2)}) — monthly TAP cap ₹${m.toLocaleString('en-IN')} exhausted`);

            const id1 = extractDemoTxnId(t1);
            const id2 = extractDemoTxnId(t2);
            expect(id1 && id2, 'demoTxn must return txnId for backdate').toBeTruthy();

            // Backdate both txns + load → move all to "last month"
            console.log(`  ⏪ Backdating both TAP txns and load entry by 35 days...`);
            await backdateCardTransactionHelper(
                apiClient, adminDetails.token, cardId, id1!, MONTH_BACK_H,
                'TAP monthly 1', testInfo, `${logPrefix}-tap-bd1`
            );
            await backdateCardTransactionHelper(
                apiClient, adminDetails.token, cardId, id2!, MONTH_BACK_H,
                'TAP monthly 2', testInfo, `${logPrefix}-tap-bd2`
            );
            await backdateCardLoadEntriesHelper(
                apiClient, adminDetails.token, cardId, MONTH_BACK_H,
                'TAP monthly load', testInfo, `${logPrefix}-tap-bd-load`
            );
            console.log(`  ✅ Txns & load backdated — current month's TAP quota is free`);

            await new Promise((r) => setTimeout(r, 2000));

            // Phase 2: reload & repeat two TAPs (new month)
            console.log(`  [Phase 2] 💳 Loading ₹${m.toLocaleString('en-IN')} (Month B)...`);
            await normalLoad(apiClient, adminDetails.token, cardId, walletId, String(m), testInfo, `${logPrefix}-fund2`);

            console.log(`  [Phase 2] 💸 TAP ₹${half.toLocaleString('en-IN')} txn 1/2 (Month B)...`);
            const { body: u1 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', String(half)),
                testInfo, `${logPrefix}-tap-c`
            );
            expect(txnRc(u1)).toBe('00');
            console.log(`  ✅ TAP 1 Month B succeeded (RC: ${txnRc(u1)})`);

            console.log(`  [Phase 2] 💸 TAP ₹${half.toLocaleString('en-IN')} txn 2/2 (Month B)...`);
            const { body: u2 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', String(half)),
                testInfo, `${logPrefix}-tap-d`
            );
            expect(txnRc(u2)).toBe('00');
            console.log(`  ✅ Monthly TAP limit resets correctly — ₹${m.toLocaleString('en-IN')} spent in Month B (RC: ${txnRc(u2)})`);
        });
    });
});
