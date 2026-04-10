/**
 * Shared helpers for LARS E2E webhook tests.
 *
 * Extracted from larsWebhookE2E.spec.ts to avoid duplication across
 * larsPositiveE2E, larsNcmcE2E, and larsNegativeE2E test files.
 */

import type { TestInfo } from '@playwright/test';
import { expect } from '@playwright/test';
import { LarsApi } from '../../../../../apis/larsApi';
import { CardsApi } from '../../../../../apis/cards';
import { larsBaseURL } from '../../../../../playwright.config';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../../helpers/apiTestUtils';
import { extractNcmcBalance } from '../../../indianbank/cards/payloads';

// ─── Constants ────────────────────────────────────────────────────────────────

/** Cooldown (ms) between LARS calls to prevent Card91 sandbox 5009 timeouts. */
export const LARS_COOLDOWN_MS = 10_000;

/** Default webhook wait timeout (ms). */
export const WEBHOOK_TIMEOUT_MS = 60_000;

/** LARS base URL (re-exported for convenience). */
export { larsBaseURL };
export { safeParseBody };

// ─── Balance Helpers ──────────────────────────────────────────────────────────

/**
 * Poll card balance via the internal /cards/{id} endpoint (admin login token)
 * until it changes from the baseline, or timeout.
 */
export async function pollBalanceChange(
    cardsApi: CardsApi,
    cardId: string,
    adminToken: string,
    baselineBalance: number,
    direction: 'increase' | 'decrease' | 'any',
    maxPollMs: number = 45000,
    intervalMs: number = 3000,
): Promise<number> {
    const start = Date.now();
    let latestBalance = baselineBalance;

    while (Date.now() - start < maxPollMs) {
        await new Promise((r) => setTimeout(r, intervalMs));
        try {
            const resp = await cardsApi.fetchCardDetails(cardId, adminToken);
            if (resp.status() === 200) {
                const body = await safeParseBody(resp);
                latestBalance = extractNcmcBalance(body);

                const changed =
                    direction === 'increase'
                        ? latestBalance > baselineBalance
                        : direction === 'decrease'
                            ? latestBalance < baselineBalance
                            : latestBalance !== baselineBalance;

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

/** Fetch card balance and attach request/response to the test report. */
export async function fetchAndAttachBalance(
    testInfo: TestInfo,
    cardsApi: CardsApi,
    cardId: string,
    adminToken: string,
    attachName: string,
): Promise<number> {
    await attachJsonRequest(testInfo, {
        url: `/issuance/v1/cards/${cardId}`,
        token: adminToken,
        name: `${attachName}-request`,
    });

    const resp = await cardsApi.fetchCardDetails(cardId, adminToken);
    const body = await safeParseBody(resp);

    await attachJsonResponse(testInfo, {
        status: resp.status(),
        headers: resp.headers(),
        body,
        name: `${attachName}-response`,
    });

    expect(resp.status()).toBe(200);
    return extractNcmcBalance(body);
}

// ─── LARS Call Helper ─────────────────────────────────────────────────────────

/** Call LARS and attach the request/response to the test report. */
export async function callLarsAndAttach(
    testInfo: TestInfo,
    larsApi: LarsApi,
    payload: Record<string, unknown>,
    attachPrefix: string,
): Promise<{ status: number; body: Record<string, unknown> }> {
    await attachJsonRequest(testInfo, {
        url: `${larsBaseURL}/lars/v2/txn/create`,
        payload,
        name: `${attachPrefix}-request`,
    });

    const resp = await larsApi.createTransaction(payload as any);

    await attachJsonResponse(testInfo, {
        status: resp.status,
        headers: {},
        body: resp.body,
        name: `${attachPrefix}-response`,
    });

    return resp;
}

// ─── Cooldown Helper ──────────────────────────────────────────────────────────

/** Wait for LARS sandbox cooldown with console output. */
export async function larsCardCooldown(ms: number = LARS_COOLDOWN_MS): Promise<void> {
    console.log(`  Waiting ${ms / 1000}s for Card91 LARS queue to settle...`);
    await new Promise((r) => setTimeout(r, ms));
}
