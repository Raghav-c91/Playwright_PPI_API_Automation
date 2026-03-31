// ENV={qa,sb} npx playwright test tests/api/iob/kyc/gpr-min-kyc/perTransaction.spec.ts
// Per-txn caps: LOAD; POS & ECOM separate ₹10k each; TAP ₹5k; POS+TAP share ₹10k amount pool.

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

test.describe('IOB GPR Min KYC — per-transaction limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 720000 });

    test.beforeAll(async ({ request }) => {
        adminDetails = await new LoginTokenHelper(request).fetchLoginToken(undefined, { useCache: true });
        issuerToken = (
            await new IssuerTokenHelper(request).fetchIssuerToken('IOB', undefined, undefined, { useCache: true })
        ).token;
    });

    const posCap  = IOB_MIN_KYC_LIMITS.POS.PER_TXN;                // 10,000
    const ecomCap = IOB_MIN_KYC_LIMITS.ECOM.PER_TXN;               // 10,000
    const loadCap = IOB_MIN_KYC_LIMITS.LOAD_RELOAD.PER_TXN;        // 10,000
    const tapCap  = IOB_MIN_KYC_LIMITS.TAP.PER_TXN;                // 5,000

    // ─── LOAD/RELOAD ────────────────────────────────────────────────────────────
    test.describe('LOAD_RELOAD', () => {
        test('Positive : per-tx max ₹10,000', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            console.log(`\n=== LOAD per-txn limit test (max ₹${loadCap.toLocaleString('en-IN')}/txn) ===`);

            // Over-limit: ₹10,001 — must be rejected
            console.log(`  🚫 Attempting load ₹${(loadCap + 1).toLocaleString('en-IN')} (should be rejected)...`);
            const { res, body } = await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(loadCap + 1), testInfo, `${logPrefix}-load-over`
            );
            expectLoadRejected(res.status(), body);
            console.log(`  ✅ Over-limit load rejected (status ${res.status()})`);

            // At-limit: ₹10,000 — must succeed
            console.log(`  💳 Loading ₹${loadCap.toLocaleString('en-IN')} (should succeed)...`);
            const ok = await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(loadCap), testInfo, `${logPrefix}-load-ok`
            );
            expect([200, 201, 202]).toContain(ok.res.status());
            expect(ok.body.successfulWallets).toBe(1);
            console.log(`  ✅ Load ₹${loadCap.toLocaleString('en-IN')} succeeded`);
        });
    });

    // ─── POS ────────────────────────────────────────────────────────────────────
    test.describe('POS', () => {
        test('Positive : per-tx max ₹10,000 (POS channel)', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            console.log(`\n=== POS per-txn limit test (max ₹${posCap.toLocaleString('en-IN')}/txn) ===`);

            await normalLoad(apiClient, adminDetails.token, cardId, walletId, '10000', testInfo, `${logPrefix}-fund`);
            console.log(`  💳 Loaded ₹10,000`);

            // Over-limit: ₹10,001
            console.log(`  🚫 Attempting POS ₹${(posCap + 1).toLocaleString('en-IN')} (should be rejected)...`);
            const { body: b1 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(posCap + 1)),
                testInfo, `${logPrefix}-pos-over`
            );
            expect(txnRc(b1)).not.toBe('00');
            console.log(`  ✅ Over-limit POS rejected (RC: ${txnRc(b1)})`);

            // At-limit: ₹10,000
            console.log(`  💳 Attempting POS ₹${posCap.toLocaleString('en-IN')} (should succeed)...`);
            const { body: b2 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(posCap)),
                testInfo, `${logPrefix}-pos-ok`
            );
            expect(txnRc(b2)).toBe('00');
            console.log(`  ✅ POS ₹${posCap.toLocaleString('en-IN')} succeeded (RC: ${txnRc(b2)})`);
        });
    });

    // ─── ECOM ───────────────────────────────────────────────────────────────────
    test.describe('ECOM', () => {
        test('Positive : per-tx max ₹10,000 (ECOM channel)', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            console.log(`\n=== ECOM per-txn limit test (max ₹${ecomCap.toLocaleString('en-IN')}/txn) ===`);

            await normalLoad(apiClient, adminDetails.token, cardId, walletId, '10000', testInfo, `${logPrefix}-fund`);
            console.log(`  💳 Loaded ₹10,000`);

            // Over-limit: ₹10,001
            console.log(`  🚫 Attempting ECOM ₹${(ecomCap + 1).toLocaleString('en-IN')} (should be rejected)...`);
            const { body: b1 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', String(ecomCap + 1)),
                testInfo, `${logPrefix}-ecom-over`
            );
            expect(txnRc(b1)).not.toBe('00');
            console.log(`  ✅ Over-limit ECOM rejected (RC: ${txnRc(b1)})`);

            // At-limit: ₹10,000
            console.log(`  💳 Attempting ECOM ₹${ecomCap.toLocaleString('en-IN')} (should succeed)...`);
            const { body: b2 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', String(ecomCap)),
                testInfo, `${logPrefix}-ecom-ok`
            );
            expect(txnRc(b2)).toBe('00');
            console.log(`  ✅ ECOM ₹${ecomCap.toLocaleString('en-IN')} succeeded (RC: ${txnRc(b2)})`);
        });
    });

    // ─── POS & ECOM per-txn independent (two full ₹10k spends; loads backdated for monthly load cap) ─
    test.describe('ECOM_and_POS_per_txn_independent', () => {
        test('Positive : ECOM ₹10,000 then POS ₹10,000 (separate per-txn caps)', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            const amt = posCap;
            console.log(`\n=== ECOM then POS per-txn (₹${amt.toLocaleString('en-IN')} each channel) ===`);
            console.log(`  💳 Fund 1: load + backdate (avoid consuming current month ₹${amt.toLocaleString('en-IN')} load ceiling)...`);

            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(amt), testInfo, `${logPrefix}-fund1`
            );
            console.log(`  💸 ECOM ₹${amt.toLocaleString('en-IN')}...`);
            const { body: e } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', String(amt)),
                testInfo, `${logPrefix}-ecom-full`
            );
            expect(txnRc(e)).toBe('00');

            console.log(`  💳 Fund 2: load + backdate again (second ₹${amt.toLocaleString('en-IN')} reload must not hit monthly load limit)...`);
            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(amt), testInfo, `${logPrefix}-fund2`
            );
            console.log(`  💸 POS ₹${amt.toLocaleString('en-IN')}...`);
            const { body: p } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(amt)),
                testInfo, `${logPrefix}-pos-full`
            );
            expect(txnRc(p)).toBe('00');
            console.log(`  ✅ Full per-txn on ECOM and POS in one flow (loads backdated for Min KYC ₹10k monthly load cap)`);
        });
    });

    // ─── TAP amount shares POS overall limit (same as dailyLimits POS_TAP shared pool) ─
    test.describe('POS_TAP_combined_POS_amount_pool', () => {
        test('Positive : POS ₹6,000 + TAP ₹4,000 = ₹10,000 shared POS+TAP amount; extra TAP rejected', async ({
            request,
        }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            const pool = IOB_MIN_KYC_LIMITS.POS.DAILY_AMT;
            console.log(
                `\n=== TAP subject to overall POS amount limit (combined ₹${pool.toLocaleString('en-IN')}; TAP count separate) ===`
            );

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

            console.log(`  💸 TAP ₹4,000 (remainder of POS+TAP amount pool)...`);
            const { body: t } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', '4000'),
                testInfo, `${logPrefix}-tap-4k`
            );
            expect(txnRc(t)).toBe('00');
            console.log(`  ✅ POS + TAP = ₹${pool.toLocaleString('en-IN')} shared amount`);

            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(pool), testInfo, `${logPrefix}-reload`
            );
            console.log(`  🚫 TAP ₹1 (pool exhausted; TAP daily count still < 20)...`);
            const { body: o } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', '1'),
                testInfo, `${logPrefix}-tap-over-amt`
            );
            expect(txnRc(o)).not.toBe('00');
            console.log(`  ✅ Extra TAP blocked when POS+TAP amount pool exhausted (RC: ${txnRc(o)})`);
        });
    });

    // ─── TAP ────────────────────────────────────────────────────────────────────
    test.describe('TAP', () => {
        test('Positive : per-tx max ₹5,000', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);
            console.log(`\n=== TAP per-txn limit test (max ₹${tapCap.toLocaleString('en-IN')}/txn) ===`);

            await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, String(tapCap + 3000), testInfo, `${logPrefix}-fund`
            );
            console.log(`  💳 Loaded ₹${(tapCap + 3000).toLocaleString('en-IN')}`);

            // Over-limit: ₹5,001
            console.log(`  🚫 Attempting TAP ₹${(tapCap + 1).toLocaleString('en-IN')} (should be rejected)...`);
            const { body: b1 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', String(tapCap + 1)),
                testInfo, `${logPrefix}-tap-over`
            );
            expect(txnRc(b1)).not.toBe('00');
            console.log(`  ✅ Over-limit TAP rejected (RC: ${txnRc(b1)})`);

            // At-limit: ₹5,000
            console.log(`  💳 Attempting TAP ₹${tapCap.toLocaleString('en-IN')} (should succeed)...`);
            const { body: b2 } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', String(tapCap)),
                testInfo, `${logPrefix}-tap-ok`
            );
            expect(txnRc(b2)).toBe('00');
            console.log(`  ✅ TAP ₹${tapCap.toLocaleString('en-IN')} succeeded (RC: ${txnRc(b2)})`);
        });
    });
});
