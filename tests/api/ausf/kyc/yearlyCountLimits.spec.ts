//ENV={qa,sb} npx playwright test tests/api/ausf/kyc/yearlyCountLimits.spec.ts --workers=4
// Yearly transaction COUNT limit tests: 999 transactions per type
// Runtime: ~30 minutes per test (42 batches × 24 txns with load+backdate per batch)

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';
import { buildCardholderPayload, buildCardLoadPayload } from '../cardholders/payloadBuilder';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import { ORG_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/ausf/org.constants';
import { DEFAULT_WALLET_ID } from '../../../../constants/ausf/defaults';

// Yearly transaction count limit: 999 transactions
const YEARLY_TXN_COUNT_LIMIT = 999;
const TXN_AMOUNT = 1; // ₹1 per transaction
const BATCH_SIZE = 24; // Stay UNDER daily limit of 25 txns

test.describe('AUSF FULL_KYC Yearly Transaction Count Limits', () => {
    test.describe.configure({ mode: 'parallel', timeout: 1800000 }); // 30 minutes per test

    let adminToken: string;
    let issuerToken: string;

    test.beforeAll(async ({ request }) => {
        const loginHelper = new LoginTokenHelper(request);
        const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = loginDetails.token;

        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });
        issuerToken = issuerDetails.token;
    });

    /**
     * Helper: Create fresh FULL_KYC card (NO initial load - we'll load per batch)
     */
    async function createFreshCard(request: any, testInfo: any, txnType: 'ECOM' | 'ATM' | 'POS' | 'TAP'): Promise<{ cardId: string, mobile: string, walletId: string }> {
        const apiClient = new ApiClient(request);
        const cardholderApi = new CardholderApi(apiClient);
        const walletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;

        // Load Default Client ID
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
        }

        const payload = buildCardholderPayload(ORG_ID ?? undefined, { clientId: CLIENT_ID ?? defaults.DEFAULT_CLIENT_ID });
        const mobile = payload.mobile as string;

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: adminToken,
            payload,
            name: 'create-cardholder-request'
        });

        const response = await cardholderApi.createAusfCardholder(payload, adminToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'create-cardholder-response'
        });

        if (response.status() !== 200) {
            console.error('Cardholder creation failed:', JSON.stringify(body, null, 2));
            throw new Error(`Cardholder creation failed with status ${response.status()}`);
        }

        const cardId = (body as any).cardId ||
            (body as any).cardholderId ||
            (body as any).id ||
            (body as any).card?.cardId ||
            (body as any).card?.id ||
            (body as any).data?.cardId;

        if (!cardId) {
            console.error('Response body:', JSON.stringify(body, null, 2));
            throw new Error('Failed to extract card ID from response');
        }

        console.log(`✅ Created AUSF FULL_KYC card: ${cardId}`);
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Enable all flags
        const cardFlagsApi = new CardFlagsApi(apiClient);
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/flags`,
            token: adminToken,
            payload: flagsPayload,
            name: 'enable-flags-request'
        });

        const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, adminToken);
        const flagsBody = await safeParseBody(flagsResponse);

        await attachJsonResponse(testInfo, {
            status: flagsResponse.status(),
            headers: flagsResponse.headers(),
            body: flagsBody,
            name: 'enable-flags-response'
        });

        console.log(`✅ Enabled all flags for ${txnType}`);
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Set ATM PIN if needed
        if (txnType !== 'ECOM') {
            const atmPinHelper = new AtmPinHelper();
            await atmPinHelper.setAtmPin(mobile, '111111', '111111', '1111');
            console.log(`✅ ATM PIN set for ${txnType}`);
            await new Promise(resolve => setTimeout(resolve, 2000));
        }

        return { cardId, mobile, walletId };
    }

    /**
     * Helper: Perform transactions with per-batch loading and immediate backdating
     */
    async function performBatchedTransactions(
        request: any,
        testInfo: any,
        cardId: string,
        txnType: 'ECOM' | 'ATM' | 'POS' | 'TAP',
        totalTxns: number,
        batchSize: number,
        walletId: string
    ): Promise<number> {
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);

        let txnCount = 0;
        let failedTxns = 0;
        const totalBatches = Math.ceil(totalTxns / batchSize);

        // Load once at start with enough for all transactions + buffer
        const INITIAL_LOAD = (totalTxns + 100) * TXN_AMOUNT; // ₹1099 for 999+100 buffer
        console.log(`\n=== Performing ${totalTxns} ${txnType} transactions in ${totalBatches} batches ===`);
        console.log(`Strategy: Load ₹${INITIAL_LOAD} once → ${batchSize} txns/batch × ₹${TXN_AMOUNT} → backdate 35 days\n`);

        // Initial load (once)
        console.log(`Loading ₹${INITIAL_LOAD} upfront...`);
        const loadPayload = buildCardLoadPayload(cardId, walletId, INITIAL_LOAD.toString());

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerToken,
            payload: loadPayload,
            name: 'initial-load-request'
        });

        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const loadBody = await safeParseBody(loadResponse);

        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'initial-load-response'
        });

        if (loadResponse.status() !== 200) {
            throw new Error(`Initial load failed: ${loadResponse.status()} - ${JSON.stringify(loadBody)}`);
        }
        console.log(`✅ Loaded ₹${INITIAL_LOAD}`);

        // Backdate load entries by 35 days to avoid daily load limits
        const loadBackdatePayload = CardBackdateApi.buildBackdatePayload(35 * 24, 'Initial Load Backdate');
        await cardBackdateApi.backdateCardLoadEntries(cardId, loadBackdatePayload, adminToken);
        console.log(`✅ Load entries backdated by 35 days`);
        await new Promise(resolve => setTimeout(resolve, 2000));

        for (let batch = 1; batch <= totalBatches; batch++) {
            const txnsInBatch = batch === totalBatches ? (totalTxns % batchSize) || batchSize : batchSize;

            await test.step(`Batch ${batch}/${totalBatches}: ${txnsInBatch} ${txnType} txns`, async () => {
                if (batch % 10 === 1 || batch === totalBatches) {
                    console.log(`\n--- Batch ${batch}/${totalBatches} (${txnCount}/${totalTxns} completed) ---`);
                }

                for (let i = 0; i < txnsInBatch; i++) {
                    const txnPayload = buildDemoTxnPayload(cardId, txnType, TXN_AMOUNT.toString());

                    // Attach first txn, every 100th, and last txn of each batch milestone
                    const shouldAttach = (txnCount === 0) ||
                        (txnCount > 0 && (txnCount + 1) % 100 === 0) ||
                        ((batch === 1 || batch % 10 === 0 || batch === totalBatches) && i === 0);

                    if (shouldAttach) {
                        await attachJsonRequest(testInfo, {
                            url: '/issuance/v1/demoTxn',
                            token: adminToken,
                            payload: txnPayload,
                            name: `txn-${txnCount + 1}-request`
                        });
                    }

                    const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
                    const txnBody = await safeParseBody(txnResponse);

                    if (shouldAttach) {
                        await attachJsonResponse(testInfo, {
                            status: txnResponse.status(),
                            headers: txnResponse.headers(),
                            body: txnBody,
                            name: `txn-${txnCount + 1}-response`
                        });
                    }

                    if (txnBody?.rc === '00' && txnBody?.txnId) {
                        txnCount++;

                        // IMMEDIATELY backdate this transaction by 35 days
                        const backdateHours = 35 * 24;
                        const backdatePayload = CardBackdateApi.buildBackdatePayload(backdateHours, `Txn ${txnCount}`);
                        await cardBackdateApi.backdateCardTransaction(cardId, txnBody.txnId, backdatePayload, adminToken);
                    } else {
                        failedTxns++;
                        console.log(`⚠️ Txn ${txnCount + failedTxns} failed: RC='${txnBody?.rc || 'N/A'}'`);

                        if (txnBody?.rc === '65' || txnBody?.rc === '61' || txnBody?.rc === '51') {
                            throw new Error(`Transaction failed at txn ${txnCount + 1}: RC='${txnBody?.rc}'`);
                        }
                    }

                    if ((i + 1) % 5 === 0) await new Promise(resolve => setTimeout(resolve, 100));
                }

                if (batch % 10 === 0 || batch === totalBatches) {
                    console.log(`  ✅ Batch ${batch} complete: ${txnCount}/${totalTxns} total transactions`);
                }

                await new Promise(resolve => setTimeout(resolve, 300));
            });
        }

        console.log(`\n✅ Completed ${txnCount} ${txnType} transactions (${failedTxns} failed)\n`);
        return txnCount;
    }

    test('FULL_KYC: Yearly POS Count Limit (999 transactions)', async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshCard(request, testInfo, 'POS');

        console.log('\n=== AUSF Yearly POS Count Limit Test (999 transactions) ===');
        console.log('Strategy: 42 batches × 24 transactions with load+backdate per batch\n');

        const txnCount = await performBatchedTransactions(request, testInfo, cardId, 'POS', YEARLY_TXN_COUNT_LIMIT, BATCH_SIZE, walletId);
        expect(txnCount).toBe(YEARLY_TXN_COUNT_LIMIT);

        await test.step('Verify yearly count limit: 1000th transaction should fail', async () => {
            console.log('\n=== Verifying Yearly POS Count Limit ===');
            console.log(`Total POS transactions: ${txnCount}`);

            const apiClient = new ApiClient(request);
            const cardLoadApi = new CardLoadApi(apiClient);
            const demoTxnApi = new DemoTransactionApi(apiClient);

            // Load for final transaction
            const loadPayload = buildCardLoadPayload(cardId, walletId, TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'limit-verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'limit-verification-load-response'
            });

            await new Promise(resolve => setTimeout(resolve, 1000));

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'POS', TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: adminToken,
                payload: limitTxnPayload,
                name: 'limit-verification-txn-request'
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, adminToken);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: 'limit-verification-txn-response'
            });

            console.log(`1000th Transaction: RC='${limitTxnBody?.rc || 'N/A'}'`);
            expect(limitTxnBody?.rc).not.toBe('00');
            console.log(`\n✅ Yearly POS Count Limit (999) enforced with RC='${limitTxnBody?.rc}'`);
        });
    });

    test('FULL_KYC: Yearly ATM Count Limit (999 transactions)', async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshCard(request, testInfo, 'ATM');

        console.log('\n=== AUSF Yearly ATM Count Limit Test (999 transactions) ===');

        const txnCount = await performBatchedTransactions(request, testInfo, cardId, 'ATM', YEARLY_TXN_COUNT_LIMIT, BATCH_SIZE, walletId);
        expect(txnCount).toBe(YEARLY_TXN_COUNT_LIMIT);

        await test.step('Verify yearly count limit: 1000th transaction should fail', async () => {
            const apiClient = new ApiClient(request);
            const cardLoadApi = new CardLoadApi(apiClient);
            const demoTxnApi = new DemoTransactionApi(apiClient);

            const loadPayload = buildCardLoadPayload(cardId, walletId, TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'limit-verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'limit-verification-load-response'
            });

            await new Promise(resolve => setTimeout(resolve, 1000));

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'ATM', TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: adminToken,
                payload: limitTxnPayload,
                name: 'limit-verification-txn-request'
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, adminToken);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: 'limit-verification-txn-response'
            });

            expect(limitTxnBody?.rc).not.toBe('00');
            console.log(`\n✅ Yearly ATM Count Limit (999) enforced with RC='${limitTxnBody?.rc}'`);
        });
    });

    test('FULL_KYC: Yearly ECOM Count Limit (999 transactions)', async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshCard(request, testInfo, 'ECOM');

        console.log('\n=== AUSF Yearly ECOM Count Limit Test (999 transactions) ===');

        const txnCount = await performBatchedTransactions(request, testInfo, cardId, 'ECOM', YEARLY_TXN_COUNT_LIMIT, BATCH_SIZE, walletId);
        expect(txnCount).toBe(YEARLY_TXN_COUNT_LIMIT);

        await test.step('Verify yearly count limit: 1000th transaction should fail', async () => {
            const apiClient = new ApiClient(request);
            const cardLoadApi = new CardLoadApi(apiClient);
            const demoTxnApi = new DemoTransactionApi(apiClient);

            const loadPayload = buildCardLoadPayload(cardId, walletId, TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'limit-verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'limit-verification-load-response'
            });

            await new Promise(resolve => setTimeout(resolve, 1000));

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'ECOM', TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: adminToken,
                payload: limitTxnPayload,
                name: 'limit-verification-txn-request'
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, adminToken);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: 'limit-verification-txn-response'
            });

            expect(limitTxnBody?.rc).not.toBe('00');
            console.log(`\n✅ Yearly ECOM Count Limit (999) enforced with RC='${limitTxnBody?.rc}'`);
        });
    });

    test('FULL_KYC: Yearly TAP Count Limit (999 transactions)', async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshCard(request, testInfo, 'TAP');

        console.log('\n=== AUSF Yearly TAP Count Limit Test (999 transactions) ===');

        const txnCount = await performBatchedTransactions(request, testInfo, cardId, 'TAP', YEARLY_TXN_COUNT_LIMIT, BATCH_SIZE, walletId);
        expect(txnCount).toBe(YEARLY_TXN_COUNT_LIMIT);

        await test.step('Verify yearly count limit: 1000th transaction should fail', async () => {
            const apiClient = new ApiClient(request);
            const cardLoadApi = new CardLoadApi(apiClient);
            const demoTxnApi = new DemoTransactionApi(apiClient);

            const loadPayload = buildCardLoadPayload(cardId, walletId, TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load/via-account',
                token: issuerToken,
                payload: loadPayload,
                name: 'limit-verification-load-request'
            });

            const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerToken);
            const loadBody = await safeParseBody(loadResponse);

            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'limit-verification-load-response'
            });

            await new Promise(resolve => setTimeout(resolve, 1000));

            const limitTxnPayload = buildDemoTxnPayload(cardId, 'TAP', TXN_AMOUNT.toString());

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/demoTxn',
                token: adminToken,
                payload: limitTxnPayload,
                name: 'limit-verification-txn-request'
            });

            const limitTxnResponse = await demoTxnApi.performTransaction(limitTxnPayload, adminToken);
            const limitTxnBody = await safeParseBody(limitTxnResponse);

            await attachJsonResponse(testInfo, {
                status: limitTxnResponse.status(),
                headers: limitTxnResponse.headers(),
                body: limitTxnBody,
                name: 'limit-verification-txn-response'
            });

            expect(limitTxnBody?.rc).not.toBe('00');
            console.log(`\n✅ Yearly TAP Count Limit (999) enforced with RC='${limitTxnBody?.rc}'`);
        });
    });
});
