import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { BeneficiaryApi } from '../../../../apis/beneficiary';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { CardBackdateApi } from '../../../../apis/cardBackdate';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import {
    DEFAULT_ORG_ID,
    DEFAULT_CARD_PROGRAM_ID,
    DEFAULT_WALLET_ID
} from '../../../../constants/ausf/defaults';
import { setCardId } from '../../../../constants/ausf/cardholder.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { buildCardholderPayload, buildCardLoadPayload } from '../cardholders/payloadBuilder';

test.describe('AUSF IMPS Transaction Workflow', () => {
    test.describe.configure({ mode: 'parallel', timeout: 300000 });

    let tokenHelper: LoginTokenHelper;
    let adminTokenDetails: LoginTokenDetails;
    let apiClient: ApiClient;
    let cardholderApi: CardholderApi;
    let beneficiaryApi: BeneficiaryApi;
    let cardLoadApi: CardLoadApi;
    let cardsApi: CardsApi;

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        adminTokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

        // Load Default Client ID
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
        }
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardholderApi = new CardholderApi(apiClient);
        beneficiaryApi = new BeneficiaryApi(request);
        cardLoadApi = new CardLoadApi(apiClient);
        cardsApi = new CardsApi(apiClient);
    });

    test('should validate insufficient balance error when attempting IMPS with zero balance', async ({ request }, testInfo) => {
        // Step 1: Create Cardholder with zero balance
        console.log('=== Step 1: Creating Cardholder (Zero Balance) ===');

        // Override to ensure zero balance
        const cardholderPayload = buildCardholderPayload(DEFAULT_ORG_ID, {
            metaData: {
                walletsInitBalance: [
                    {
                        walletId: DEFAULT_WALLET_ID,
                        amount: '0',  // Zero balance
                    },
                ],
            }
        });

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: adminTokenDetails.token,
            payload: cardholderPayload,
            name: 'create-cardholder-request'
        });

        const createResponse = await cardholderApi.createAusfCardholder(cardholderPayload as any, adminTokenDetails.token);
        const createBody = await safeParseBody(createResponse);
        await attachJsonResponse(testInfo, {
            status: createResponse.status(),
            headers: createResponse.headers(),
            body: createBody,
            name: 'create-cardholder-response'
        });

        expect([200, 201, 202]).toContain(createResponse.status());

        const cardId = (createBody as any)?.cardholderId ?? (createBody as any)?.cardId;
        const cardholderMobile = (createBody as any).mobile || (cardholderPayload as any).mobile;

        if (cardId) {
            setCardId(cardId);
            console.log('Card ID:', cardId);
        } else {
            throw new Error('Card ID not found in response');
        }

        if (!cardholderMobile) {
            throw new Error('Cardholder mobile not found in response');
        }
        console.log('Cardholder Mobile:', cardholderMobile);

        // Step 2: Setup MPIN
        console.log('=== Step 2: Setting up MPIN ===');
        const atmPinHelper = new AtmPinHelper(process.env.ENV || 'sb');
        await atmPinHelper.setupMpinOnly(cardholderMobile);
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 3: Authenticate Cardholder
        console.log('=== Step 3: Authenticating Cardholder ===');
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = cardholderMobile.length === 10 ? `91${cardholderMobile}` : cardholderMobile;
        const authDetails = await cardholderAuthHelper.authenticateCardholder(mobileWithCountryCode, '111111', '111111');

        // Step 4: Add Beneficiary
        console.log('=== Step 4: Adding Beneficiary ===');
        const beneficiaryPayload = {
            "issuerCode": "AUSF",
            "accountNumber": "2111249633995641",
            "ifscCode": "SBIN0000898",
            "name": "IMPS TEST BENEFICIARY",
            "otp": "1111",
            "otpReference": "OTPBLOCKED",
            "bankName": "AUSF BANK",
            "orgId": DEFAULT_ORG_ID
        };

        const beneficiaryResponse = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, beneficiaryPayload, authDetails.token);
        const beneficiaryBody = await safeParseBody(beneficiaryResponse);
        expect([200, 201]).toContain(beneficiaryResponse.status());

        const beneficiaryId = (beneficiaryBody as any)?.beneficiaryId ?? (beneficiaryBody as any)?.id;
        if (!beneficiaryId) {
            throw new Error('Beneficiary ID not found in response');
        }
        console.log('Beneficiary ID:', beneficiaryId);
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Step 5: Attempt IMPS Transfer (Should Fail - Insufficient Balance)
        console.log('=== Step 5: Attempting IMPS Transfer (Expected to Fail) ===');
        const transferPayload = {
            "beneficiaryId": beneficiaryId,
            "amount": "10",
            "transferMethod": "IMPS",
            "narration": "IMPS AUSF transafer"
        };

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/beneficiary`,
            token: authDetails.token,
            payload: transferPayload,
            name: 'imps-transfer-insufficient-balance-request'
        });

        const transferResponse = await beneficiaryApi.transferMoneyToBeneficiary(cardId, transferPayload, authDetails.token);
        const transferBody = await safeParseBody(transferResponse);

        await attachJsonResponse(testInfo, {
            status: transferResponse.status(),
            headers: transferResponse.headers(),
            body: transferBody,
            name: 'imps-transfer-insufficient-balance-response'
        });

        console.log('IMPS Transfer Response:', JSON.stringify(transferBody, null, 2));

        // Expect 400 Bad Request for insufficient balance
        expect(transferResponse.status()).toBe(400);
        expect(transferBody).toHaveProperty('message');
        expect((transferBody as any).message).toContain('Insufficient Balance');

        console.log('✅ Insufficient balance validation passed');
    });

    test('should perform successful IMPS transfer and verify balance reduction', async ({ request }, testInfo) => {
        // Step 1: Create Cardholder with zero initial balance  
        console.log('=== Step 1: Creating Cardholder (Zero Initial Balance) ===');
        const cardholderPayload = buildCardholderPayload(DEFAULT_ORG_ID, {
            metaData: {
                walletsInitBalance: [
                    {
                        walletId: DEFAULT_WALLET_ID,
                        amount: '0',  // Start with zero balance
                    },
                ],
            }
        });

        const createResponse = await cardholderApi.createAusfCardholder(cardholderPayload as any, adminTokenDetails.token);
        const createBody = await safeParseBody(createResponse);
        expect([200, 201, 202]).toContain(createResponse.status());

        const cardId = (createBody as any)?.cardholderId ?? (createBody as any)?.cardId;
        const cardholderMobile = (createBody as any).mobile || (cardholderPayload as any).mobile;

        if (!cardId) throw new Error('Card ID not found');
        if (!cardholderMobile) throw new Error('Mobile not found');

        setCardId(cardId);
        console.log('Card ID:', cardId);
        console.log('Cardholder Mobile:', cardholderMobile);

        // Step 2: Setup MPIN
        console.log('=== Step 2: Setting up MPIN ===');
        const atmPinHelper = new AtmPinHelper(process.env.ENV || 'sb');
        await atmPinHelper.setupMpinOnly(cardholderMobile);
        await new Promise(resolve => setTimeout(resolve, 5000));

        const cardFlagsApi = new CardFlagsApi(apiClient);
        const cardBackdateApi = new CardBackdateApi(apiClient);

        // Enable all flags for the card
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        await cardFlagsApi.updateCardFlags(flagsPayload, adminTokenDetails.token);
        console.log(`✅ Enabled all flags for card`);
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Bypass IMPS cooling period (6hrs) by backdating card activation
        console.log('Backdating card to bypass 6hr IMPS cooling period...');
        const backdatePayload = CardBackdateApi.buildBackdatePayload(7, 'IMPS Cooling Period Bypass');
        await cardBackdateApi.backdateCard(cardId, backdatePayload, adminTokenDetails.token);
        await new Promise(resolve => setTimeout(resolve, 2000));
        console.log(`✅ Card backdated by 7 hours`);

        // Step 3: Load Card with ₹100,000
        console.log('=== Step 3: Loading Card with ₹100,000 ===');
        const issuerTokenHelper = new IssuerTokenHelper(request);
        const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });

        const loadPayload = buildCardLoadPayload(cardId, DEFAULT_WALLET_ID, '100000');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load/via-account',
            token: issuerTokenDetails.token,
            payload: loadPayload,
            name: 'card-load-request'
        });

        const loadResponse = await cardLoadApi.loadCard(loadPayload, issuerTokenDetails.token);
        const loadBody = await safeParseBody(loadResponse);
        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'card-load-response'
        });

        // Log response details for debugging
        console.log('Card Load Response Status:', loadResponse.status());
        console.log('Card Load Response Body:', JSON.stringify(loadBody, null, 2));

        expect([200, 201, 202]).toContain(loadResponse.status());
        console.log('Card loaded successfully');

        // Step 4: Get Initial Balance (with retry logic for balance propagation)
        console.log('=== Step 4: Fetching Initial Balance ===');
        let initialBalance = 0;
        let retries = 10; // Maximum 10 retries (~30 seconds total)

        while (retries > 0 && initialBalance < 100000) {
            await new Promise(resolve => setTimeout(resolve, 3000)); // Wait 3 seconds between checks

            const initialDetailsResponse = await cardsApi.fetchCardDetails(cardId, adminTokenDetails.token);
            const initialDetailsBody = await safeParseBody(initialDetailsResponse);

            // Extract balance from wallets.prepaidBalance or wallets.appBalances array (note the wallets. prefix!)
            initialBalance = parseFloat(
                (initialDetailsBody as any)?.wallets?.prepaidBalance ||
                (initialDetailsBody as any)?.wallets?.appBalances?.[0]?.balance ||
                '0'
            );

            console.log(`Balance check (retries left: ${retries}): ₹${initialBalance}`);
            retries--;
        }

        console.log('Initial Balance:', initialBalance);
        expect(initialBalance).toBeGreaterThanOrEqual(100000);

        // Step 5: Authenticate Cardholder
        console.log('=== Step 5: Authenticating Cardholder ===');
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = cardholderMobile.length === 10 ? `91${cardholderMobile}` : cardholderMobile;
        const authDetails = await cardholderAuthHelper.authenticateCardholder(mobileWithCountryCode, '111111', '111111');

        // Step 6: Add Beneficiary
        console.log('=== Step 6: Adding Beneficiary ===');
        const beneficiaryPayload = {
            "issuerCode": "AUSF",
            "accountNumber": "2111249633995642",
            "ifscCode": "SBIN0000898",
            "name": "IMPS SUCCESS TEST",
            "otp": "1111",
            "otpReference": "OTPBLOCKED",
            "bankName": "AUSF BANK",
            "orgId": DEFAULT_ORG_ID
        };

        const beneficiaryResponse = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, beneficiaryPayload, authDetails.token);
        const beneficiaryBody = await safeParseBody(beneficiaryResponse);
        expect([200, 201]).toContain(beneficiaryResponse.status());

        const beneficiaryId = (beneficiaryBody as any)?.beneficiaryId ?? (beneficiaryBody as any)?.id;
        if (!beneficiaryId) throw new Error('Beneficiary ID not found');
        console.log('Beneficiary ID:', beneficiaryId);
        await new Promise(resolve => setTimeout(resolve, 2000));

        // Step 7: Perform IMPS Transfer
        console.log('=== Step 7: Performing IMPS Transfer ===');
        const transferPayload = {
            "beneficiaryId": beneficiaryId,
            "amount": "10",
            "transferMethod": "IMPS",
            "narration": "IMPS AUSF transafer"
        };

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/beneficiary`,
            token: authDetails.token,
            payload: transferPayload,
            name: 'imps-transfer-success-request'
        });

        const transferResponse = await beneficiaryApi.transferMoneyToBeneficiary(cardId, transferPayload, authDetails.token);
        const transferBody = await safeParseBody(transferResponse);

        await attachJsonResponse(testInfo, {
            status: transferResponse.status(),
            headers: transferResponse.headers(),
            body: transferBody,
            name: 'imps-transfer-success-response'
        });

        console.log('IMPS Transfer Response:', JSON.stringify(transferBody, null, 2));
        expect([200, 201]).toContain(transferResponse.status());
        await new Promise(resolve => setTimeout(resolve, 3000));

        // Step 8: Get Final Balance and Verify Reduction
        console.log('=== Step 8: Verifying Balance Reduction ===');
        const finalDetailsResponse = await cardsApi.fetchCardDetails(cardId, adminTokenDetails.token);
        const finalDetailsBody = await safeParseBody(finalDetailsResponse);

        await attachJsonResponse(testInfo, {
            status: finalDetailsResponse.status(),
            headers: finalDetailsResponse.headers(),
            body: finalDetailsBody,
            name: 'final-card-details-response'
        });

        // Extract balance from wallets.prepaidBalance or wallets.appBalances array (note the wallets. prefix!)
        const finalBalance = parseFloat(
            (finalDetailsBody as any)?.wallets?.prepaidBalance ||
            (finalDetailsBody as any)?.wallets?.appBalances?.[0]?.balance ||
            '0'
        );

        console.log('Final Balance:', finalBalance);
        console.log('Balance Reduction:', initialBalance - finalBalance);

        // Verify balance is reduced (allowing for fees, should be at least ₹10 reduction, but could be more due to fees)
        const balanceReduction = initialBalance - finalBalance;
        expect(balanceReduction).toBeGreaterThanOrEqual(10);
        expect(balanceReduction).toBeLessThanOrEqual(50); // Allowing up to ₹40 in fees

        console.log(`✅ Balance reduced by ₹${balanceReduction}`);

        // Step 9: Verify Transaction History
        console.log('=== Step 9: Verifying Transaction in History ===');
        const txnsResponse = await beneficiaryApi.getBeneficiaryTransactions(beneficiaryId, authDetails.token);
        const txnsBody = await safeParseBody(txnsResponse);

        await attachJsonResponse(testInfo, {
            status: txnsResponse.status(),
            headers: txnsResponse.headers(),
            body: txnsBody,
            name: 'beneficiary-transactions-response'
        });

        expect(txnsResponse.status()).toBe(200);

        const transactions = (txnsBody as any)?.transactions ?? (txnsBody as any)?.data ?? txnsBody;
        if (Array.isArray(transactions)) {
            const impsTransactions = transactions.filter((txn: any) =>
                txn.transferMethod === 'IMPS' ||
                txn.amount === '10' ||
                txn.amount === 10 ||
                txn.narration?.includes('IMPS AUSF')
            );

            console.log('Found IMPS transactions:', impsTransactions.length);
            expect(impsTransactions.length).toBeGreaterThan(0);
        }

        console.log('=== ✅ IMPS Transaction Test Completed Successfully ===');
    });
});
