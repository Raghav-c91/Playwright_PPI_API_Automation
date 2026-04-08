//ENV={qa,sb} npx playwright test tests/api/fyp/kyc/tcc-gpr-limits/perTransactionLimits.spec.ts --workers=3

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../../clients/apiClient';
import { DemoTransactionApi } from '../../../../../apis/demoTransactions';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../../utils/loginTokenHelper';
import { FYP_LIMITS } from '../../../../../constants/fyp/limit.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../../helpers/apiTestUtils';
import { TestDataGenerator } from '../../../../../utils/testDataGenerator';
import { buildDemoTxnPayload } from '../../transactions/payloadBuilder';
import { createFreshFypKycCard, loadFypCard, performDemoTxnWithRetry, performChannelTxnWithRetry } from './fypKycHelpers';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let tokenDetails: LoginTokenDetails;

test.describe('TCC GPR · KYC per-transaction limits (FYP issuer)', () => {
    test.describe.configure({ mode: 'parallel', timeout: 600000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });
    });

    // ──────────────────── FULL_KYC ────────────────────

    test(`Positive : FULL KYC per-transaction load limit (Max ₹${FYP_LIMITS.FULL_KYC.LOAD.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_FULL_KYC', undefined, testInfo);
        const limit = FYP_LIMITS.FULL_KYC.LOAD.PER_TXN;

        await test.step(`Negative : Load ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const payload = {
                cardId,
                wallets: [{ walletId, amount: (limit + 1).toString() }],
                narration: 'Over limit load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
            };

            await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload, name: 'over-limit-request' });

            const apiClient = new ApiClient(request);
            const response = await apiClient.post('/issuance/v1/card/load', payload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'over-limit-response' });

            expect(response.status() >= 400 || body?.failedWallets > 0).toBeTruthy();
            console.log(`Per-txn load limit enforced (₹${(limit + 1).toLocaleString()} rejected)`);
        });

        await test.step(`Positive : Load ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const payload = {
                cardId,
                wallets: [{ walletId, amount: limit.toString() }],
                narration: 'Valid limit load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
            };

            await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload, name: 'valid-load-request' });

            const apiClient = new ApiClient(request);
            const response = await apiClient.post('/issuance/v1/card/load', payload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'valid-load-response' });

            expect([200, 201, 202]).toContain(response.status());
            expect(body?.successfulWallets).toBe(1);
            console.log(`Valid load succeeded (₹${limit.toLocaleString()})`);
        });
    });

    test(`Positive : FULL KYC POS per-transaction limit (Max ₹${FYP_LIMITS.FULL_KYC.POS.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_FULL_KYC', undefined, testInfo);
        const limit = FYP_LIMITS.FULL_KYC.POS.PER_TXN;
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, FYP_LIMITS.FULL_KYC.MAX_BALANCE, FYP_LIMITS.FULL_KYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : POS ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'POS', (limit + 1).toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'pos-over-limit-request' });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'pos-over-limit-response' });

            expect(txnBody?.rc).not.toBe('00');
            console.log(`POS per-txn limit enforced (rc=${txnBody?.rc})`);
        });

        await test.step(`Positive : POS ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'POS', limit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'pos-valid-request' });

            const { txnBody } = await performDemoTxnWithRetry(
                demoTxnApi, txnPayload as any, tokenDetails.token, testInfo, 'pos-valid'
            );

            expect(txnBody?.rc).toBe('00');
            console.log(`Valid POS succeeded (₹${limit.toLocaleString()})`);
        });
    });

    test(`Positive : FULL KYC ECOM per-transaction limit (Max ₹${FYP_LIMITS.FULL_KYC.ECOM.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_FULL_KYC', undefined, testInfo);
        const limit = FYP_LIMITS.FULL_KYC.ECOM.PER_TXN;
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, FYP_LIMITS.FULL_KYC.MAX_BALANCE, FYP_LIMITS.FULL_KYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : ECOM ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', (limit + 1).toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'ecom-over-limit-request' });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'ecom-over-limit-response' });

            expect(txnBody?.rc).not.toBe('00');
            console.log(`ECOM per-txn limit enforced (rc=${txnBody?.rc})`);
        });

        await test.step(`Positive : ECOM ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', limit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'ecom-valid-request' });

            const { txnBody } = await performDemoTxnWithRetry(
                demoTxnApi, txnPayload as any, tokenDetails.token, testInfo, 'ecom-valid'
            );

            expect(txnBody?.rc).toBe('00');
            console.log(`Valid ECOM succeeded (₹${limit.toLocaleString()})`);
        });
    });

    test(`Positive : FULL KYC DIRECT per-transaction limit (Max ₹${FYP_LIMITS.FULL_KYC.DIRECT.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId, accId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_FULL_KYC', undefined, testInfo);
        const limit = FYP_LIMITS.FULL_KYC.DIRECT.PER_TXN;
        const apiClient = new ApiClient(request);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, FYP_LIMITS.FULL_KYC.MAX_BALANCE, FYP_LIMITS.FULL_KYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : DIRECT ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const { txnBody } = await performChannelTxnWithRetry(apiClient, tokenDetails.token, cardId, accId, walletId, 'DIRECT', (limit + 1).toString(), testInfo, 'direct-over-limit', 0);
            expect(txnBody?.rc).not.toBe('00');
            console.log(`DIRECT per-txn limit enforced (rc=${txnBody?.rc})`);
        });

        await test.step(`Positive : DIRECT ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const { txnBody } = await performChannelTxnWithRetry(apiClient, tokenDetails.token, cardId, accId, walletId, 'DIRECT', limit.toString(), testInfo, 'direct-valid');
            expect(txnBody?.rc).toBe('00');
            console.log(`Valid DIRECT succeeded (₹${limit.toLocaleString()})`);
        });
    });

    test(`Positive : FULL KYC TAP per-transaction limit (Max ₹${FYP_LIMITS.FULL_KYC.TAP.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_FULL_KYC', undefined, testInfo);
        const limit = FYP_LIMITS.FULL_KYC.TAP.PER_TXN;
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, limit + 2000, FYP_LIMITS.FULL_KYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : TAP ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', (limit + 1).toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'tap-over-limit-request' });

            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'tap-over-limit-response' });

            expect(txnBody?.rc).not.toBe('00');
            console.log(`TAP per-txn limit enforced (rc=${txnBody?.rc})`);
        });

        await test.step(`Positive : TAP ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', limit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'tap-valid-request' });

            const { txnBody } = await performDemoTxnWithRetry(
                demoTxnApi, txnPayload as any, tokenDetails.token, testInfo, 'tap-valid'
            );

            expect(txnBody?.rc).toBe('00');
            console.log(`Valid TAP succeeded (₹${limit.toLocaleString()})`);
        });
    });

    test.skip(`Negative : FULL KYC ATM per-transaction - channel disabled`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_FULL_KYC', undefined, testInfo);
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, 5000, FYP_LIMITS.FULL_KYC.LOAD.PER_TXN, false, undefined, testInfo);

        const txnPayload = buildDemoTxnPayload(cardId, 'ATM', '2000');
        await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'atm-disabled-request' });

        const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
        const txnBody = await safeParseBody(txnResponse);
        await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'atm-disabled-response' });

        expect(txnBody?.rc).not.toBe('00');
        console.log(`ATM channel disabled (rc=${txnBody?.rc})`);
    });

    // ──────────────────── EKYC ────────────────────

    test(`Positive : EKYC per-transaction load limit (Max ₹${FYP_LIMITS.EKYC.LOAD.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_EKYC', undefined, testInfo);
        const limit = FYP_LIMITS.EKYC.LOAD.PER_TXN;

        await test.step(`Negative : Load ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const payload = {
                cardId,
                wallets: [{ walletId, amount: (limit + 1).toString() }],
                narration: 'Over limit load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
            };
            await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload, name: 'ekyc-over-limit-request' });

            const apiClient = new ApiClient(request);
            const response = await apiClient.post('/issuance/v1/card/load', payload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'ekyc-over-limit-response' });

            expect(response.status() >= 400 || body?.failedWallets > 0).toBeTruthy();
            console.log(`EKYC per-txn load limit enforced`);
        });

        await test.step(`Positive : Load ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const payload = {
                cardId,
                wallets: [{ walletId, amount: limit.toString() }],
                narration: 'Valid limit load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
            };
            await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload, name: 'ekyc-valid-load-request' });

            const apiClient = new ApiClient(request);
            const response = await apiClient.post('/issuance/v1/card/load', payload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'ekyc-valid-load-response' });

            expect([200, 201, 202]).toContain(response.status());
            expect(body?.successfulWallets).toBe(1);
            console.log(`EKYC valid load succeeded (₹${limit.toLocaleString()})`);
        });
    });

    test(`Positive : EKYC POS per-transaction limit (Max ₹${FYP_LIMITS.EKYC.POS.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_EKYC', undefined, testInfo);
        const limit = FYP_LIMITS.EKYC.POS.PER_TXN;
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, limit + 2000, FYP_LIMITS.EKYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : POS ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'POS', (limit + 1).toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'ekyc-pos-over-request' });
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'ekyc-pos-over-response' });
            expect(txnBody?.rc).not.toBe('00');
        });

        await test.step(`Positive : POS ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'POS', limit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'ekyc-pos-valid-request' });
            const { txnBody } = await performDemoTxnWithRetry(
                demoTxnApi, txnPayload as any, tokenDetails.token, testInfo, 'ekyc-pos-valid'
            );
            expect(txnBody?.rc).toBe('00');
        });
    });

    test(`Positive : EKYC ECOM per-transaction limit (Max ₹${FYP_LIMITS.EKYC.ECOM.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_EKYC', undefined, testInfo);
        const limit = FYP_LIMITS.EKYC.ECOM.PER_TXN;
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, limit + 2000, FYP_LIMITS.EKYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : ECOM ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', (limit + 1).toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'ekyc-ecom-over-request' });
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'ekyc-ecom-over-response' });
            expect(txnBody?.rc).not.toBe('00');
        });

        await test.step(`Positive : ECOM ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', limit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'ekyc-ecom-valid-request' });
            const { txnBody } = await performDemoTxnWithRetry(
                demoTxnApi, txnPayload as any, tokenDetails.token, testInfo, 'ekyc-ecom-valid'
            );
            expect(txnBody?.rc).toBe('00');
        });
    });

    test(`Positive : EKYC DIRECT per-transaction limit (Max ₹${FYP_LIMITS.EKYC.DIRECT.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId, accId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_EKYC', undefined, testInfo);
        const limit = FYP_LIMITS.EKYC.DIRECT.PER_TXN;
        const apiClient = new ApiClient(request);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, limit + 2000, FYP_LIMITS.EKYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : DIRECT ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const { txnBody } = await performChannelTxnWithRetry(apiClient, tokenDetails.token, cardId, accId, walletId, 'DIRECT', (limit + 1).toString(), testInfo, 'ekyc-direct-over', 0);
            expect(txnBody?.rc).not.toBe('00');
        });

        await test.step(`Positive : DIRECT ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const { txnBody } = await performChannelTxnWithRetry(apiClient, tokenDetails.token, cardId, accId, walletId, 'DIRECT', limit.toString(), testInfo, 'ekyc-direct-valid');
            expect(txnBody?.rc).toBe('00');
        });
    });

    test(`Positive : EKYC TAP per-transaction limit (Max ₹${FYP_LIMITS.EKYC.TAP.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_EKYC', undefined, testInfo);
        const limit = FYP_LIMITS.EKYC.TAP.PER_TXN;
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, limit + 2000, FYP_LIMITS.EKYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : TAP ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', (limit + 1).toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'ekyc-tap-over-request' });
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'ekyc-tap-over-response' });
            expect(txnBody?.rc).not.toBe('00');
        });

        await test.step(`Positive : TAP ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', limit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'ekyc-tap-valid-request' });
            const { txnBody } = await performDemoTxnWithRetry(
                demoTxnApi, txnPayload as any, tokenDetails.token, testInfo, 'ekyc-tap-valid'
            );
            expect(txnBody?.rc).toBe('00');
        });
    });

    test.skip(`Negative : EKYC ATM per-transaction - channel disabled`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_EKYC', undefined, testInfo);
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, 5000, FYP_LIMITS.EKYC.LOAD.PER_TXN, false, undefined, testInfo);
        const txnPayload = buildDemoTxnPayload(cardId, 'ATM', '2000');
        await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'ekyc-atm-disabled-request' });
        const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
        const txnBody = await safeParseBody(txnResponse);
        await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'ekyc-atm-disabled-response' });
        expect(txnBody?.rc).not.toBe('00');
    });

    // ──────────────────── MIN_KYC ────────────────────

    test(`Positive : MIN KYC per-transaction load limit (Max ₹${FYP_LIMITS.MIN_KYC.LOAD.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_MINIMUM', undefined, testInfo);
        const limit = FYP_LIMITS.MIN_KYC.LOAD.PER_TXN;

        await test.step(`Negative : Load ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const payload = {
                cardId,
                wallets: [{ walletId, amount: (limit + 1).toString() }],
                narration: 'Over limit load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
            };
            await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload, name: 'min-over-limit-request' });

            const apiClient = new ApiClient(request);
            const response = await apiClient.post('/issuance/v1/card/load', payload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'min-over-limit-response' });

            expect(response.status() >= 400 || body?.failedWallets > 0).toBeTruthy();
            console.log(`MIN KYC per-txn load limit enforced`);
        });

        await test.step(`Positive : Load ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const payload = {
                cardId,
                wallets: [{ walletId, amount: limit.toString() }],
                narration: 'Valid limit load',
                refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
            };
            await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: tokenDetails.token, payload, name: 'min-valid-load-request' });

            const apiClient = new ApiClient(request);
            const response = await apiClient.post('/issuance/v1/card/load', payload, {
                timeout: 60000,
                headers: { Authorization: `Bearer ${tokenDetails.token}`, 'Content-Type': 'application/json' },
            });
            const body = await safeParseBody(response);
            await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: 'min-valid-load-response' });

            expect([200, 201, 202]).toContain(response.status());
            expect(body?.successfulWallets).toBe(1);
            console.log(`MIN KYC valid load succeeded (₹${limit.toLocaleString()})`);
        });
    });

    test(`Positive : MIN KYC POS per-transaction limit (Max ₹${FYP_LIMITS.MIN_KYC.POS.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_MINIMUM', undefined, testInfo);
        const limit = FYP_LIMITS.MIN_KYC.POS.PER_TXN;
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, FYP_LIMITS.MIN_KYC.MAX_BALANCE, FYP_LIMITS.MIN_KYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : POS ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'POS', (limit + 1).toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'min-pos-over-request' });
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'min-pos-over-response' });
            expect(txnBody?.rc).not.toBe('00');
        });

        await test.step(`Positive : POS ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'POS', limit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'min-pos-valid-request' });
            const { txnBody } = await performDemoTxnWithRetry(
                demoTxnApi, txnPayload as any, tokenDetails.token, testInfo, 'min-pos-valid'
            );
            expect(txnBody?.rc).toBe('00');
        });
    });

    test(`Positive : MIN KYC ECOM per-transaction limit (Max ₹${FYP_LIMITS.MIN_KYC.ECOM.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_MINIMUM', undefined, testInfo);
        const limit = FYP_LIMITS.MIN_KYC.ECOM.PER_TXN;
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, FYP_LIMITS.MIN_KYC.MAX_BALANCE, FYP_LIMITS.MIN_KYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : ECOM ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', (limit + 1).toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'min-ecom-over-request' });
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'min-ecom-over-response' });
            expect(txnBody?.rc).not.toBe('00');
        });

        await test.step(`Positive : ECOM ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'ECOM', limit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'min-ecom-valid-request' });
            const { txnBody } = await performDemoTxnWithRetry(
                demoTxnApi, txnPayload as any, tokenDetails.token, testInfo, 'min-ecom-valid'
            );
            expect(txnBody?.rc).toBe('00');
        });
    });

    test(`Positive : MIN KYC DIRECT per-transaction limit (Max ₹${FYP_LIMITS.MIN_KYC.DIRECT.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId, accId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_MINIMUM', undefined, testInfo);
        const limit = FYP_LIMITS.MIN_KYC.DIRECT.PER_TXN;
        const apiClient = new ApiClient(request);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, FYP_LIMITS.MIN_KYC.MAX_BALANCE, FYP_LIMITS.MIN_KYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : DIRECT ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const { txnBody } = await performChannelTxnWithRetry(apiClient, tokenDetails.token, cardId, accId, walletId, 'DIRECT', (limit + 1).toString(), testInfo, 'min-direct-over', 0);
            expect(txnBody?.rc).not.toBe('00');
        });

        await test.step(`Positive : DIRECT ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const { txnBody } = await performChannelTxnWithRetry(apiClient, tokenDetails.token, cardId, accId, walletId, 'DIRECT', limit.toString(), testInfo, 'min-direct-valid');
            expect(txnBody?.rc).toBe('00');
        });
    });

    test(`Positive : MIN KYC TAP per-transaction limit (Max ₹${FYP_LIMITS.MIN_KYC.TAP.PER_TXN.toLocaleString()})`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_MINIMUM', undefined, testInfo);
        const limit = FYP_LIMITS.MIN_KYC.TAP.PER_TXN;
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, limit + 2000, FYP_LIMITS.MIN_KYC.LOAD.PER_TXN, false, undefined, testInfo);

        await test.step(`Negative : TAP ₹${(limit + 1).toLocaleString()} (should fail)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', (limit + 1).toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'min-tap-over-request' });
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
            const txnBody = await safeParseBody(txnResponse);
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'min-tap-over-response' });
            expect(txnBody?.rc).not.toBe('00');
        });

        await test.step(`Positive : TAP ₹${limit.toLocaleString()} (should succeed)`, async () => {
            const txnPayload = buildDemoTxnPayload(cardId, 'TAP', limit.toString());
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'min-tap-valid-request' });
            const { txnBody } = await performDemoTxnWithRetry(
                demoTxnApi, txnPayload as any, tokenDetails.token, testInfo, 'min-tap-valid'
            );
            expect(txnBody?.rc).toBe('00');
        });
    });

    test.skip(`Negative : MIN KYC ATM - not allowed`, async ({ request }, testInfo) => {
        const { cardId, walletId } = await createFreshFypKycCard(request, tokenDetails.token, 'FYP_MINIMUM', undefined, testInfo);
        const apiClient = new ApiClient(request);
        const demoTxnApi = new DemoTransactionApi(apiClient);

        await loadFypCard(apiClient, tokenDetails.token, cardId, walletId, 5000, FYP_LIMITS.MIN_KYC.LOAD.PER_TXN, false, undefined, testInfo);
        const txnPayload = buildDemoTxnPayload(cardId, 'ATM', '2000');
        await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: tokenDetails.token, payload: txnPayload, name: 'min-atm-disabled-request' });
        const txnResponse = await demoTxnApi.performTransaction(txnPayload, tokenDetails.token);
        const txnBody = await safeParseBody(txnResponse);
        await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: 'min-atm-disabled-response' });
        expect(txnBody?.rc).not.toBe('00');
    });
});
