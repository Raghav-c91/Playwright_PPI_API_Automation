// ENV=sb npx playwright test tests/api/indianbank/cards/loadDefaultCards.spec.ts
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { NcmcLoadApi } from '../../../../apis/ncmcLoad';
import { CardsApi } from '../../../../apis/cards';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildCardLoadPayload,
    buildNcmcLoadPayload,
    extractNcmcBalance,
} from './payloads';

const ENV = process.env.ENV || 'qa';
const LOAD_AMOUNT = '10000';
const LOAD_AMOUNT_NCMC = '2000';

/**
 * Card-to-wallet mapping from defaults.json:
 *  GPR_MIN_KYC_CARD_ID    → GPR_DEFAULT_WALLET_ID      (via-account IFT)
 *  GPR_FULL_KYC_CARD_ID   → GPR_DEFAULT_WALLET_ID      (via-account IFT)
 *  GC_RUPAY_CARD_ID       → GC_RUPAY_DEFAULT_WALLET_ID (via-account IFT)
 *  NO_KYC_NCMC_CARD_ID    → demoNcmcMoneyLoad          (separate API)
 */
interface CardLoadConfig {
    label: string;
    cardIdKey: string;
    walletIdKey: string;
}

const IFT_CARD_CONFIGS: CardLoadConfig[] = [
    { label: 'GPR Min KYC', cardIdKey: 'GPR_MIN_KYC_CARD_ID', walletIdKey: 'GPR_DEFAULT_WALLET_ID' },
    { label: 'GPR Full KYC', cardIdKey: 'GPR_FULL_KYC_CARD_ID', walletIdKey: 'GPR_DEFAULT_WALLET_ID' },
    { label: 'Gift Card (GC Rupay)', cardIdKey: 'GC_RUPAY_CARD_ID', walletIdKey: 'GC_RUPAY_DEFAULT_WALLET_ID' },
];

test.describe('Indian Bank — Load Default Cards', () => {
    test.describe.configure({ mode: 'parallel', timeout: 120000 });

    let issuerToken: string;
    let defaults: Record<string, any>;

    test.beforeAll(async ({ request }) => {
        const issuerTokenHelper = new IssuerTokenHelper(request);
        const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken(
            'INDIANBANK', undefined, undefined, { useCache: true }
        );
        issuerToken = issuerTokenDetails.token;
        defaults = DefaultsManager.getDefaults(ENV, 'indianbank');
    });

    // ─── IFT via-account loads (GPR Min KYC, GPR Full KYC, Gift Card) ──────────
    for (const config of IFT_CARD_CONFIGS) {
        test(`should load ₹${LOAD_AMOUNT} to ${config.label} card via account`, async ({ request }, testInfo) => {
            const apiClient = new ApiClient(request);
            const cardLoadApi = new CardLoadApi(apiClient);
            const cardsApi = new CardsApi(apiClient);

            const cardId = defaults[config.cardIdKey];
            const walletId = defaults[config.walletIdKey];

            if (!cardId) throw new Error(`${config.cardIdKey} not found in defaults.json for env "${ENV}".`);
            if (!walletId) throw new Error(`${config.walletIdKey} not found in defaults.json for env "${ENV}".`);

            const slug = config.label.replace(/\s+/g, '-').toLowerCase();
            console.log(`\n=== Loading ${config.label} ===`);
            console.log(`  Card ID : ${cardId}`);
            console.log(`  Wallet  : ${walletId}`);
            console.log(`  Amount  : ₹${LOAD_AMOUNT}`);

            // 1. Balance before
            const beforeResponse = await cardsApi.fetchCardDetails(cardId, issuerToken);
            const beforeBody = await safeParseBody(beforeResponse);
            await attachJsonResponse(testInfo, {
                status: beforeResponse.status(), headers: beforeResponse.headers(),
                body: beforeBody, name: `${slug}-balance-before`,
            });
            const balanceBefore = parseFloat(beforeBody?.wallets?.prepaidBalance || '0');
            console.log(`  Balance before: ₹${balanceBefore}`);

            // 2. Load via account
            const payload = buildCardLoadPayload(cardId, walletId, LOAD_AMOUNT);
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account', token: issuerToken,
                payload, name: `${slug}-load-request`,
            });

            const loadResponse = await cardLoadApi.loadCard(payload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);
            await attachJsonResponse(testInfo, {
                status: loadResponse.status(), headers: loadResponse.headers(),
                body: loadBody, name: `${slug}-load-response`,
            });

            expect([200, 201, 202]).toContain(loadResponse.status());
            console.log(`  ✅ Load response: ${loadResponse.status()}`);

            // 3. Verify balance increased
            let balanceAfter = balanceBefore;
            let retries = 10;
            while (retries > 0 && balanceAfter <= balanceBefore) {
                await new Promise(r => setTimeout(r, 3000));
                const afterResponse = await cardsApi.fetchCardDetails(cardId, issuerToken);
                const afterBody = await safeParseBody(afterResponse);
                if (afterResponse.status() === 200) {
                    balanceAfter = parseFloat(afterBody?.wallets?.prepaidBalance || '0');
                }
                retries--;
            }

            console.log(`  Balance after : ₹${balanceAfter}`);
            expect(balanceAfter).toBeGreaterThan(balanceBefore);
            console.log(`  ✅ ${config.label} loaded (₹${balanceBefore} → ₹${balanceAfter})`);
        });
    }

    // ─── NCMC load via demoNcmcMoneyLoad ─────────────────────────────────────────
    test(`should load ₹${LOAD_AMOUNT_NCMC} to No KYC NCMC card via demoNcmcMoneyLoad`, async ({ request }, testInfo) => {
        const apiClient = new ApiClient(request);
        const cardsApi = new CardsApi(apiClient);
        const ncmcLoadApi = new NcmcLoadApi(apiClient);

        const cardId = defaults['NO_KYC_NCMC_CARD_ID'];
        if (!cardId) throw new Error(`NO_KYC_NCMC_CARD_ID not found in defaults.json for env "${ENV}".`);

        console.log(`\n=== Loading No KYC NCMC ===`);
        console.log(`  Card ID : ${cardId}`);
        console.log(`  Amount  : ₹${LOAD_AMOUNT_NCMC}`);
        console.log(`  API     : /issuance/v1/demoNcmcMoneyLoad`);

        // 1. Balance before
        const beforeResponse = await cardsApi.fetchCardDetails(cardId, issuerToken);
        const beforeBody = await safeParseBody(beforeResponse);
        await attachJsonResponse(testInfo, {
            status: beforeResponse.status(), headers: beforeResponse.headers(),
            body: beforeBody, name: 'ncmc-balance-before',
        });
        const balanceBefore = extractNcmcBalance(beforeBody);
        console.log(`  Balance before: ₹${balanceBefore}`);
        console.log(`  Wallet structure:`, JSON.stringify(beforeBody?.wallets, null, 2));

        // 2. Load via demoNcmcMoneyLoad
        const payload = buildNcmcLoadPayload(cardId, LOAD_AMOUNT_NCMC);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoNcmcMoneyLoad', token: issuerToken,
            payload, name: 'ncmc-load-request',
        });

        const loadResponse = await ncmcLoadApi.loadNcmcCard(payload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(), headers: loadResponse.headers(),
            body: loadBody, name: 'ncmc-load-response',
        });

        expect([200, 201, 202]).toContain(loadResponse.status());
        console.log(`  ✅ NCMC Load response: ${loadResponse.status()}`);

        // 3. Verify balance increased
        let balanceAfter = balanceBefore;
        let retries = 10;
        while (retries > 0 && balanceAfter <= balanceBefore) {
            await new Promise(r => setTimeout(r, 3000));
            const afterResponse = await cardsApi.fetchCardDetails(cardId, issuerToken);
            const afterBody = await safeParseBody(afterResponse);
            if (afterResponse.status() === 200) {
                balanceAfter = extractNcmcBalance(afterBody);
                if (retries === 1) {
                    console.log(`  Last retry wallet structure:`, JSON.stringify(afterBody?.wallets, null, 2));
                }
            }
            retries--;
        }

        console.log(`  Balance after : ₹${balanceAfter}`);
        expect(balanceAfter).toBeGreaterThan(balanceBefore);
        console.log(`  ✅ NCMC loaded (₹${balanceBefore} → ₹${balanceAfter})`);
    });
});
