// ENV=sb npx playwright test tests/api/indianbank/transactions/demoTransactions.spec.ts
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { NcmcTxnApi } from '../../../../apis/ncmcTxn';
import { CardsApi } from '../../../../apis/cards';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { buildDemoTxnPayload, buildNcmcTxnPayload, TXN_TYPES, TxnType } from './payloadBuilder';
import { extractNcmcBalance } from '../cards/payloads';

const ENV = process.env.ENV || 'qa';

/**
 * Card configs: each entry maps a label → defaults.json key.
 * supportedTxnTypes lists which txn types should debit the card.
 * Unsupported types still run but assert balance stays unchanged.
 */
interface CardConfig {
    label: string;
    cardIdKey: string;
    supportedTxnTypes: TxnType[];
}

const CARD_CONFIGS: CardConfig[] = [
    { label: 'GPR Min KYC', cardIdKey: 'GPR_MIN_KYC_CARD_ID', supportedTxnTypes: ['ECOM', 'POS', 'TAP'] },
    { label: 'GPR Full KYC', cardIdKey: 'GPR_FULL_KYC_CARD_ID', supportedTxnTypes: ['ATM', 'ECOM', 'POS', 'TAP'] },
    { label: 'Gift Card (GC Rupay)', cardIdKey: 'GC_RUPAY_CARD_ID', supportedTxnTypes: ['ECOM'] },
];

test.describe('Indian Bank — Demo Transactions', () => {
    test.describe.configure({ timeout: 120000 });

    let issuerToken: string;
    let defaults: Record<string, any>;

    test.beforeAll(async ({ request }) => {
        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken(
            'INDIANBANK', undefined, undefined, { useCache: true }
        );
        issuerToken = issuerDetails.token;
        defaults = DefaultsManager.getDefaults(ENV, 'indianbank');
    });

    // ─── Per-card test groups ──────────────────────────────────────────────────
    for (const config of CARD_CONFIGS) {
        test.describe(config.label, () => {
            let cardId: string;
            let mobile: string;
            const slug = config.label.replace(/\s+/g, '-').toLowerCase();

            test.beforeAll(async ({ request }) => {
                cardId = defaults[config.cardIdKey];
                if (!cardId) {
                    throw new Error(
                        `${config.cardIdKey} not found in defaults.json for env "${ENV}". ` +
                        `Run cardholders.spec.ts first to generate card IDs.`
                    );
                }

                // Fetch card details to get mobile number for troubleshooting
                const apiClient = new ApiClient(request);
                const cardsApi = new CardsApi(apiClient);
                const detailsRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
                const detailsBody = await safeParseBody(detailsRes);
                mobile = detailsBody?.mobile || detailsBody?.mobileNumber || detailsBody?.phone || 'N/A';

                console.log(`\n=== ${config.label} ===`);
                console.log(`  Card ID : ${cardId}`);
                console.log(`  Mobile  : ${mobile}`);
            });

            // Enable flags based on supported txn types
            test('Enable card flags', async ({ request }, testInfo) => {
                const apiClient = new ApiClient(request);
                const cardFlagsApi = new CardFlagsApi(apiClient);

                const hasAtm = config.supportedTxnTypes.includes('ATM');
                const hasPos = config.supportedTxnTypes.includes('POS');
                const hasEcom = config.supportedTxnTypes.includes('ECOM');
                const hasTap = config.supportedTxnTypes.includes('TAP');

                const flagsPayload = CardFlagsApi.buildCustomFlagsPayload(cardId, {
                    ATM_ENABLED: hasAtm,
                    POS_ENABLED: hasPos,
                    ECOM_ENABLED: hasEcom,
                    CL_ENABLED: hasTap,
                });

                await attachJsonRequest(testInfo, {
                    url: '/issuance/v1/cardholders/cards/v2/flags',
                    token: issuerToken,
                    payload: flagsPayload,
                    name: `${slug}-flags-request`,
                });

                const response = await cardFlagsApi.updateCardFlags(flagsPayload, issuerToken);
                const body = await safeParseBody(response);

                await attachJsonResponse(testInfo, {
                    status: response.status(),
                    headers: response.headers(),
                    body,
                    name: `${slug}-flags-response`,
                });

                if (response.status() === 403) {
                    console.warn(`  ⚠ Flags returned 403 for ${config.label} (may already be enabled or require customer auth)`);
                } else if (response.status() >= 400) {
                    console.warn(`  ⚠ Flags returned ${response.status()} for ${config.label}`);
                } else {
                    console.log(`  ✅ Flags enabled for ${config.label}`);
                }
            });

            // Set ATM PIN (required for ATM/POS to work)
            test('Set ATM PIN', async () => {
                // Only needed if card supports ATM or POS
                const needsPin = config.supportedTxnTypes.includes('ATM') || config.supportedTxnTypes.includes('POS');
                if (!needsPin) {
                    console.log(`  — ATM PIN not needed for ${config.label} (no ATM/POS support)`);
                    test.skip();
                    return;
                }

                test.setTimeout(120000); // 2 minutes for UI automation

                if (!mobile || mobile === 'N/A') {
                    console.warn(`  ⚠ Mobile not available for ${config.label}, skipping ATM PIN`);
                    test.skip();
                    return;
                }

                const atmPinHelper = new AtmPinHelper();
                try {
                    await atmPinHelper.setAtmPin(mobile);
                    console.log(`  ✅ ATM PIN set for ${config.label} (Mobile: ${mobile})`);
                } catch (error) {
                    console.warn(`  ⚠ Failed to set ATM PIN for ${config.label} (Mobile: ${mobile}):`, error);
                }
            });

            // Run ATM, POS, TAP, ECOM transactions
            for (const txnType of TXN_TYPES) {
                test(`${txnType} transaction`, async ({ request }, testInfo) => {
                    const shouldDebit = config.supportedTxnTypes.includes(txnType);

                    const apiClient = new ApiClient(request);
                    const demoTxnApi = new DemoTransactionApi(apiClient);
                    const cardsApi = new CardsApi(apiClient);

                    // ── Balance BEFORE ──
                    const beforeRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
                    const beforeBody = await safeParseBody(beforeRes);
                    const getBalance = (b: any): number => {
                        const w = b?.wallets;
                        if (!w) return 0;
                        if (w.prepaidBalance !== undefined && w.prepaidBalance !== null) return parseFloat(String(w.prepaidBalance));
                        if (Array.isArray(w.appBalances) && w.appBalances.length > 0) return parseFloat(w.appBalances[0]?.balance || '0');
                        return 0;
                    };
                    const balanceBefore = getBalance(beforeBody);
                    console.log(`  ${txnType} — Balance before: ₹${balanceBefore}`);

                    const payload = buildDemoTxnPayload(cardId, txnType);

                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/demoTxn',
                        token: issuerToken,
                        payload,
                        name: `${slug}-${txnType.toLowerCase()}-request`,
                    });

                    const response = await demoTxnApi.performTransaction(payload, issuerToken);
                    const body = await safeParseBody(response);

                    await attachJsonResponse(testInfo, {
                        status: response.status(),
                        headers: response.headers(),
                        body,
                        name: `${slug}-${txnType.toLowerCase()}-response`,
                    });

                    const rc = (body as any)?.responseCode ??
                        (body as any)?.rc ??
                        (body as any)?.code ?? 'N/A';

                    const msg = (body as any)?.responseMessage ??
                        (body as any)?.message ?? '';

                    console.log(`  ${txnType} — RC: ${rc}${msg ? ` (${msg})` : ''}`);

                    // ── Balance AFTER (allow for eventual consistency: poll up to 3 times with 2s delay) ──
                    let balanceAfter = balanceBefore;
                    const txnAmount = parseFloat(payload.amount as string);
                    for (let attempt = 1; attempt <= 3; attempt++) {
                        if (attempt > 1) await new Promise(r => setTimeout(r, 2000));
                        const afterRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
                        const afterBody = await safeParseBody(afterRes);
                        balanceAfter = getBalance(afterBody);
                        const diff = balanceBefore - balanceAfter;
                        if (!shouldDebit || diff >= txnAmount) break;
                    }
                    const diff = balanceBefore - balanceAfter;
                    console.log(`  ${txnType} — Balance after : ₹${balanceAfter}  (Δ ₹${diff})`);

                    if (shouldDebit) {
                        // Txn should work — balance must decrease by at least txn amount
                        // (may be more if issuer ATM fees apply)
                        expect(diff, `${txnType} — expected at least ₹${txnAmount} debit but got ₹${diff}`).toBeGreaterThanOrEqual(txnAmount);

                        if (diff > txnAmount) {
                            console.log(`  ${txnType} — ₹${(diff - txnAmount).toFixed(2)} extra deducted (issuer fee)`);
                        }
                    } else {
                        // Txn should be blocked — balance must stay the same
                        expect(balanceAfter, `${txnType} should NOT be supported for ${config.label} but balance changed`).toBe(balanceBefore);
                        console.log(`  ✅ ${txnType} correctly blocked for ${config.label}`);
                    }
                });
            }
        });
    }

    // ─── NCMC (No KYC) — uses separate demoNcmcTxn endpoint ───────────────────
    test.describe('NCMC (No KYC)', () => {
        let cardId: string;

        test.beforeAll(async ({ request }) => {
            cardId = defaults['NO_KYC_NCMC_CARD_ID'];
            if (!cardId) {
                throw new Error(
                    `NO_KYC_NCMC_CARD_ID not found in defaults.json for env "${ENV}". ` +
                    `Run cardholders.spec.ts first to generate card IDs.`
                );
            }

            // Fetch card details for troubleshooting
            const apiClient = new ApiClient(request);
            const cardsApi = new CardsApi(apiClient);
            const detailsRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
            const detailsBody = await safeParseBody(detailsRes);
            const mobile = detailsBody?.mobile || detailsBody?.mobileNumber || detailsBody?.phone || 'N/A';

            console.log(`\n=== NCMC (No KYC) ===`);
            console.log(`  Card ID : ${cardId}`);
            console.log(`  Mobile  : ${mobile}`);
            console.log(`  API     : /issuance/v1/demoNcmcTxn`);
        });

        test('NCMC offline transaction (demoNcmcTxn)', async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const ncmcTxnApi = new NcmcTxnApi(apiClient);
            const cardsApi = new CardsApi(apiClient);

            // ── Balance BEFORE ──
            const beforeRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
            const beforeBody = await safeParseBody(beforeRes);
            const balanceBefore = extractNcmcBalance(beforeBody);
            console.log(`  NCMC Txn — Balance before: ₹${balanceBefore}`);

            const payload = buildNcmcTxnPayload(cardId);

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoNcmcTxn',
                token: issuerToken,
                payload,
                name: 'ncmc-txn-request',
            });

            const response = await ncmcTxnApi.performTransaction(payload, issuerToken);
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: 'ncmc-txn-response',
            });

            const rc = (body as any)?.responseCode ??
                (body as any)?.rc ??
                (body as any)?.code ?? 'N/A';

            const msg = (body as any)?.responseMessage ??
                (body as any)?.message ?? '';

            console.log(`  NCMC Txn — Status: ${response.status()}, RC: ${rc}${msg ? ` (${msg})` : ''}`);

            // ── Balance AFTER ──
            const afterRes = await cardsApi.fetchCardDetails(cardId, issuerToken);
            const afterBody = await safeParseBody(afterRes);
            const balanceAfter = extractNcmcBalance(afterBody);
            const diff = balanceBefore - balanceAfter;
            console.log(`  NCMC Txn — Balance after : ₹${balanceAfter}  (Δ ₹${diff})`);

            const txnAmount = parseFloat(payload.amount as string);
            expect(diff, `NCMC txn — expected at least ₹${txnAmount} debit but got ₹${diff}`).toBeGreaterThanOrEqual(txnAmount);
        });
    });
});
