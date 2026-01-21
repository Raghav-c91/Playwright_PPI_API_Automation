import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { BeneficiaryApi } from '../../../../apis/beneficiary';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { CardholderAuthHelper } from '../../../../utils/cardholderAuthHelper';
import { AtmPinHelper } from '../../../../utils/atmPinHelper';
import {
    DEFAULT_ORG_ID,
    DEFAULT_CARD_PROGRAM_ID
} from '../../../../constants/ausf/defaults';
import { setCardId } from '../../../../constants/ausf/cardholder.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { buildCardholderPayload } from '../cardholders/payloadBuilder';

test.describe('AUSF Beneficiary Workflow', () => {
    test.describe.configure({ mode: 'serial', timeout: 300000 });

    let tokenHelper: LoginTokenHelper;
    let tokenDetails: LoginTokenDetails;
    let apiClient: ApiClient;
    let cardholderApi: CardholderApi;
    let beneficiaryApi: BeneficiaryApi;

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

        // Load Default Client ID if not set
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
    });

    test('should create cardholder and add beneficiaries successfully', async ({ request }, testInfo) => {
        // 1. Create Cardholder
        const cardholderPayload = buildCardholderPayload(DEFAULT_ORG_ID);
        await attachJsonRequest(testInfo, { url: '/issuance/v1/AUSF/cards', token: tokenDetails.token, payload: cardholderPayload });

        const createResponse = await cardholderApi.createAusfCardholder(cardholderPayload as any, tokenDetails.token);
        const createBody = await safeParseBody(createResponse);
        await attachJsonResponse(testInfo, { status: createResponse.status(), headers: createResponse.headers(), body: createBody });

        expect([200, 201, 202]).toContain(createResponse.status());

        const cardId = (createBody as any)?.cardholderId ?? (createBody as any)?.cardId;
        if (cardId) setCardId(cardId);
        if (!cardId) {
            throw new Error('Card ID not found in cardholder creation response');
        }

        const cardholderMobile = (createBody as any).mobile || (cardholderPayload as any).mobile;
        if (cardholderMobile) {
            await testInfo.attach('cardholder-mobile', { contentType: 'text/plain', body: Buffer.from(cardholderMobile, 'utf-8') });
        } else {
            throw new Error('Cardholder mobile not found in response');
        }

        // 2. Setup MPIN via UI (Customer Portal)
        const atmPinHelper = new AtmPinHelper(process.env.ENV || 'sb');
        await atmPinHelper.setupMpinOnly(cardholderMobile);

        // 3. Authenticate Cardholder to get Token
        const cardholderAuthHelper = new CardholderAuthHelper(request);
        const mobileWithCountryCode = cardholderMobile.length === 10 ? `91${cardholderMobile}` : cardholderMobile;
        const authDetails = await cardholderAuthHelper.authenticateCardholder(mobileWithCountryCode, '111111', '111111');

        // 4. Add 3 Beneficiaries
        const beneficiaries = [
            { name: 'BENEF ONE', account: '2111249633995641' },
            { name: 'BENEF TWO', account: '2111249633995642' },
            { name: 'BENEF THREE', account: '2111249633995643' }
        ];

        for (const benef of beneficiaries) {
            const payload = {
                "issuerCode": "AUSF",
                "accountNumber": benef.account,
                "ifscCode": "SBIN0000898",
                "name": benef.name,
                "otp": "1111",
                "otpReference": "OTPBLOCKED",
                "bankName": "AUSF BANK",
                "orgId": DEFAULT_ORG_ID,
                "cardId": cardId
            };

            await attachJsonRequest(testInfo, {
                url: `/issuance/v1/cardholders/${mobileWithCountryCode}/beneficiary`,
                token: authDetails.token,
                payload,
                name: `add-beneficiary-${benef.name}-request`
            });

            const response = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, payload, authDetails.token);
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: `add-beneficiary-${benef.name}-response`
            });

            expect([200, 201]).toContain(response.status());

            // Wait 2 seconds after each beneficiary add request
            await new Promise(resolve => setTimeout(resolve, 2000));
        }

        // 5. Try adding 4th Beneficiary (Should Fail)
        const extraBeneficiary = {
            "issuerCode": "AUSF",
            "accountNumber": "2111249633995644",
            "ifscCode": "SBIN0000898",
            "name": "BENEF FOUR",
            "otp": "1111",
            "otpReference": "OTPBLOCKED",
            "bankName": "AUSF BANK",
            "orgId": DEFAULT_ORG_ID,
            "cardId": cardId
        };

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cardholders/${mobileWithCountryCode}/beneficiary`,
            token: authDetails.token,
            payload: extraBeneficiary,
            name: 'add-beneficiary-extra-request'
        });

        const failResponse = await beneficiaryApi.addBeneficiary(mobileWithCountryCode, extraBeneficiary, authDetails.token);
        const failBody = await safeParseBody(failResponse);

        await attachJsonResponse(testInfo, {
            status: failResponse.status(),
            headers: failResponse.headers(),
            body: failBody,
            name: 'add-beneficiary-extra-response'
        });

        console.log('4th Beneficiary Addition Response:', JSON.stringify(failBody, null, 2));
        expect.soft(failResponse.status()).not.toBe(200);

        // Wait 2 seconds after 4th beneficiary attempt
        await new Promise(resolve => setTimeout(resolve, 2000));

        // 6. Get Beneficiaries and Verify final count
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cardholders/${mobileWithCountryCode}/beneficiary`,
            token: authDetails.token,
            payload: {},
            name: 'get-beneficiaries-request'
        });

        const getResponse = await beneficiaryApi.getBeneficiaries(mobileWithCountryCode, authDetails.token);
        const getBody = await safeParseBody(getResponse);
        console.log('Get Beneficiaries Body:', JSON.stringify(getBody, null, 2));

        await attachJsonResponse(testInfo, {
            status: getResponse.status(),
            headers: getResponse.headers(),
            body: getBody,
            name: 'get-beneficiaries-response'
        });

        expect(getResponse.status()).toBe(200);

        // Response structure: { beneficiaries: [...], totalRecords: 3, ... }
        const beneficiariesList = (getBody as any).beneficiaries;
        expect(Array.isArray(beneficiariesList)).toBeTruthy();
        expect((getBody as any).totalRecords).toBe(3);
        expect(beneficiariesList.length).toBe(3); // Should have only 3 beneficiaries, 4th should have failed

        // Verify beneficiary names
        const benefNames = beneficiariesList.map((b: any) => b.name);
        expect(benefNames).toContain('BENEF ONE');
        expect(benefNames).toContain('BENEF TWO');
        expect(benefNames).toContain('BENEF THREE');
        expect(benefNames).not.toContain('BENEF FOUR'); // 4th should not be added
    });
});
