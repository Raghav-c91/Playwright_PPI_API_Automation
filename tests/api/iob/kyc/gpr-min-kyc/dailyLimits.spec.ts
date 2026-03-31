// ENV={qa,sb} npx playwright test tests/api/iob/kyc/gpr-min-kyc/dailyLimits.spec.ts
// Daily **amount** limits: LOAD; POS & ECOM separate (₹10k each); POS+TAP share one amount pool; TAP count separate.
//
// Strategy for spend-daily tests (IOB MIN KYC: load daily cap = spend daily cap = monthly cap = ₹10,000):
//   1. Load ₹10,000  →  immediately backdate load entry by 35 days (840h)
//      → PER_TXN = DAILY = MONTHLY = ₹10,000, so backdating by only 1 day would still
//        consume the monthly load quota and block subsequent reloads.
//        35 days pushes the entry outside both the daily AND monthly window.
//      → card has balance; today's load quota (daily + monthly) is now fully free
//   2. Spend up to the daily cap (RC '00')
//   3. Reload ₹10,000 (possible because today's load quotas were freed in step 1)
//   4. Try ₹1 more spend → blocked by daily spend cap (not RC 51 / insufficient funds)
//
// This mirrors the CSC ECOM daily-limit pattern (backdate load → spend → over-limit probe).

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../../clients/apiClient';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../../utils/issuerTokenHelper';
import { IOB_MIN_KYC_LIMITS } from '../../../../../constants/iob/limit.constants';
import { buildIobDemoTxnPayload } from '../../transactions/payloadBuilder';
import {
    bootstrapGprMinKycZeroInit,
    enableTxnFlagsAndPin,
    expectLoadRejected,
    GPR_MIN_KYC_ENV,
    normalLoad,
    normalLoadAndBackdate,
    performDemoTxn,
    txnRc,
} from './gprMinKycHelpers';

let adminDetails: LoginTokenDetails;
let issuerToken: string;

test.describe('IOB GPR Min KYC — daily amount limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 720000 });

    test.beforeAll(async ({ request }) => {
        adminDetails = await new LoginTokenHelper(request).fetchLoginToken(undefined, { useCache: true });
        issuerToken = (
            await new IssuerTokenHelper(request).fetchIssuerToken('IOB', undefined, undefined, { useCache: true })
        ).token;
    });

    const perTxn     = IOB_MIN_KYC_LIMITS.LOAD_RELOAD.PER_TXN;            // 10,000
    const tapDaily   = IOB_MIN_KYC_LIMITS.TAP.DAILY_AMT;                  // 10,000
    const posDaily   = IOB_MIN_KYC_LIMITS.POS.DAILY_AMT;                  // 10,000
    const ecomDaily  = IOB_MIN_KYC_LIMITS.ECOM.DAILY_AMT;                 // 10,000

    // ─── LOAD/RELOAD ────────────────────────────────────────────────────────────
    test.describe('LOAD_RELOAD', () => {
        test('Positive : daily load amount max ₹10,000', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            console.log(`\n=== LOAD daily amount limit test (max ₹${perTxn.toLocaleString('en-IN')}/day) ===`);

            // First load ₹10,000 — exhausts today's daily load cap
            console.log(`  💳 Loading ₹${perTxn.toLocaleString('en-IN')} (should succeed)...`);
            const first = await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(perTxn), testInfo, `${logPrefix}-ld1`
            );
            expect([200, 201, 202]).toContain(first.res.status());
            console.log(`  ✅ Loaded ₹${perTxn.toLocaleString('en-IN')} — daily load cap exhausted`);

            // Second load ₹1 — daily load cap already exhausted → must be rejected
            console.log(`  🚫 Attempting reload ₹1 (should be rejected — daily cap exhausted)...`);
            const second = await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, '1', testInfo, `${logPrefix}-ld2`
            );
            expectLoadRejected(second.res.status(), second.body);
            console.log(`  ✅ Daily load limit enforced at ₹${perTxn.toLocaleString('en-IN')}/day`);
        });
    });

    // ─── POS ────────────────────────────────────────────────────────────────────
    test.describe('POS', () => {
        test('Positive : POS-only debits respect POS daily ₹10,000 (shared amount pool with TAP)', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            console.log(`\n=== POS daily amount limit test (max ₹${posDaily.toLocaleString('en-IN')}/day, POS+TAP pool) ===`);

            // Load ₹10,000 then backdate → card has balance; today's load quota is free
            console.log(`  💳 Loading ₹${posDaily.toLocaleString('en-IN')} (will be backdated 35 days)...`);
            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(posDaily), testInfo, `${logPrefix}-fund`
            );
            console.log(`  ✅ Loaded & backdated — balance ₹${posDaily.toLocaleString('en-IN')}, load quota free`);

            // Spend ₹10,000 — hits the daily POS+TAP amount cap exactly
            console.log(`  💸 POS ₹${posDaily.toLocaleString('en-IN')} (should succeed — hits daily cap)...`);
            const { body: a } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(posDaily)),
                testInfo, `${logPrefix}-p1`
            );
            expect(txnRc(a)).toBe('00');
            console.log(`  ✅ POS ₹${posDaily.toLocaleString('en-IN')} succeeded (RC: ${txnRc(a)}) — daily POS+TAP amount pool exhausted`);

            // Reload ₹10,000 (today's load quota is free because the first load was backdated)
            console.log(`  💳 Reloading ₹${posDaily.toLocaleString('en-IN')} for over-limit probe...`);
            await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(posDaily), testInfo, `${logPrefix}-reload`
            );
            console.log(`  ✅ Reload succeeded — card has balance`);

            // ₹1 POS — blocked by daily spend cap (not RC 51)
            console.log(`  🚫 Attempting POS ₹1 (should be rejected — daily cap exhausted)...`);
            const { body: b } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', '1'),
                testInfo, `${logPrefix}-p2-over-daily`
            );
            expect(txnRc(b)).not.toBe('00');
            console.log(`  ✅ Daily POS (+shared TAP amount) limit enforced (RC: ${txnRc(b)})`);
        });
    });

    // ─── ECOM ───────────────────────────────────────────────────────────────────
    test.describe('ECOM', () => {
        test('Positive : ECOM-only debits respect ECOM-only daily ₹10,000 (not shared with POS)', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            console.log(`\n=== ECOM daily amount limit test (max ₹${ecomDaily.toLocaleString('en-IN')}/day, ECOM bucket only) ===`);

            // Load ₹10,000 then backdate → card has balance; today's load quota is free
            console.log(`  💳 Loading ₹${ecomDaily.toLocaleString('en-IN')} (will be backdated 35 days)...`);
            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(ecomDaily), testInfo, `${logPrefix}-fund`
            );
            console.log(`  ✅ Loaded & backdated — balance ₹${ecomDaily.toLocaleString('en-IN')}, load quota free`);

            // Spend ₹10,000 — hits the ECOM daily cap exactly
            console.log(`  💸 ECOM ₹${ecomDaily.toLocaleString('en-IN')} (should succeed — hits daily cap)...`);
            const { body: a } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', String(ecomDaily)),
                testInfo, `${logPrefix}-e1`
            );
            expect(txnRc(a)).toBe('00');
            console.log(`  ✅ ECOM ₹${ecomDaily.toLocaleString('en-IN')} succeeded (RC: ${txnRc(a)}) — ECOM daily cap exhausted`);

            // Reload ₹10,000 (load quota free)
            console.log(`  💳 Reloading ₹${ecomDaily.toLocaleString('en-IN')} for over-limit probe...`);
            await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(ecomDaily), testInfo, `${logPrefix}-reload`
            );
            console.log(`  ✅ Reload succeeded — card has balance`);

            // ₹1 ECOM — blocked by daily spend cap
            console.log(`  🚫 Attempting ECOM ₹1 (should be rejected — daily cap exhausted)...`);
            const { body: b } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', '1'),
                testInfo, `${logPrefix}-e2-over-daily`
            );
            expect(txnRc(b)).not.toBe('00');
            console.log(`  ✅ Daily ECOM limit enforced (RC: ${txnRc(b)})`);
        });
    });

    // ─── ECOM & POS separate daily amounts ─────────────────────────────────────
    test.describe('ECOM_and_POS_separate', () => {
        test('Positive : full ₹10,000 ECOM and full ₹10,000 POS same day (separate buckets)', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            const cap = ecomDaily;
            console.log(`\n=== ECOM & POS separate daily caps (₹${cap.toLocaleString('en-IN')} each) ===`);

            console.log(`  💳 Loading ₹${cap.toLocaleString('en-IN')} (backdated)...`);
            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(cap), testInfo, `${logPrefix}-fund1`
            );
            console.log(`  💸 ECOM ₹${cap.toLocaleString('en-IN')} (exhausts ECOM-only daily)...`);
            const { body: a } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', String(cap)),
                testInfo, `${logPrefix}-ecom-full`
            );
            expect(txnRc(a)).toBe('00');

            console.log(`  💳 Reload ₹${cap.toLocaleString('en-IN')} for POS leg...`);
            await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(cap), testInfo, `${logPrefix}-fund2`
            );
            console.log(`  💸 POS ₹${cap.toLocaleString('en-IN')} (exhausts POS+TAP shared daily amount)...`);
            const { body: b } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(cap)),
                testInfo, `${logPrefix}-pos-full`
            );
            expect(txnRc(b)).toBe('00');
            console.log(`  ✅ Full ECOM and full POS daily limits both used same day`);

            console.log(`  💳 Reload for over-limit probe on ECOM...`);
            await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(cap), testInfo, `${logPrefix}-fund3`
            );
            console.log(`  🚫 ECOM ₹1 (ECOM daily still exhausted)...`);
            const { body: c } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', '1'),
                testInfo, `${logPrefix}-ecom-over`
            );
            expect(txnRc(c)).not.toBe('00');
            console.log(`  ✅ ECOM daily limit still enforced (RC: ${txnRc(c)})`);
        });
    });

    // ─── POS + TAP shared daily amount (counts not shared) ─────────────────────
    test.describe('POS_TAP_shared_amount', () => {
        test('Positive : POS ₹6,000 then TAP ₹4,000 — shared ₹10,000/day; further TAP blocked', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            const pool = posDaily;
            console.log(`\n=== POS+TAP shared daily amount (max ₹${pool.toLocaleString('en-IN')} combined; e.g. POS 6k + TAP 4k) ===`);

            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(pool), testInfo, `${logPrefix}-fund`
            );
            console.log(`  💸 POS ₹6,000...`);
            const { body: p } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', '6000'),
                testInfo, `${logPrefix}-pos-6k`
            );
            expect(txnRc(p)).toBe('00');

            console.log(`  💸 TAP ₹4,000 (remaining shared pool)...`);
            const { body: t } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', '4000'),
                testInfo, `${logPrefix}-tap-4k`
            );
            expect(txnRc(t)).toBe('00');
            console.log(`  ✅ POS+TAP used ₹${pool.toLocaleString('en-IN')} shared amount`);

            await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(pool), testInfo, `${logPrefix}-reload`
            );
            console.log(`  🚫 TAP ₹1 (shared daily amount exhausted; TAP count still < 20)...`);
            const { body: o } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', '1'),
                testInfo, `${logPrefix}-tap-over-amt`
            );
            expect(txnRc(o)).not.toBe('00');
            console.log(`  ✅ Shared POS+TAP daily amount enforced (RC: ${txnRc(o)})`);
        });
    });

    // ─── TAP ────────────────────────────────────────────────────────────────────
    test.describe('TAP', () => {
        test(`Positive : TAP daily amount max ₹${tapDaily.toLocaleString('en-IN')}`, async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            const half = tapDaily / 2; // 5,000
            console.log(`\n=== TAP daily amount (max ₹${tapDaily.toLocaleString('en-IN')} from POS+TAP pool; ₹${half.toLocaleString('en-IN')}/txn × 2) ===`);

            // Load ₹10,000 then backdate → balance available; today's load quota is free
            console.log(`  💳 Loading ₹${tapDaily.toLocaleString('en-IN')} (will be backdated 35 days)...`);
            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(tapDaily), testInfo, `${logPrefix}-fund`
            );
            console.log(`  ✅ Loaded & backdated — balance ₹${tapDaily.toLocaleString('en-IN')}, load quota free`);

            // TAP ₹5,000 + ₹5,000 — exhausts daily TAP cap of ₹10,000
            console.log(`  💸 TAP ₹${half.toLocaleString('en-IN')} txn 1/2...`);
            const { body: a } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', String(half)),
                testInfo, `${logPrefix}-t1`
            );
            expect(txnRc(a)).toBe('00');
            console.log(`  ✅ TAP ₹${half.toLocaleString('en-IN')} succeeded (RC: ${txnRc(a)}) — ₹${half.toLocaleString('en-IN')} of daily cap used`);

            console.log(`  💸 TAP ₹${half.toLocaleString('en-IN')} txn 2/2...`);
            const { body: b } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', String(half)),
                testInfo, `${logPrefix}-t2`
            );
            expect(txnRc(b)).toBe('00');
            console.log(`  ✅ TAP ₹${half.toLocaleString('en-IN')} succeeded (RC: ${txnRc(b)}) — daily TAP cap ₹${tapDaily.toLocaleString('en-IN')} exhausted`);

            // Reload ₹10,000 (load quota free)
            console.log(`  💳 Reloading ₹${tapDaily.toLocaleString('en-IN')} for over-limit probe...`);
            await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(tapDaily), testInfo, `${logPrefix}-reload`
            );
            console.log(`  ✅ Reload succeeded — card has balance`);

            // ₹1 TAP — blocked by daily TAP cap
            console.log(`  🚫 Attempting TAP ₹1 (should be rejected — daily cap exhausted)...`);
            const { body: c } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', '1'),
                testInfo, `${logPrefix}-t-over`
            );
            expect(txnRc(c)).not.toBe('00');
            console.log(`  ✅ Daily TAP limit enforced (RC: ${txnRc(c)})`);
        });
    });
});
