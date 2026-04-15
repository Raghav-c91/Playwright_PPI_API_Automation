/**
 * Issuer-agnostic LARS E2E helpers.
 *
 * Provides balance extraction, LARS call wrapper, card-flag setup,
 * cooldown, and balance polling utilities that work for any Card91 issuer.
 *
 * Non-PhonePe issuers use the standard base URL (ppi-api.*.card91.in)
 * rather than the PhonePe-specific LARS domain.
 *
 * Usage:
 *   import { LarsApi } from '../../../../apis/larsApi';
 *   import { callLarsAndAttach, pollBalanceChange, ... } from '../../helpers/lars/larsSharedHelpers';
 */

import type { TestInfo } from '@playwright/test';
import { expect } from '@playwright/test';
import { LarsApi } from '../../../../apis/larsApi';
import { CardsApi } from '../../../../apis/cards';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { ApiClient } from '../../../../clients/apiClient';
import type { APIRequestContext } from '@playwright/test';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../apiTestUtils';

// ─── Re-exports ────────────────────────────────────────────────────────────────

export { safeParseBody };

// ─── Constants ─────────────────────────────────────────────────────────────────

/** Cooldown (ms) between LARS calls to prevent Card91 sandbox 5009 timeouts. */
export const LARS_COOLDOWN_MS = 10_000;

// ─── Types ─────────────────────────────────────────────────────────────────────

/** A function that extracts the relevant balance number from a card-details response body. */
export type BalanceExtractor = (body: any) => number;

/** The expected direction of balance change after a LARS transaction. */
export type BalanceDirection = 'debit' | 'credit' | 'none';

// ─── Balance Extractors ────────────────────────────────────────────────────────

/**
 * Extract prepaid (GPR/Gift Card) balance from a card-details API response.
 * Checks wallets.prepaidBalance first, then wallets.appBalances[0].balance.
 */
export function getPrepaidBalance(body: any): number {
    const w = body?.wallets;
    if (!w) return 0;
    if (w.prepaidBalance !== undefined && w.prepaidBalance !== null && w.prepaidBalance !== '') {
        return parseFloat(String(w.prepaidBalance));
    }
    if (Array.isArray(w.appBalances) && w.appBalances.length > 0) {
        return parseFloat(w.appBalances[0]?.balance || '0');
    }
    return 0;
}

/**
 * Extract NCMC (transit/contactless) balance from a card-details API response.
 * Checks wallets.ncmcBalance → wallets.transitBalance → wallet array entries → wallets.prepaidBalance.
 */
export function getNcmcBalance(body: any): number {
    const wallets = body?.wallets;
    if (!wallets) return 0;

    if (wallets.ncmcBalance !== undefined) return parseFloat(wallets.ncmcBalance);
    if (wallets.transitBalance !== undefined) return parseFloat(wallets.transitBalance);

    if (Array.isArray(wallets)) {
        for (const w of wallets) {
            if (w.balanceType === 'NCMC' || w.balanceType === 'TRANSIT') {
                return parseFloat(w.balance || w.amount || '0');
            }
        }
        const total = wallets.reduce(
            (sum: number, w: any) => sum + parseFloat(w.balance || w.amount || '0'),
            0,
        );
        if (total > 0) return total;
    }

    if (wallets.prepaidBalance !== undefined) return parseFloat(wallets.prepaidBalance);
    return 0;
}

/**
 * Auto-detect balance — tries prepaid first, falls back to NCMC.
 * Useful when the card type is not known up front.
 */
export function getAutoBalance(body: any): number {
    const prepaid = getPrepaidBalance(body);
    if (prepaid > 0) return prepaid;
    return getNcmcBalance(body);
}

// ─── Balance Fetch Helper ──────────────────────────────────────────────────────

/**
 * Fetch card balance via GET /issuance/v1/cards/{cardId} and attach
 * the request/response to the Playwright test report.
 *
 * @param extractor - Balance extractor function (getPrepaidBalance or getNcmcBalance)
 */
export async function fetchAndAttachBalance(
    testInfo: TestInfo,
    cardsApi: CardsApi,
    cardId: string,
    token: string,
    attachName: string,
    extractor: BalanceExtractor = getPrepaidBalance,
): Promise<number> {
    await attachJsonRequest(testInfo, {
        url: `/issuance/v1/cards/${cardId}`,
        token,
        name: `${attachName}-request`,
    });

    const resp = await cardsApi.fetchCardDetails(cardId, token);
    const body = await safeParseBody(resp);

    await attachJsonResponse(testInfo, {
        status: resp.status(),
        headers: resp.headers(),
        body,
        name: `${attachName}-response`,
    });

    expect(resp.status()).toBe(200);
    return extractor(body);
}

// ─── Balance Poll Helper ───────────────────────────────────────────────────────

/**
 * Poll card balance until it changes from the baseline (or timeout).
 * For 'none' direction (inquiry txns), returns immediately with the current balance.
 *
 * @param direction  - 'increase', 'decrease', or 'none' (no change expected)
 * @param extractor  - Balance extractor function
 * @param maxPollMs  - Total poll timeout in milliseconds (default 45s)
 * @param intervalMs - Interval between polls in milliseconds (default 3s)
 */
export async function pollBalanceChange(
    cardsApi: CardsApi,
    cardId: string,
    token: string,
    baselineBalance: number,
    direction: 'increase' | 'decrease' | 'none',
    extractor: BalanceExtractor = getPrepaidBalance,
    maxPollMs: number = 45_000,
    intervalMs: number = 3_000,
): Promise<number> {
    // For inquiry transactions no balance change is expected — just return current
    if (direction === 'none') {
        const resp = await cardsApi.fetchCardDetails(cardId, token);
        const body = await safeParseBody(resp);
        return extractor(body);
    }

    const start = Date.now();
    let latestBalance = baselineBalance;

    while (Date.now() - start < maxPollMs) {
        await new Promise((r) => setTimeout(r, intervalMs));
        try {
            const resp = await cardsApi.fetchCardDetails(cardId, token);
            if (resp.status() === 200) {
                const body = await safeParseBody(resp);
                latestBalance = extractor(body);

                const changed =
                    direction === 'increase'
                        ? latestBalance > baselineBalance
                        : latestBalance < baselineBalance;

                if (changed) {
                    console.log(`  Balance changed: ₹${baselineBalance} → ₹${latestBalance}`);
                    return latestBalance;
                }
            }
        } catch {
            // Network hiccup — continue polling
        }
    }

    console.log(`  Balance poll timed out (${maxPollMs}ms) — last balance: ₹${latestBalance}`);
    return latestBalance;
}

// ─── LARS Call Helper ──────────────────────────────────────────────────────────

/**
 * POST to /lars/v2/txn/create, attach req/resp to the test report, and return
 * the raw { status, body } result.
 *
 * @param larsBaseUrl - The LARS base URL (use standardLarsBaseURL for non-PhonePe issuers)
 */
export async function callLarsAndAttach(
    testInfo: TestInfo,
    larsApi: LarsApi,
    larsBaseUrl: string,
    payload: Record<string, unknown>,
    attachPrefix: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
    await attachJsonRequest(testInfo, {
        url: `${larsBaseUrl}/lars/v2/txn/create`,
        payload,
        name: `${attachPrefix}-lars-request`,
    });

    const resp = await larsApi.createTransaction(payload as any);

    await attachJsonResponse(testInfo, {
        status: resp.status,
        headers: {},
        body: resp.body,
        name: `${attachPrefix}-lars-response`,
    });

    return resp;
}

// ─── Card Flag Helper ──────────────────────────────────────────────────────────

/**
 * Enable the appropriate card flag(s) for the given LARS txnType(s).
 *
 * Maps:
 *   ATM      → ATM_ENABLED: true
 *   POS      → POS_ENABLED: true
 *   ECOM     → ECOM_ENABLED: true
 *   CL       → CL_ENABLED: true
 *   TAP      → CL_ENABLED: true
 *   TRANSFER → (no flag required — skips)
 *   DIRECT   → (no flag required — skips)
 *
 * Passes all other flags as false (restrictive) unless enableAll=true.
 */
export async function enableCardFlagsForTxnTypes(
    request: APIRequestContext,
    cardId: string,
    token: string,
    txnTypes: string[],
    enableAll: boolean = false,
): Promise<void> {
    const apiClient = new ApiClient(request);
    const cardFlagsApi = new CardFlagsApi(apiClient);

    const hasAtm  = enableAll || txnTypes.some((t) => t === 'ATM');
    const hasPos   = enableAll || txnTypes.some((t) => t === 'POS');
    const hasEcom  = enableAll || txnTypes.some((t) => t === 'ECOM');
    const hasCl    = enableAll || txnTypes.some((t) => t === 'CL' || t === 'TAP');

    const payload = CardFlagsApi.buildCustomFlagsPayload(cardId, {
        ATM_ENABLED:  hasAtm,
        POS_ENABLED:  hasPos,
        ECOM_ENABLED: hasEcom,
        CL_ENABLED:   hasCl,
    });

    const resp = await cardFlagsApi.updateCardFlags(payload, token);
    const status = resp.status();

    if (status === 403) {
        console.warn(`  ⚠ Card flags returned 403 for cardId=${cardId} (may require customer auth)`);
    } else if (status >= 400) {
        console.warn(`  ⚠ Card flags returned ${status} for cardId=${cardId}`);
    } else {
        console.log(`  ✅ Card flags set for cardId=${cardId}: ATM=${hasAtm} POS=${hasPos} ECOM=${hasEcom} CL=${hasCl}`);
    }
}

// ─── Cooldown Helper ───────────────────────────────────────────────────────────

/** Wait for LARS sandbox cooldown with console output. */
export async function larsCardCooldown(ms: number = LARS_COOLDOWN_MS): Promise<void> {
    console.log(`  Waiting ${ms / 1000}s for LARS queue to settle...`);
    await new Promise((r) => setTimeout(r, ms));
}

// ─── Balance Assertion Helper ──────────────────────────────────────────────────

/**
 * Assert the balance change direction after a LARS transaction.
 *
 * - debit  → balanceAfter < balanceBefore (by at least txnAmount)
 * - credit → balanceAfter > balanceBefore
 * - none   → balanceAfter === balanceBefore (inquiry; no change expected)
 *
 * Logs detailed output regardless of assertion result.
 */
export function assertBalanceDirection(
    balanceBefore: number,
    balanceAfter: number,
    expectedDirection: BalanceDirection,
    txnAmount: number,
    label: string,
): void {
    const delta = balanceBefore - balanceAfter; // positive = debit, negative = credit
    console.log(`  ${label} — Before: ₹${balanceBefore}  After: ₹${balanceAfter}  Δ ₹${delta}`);

    switch (expectedDirection) {
        case 'debit':
            expect(
                delta,
                `${label}: Expected debit of ≥₹${txnAmount}, got Δ = ₹${delta}`,
            ).toBeGreaterThanOrEqual(txnAmount);
            break;

        case 'credit':
            expect(
                balanceAfter,
                `${label}: Expected credit (balance increase), got Before=₹${balanceBefore} After=₹${balanceAfter}`,
            ).toBeGreaterThan(balanceBefore);
            break;

        case 'none':
            expect(
                balanceAfter,
                `${label}: Inquiry txn should not change balance. Before=₹${balanceBefore} After=₹${balanceAfter}`,
            ).toBe(balanceBefore);
            break;
    }
}
