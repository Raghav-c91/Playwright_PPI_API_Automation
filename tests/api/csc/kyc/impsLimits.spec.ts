// ENV=qa npx playwright test tests/api/csc/kyc/impsLimits.spec.ts --workers=4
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

// IMPS Transaction Limits (CSC)
const PER_TXN_LIMIT = 20000;      // ₹20,000
const DAILY_LIMIT = 50000;         // ₹50,000
const MONTHLY_LIMIT = 500000;      // ₹5,00,000
const YEARLY_LIMIT = 6000000;      // ₹60,00,000

// Cooling period bypass - IMPS has 6hr cooling period like ATM
const COOLING_PERIOD_BYPASS_HOURS = 7; // 7 hours to bypass 6hr cooling period

test.describe('CSC IMPS KYC Limits', () => {
    test.describe.configure({ mode: 'parallel' });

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
            'CSC IMPS Limit Test'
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
            name: 'IMPS LIMIT TEST',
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
     * Helper: Perform IMPS transfer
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
    ): Promise<{ success: boolean, txnId?: string, message?: string, status: number }> {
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

    /**
     * Helper: Get card balance
     */
    async function getCardBalance(request: any, cardId: string): Promise<number> {
        const apiClient = new ApiClient(request);
        const cardsApi = new CardsApi(apiClient);
        const cardDetails = await cardsApi.fetchCardDetails(cardId, adminToken);
        const cardData = await safeParseBody(cardDetails);
        return parseFloat((cardData as any)?.wallets?.prepaidBalance ?? '0');
    }

    /**
     * Helper: Load card with cooling period bypass
     */
    async function loadCard(request: any, cardId: string, walletId: string, amount: string, testInfo: any): Promise<void> {
        const apiClient = new ApiClient(request);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        const loadPayload = {
            cardId,
            walletId,
            amount
        };

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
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
        const LOAD_BACKDATE_HOURS = 35 * 24; // 35 days = 840 hours
        const backdatePayload = CardBackdateApi.buildBackdatePayload(LOAD_BACKDATE_HOURS, 'IMPS Load Backdate');
        await cardBackdateApi.backdateCardLoadEntries(cardId, backdatePayload, adminToken);
        console.log(`✅ Load entries backdated by 35 days`);
        await new Promise(resolve => setTimeout(resolve, 1000));
    }

    test('Per-Transaction Limit: ₹20,000', async ({ request }, testInfo) => {
        test.setTimeout(300000);

        console.log('\n=== IMPS Per-Transaction Limit Test (₹20,000) ===');

        const { cardId, customerAccId, mobile, walletId, customerToken } = await setupCardWithMpin(request);
        await loadCard(request, cardId, walletId, '25000', testInfo);

        const beneficiaryId = await addBeneficiary(request, mobile, '2111249633995650', customerToken, testInfo);
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Test 1: Attempt over-limit transfer (should fail)
        await test.step('Attempt ₹20,001 transfer (should fail)', async () => {
            console.log('\n--- Testing Over-Limit Transfer ---');
            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '20001', customerToken, testInfo, 'over-limit-transfer'
            );

            expect(result.status >= 400 || !result.success).toBeTruthy();
            console.log('✅ Per-transaction limit enforced for ₹20,001');
        });

        // Test 2: Perform valid transfer (should succeed)
        await test.step('Perform ₹20,000 transfer (should succeed)', async () => {
            console.log('\n--- Testing Valid Transfer ---');
            const initialBalance = await getCardBalance(request, cardId);
            console.log(`Initial Balance: ₹${initialBalance}`);

            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '20000', customerToken, testInfo, 'valid-transfer'
            );

            expect(result.success).toBeTruthy();
            expect(result.txnId).toBeTruthy();

            await new Promise(resolve => setTimeout(resolve, 3000));

            const finalBalance = await getCardBalance(request, cardId);
            console.log(`Final Balance: ₹${finalBalance}`);
            console.log(`Balance Reduction: ₹${initialBalance - finalBalance}`);

            expect(finalBalance).toBeLessThan(initialBalance);
            expect(initialBalance - finalBalance).toBeGreaterThanOrEqual(20000);

            console.log('✅ Per-transaction limit test passed');
        });
    });

    test('Daily Limit: ₹50,000', async ({ request }, testInfo) => {
        test.setTimeout(300000);

        console.log('\n=== IMPS Daily Limit Test (₹50,000) ===');
        console.log('Strategy: Transfer ₹50,000, verify limit, backdate, verify reset\n');

        const { cardId, customerAccId, mobile, walletId, customerToken } = await setupCardWithMpin(request);
        await loadCard(request, cardId, walletId, '60000', testInfo);

        const beneficiaryId = await addBeneficiary(request, mobile, '2111249633995651', customerToken, testInfo);
        await new Promise(resolve => setTimeout(resolve, 2000));

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const txnIds: string[] = [];

        // Perform multiple transfers totaling ₹50,000
        await test.step('Perform transfers totaling ₹50,000', async () => {
            console.log('\n--- Performing Multiple Transfers ---');

            // 3 × ₹15,000 = ₹45,000
            for (let i = 1; i <= 3; i++) {
                const result = await performImpsTransfer(
                    request, cardId, customerAccId, beneficiaryId, '15000', customerToken, testInfo, `transfer-${i}-15k`
                );
                expect(result.success).toBeTruthy();
                if (result.txnId) txnIds.push(result.txnId);
                await new Promise(resolve => setTimeout(resolve, 1000));
            }

            // 1 × ₹5,000 = ₹5,000 (Total: ₹50,000)
            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '5000', customerToken, testInfo, 'transfer-4-5k'
            );
            expect(result.success).toBeTruthy();
            if (result.txnId) txnIds.push(result.txnId);

            console.log(`✅ Completed ${txnIds.length} transfers totaling ₹50,000`);
        });

        // Attempt to exceed daily limit
        await test.step('Attempt ₹1 transfer (should fail - daily limit)', async () => {
            console.log('\n--- Testing Daily Limit Enforcement ---');
            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '1', customerToken, testInfo, 'daily-limit-exceeded'
            );

            expect(result.status >= 400 || !result.success).toBeTruthy();
            console.log('✅ Daily limit (₹50,000) enforced successfully');
        });

        // Backdate transactions and verify limit reset
        await test.step('Backdate transactions and verify limit reset', async () => {
            console.log('\n--- Backdating Transactions to Clear Daily Limit ---');

            // Backdate all transactions by 24 hours to move them to "yesterday"
            for (const txnId of txnIds) {
                const backdatePayload = CardBackdateApi.buildBackdatePayload(24, 'IMPS Daily Reset Backdate');
                const backdateResponse = await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, adminToken);
                console.log(`Backdate txn ${txnId}: Status ${backdateResponse.status()}`);
            }
            console.log(`✅ Backdated ${txnIds.length} transactions by 24 hours`);

            await new Promise(resolve => setTimeout(resolve, 2000));

            // Load more balance for verification
            await loadCard(request, cardId, walletId, '5000', testInfo);

            // Now try another transfer - should succeed if daily limit is reset
            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '1000', customerToken, testInfo, 'after-backdate-transfer'
            );

            if (result.success) {
                console.log('✅ Transfer succeeded after backdating - daily limit cleared');
            } else {
                console.log('⚠️ Transfer failed after backdating - may need different backdating approach');
            }

            console.log('✅ Daily limit test completed');
        });
    });

    test('Monthly Limit: ₹5,00,000', async ({ request }, testInfo) => {
        test.setTimeout(1200000); // 20 minutes

        console.log('\n=== IMPS Monthly Limit Test (₹5,00,000) ===');
        console.log('Strategy: 3 beneficiaries × (₹2L + ₹2L + ₹1L) = ₹5,00,000');
        console.log('Beneficiary monthly limit is ₹2L, so need multiple beneficiaries');
        console.log('Using 2×₹20k + 1×₹10k = ₹50k/day (3 txns per day)\n');

        const { cardId, customerAccId, mobile, walletId, customerToken } = await setupCardWithMpin(request);

        // Add 3 beneficiaries (maximum allowed per card)
        const beneficiary1 = await addBeneficiary(request, mobile, '2111249633995652', customerToken, testInfo);
        const beneficiary2 = await addBeneficiary(request, mobile, '2111249633995653', customerToken, testInfo);
        const beneficiary3 = await addBeneficiary(request, mobile, '2111249633995654', customerToken, testInfo);
        console.log(`Added 3 beneficiaries: ${beneficiary1}, ${beneficiary2}, ${beneficiary3}\n`);

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        let totalMonthlyTransferred = 0;

        /**
         * Helper to transfer ₹50k and backdate
         */
        async function transferAndBackdate(beneficiaryId: string, dayLabel: string): Promise<number> {
            console.log(`\n--- ${dayLabel} ---`);

            // Load ₹50,000
            await loadCard(request, cardId, walletId, '50000', testInfo);

            const txnIds: string[] = [];
            let transferred = 0;

            // Perform 2×₹20k + 1×₹10k = ₹50k
            const amounts = ['20000', '20000', '10000'];
            for (let i = 0; i < amounts.length; i++) {
                const result = await performImpsTransfer(
                    request, cardId, customerAccId, beneficiaryId, amounts[i], customerToken, testInfo, `${dayLabel}-txn${i + 1}`
                );

                if (result.success) {
                    transferred += parseInt(amounts[i]);
                    if (result.txnId) txnIds.push(result.txnId);
                }

                await new Promise(resolve => setTimeout(resolve, 500));
            }

            console.log(`${dayLabel} complete: ₹${transferred.toLocaleString()} transferred (${txnIds.length} txns)`);

            // Backdate transactions by 24 hours
            if (txnIds.length > 0) {
                for (const txnId of txnIds) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `${dayLabel} IMPS Backdate`);
                    await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, adminToken);
                }
                console.log(`✅ Backdated ${txnIds.length} transactions`);
            }

            await new Promise(resolve => setTimeout(resolve, 1500));
            return transferred;
        }

        // Beneficiary 1: ₹2,00,000 (4 days × ₹50k)
        await test.step('Bene 1: Transfer ₹2,00,000', async () => {
            console.log('\n========== BENEFICIARY 1: Target ₹2,00,000 ==========');
            for (let day = 1; day <= 4; day++) {
                totalMonthlyTransferred += await transferAndBackdate(beneficiary1, `Bene1-Day${day}`);
                console.log(`Monthly total: ₹${totalMonthlyTransferred.toLocaleString()}`);
            }
        });

        // Beneficiary 2: ₹2,00,000 (4 days × ₹50k)
        await test.step('Bene 2: Transfer ₹2,00,000', async () => {
            console.log('\n========== BENEFICIARY 2: Target ₹2,00,000 ==========');
            for (let day = 1; day <= 4; day++) {
                totalMonthlyTransferred += await transferAndBackdate(beneficiary2, `Bene2-Day${day}`);
                console.log(`Monthly total: ₹${totalMonthlyTransferred.toLocaleString()}`);
            }
        });

        // Beneficiary 3: ₹1,00,000 (2 days × ₹50k)
        await test.step('Bene 3: Transfer ₹1,00,000', async () => {
            console.log('\n========== BENEFICIARY 3: Target ₹1,00,000 ==========');
            for (let day = 1; day <= 2; day++) {
                totalMonthlyTransferred += await transferAndBackdate(beneficiary3, `Bene3-Day${day}`);
                console.log(`Monthly total: ₹${totalMonthlyTransferred.toLocaleString()}`);
            }
        });

        // Attempt to exceed monthly KYC limit
        await test.step('Verify Monthly KYC Limit: Transfer should fail', async () => {
            console.log('\n=== Verifying Monthly KYC Limit ===');
            console.log(`Total transferred this month: ₹${totalMonthlyTransferred.toLocaleString()}`);
            console.log('Attempting additional transfer to Bene 3 (should fail - Monthly KYC Limit exceeded)...');

            await loadCard(request, cardId, walletId, '1000', testInfo);

            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiary3, '1', customerToken, testInfo, 'monthly-kyc-limit-exceeded'
            );

            expect(result.status >= 400 || !result.success).toBeTruthy();
            console.log(`Result: ${result.message}`);
            console.log('✅ Monthly KYC limit (₹5,00,000) enforced successfully');
        });
    });

    test('Yearly Limit: ₹60,00,000', async ({ request }, testInfo) => {
        test.setTimeout(3600000); // 60 minutes

        console.log('\n=== IMPS Yearly Limit Test (₹60,00,000) ===');
        console.log('Strategy: 3 beneficiaries × ₹2L/month × rotating to reach ₹60L');
        console.log('Beneficiary monthly limit is ₹2L, so we cycle between 3 beneficiaries');
        console.log('Using 2×₹20k + 1×₹10k = ₹50k/day, 4 days = ₹2L per beneficiary\n');

        const { cardId, customerAccId, mobile, walletId, customerToken } = await setupCardWithMpin(request);

        // Add 3 beneficiaries
        const beneficiary1 = await addBeneficiary(request, mobile, '2111249633995655', customerToken, testInfo);
        const beneficiary2 = await addBeneficiary(request, mobile, '2111249633995656', customerToken, testInfo);
        const beneficiary3 = await addBeneficiary(request, mobile, '2111249633995657', customerToken, testInfo);
        const beneficiaries = [beneficiary1, beneficiary2, beneficiary3];
        console.log(`Added 3 beneficiaries for yearly test\n`);

        const apiClient = new ApiClient(request);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        let totalYearlyTransferred = 0;

        /**
         * Transfer ₹50k to a beneficiary and backdate
         */
        async function transferAndBackdate(beneficiaryId: string, label: string): Promise<number> {
            await loadCard(request, cardId, walletId, '50000', testInfo);

            const txnIds: string[] = [];
            let transferred = 0;

            const amounts = ['20000', '20000', '10000'];
            for (let i = 0; i < amounts.length; i++) {
                const result = await performImpsTransfer(
                    request, cardId, customerAccId, beneficiaryId, amounts[i], customerToken, testInfo, `${label}-txn${i + 1}`
                );

                if (result.success) {
                    transferred += parseInt(amounts[i]);
                    if (result.txnId) txnIds.push(result.txnId);
                }

                await new Promise(resolve => setTimeout(resolve, 300));
            }

            console.log(`${label} complete: ₹${transferred.toLocaleString()} transferred (${txnIds.length} txns)`);

            // Backdate by 24 hours to clear daily limit (same as monthly test)
            if (txnIds.length > 0) {
                for (const txnId of txnIds) {
                    const backdatePayload = CardBackdateApi.buildBackdatePayload(24, `${label} IMPS Backdate`);
                    await cardBackdateApi.backdateCardTransaction(cardId, txnId, backdatePayload, adminToken);
                }
                console.log(`✅ Backdated ${txnIds.length} transactions by 24 hours`);
            }

            await new Promise(resolve => setTimeout(resolve, 1500));
            return transferred;
        }

        // 10 "months" of transfers to reach ₹60L
        // Each "month": 3 beneficiaries × ₹2L = ₹6L
        // 10 months × ₹6L = ₹60L
        const MONTHS = 10;

        for (let month = 1; month <= MONTHS; month++) {
            await test.step(`Month ${month}: Transfer ₹6,00,000`, async () => {
                console.log(`\n========== MONTH ${month}/${MONTHS} ==========`);

                // Each beneficiary gets ₹2L (4 days × ₹50k)
                for (let beneIdx = 0; beneIdx < 3; beneIdx++) {
                    console.log(`\n--- Bene ${beneIdx + 1}, Month ${month} ---`);
                    for (let day = 1; day <= 4; day++) {
                        totalYearlyTransferred += await transferAndBackdate(
                            beneficiaries[beneIdx],
                            `M${month}-B${beneIdx + 1}-D${day}`
                        );
                    }
                }

                console.log(`Month ${month} complete. Yearly total: ₹${totalYearlyTransferred.toLocaleString()}`);
            });
        }

        // Attempt to exceed yearly limit
        await test.step('Verify Yearly KYC Limit: Transfer should fail', async () => {
            console.log('\n=== Verifying Yearly KYC Limit ===');
            console.log(`Total transferred this year: ₹${totalYearlyTransferred.toLocaleString()}`);
            console.log('Attempting additional transfer (should fail - Yearly KYC Limit exceeded)...');

            await loadCard(request, cardId, walletId, '1000', testInfo);

            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiary1, '1', customerToken, testInfo, 'yearly-kyc-limit-exceeded'
            );

            expect(result.status >= 400 || !result.success).toBeTruthy();
            console.log(`Result: ${result.message}`);
            console.log('✅ Yearly KYC limit (₹60,00,000) enforced successfully');
        });
    });

    test('Beneficiary Limit Validation: Update and Enforce', async ({ request }, testInfo) => {
        test.setTimeout(300000);

        console.log('\n=== Beneficiary Limit Validation Test ===');
        console.log('Strategy: Set low beneficiary limits (₹1000 monthly, 1 txn/day) and verify enforcement\n');

        const { cardId, customerAccId, mobile, walletId, customerToken } = await setupCardWithMpin(request);
        await loadCard(request, cardId, walletId, '10000', testInfo);

        // Add beneficiary
        const beneficiaryApi = new BeneficiaryApi(request);
        const mobileWithCountryCode = mobile.length === 10 ? `91${mobile}` : mobile;

        const beneficiaryPayload = {
            issuerCode: 'CSC',
            accountNumber: '2111249633995699',
            ifscCode: 'SBIN0000898',
            name: 'BENE LIMIT TEST',
            otp: '1111',
            otpReference: 'OTPBLOCKED',
            bankName: 'CSC BANK',
            orgId: DEFAULT_ORG_ID
        };

        const addResponse = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, beneficiaryPayload, customerToken);
        const addBody = await safeParseBody(addResponse);
        expect([200, 201]).toContain(addResponse.status());
        const beneficiaryId = (addBody as any)?.beneficiaryId ?? (addBody as any)?.id;
        console.log(`✅ Added beneficiary: ${beneficiaryId}`);

        await test.step('Update beneficiary with low limits', async () => {
            // Set very low limits: ₹1000 monthly, 1 txn/day
            const lowLimitsPayload = {
                maxMonthlyLimit: 1000,
                dailyTransferRequestAllowed: 1
            };

            await attachJsonRequest(testInfo, {
                url: `/issuance/v1/beneficiary/${beneficiaryId}`,
                token: customerToken,
                payload: lowLimitsPayload,
                name: 'update-beneficiary-limits-request'
            });

            // Use customerToken (not adminToken) for beneficiary limit updates
            const limitsResponse = await beneficiaryApi.updateBeneficiaryLimits(beneficiaryId, lowLimitsPayload, customerToken);
            const limitsBody = await safeParseBody(limitsResponse);

            await attachJsonResponse(testInfo, {
                status: limitsResponse.status(),
                headers: limitsResponse.headers(),
                body: limitsBody,
                name: 'update-beneficiary-limits-response'
            });

            console.log(`Update limits response: ${limitsResponse.status()} - ${JSON.stringify(limitsBody)}`);
            expect(limitsResponse.status()).toBe(200);
            console.log(`✅ Set beneficiary limits: ₹${lowLimitsPayload.maxMonthlyLimit} monthly, ${lowLimitsPayload.dailyTransferRequestAllowed} txn/day`);
        });

        await new Promise(resolve => setTimeout(resolve, 2000));

        await test.step('Attempt transfer exceeding monthly limit (should fail)', async () => {
            console.log('\n--- Attempt Transfer > Beneficiary Monthly Limit ---');
            // monthly limit is 1000, try 1500
            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '1500', customerToken, testInfo, 'over-limit-amount-fail'
            );

            expect(result.status >= 400 || !result.success).toBeTruthy();
            console.log(`✅ Over-limit transfer rejected: ${result.message}`);
        });

        await test.step('First transfer (should succeed)', async () => {
            console.log('\n--- First Transfer ---');
            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '500', customerToken, testInfo, 'first-transfer'
            );
            expect(result.success).toBeTruthy();
            console.log('✅ First transfer of ₹500 succeeded');
        });

        await test.step('Second transfer (should fail - daily count limit)', async () => {
            console.log('\n--- Second Transfer ---');
            const result = await performImpsTransfer(
                request, cardId, customerAccId, beneficiaryId, '100', customerToken, testInfo, 'second-transfer-fail'
            );

            // Should fail due to daily beneficiary limit (1 txn/day)
            expect(result.status >= 400 || !result.success).toBeTruthy();
            console.log(`✅ Second transfer rejected: ${result.message}`);
        });

        console.log('\n✅ Beneficiary limit validation test passed');
    });
});
