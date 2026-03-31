// ENV=qa npx playwright test tests/api/csc/kyc/impsCountLimits.spec.ts
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CustomerApi } from '../../../../apis/customers';
import { CardholderApi } from '../../../../apis/cardholders';
import { BeneficiaryApi } from '../../../../apis/beneficiary';
import { CardsApi } from '../../../../apis/cards';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CustomerKycApi } from '../../../../apis/customerKyc';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    DEFAULT_ORG_ID,
    DEFAULT_CARD_PROGRAM_ID,
    DEFAULT_WALLET_ID
} from '../../../../constants/csc/defaults';
import {
    buildCustomerPayload,
    buildCardholderPayload,
    extractCardId
} from '../orgs/payloads';

/**
 * IMPS Transaction COUNT Limits Test Suite (CSC)
 * 
 * Tests:
 * 1. Beneficiary Per-Day Limit: 5 txns/day per beneficiary
 * 2. KYC Daily Limit: 25 txns/day
 * 3. KYC Monthly Limit: 99 txns/month
 * 
 * Amount limit tests are in impsLimits.spec.ts
 */

// Cooling period bypass - IMPS has 6hr cooling period like ATM
const COOLING_PERIOD_BYPASS_HOURS = 7;

test.describe('CSC IMPS Transaction COUNT Limits', () => {
    test.describe.configure({ mode: 'serial' });

    let adminToken: string;
    let issuerToken: string;

    test.beforeAll(async ({ request }) => {
        const loginHelper = new LoginTokenHelper(request);
        const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = loginDetails.token;

        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken('CSC', undefined, undefined, { useCache: true });
        issuerToken = issuerDetails.token;
    });

    /**
     * Helper: Setup card with MPIN and customer authentication
     */
    async function setupCardWithMpin(request: any): Promise<{
        cardId: string,
        customerAccId: string,
        mobile: string,
        walletId: string,
        customerToken: string
    }> {
        const apiClient = new ApiClient(request);
        const customerApi = new CustomerApi(apiClient);
        const cardholderApi = new CardholderApi(apiClient);
        const customerKycApi = new CustomerKycApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const cardFlagsApi = new CardFlagsApi(apiClient);

        // Create customer with zero balance
        const customerPayload = buildCustomerPayload(DEFAULT_ORG_ID, DEFAULT_CARD_PROGRAM_ID, DEFAULT_WALLET_ID, '0');
        const customerResponse = await customerApi.createCustomer(customerPayload, adminToken);
        expect(customerResponse.status()).toBe(200);

        const customerBody = await safeParseBody(customerResponse);
        const mobile = (customerPayload as any).mobile;
        const fullName = (customerPayload as any).fullName;
        const email = (customerPayload as any).email;
        const customerAccId = (customerBody as any).accId; // Extract customer account ID

        // Full KYC Update
        const docValue = TestDataGenerator.generateRandomDigits(12);
        const kycPayload = CustomerKycApi.buildKycUpdatePayload(mobile, 'CSC_FULL_KYC', docValue, fullName);
        const kycResponse = await customerKycApi.updateKyc(kycPayload, adminToken);
        expect([200, 201]).toContain(kycResponse.status());

        // Create card with zero balance
        const cardPayload = buildCardholderPayload(
            DEFAULT_ORG_ID,
            DEFAULT_CARD_PROGRAM_ID,
            DEFAULT_WALLET_ID,
            fullName,
            mobile,
            email,
            'CSC IMPS Count Test'
        );

        const response = await cardholderApi.createCardholder(cardPayload, adminToken);
        expect([200, 201, 202]).toContain(response.status());
        const body = await safeParseBody(response);

        const cardId = extractCardId(body);
        if (!cardId) {
            console.error('Failed to extract Card ID. Response:', JSON.stringify(body, null, 2));
            throw new Error('Failed to extract Card ID');
        }

        console.log(`✅ Created Cardholder: ${mobile}, Card ID: ${cardId}`);
        await new Promise(resolve => setTimeout(resolve, 5000));

        // Enable all flags for the card
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        await cardFlagsApi.updateCardFlags(flagsPayload, adminToken);
        console.log(`✅ Enabled all flags for card`);
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Bypass IMPS cooling period (6hrs) by backdating card activation
        console.log('Backdating card to bypass 6hr IMPS cooling period...');
        const backdatePayload = CardBackdateApi.buildBackdatePayload(COOLING_PERIOD_BYPASS_HOURS, 'IMPS Cooling Period Bypass');
        await cardBackdateApi.backdateCard(cardId, backdatePayload, adminToken);
        await new Promise(resolve => setTimeout(resolve, 2000));
        console.log(`✅ Card backdated by ${COOLING_PERIOD_BYPASS_HOURS} hours`);

        // Setup MPIN
        const atmPinHelper = new AtmPinHelper(process.env.ENV || 'qa');
        await atmPinHelper.setupMpinOnly(mobile);
        console.log(`✅ Set MPIN for ${mobile}`);
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Authenticate cardholder
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;
        const authDetails = await cardholderAuthHelper.authenticateCardholder(
            mobileWithCountryCode,
            undefined,
            undefined,
            { useCache: false }
        );
        console.log(`✅ Authenticated cardholder: ${mobileWithCountryCode}`);

        return { cardId, customerAccId, mobile, walletId: DEFAULT_WALLET_ID, customerToken: authDetails.token };
    }

    /**
     * Helper: Load card and backdate
     */
    async function loadCard(
        request: any,
        cardId: string,
        walletId: string,
        amount: string,
        testInfo: any
    ): Promise<void> {
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        const loadPayload = {
            cardId,
            walletId,
            amount
        };

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/card/load/via-account`,
            token: issuerToken,
            payload: loadPayload,
            name: `card-load-${amount}-request`
        });

        const response = await cardLoadApi.loadCard(loadPayload, issuerToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: `card-load-${amount}-response`
        });

        expect([200, 201, 202]).toContain(response.status());
        console.log(`✅ Loaded ₹${amount}`);
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Backdate load entries by 35 days to avoid daily load limits
        const LOAD_BACKDATE_HOURS = 35 * 24;
        const backdatePayload = CardBackdateApi.buildBackdatePayload(LOAD_BACKDATE_HOURS, 'IMPS Count Load Backdate');
        await cardBackdateApi.backdateCardLoadEntries(cardId, backdatePayload, adminToken);
        console.log(`✅ Load entries backdated by 35 days`);
        await new Promise(resolve => setTimeout(resolve, 1000));
    }

    /**
     * Helper: Add beneficiary
     */
    async function addBeneficiary(
        request: any,
        mobile: string,
        accountNumber: string,
        customerToken: string,
        testInfo: any
    ): Promise<string> {
        const beneficiaryApi = new BeneficiaryApi(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;

        const beneficiaryPayload = {
            issuerCode: 'CSC',
            accountNumber,
            ifscCode: 'SBIN0000898',
            name: 'IMPS COUNT TEST',
            otp: '1111',
            otpReference: 'OTPBLOCKED',
            bankName: 'CSC BANK',
            orgId: DEFAULT_ORG_ID
        };

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cardholders/${mobileWithCountryCode}/beneficiary`,
            token: customerToken,
            payload: beneficiaryPayload,
            name: 'add-beneficiary-request'
        });

        const response = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, beneficiaryPayload, customerToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'add-beneficiary-response'
        });

        expect([200, 201]).toContain(response.status());
        const beneficiaryId = (body as any)?.beneficiaryId ?? (body as any)?.id;

        if (!beneficiaryId) throw new Error('Beneficiary ID not found');
        console.log(`✅ Added beneficiary: ${beneficiaryId}`);

        return beneficiaryId;
    }

    /**
     * Helper: Perform IMPS transfer (small amount for count testing)
     */
    async function performImpsTransfer(
        request: any,
        cardId: string,
        customerAccId: string,
        beneficiaryId: string,
        amount: string,
        customerToken: string,
        testInfo: any,
        attachmentName: string
    ): Promise<{ success: boolean; txnId?: string; message?: string; status: number }> {
        const apiClient = new ApiClient(request);
        const customerApi = new CustomerApi(apiClient);

        const now = new Date();
        const txnDate = now.toISOString().replace('T', ' ').substring(0, 19);
        const txnRefId = `REF${TestDataGenerator.generateRandomDigits(10)}`;

        const transferPayload = {
            txnId: txnRefId,
            accId: customerAccId,  // Use customer accId instead of cardId
            amount,
            txnType: 'TRANSFER',
            txnCategory: 'IMPS',
            mid: beneficiaryId,
            txnDate,
            walletId: DEFAULT_WALLET_ID,
            localDateTime: txnDate,
            currencyCode: 356
        };

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/customers/txns/create',
            token: adminToken,
            payload: transferPayload,
            name: `${attachmentName}-request`
        });

        const response = await customerApi.createTransaction(transferPayload, adminToken);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: `${attachmentName}-response`
        });

        const success = [200, 201].includes(response.status()) && (body as any)?.status === 'SUCCESS';
        // Use the txnRefId we generated for backdating
        const txnId = success ? `rrn_${txnRefId}` : undefined;
        const message = (body as any)?.message || (body as any)?.errorMessage;

        console.log(`Transfer ₹${amount}: Status ${response.status()}, Success: ${success}, TxnId: ${txnId || 'N/A'}, Message: ${message || 'N/A'}`);

        return { success, txnId, message, status: response.status() };
    }

    // =====================================
    // TEST 1: Beneficiary Per-Day Count Limit (5 txns)
    // =====================================
    test('Beneficiary Per-Day Limit: 5 txns', async ({ request }, testInfo) => {
        test.setTimeout(300000);

        console.log('\n=== Beneficiary Per-Day Count Limit Test (5 txns) ===');
        console.log('Strategy: Perform 5 txns of ₹10 → 6th should fail\n');

        const { cardId, customerAccId, mobile, walletId, customerToken } = await setupCardWithMpin(request);
        await loadCard(request, cardId, walletId, '1000', testInfo);

        const beneficiaryId = await addBeneficiary(request, mobile, '2111249633995660', customerToken, testInfo);
        await new Promise(resolve => setTimeout(resolve, 2000));

        let successCount = 0;

        await test.step('Perform 5 transfers (should succeed)', async () => {
            console.log('\n--- Performing 5 transfers ---');
            for (let i = 1; i <= 5; i++) {
                const result = await performImpsTransfer(
                    request, cardId, customerAccId, beneficiaryId, '10', customerToken, testInfo, `bene-txn-${i}`
                );
                if (result.success) successCount++;
                await new Promise(resolve => setTimeout(resolve, 500));
            }
            console.log(`✅ Completed: ${successCount}/5 successful transfers`);
            expect(successCount).toBe(5);
        });

        await test.step('6th transfer (should fail - Bene limit exceeded)', async () => {
            console.log('\n--- 6th transfer ---');
            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '10', customerToken, testInfo, 'bene-txn-6-fail'
            );

            expect(result.status >= 400 || !result.success).toBeTruthy();
            console.log(`✅ 6th transfer rejected: ${result.message}`);
        });
    });

    // =====================================
    // TEST 2: KYC Daily Count Limit (25 txns)
    // =====================================
    test('KYC Daily Limit: 25 txns', async ({ request }, testInfo) => {
        test.setTimeout(600000); // 10 minutes

        console.log('\n=== KYC Daily Count Limit Test (25 txns) ===');
        console.log('Strategy: 5 batches × 5 txns, backdate each batch, front-date all to today, 26th fails\n');

        const { cardId, customerAccId, mobile, walletId, customerToken } = await setupCardWithMpin(request);
        await loadCard(request, cardId, walletId, '5000', testInfo);

        const beneficiaryId = await addBeneficiary(request, mobile, '2111249633995661', customerToken, testInfo);
        await new Promise(resolve => setTimeout(resolve, 2000));

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        let totalTxnCount = 0;
        const allTxnIds: string[] = [];

        // 5 batches × 5 txns = 25 txns
        for (let batch = 1; batch <= 5; batch++) {
            await test.step(`Batch ${batch}: 5 transfers`, async () => {
                console.log(`\n--- Batch ${batch}/5 ---`);

                const batchTxnIds: string[] = [];

                for (let i = 1; i <= 5; i++) {
                    const result = await performImpsTransfer(
                        request, cardId, customerAccId, beneficiaryId, '10', customerToken, testInfo, `batch${batch}-txn${i}`
                    );

                    if (result.success) {
                        totalTxnCount++;
                        if (result.txnId) {
                            batchTxnIds.push(result.txnId);
                            allTxnIds.push(result.txnId);
                        }
                    }

                    await new Promise(resolve => setTimeout(resolve, 300));
                }

                console.log(`Batch ${batch} complete: ${batchTxnIds.length} txns`);
                console.log(`Total count: ${totalTxnCount}/25`);

                // Backdate batch by 24 hours to clear daily beneficiary limit for next batch
                if (batchTxnIds.length > 0) {
                    for (const txnId of batchTxnIds) {
                        const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Batch ${batch} Backdate`);
                        await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, adminToken);
                    }
                    console.log(`✅ Backdated ${batchTxnIds.length} transactions`);
                }

                await new Promise(resolve => setTimeout(resolve, 1500));
            });
        }

        // Front-date all 25 txns to today
        await test.step('Front-date all 25 txns to same day', async () => {
            console.log('\n--- Front-dating all transactions to today ---');
            for (const txnId of allTxnIds) {
                const frontdatePayload = CardBackdateApi.buildBackdatePayload(1, 'Front-date to today');
                await cardBackdateApi.backdateCardTransaction(cardId, txnId, frontdatePayload, adminToken);
            }
            console.log(`✅ Front-dated ${allTxnIds.length} transactions`);
            await new Promise(resolve => setTimeout(resolve, 2000));
        });

        // 26th transfer should fail
        await test.step('26th transfer (should fail - Daily KYC limit exceeded)', async () => {
            console.log('\n--- 26th transfer ---');
            console.log(`Total transactions today: ${totalTxnCount}`);

            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '10', customerToken, testInfo, 'daily-kyc-limit-exceed'
            );

            expect(result.status >= 400 || !result.success).toBeTruthy();
            console.log(`✅ 26th transfer rejected: ${result.message}`);
        });
    });

    // =====================================
    // TEST 3: KYC Monthly Count Limit (99 txns)
    // =====================================
    test('KYC Monthly Limit: 99 txns', async ({ request }, testInfo) => {
        test.setTimeout(1800000); // 30 minutes

        console.log('\n=== KYC Monthly Count Limit Test (99 txns) ===');
        console.log('Strategy: 20 batches × 5 txns (100 total), backdate each batch, 100th should fail\n');

        const { cardId, customerAccId, mobile, walletId, customerToken } = await setupCardWithMpin(request);
        await loadCard(request, cardId, walletId, '10000', testInfo);

        const beneficiaryId = await addBeneficiary(request, mobile, '2111249633995662', customerToken, testInfo);
        await new Promise(resolve => setTimeout(resolve, 2000));

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        let totalTxnCount = 0;

        // Do 99 transactions in 20 batches (last batch only 4 txns)
        for (let batch = 1; batch <= 20; batch++) {
            const txnsInBatch = batch === 20 ? 4 : 5;

            await test.step(`Batch ${batch}: ${txnsInBatch} transfers`, async () => {
                if (batch % 5 === 1 || batch === 20) {
                    console.log(`\n--- Batch ${batch}/20 ---`);
                }

                const batchTxnIds: string[] = [];

                for (let i = 1; i <= txnsInBatch; i++) {
                    const result = await performImpsTransfer(
                        request, cardId, customerAccId, beneficiaryId, '10', customerToken, testInfo, `monthly-batch${batch}-txn${i}`
                    );

                    if (result.success) {
                        totalTxnCount++;
                        if (result.txnId) batchTxnIds.push(result.txnId);
                    }

                    await new Promise(resolve => setTimeout(resolve, 200));
                }

                if (batch % 5 === 0 || batch === 20) {
                    console.log(`Total count: ${totalTxnCount}/99`);
                }

                // Backdate batch by 24 hours to clear daily beneficiary limit
                if (batchTxnIds.length > 0) {
                    for (const txnId of batchTxnIds) {
                        const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `Monthly Batch ${batch} Backdate`);
                        await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, adminToken);
                    }
                }

                await new Promise(resolve => setTimeout(resolve, 1000));
            });
        }

        // 100th transfer should fail
        await test.step('100th transfer (should fail - Monthly KYC limit exceeded)', async () => {
            console.log('\n--- 100th transfer ---');
            console.log(`Total transactions this month: ${totalTxnCount}`);

            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '10', customerToken, testInfo, 'monthly-kyc-limit-exceed'
            );

            expect(result.status >= 400 || !result.success).toBeTruthy();
            console.log(`Result: ${result.message}`);
            console.log('✅ 100th transfer rejected - Monthly KYC limit (99 txns) enforced');
        });
    });
});
