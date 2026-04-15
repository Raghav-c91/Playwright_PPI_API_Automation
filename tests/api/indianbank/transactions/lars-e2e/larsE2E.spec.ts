/**
 * IndianBank — LARS E2E Transaction Tests
 *
 * Tests the LARS API (/lars/v2/txn/create) directly for all IndianBank card types:
 *   • GPR Full KYC  (ATM + POS + ECOM)
 *   • GPR Min KYC   (POS + ECOM — no ATM)
 *   • NCMC No KYC   (CL only)
 *   • Gift Card      (ECOM only)
 *
 * Unlike PhonePe LARS tests, these do NOT use WebhookSiteReceiver.
 * Validation is limited to:
 *   1. LARS API response (approve=true / code=0000)
 *   2. Balance change (before → after) with direction assertion
 *
 * Card Setup (per card group):
 *   - Fetch cardId from defaults.json (pre-seeded by cardholders.spec.ts)
 *   - Fetch mobile from card details for ATM PIN setup
 *   - Enable card flags for the txnTypes under test
 *   - Set ATM PIN via AtmPinHelper (GPR cards only — needed for ATM/POS)
 *
 * Non-financial txn types (BALANCECHECK, MINISTATEMENT, PINUPDATE,
 * OFFLINE_BALANCE_CHECK, SERVICECREATION) must use amount='0'.
 *
 * REVERSAL / SYS_REVERSAL tests create a parent SALE first to capture
 * a valid refTxnId, then submit the reversal.
 *
 * Run:
 *   ENV=qa npx playwright test tests/api/indianbank/transactions/lars-e2e/larsE2E.spec.ts
 *   ENV=sb npx playwright test tests/api/indianbank/transactions/lars-e2e/larsE2E.spec.ts
 */

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../../clients/apiClient';
import { IssuerTokenHelper } from '../../../../../utils/issuerTokenHelper';
import { DefaultsManager } from '../../../../../utils/defaultsManager';
import { CardsApi } from '../../../../../apis/cards';
import { AtmPinHelper } from '../../../../../utils/atmPinHelper';
import { LarsApi } from '../../../../../apis/larsApi';
import { standardLarsBaseURL } from '../../../../../playwright.config';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../../helpers/apiTestUtils';
import { buildLarsTxnPayload } from '../../../phonepe/webhooks/payloads';
import {
    getPrepaidBalance,
    getNcmcBalance,
    BalanceExtractor,
    BalanceDirection,
    fetchAndAttachBalance,
    pollBalanceChange,
    callLarsAndAttach,
    enableCardFlagsForTxnTypes,
    assertBalanceDirection,
} from '../../../helpers/lars/larsSharedHelpers';

// ─── Environment ───────────────────────────────────────────────────────────────

const ENV = process.env.ENV || 'qa';

// ─── Txn Combination Type ─────────────────────────────────────────────────────

interface TxnCombo {
    txnType: string;
    txnCategory: string;
    expectedDirection: BalanceDirection;
    /** Non-financial inquiries must send amount='0' */
    amount?: string;
    /** If true, a parent SALE txn is run first to get a valid refTxnId */
    requiresRefTxn?: boolean;
    /** If set, this test will be skipped with a console warning */
    skipReason?: string;
}

// ─── GPR combinations ─────────────────────────────────────────────────────────

const GPR_COMMON_COMBOS: TxnCombo[] = [
    // ── Core financial ──────────
    { txnType: 'ECOM', txnCategory: 'SALE', expectedDirection: 'debit' },
    { txnType: 'POS', txnCategory: 'SALE', expectedDirection: 'debit' },
    { txnType: 'ECOM', txnCategory: 'REFUND', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'POS', txnCategory: 'REFUND', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'ECOM', txnCategory: 'SURCHARGE', expectedDirection: 'debit', requiresRefTxn: true },
    { txnType: 'POS', txnCategory: 'SURCHARGE', expectedDirection: 'debit', requiresRefTxn: true },
    // ── Adjustments ─────────────
    { txnType: 'ECOM', txnCategory: 'ADJUSTMENT_CR', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'ECOM', txnCategory: 'ADJUSTMENT_DR', expectedDirection: 'debit', requiresRefTxn: true },
    { txnType: 'POS', txnCategory: 'ADJUSTMENT_CR', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'POS', txnCategory: 'ADJUSTMENT_DR', expectedDirection: 'debit', requiresRefTxn: true },
    // ── Load combos ─────────────
    //{ txnType: 'POS', txnCategory: 'MONEYADD_CASH', expectedDirection: 'credit' }, //Money add cash/acc is for NCMC only
    //{ txnType: 'ECOM', txnCategory: 'MONEYADD_CASH', expectedDirection: 'credit' },
    // ── Reversals (need refTxnId) ─
    { txnType: 'ECOM', txnCategory: 'REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'POS', txnCategory: 'REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'ECOM', txnCategory: 'SYS_REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'POS', txnCategory: 'SYS_REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
    // ── Standing instructions ────
    { txnType: 'POS', txnCategory: 'SI', expectedDirection: 'debit' },
    { txnType: 'ECOM', txnCategory: 'SI', expectedDirection: 'debit' },
];

/** Combos only valid for Full KYC (ATM unlocked) */
const GPR_ATM_COMBOS: TxnCombo[] = [
    { txnType: 'ATM', txnCategory: 'ATMCASHWITHDRAW', expectedDirection: 'debit' },
    { txnType: 'ATM', txnCategory: 'BALANCECHECK', expectedDirection: 'none', amount: '0' },
    { txnType: 'ATM', txnCategory: 'MINISTATEMENT', expectedDirection: 'none', amount: '0' },
    { txnType: 'ATM', txnCategory: 'PINUPDATE', expectedDirection: 'none', amount: '0' },
    { txnType: 'ATM', txnCategory: 'ADJUSTMENT_CR', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'ATM', txnCategory: 'ADJUSTMENT_DR', expectedDirection: 'debit', requiresRefTxn: true },
    { txnType: 'ATM', txnCategory: 'REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'ATM', txnCategory: 'SYS_REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
];

// ─── NCMC combinations ────────────────────────────────────────────────────────

const NCMC_COMBOS: TxnCombo[] = [
    { txnType: 'CL', txnCategory: 'MONEYADD_CASH', expectedDirection: 'credit' },
    { txnType: 'CL', txnCategory: 'MONEYADD_ACC', expectedDirection: 'credit' },
    { txnType: 'CL', txnCategory: 'SALE', expectedDirection: 'debit' },
    { txnType: 'CL', txnCategory: 'SURCHARGE', expectedDirection: 'debit', requiresRefTxn: true },
    { txnType: 'CL', txnCategory: 'REFUND', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'CL', txnCategory: 'OFFLINE', expectedDirection: 'debit' },
    { txnType: 'CL', txnCategory: 'OFFLINE_BALANCE_CHECK', expectedDirection: 'none', amount: '0' },
    { txnType: 'CL', txnCategory: 'SERVICECREATION', expectedDirection: 'none', amount: '0' },
    { txnType: 'CL', txnCategory: 'ADJUSTMENT_CR', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'CL', txnCategory: 'ADJUSTMENT_DR', expectedDirection: 'debit', requiresRefTxn: true },
    { txnType: 'CL', txnCategory: 'REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'CL', txnCategory: 'SYS_REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
];

// ─── Gift Card combinations ───────────────────────────────────────────────────

const GC_COMBOS: TxnCombo[] = [
    { txnType: 'ECOM', txnCategory: 'SALE', expectedDirection: 'debit' },
    { txnType: 'ECOM', txnCategory: 'REFUND', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'ECOM', txnCategory: 'SURCHARGE', expectedDirection: 'debit', requiresRefTxn: true },
    { txnType: 'ECOM', txnCategory: 'ADJUSTMENT_CR', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'ECOM', txnCategory: 'ADJUSTMENT_DR', expectedDirection: 'debit' },
    { txnType: 'ECOM', txnCategory: 'REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
    { txnType: 'ECOM', txnCategory: 'SYS_REVERSAL', expectedDirection: 'credit', requiresRefTxn: true },
];

// ─── Card Group Config ────────────────────────────────────────────────────────

interface CardGroupConfig {
    label: string;
    cardIdKey: string;
    combos: TxnCombo[];
    supportedTxnTypes: string[];        // For flag setup
    balanceExtractor: BalanceExtractor;
    needsAtmPin: boolean;               // GPR cards need ATM PIN via UI
}

const CARD_GROUPS: CardGroupConfig[] = [
    {
        label: 'GPR Full KYC',
        cardIdKey: 'GPR_FULL_KYC_CARD_ID',
        combos: [...GPR_COMMON_COMBOS, ...GPR_ATM_COMBOS],
        supportedTxnTypes: ['ATM', 'POS', 'ECOM'],
        balanceExtractor: getPrepaidBalance,
        needsAtmPin: true,
    },
    {
        label: 'GPR Min KYC',
        cardIdKey: 'GPR_MIN_KYC_CARD_ID',
        combos: GPR_COMMON_COMBOS,
        supportedTxnTypes: ['POS', 'ECOM'],
        balanceExtractor: getPrepaidBalance,
        needsAtmPin: true,
    },
    {
        label: 'NCMC No KYC',
        cardIdKey: 'NO_KYC_NCMC_CARD_ID',
        combos: NCMC_COMBOS,
        supportedTxnTypes: ['CL'],
        balanceExtractor: getNcmcBalance,
        needsAtmPin: false,
    },
    {
        label: 'Gift Card (GC Rupay)',
        cardIdKey: 'GC_RUPAY_CARD_ID',
        combos: GC_COMBOS,
        supportedTxnTypes: ['ECOM'],
        balanceExtractor: getPrepaidBalance,
        needsAtmPin: false,
    },
];

// ─── Test Suite ───────────────────────────────────────────────────────────────

test.describe('IndianBank — LARS E2E Transactions', () => {
    test.describe.configure({ mode: 'serial', timeout: 300_000 });

    let issuerToken: string;
    let defaults: Record<string, any>;
    let larsApi: LarsApi;

    test.beforeAll(async ({ request }) => {
        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken(
            'INDIANBANK', undefined, undefined, { useCache: true },
        );
        issuerToken = issuerDetails.token;
        defaults = DefaultsManager.getDefaults(ENV, 'indianbank');
        larsApi = new LarsApi(standardLarsBaseURL);

        console.log(`\n====== IndianBank LARS E2E | ENV=${ENV} ======`);
        console.log(`  LARS URL : ${standardLarsBaseURL}`);
    });

    // ─── Per-card-group test suites ────────────────────────────────────────────

    for (const group of CARD_GROUPS) {
        test.describe(group.label, () => {
            let cardId: string;
            let mobile: string;
            const slug = group.label.replace(/\s+/g, '-').toLowerCase();

            // ── Setup ──────────────────────────────────────────────────────────

            test.beforeAll(async ({ request }) => {
                cardId = defaults[group.cardIdKey];
                if (!cardId) {
                    throw new Error(
                        `${group.cardIdKey} not found in constants/indianbank/defaults.json for env="${ENV}". ` +
                        `Run tests/api/indianbank/cards/cardholders.spec.ts first.`,
                    );
                }

                // Fetch mobile for ATM PIN setup
                const apiClient = new ApiClient(request);
                const cardsApi = new CardsApi(apiClient);
                const detailsRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
                const detailsBody = await safeParseBody(detailsRes);
                mobile = (detailsBody as any)?.mobile
                    || (detailsBody as any)?.mobileNumber
                    || (detailsBody as any)?.phone
                    || '';

                console.log(`\n--- ${group.label} ---`);
                console.log(`  Card ID : ${cardId}`);
                console.log(`  Mobile  : ${mobile || 'N/A'}`);
            });

            // ── Enable card flags ──────────────────────────────────────────────

            test(`[Setup] Enable card flags (${group.label})`, async ({ request }) => {
                await enableCardFlagsForTxnTypes(
                    request,
                    cardId,
                    issuerToken,
                    group.supportedTxnTypes,
                );
            });

            // ── MPIN + ATM PIN setup (GPR cards only) ─────────────────────────

            test(`[Setup] ATM PIN (${group.label})`, async () => {
                if (!group.needsAtmPin) {
                    console.log(`  — ATM PIN not needed for ${group.label}`);
                    test.skip();
                    return;
                }

                if (!mobile) {
                    console.warn(`  ⚠ Mobile not found for ${group.label} — skipping ATM PIN setup`);
                    test.skip();
                    return;
                }

                test.setTimeout(180_000); // 3 minutes for UI automation

                const atmPinHelper = new AtmPinHelper();
                try {
                    await atmPinHelper.setAtmPin(mobile);
                    console.log(`  ✅ ATM PIN set for ${group.label}`);
                } catch (err) {
                    console.warn(`  ⚠ ATM PIN setup failed for ${group.label}: ${err}`);
                    // Non-fatal — subsequent ATM/POS tests may fail or be skipped
                }
            });

            // ── LARS transaction tests ─────────────────────────────────────────

            for (const combo of group.combos) {
                const testName = `${combo.txnType}/${combo.txnCategory} (${group.label})`;

                test(testName, async ({ request }, testInfo) => {
                    if (combo.skipReason) {
                        console.log(`  — Skipping ${testName}: ${combo.skipReason}`);
                        test.skip();
                        return;
                    }

                    const apiClient = new ApiClient(request);
                    const cardsApi = new CardsApi(apiClient);

                    // ── 1. Preparation & Baseline ────────────────────────────
                    let balanceBefore: number;
                    let refTxnId: string | undefined;

                    if (combo.requiresRefTxn) {
                        // Always run a fresh parent SALE for isolation
                        console.log(`  Running fresh parent SALE for ${combo.txnType} to set up ${combo.txnCategory}...`);

                        const initialRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
                        const initialBody = await safeParseBody(initialRes);
                        const initialBalance = group.balanceExtractor(initialBody);

                        const parentPayload = buildLarsTxnPayload(cardId, {
                            txnType: combo.txnType,
                            txnCategory: 'SALE',
                            amount: '1',
                        });
                        const parentResp = await callLarsAndAttach(
                            testInfo,
                            larsApi,
                            standardLarsBaseURL,
                            parentPayload,
                            `${slug}-${combo.txnType.toLowerCase()}-parent-sale`,
                        );
                        const parentApproved =
                            parentResp.body.approve === true ||
                            String(parentResp.body.code) === '0000';

                        expect(
                            parentApproved,
                            `Parent SALE for ${testName} was rejected: ` +
                            `code=${parentResp.body.code} reason=${parentResp.body.reason}`,
                        ).toBe(true);

                        refTxnId = parentPayload.txnId as string;
                        console.log(`  ✅ Parent SALE approved, refTxnId="${refTxnId}"`);

                        // IMPORTANT: Wait for Parent SALE to settle and use its final state as baseline for target test
                        balanceBefore = await pollBalanceChange(
                            cardsApi,
                            cardId,
                            issuerToken,
                            initialBalance,
                            'decrease',
                            group.balanceExtractor
                        );
                        console.log(`  ✅ Setup SALE settled. Baseline balance: ₹${balanceBefore}`);
                    } else {
                        // No parent needed - fetch baseline as usual
                        balanceBefore = await fetchAndAttachBalance(
                            testInfo,
                            cardsApi,
                            cardId,
                            issuerToken,
                            `${slug}-${combo.txnType.toLowerCase()}-${combo.txnCategory.toLowerCase()}-balance-before`,
                            group.balanceExtractor,
                        );
                        console.log(`\n  [${testName}] Balance before: ₹${balanceBefore}`);
                    }

                    // ── 3. Build LARS payload ────────────────────────────────
                    // Non-financial inquiry txns must have amount='0'
                    const txnAmount = combo.amount ?? (combo.expectedDirection === 'none' ? '0' : '1');

                    const payload = buildLarsTxnPayload(cardId, {
                        txnType: combo.txnType,
                        txnCategory: combo.txnCategory,
                        amount: txnAmount,
                        ...(refTxnId ? { refTxnId } : {}),
                    });

                    // ── 4. Call LARS ─────────────────────────────────────────
                    const resp = await callLarsAndAttach(
                        testInfo,
                        larsApi,
                        standardLarsBaseURL,
                        payload,
                        `${slug}-${combo.txnType.toLowerCase()}-${combo.txnCategory.toLowerCase()}`,
                    );

                    const approved =
                        resp.body.approve === true ||
                        String(resp.body.code) === '0000';

                    console.log(
                        `  LARS → approve=${resp.body.approve}  code=${resp.body.code}  ` +
                        `reason=${resp.body.reason ?? 'N/A'}`,
                    );

                    // ── 5. Attach result summary ─────────────────────────────
                    await testInfo.attach(`${slug}-${combo.txnType.toLowerCase()}-${combo.txnCategory.toLowerCase()}-result`, {
                        contentType: 'application/json',
                        body: Buffer.from(JSON.stringify({
                            txnType: combo.txnType,
                            txnCategory: combo.txnCategory,
                            amount: txnAmount,
                            larsStatus: resp.status,
                            approved,
                            code: resp.body.code,
                            reason: resp.body.reason,
                        }, null, 2)),
                    });

                    // ── 6. Balance AFTER (poll until changed or timeout) ─────
                    const pollDirection =
                        combo.expectedDirection === 'debit' ? 'decrease' :
                            combo.expectedDirection === 'credit' ? 'increase' :
                                'none';

                    const balanceAfter = await pollBalanceChange(
                        new CardsApi(new ApiClient(request)),
                        cardId,
                        issuerToken,
                        balanceBefore,
                        pollDirection,
                        group.balanceExtractor,
                    );

                    await testInfo.attach(`${slug}-${combo.txnType.toLowerCase()}-${combo.txnCategory.toLowerCase()}-balance`, {
                        contentType: 'application/json',
                        body: Buffer.from(JSON.stringify({
                            balanceBefore,
                            balanceAfter,
                            delta: balanceBefore - balanceAfter,
                            expectedDirection: combo.expectedDirection,
                        }, null, 2)),
                    });

                    // ── 7. Assert LARS approved — fail immediately on rejection ─
                    expect(
                        approved,
                        `LARS rejected ${testName}: code=${resp.body.code} reason=${resp.body.reason}`,
                    ).toBe(true);

                    // ── 8. Balance assertion ─────────────────────────────────
                    assertBalanceDirection(
                        balanceBefore,
                        balanceAfter,
                        combo.expectedDirection,
                        parseFloat(txnAmount),
                        testName,
                    );

                    // Cache SALE txnId for subsequent reversal tests
                });
            }

            // ── Negative Scenarios ─────────────────────────────────────────────

            test.describe('Negative Scenarios', () => {
                test(`ECOM/SURCHARGE on already REFUNDED transaction should fail (${group.label})`, async ({ request }, testInfo) => {
                    const apiClient = new ApiClient(request);
                    const cardsApi = new CardsApi(apiClient);

                    // 1. Setup: Run a fresh SALE
                    const initialRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
                    const initialBalance = group.balanceExtractor(await safeParseBody(initialRes));

                    const salePayload = buildLarsTxnPayload(cardId, { txnType: 'ECOM', txnCategory: 'SALE', amount: '1' });
                    const saleResp = await callLarsAndAttach(testInfo, larsApi, standardLarsBaseURL, salePayload, `${slug}-neg-refunded-setup-sale`);
                    expect(saleResp.body.approve).toBe(true);
                    const saleId = salePayload.txnId as string;

                    // 2. Wait for SALE to settle
                    const midBalance = await pollBalanceChange(cardsApi, cardId, issuerToken, initialBalance, 'decrease', group.balanceExtractor);

                    // 3. Process REFUND on that SALE
                    const refundPayload = buildLarsTxnPayload(cardId, { txnType: 'ECOM', txnCategory: 'REFUND', amount: '1', refTxnId: saleId });
                    const refundResp = await callLarsAndAttach(testInfo, larsApi, standardLarsBaseURL, refundPayload, `${slug}-neg-refunded-process-refund`);
                    expect(refundResp.body.approve).toBe(true);

                    // 4. Wait for REFUND to settle
                    await pollBalanceChange(cardsApi, cardId, issuerToken, midBalance, 'increase', group.balanceExtractor);

                    // 5. Attempt SURCHARGE on the same SALE ID (should fail)
                    const surchargePayload = buildLarsTxnPayload(cardId, { txnType: 'ECOM', txnCategory: 'SURCHARGE', amount: '1', refTxnId: saleId });
                    const surchargeResp = await callLarsAndAttach(testInfo, larsApi, standardLarsBaseURL, surchargePayload, `${slug}-neg-refunded-surcharge-attempt`);

                    console.log(`  Negative Surcharge (on Refunded) → approve=${surchargeResp.body.approve} code=${surchargeResp.body.code}`);

                    expect(surchargeResp.body.approve).toBe(false);
                    expect(String(surchargeResp.body.code)).toBe('7033'); // Unexpected Txn Request
                });

                test(`ECOM/SURCHARGE on already REVERSED transaction should fail (${group.label})`, async ({ request }, testInfo) => {
                    const apiClient = new ApiClient(request);
                    const cardsApi = new CardsApi(apiClient);

                    // 1. Setup: Run a fresh SALE
                    const initialRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
                    const initialBalance = group.balanceExtractor(await safeParseBody(initialRes));

                    const salePayload = buildLarsTxnPayload(cardId, { txnType: 'ECOM', txnCategory: 'SALE', amount: '1' });
                    const saleResp = await callLarsAndAttach(testInfo, larsApi, standardLarsBaseURL, salePayload, `${slug}-neg-reversed-setup-sale`);
                    expect(saleResp.body.approve).toBe(true);
                    const saleId = salePayload.txnId as string;

                    // 2. Wait for SALE to settle
                    const midBalance = await pollBalanceChange(cardsApi, cardId, issuerToken, initialBalance, 'decrease', group.balanceExtractor);

                    // 3. Process REVERSAL on that SALE
                    const reversalPayload = buildLarsTxnPayload(cardId, { txnType: 'ECOM', txnCategory: 'REVERSAL', amount: '1', refTxnId: saleId });
                    const reversalResp = await callLarsAndAttach(testInfo, larsApi, standardLarsBaseURL, reversalPayload, `${slug}-neg-reversed-process-reversal`);
                    expect(reversalResp.body.approve).toBe(true);

                    // 4. Wait for REVERSAL to settle
                    await pollBalanceChange(cardsApi, cardId, issuerToken, midBalance, 'increase', group.balanceExtractor);

                    // 5. Attempt SURCHARGE on the same SALE ID (should fail)
                    const surchargePayload = buildLarsTxnPayload(cardId, { txnType: 'ECOM', txnCategory: 'SURCHARGE', amount: '1', refTxnId: saleId });
                    const surchargeResp = await callLarsAndAttach(testInfo, larsApi, standardLarsBaseURL, surchargePayload, `${slug}-neg-reversed-surcharge-attempt`);

                    console.log(`  Negative Surcharge (on Reversed) → approve=${surchargeResp.body.approve} code=${surchargeResp.body.code}`);

                    expect(surchargeResp.body.approve).toBe(false);
                    expect(String(surchargeResp.body.code)).toBe('7033'); // Unexpected Txn Request
                });
            });
        });
    }
});
