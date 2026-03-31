// ENV={qa,sb} npx playwright test tests/api/iob/kyc/gpr-min-kyc/transactionCount.spec.ts
// Daily **transaction count** limits: LOAD (3); POS (10) and ECOM (10) separate; TAP (20).
//
// Amount per txn is kept intentionally small (₹100) so the daily AMOUNT cap (₹10,000)
// is never reached before the COUNT cap — ensuring failures are count-driven, not amount-driven.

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

test.describe('IOB GPR Min KYC — daily transaction counts', () => {
    test.describe.configure({ mode: 'parallel', timeout: 720000 });

    test.beforeAll(async ({ request }) => {
        adminDetails = await new LoginTokenHelper(request).fetchLoginToken(undefined, { useCache: true });
        issuerToken = (
            await new IssuerTokenHelper(request).fetchIssuerToken('IOB', undefined, undefined, { useCache: true })
        ).token;
    });

    // ─── LOAD/RELOAD count ──────────────────────────────────────────────────────
    test.describe('LOAD_RELOAD', () => {
        test('Positive : daily reload count max 3', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );

            // ₹2,000 × 3 = ₹6,000 total — safely below the ₹10,000 daily amount cap
            const chunk = 2000;
            const max = IOB_MIN_KYC_LIMITS.LOAD_RELOAD.DAILY_COUNT; // 3
            console.log(`\n=== LOAD count limit test (max ${max} loads/day) ===`);

            for (let i = 1; i <= max; i++) {
                const { res } = await normalLoad(
                    apiClient, adminDetails.token, cardId, walletId, String(chunk), testInfo, `${logPrefix}-lc-${i}`
                );
                expect([200, 201, 202]).toContain(res.status());
                console.log(`  ✅ Load ${i}/${max} — ₹${chunk.toLocaleString('en-IN')} (total loaded: ₹${(chunk * i).toLocaleString('en-IN')})`);
            }

            // 4th load — must be rejected by count (not amount; ₹6,100 < ₹10,000)
            console.log(`  🚫 Attempting load ${max + 1} (should be rejected by count limit)...`);
            const fourth = await normalLoad(
                apiClient, adminDetails.token, cardId, walletId, '100', testInfo, `${logPrefix}-lc-${max + 1}`
            );
            expectLoadRejected(fourth.res.status(), fourth.body);
            console.log(`  ✅ Load count limit enforced at ${max} loads/day`);
        });
    });

    // ─── POS daily count (not shared with ECOM or TAP) ─────────────────────────
    test.describe('POS', () => {
        test('Positive : POS daily txn count max 10', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);

            const n = IOB_MIN_KYC_LIMITS.POS.DAILY_COUNT;
            const eachAmt = 100;
            const fundAmt = n * eachAmt + eachAmt;

            console.log(`\n=== POS count limit test (max ${n} POS txns/day, ₹${eachAmt}/txn) ===`);

            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(fundAmt), testInfo, `${logPrefix}-fund`
            );
            console.log(`  💳 Loaded ₹${fundAmt.toLocaleString('en-IN')} (backdated)`);

            for (let i = 1; i <= n; i++) {
                const { body } = await performDemoTxn(
                    apiClient, issuerToken,
                    buildIobDemoTxnPayload(cardId, 'POS', String(eachAmt)),
                    testInfo, `${logPrefix}-pos-ct-${i}`
                );
                expect(txnRc(body)).toBe('00');
                console.log(`  ✅ POS txn ${i}/${n} — ₹${eachAmt}`);
            }

            console.log(`  🚫 Attempting POS txn ${n + 1} (count limit)...`);
            const { body: fail } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'POS', String(eachAmt)),
                testInfo, `${logPrefix}-pos-ct-${n + 1}`
            );
            expect(txnRc(fail)).not.toBe('00');
            console.log(`  ✅ POS count limit enforced at ${n}/day`);
        });
    });

    // ─── ECOM daily count ───────────────────────────────────────────────────────
    test.describe('ECOM', () => {
        test('Positive : ECOM daily txn count max 10', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);

            const n = IOB_MIN_KYC_LIMITS.ECOM.DAILY_COUNT;
            const eachAmt = 100;
            const fundAmt = n * eachAmt + eachAmt;

            console.log(`\n=== ECOM count limit test (max ${n} ECOM txns/day, ₹${eachAmt}/txn) ===`);

            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(fundAmt), testInfo, `${logPrefix}-fund`
            );
            console.log(`  💳 Loaded ₹${fundAmt.toLocaleString('en-IN')} (backdated)`);

            for (let i = 1; i <= n; i++) {
                const { body } = await performDemoTxn(
                    apiClient, issuerToken,
                    buildIobDemoTxnPayload(cardId, 'ECOM', String(eachAmt)),
                    testInfo, `${logPrefix}-ecom-ct-${i}`
                );
                expect(txnRc(body)).toBe('00');
                console.log(`  ✅ ECOM txn ${i}/${n} — ₹${eachAmt}`);
            }

            console.log(`  🚫 Attempting ECOM txn ${n + 1} (count limit)...`);
            const { body: fail } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'ECOM', String(eachAmt)),
                testInfo, `${logPrefix}-ecom-ct-${n + 1}`
            );
            expect(txnRc(fail)).not.toBe('00');
            console.log(`  ✅ ECOM count limit enforced at ${n}/day`);
        });
    });

    // ─── TAP count ──────────────────────────────────────────────────────────────
    test.describe('TAP', () => {
        test('Positive : daily TAP count max 20', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const { cardId, walletId, logPrefix } = await bootstrapGprMinKycZeroInit(
                request, testInfo, GPR_MIN_KYC_ENV, adminDetails.token, issuerToken
            );
            await enableTxnFlagsAndPin(request, testInfo, cardId, issuerToken, logPrefix);

            const tapCountMax = IOB_MIN_KYC_LIMITS.TAP.DAILY_COUNT; // 20
            // ₹100/txn × 20 = ₹2,000 total spend — well below ₹10,000 daily amount cap
            const eachAmt = 100;
            const fundAmt = tapCountMax * eachAmt + eachAmt;

            console.log(`\n=== TAP count limit test (max ${tapCountMax} txns/day, ₹${eachAmt}/txn) ===`);

            // Backdate the load (daily load = daily spend = ₹10,000; see dailyLimits strategy)
            await normalLoadAndBackdate(
                apiClient, adminDetails.token, cardId, walletId, String(fundAmt), testInfo, `${logPrefix}-fund`
            );
            console.log(`  💳 Loaded ₹${fundAmt.toLocaleString('en-IN')} (backdated)`);

            for (let i = 1; i <= tapCountMax; i++) {
                const { body } = await performDemoTxn(
                    apiClient, issuerToken,
                    buildIobDemoTxnPayload(cardId, 'TAP', String(eachAmt)),
                    testInfo, `${logPrefix}-tap-${i}`
                );
                expect(txnRc(body)).toBe('00');
                console.log(`  ✅ Txn count: ${i}/${tapCountMax} — TAP ₹${eachAmt} (total spent: ₹${(eachAmt * i).toLocaleString('en-IN')})`);
            }

            // 21st txn — blocked by count (total spend ₹2,000 + ₹100 = ₹2,100 << ₹10,000 daily amount cap)
            console.log(`  🚫 Attempting txn ${tapCountMax + 1} (should be rejected by count limit)...`);
            const { body: fail } = await performDemoTxn(
                apiClient, issuerToken,
                buildIobDemoTxnPayload(cardId, 'TAP', String(eachAmt)),
                testInfo, `${logPrefix}-tap-${tapCountMax + 1}`
            );
            expect(txnRc(fail)).not.toBe('00');
            console.log(`  ✅ TAP count limit enforced at ${tapCountMax} txns/day`);
        });
    });
});
