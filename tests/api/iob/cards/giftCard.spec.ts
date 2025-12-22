import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { CardholderApi } from '../../../../apis/cardholders';
import { IobGcApi } from '../../../../apis/iobGc';
import { CardsApi } from '../../../../apis/cards';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { IOB_PROGRAM_IDS } from '../../../../constants/issuer.constants';
import {
    buildGiftCardPayload,
    buildIobGcOtpPayload,
    buildIobGcOtpVerifyPayload,
    extractCardId
} from './payloads';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import { CardProgramApi } from '../../../../apis/cardPrograms';
import { CardProgramWalletApi } from '../../../../apis/cardProgramWallets';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let cardholderApi: CardholderApi;
let iobGcApi: IobGcApi;
let tokenDetails: LoginTokenDetails;
let issuerToken: string;

test.describe('IOB Gift Card API', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

        const issuerTokenHelper = new IssuerTokenHelper(request);
        const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('IOB', undefined, undefined, { useCache: true });
        issuerToken = issuerTokenDetails.token;
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        cardholderApi = new CardholderApi(apiClient);
        iobGcApi = new IobGcApi(apiClient);
    });

    test('should create and activate Gift Card successfully', async ({ }, testInfo) => {
        const iobDefaults = DefaultsManager.getDefaults(ENV, 'iob');
        const orgId = iobDefaults.DEFAULT_ORG_ID;

        // We need to find the specific Card Program ID and Wallet ID for Gift Card
        // Assuming they are stored or we can find them via a convention or we can fallback to searching/hardcoding if needed.
        // For now, let's use the created maps if available in global, or just use the conventions.
        // Ideally we should have stored them. Since we didn't explicitly store map in defaults file, 
        // we might need to rely on the fact that the previous test run populated them in global OR 
        // we can try to use a mechanism to find them. 

        // Strategy: Use the IOB_PROGRAM_IDS.GIFT_CARD const and check if we have a wallet created for it.
        // If we ran the full orgs suite, we might have default wallet id, but that could be ANY wallet.
        // For accurate testing, we really need the correct CP ID and Wallet ID.
        // Let's assume the user ran the setup tests and we can access the global map if in same process,
        // BUT for independent runs, we rely on DefaultsManager.

        // LIMITATION: DefaultsManager stores only single DEFAULT_CARD_PROGRAM_ID.
        // If the last created one was GPR, then Gift Card might fail if we use that.
        // The user prompt implies we are splitting "based on cards", so maybe we should have hardcoded/lookup logic here.

        // Workaround: We will use the proper Issuer Card Program ID for Gift Card and 
        // assume there's a wallet linked to it. Or if we are creating a new cardholder, 
        // we need the specific "Card Program ID" (system generated ID) not Issuer Program ID.

        // Since we can't easily get the System Generated ID for a specific Issuer Program ID from defaults.json alone (it gets overwritten),
        // we will try to Fetch Card Programs for the Org to find the right one.

        // WARNING: This assumes the Org exists and has programs.

        expect(orgId).toBeDefined();

        // Retrieve Gift Card specific defaults
        // These keys are populated by orgs.spec.ts with readable prefixes
        const giftCardProgramId = (iobDefaults as any)['GIFT_CARD_DEFAULT_CARD_PROGRAM_ID'];
        const giftCardWalletId = (iobDefaults as any)['GIFT_CARD_DEFAULT_WALLET_ID'];

        if (!giftCardProgramId) {
            throw new Error('Gift Card Program ID not found in defaults.json (key: GIFT_CARD_DEFAULT_CARD_PROGRAM_ID). Please run the Org/Program setup test first.');
        }

        if (!giftCardWalletId) {
            throw new Error('Gift Card Wallet ID not found in defaults.json (key: GIFT_CARD_DEFAULT_WALLET_ID). Please run the Wallet setup test first.');
        }

        console.log(`Using Existing Gift Card Program ID: ${giftCardProgramId}`);
        console.log(`Using Existing Gift Card Wallet ID: ${giftCardWalletId}`);

        expect(giftCardProgramId).toBeTruthy();
        expect(giftCardWalletId).toBeTruthy();

        console.log(`Creating Gift Card for Org: ${orgId}, CP: ${giftCardProgramId}, Wallet: ${giftCardWalletId}`);

        // 2. Create Cardholder (Gift Card)
        const createPayload = buildGiftCardPayload(ENV, orgId, giftCardProgramId!, giftCardWalletId!);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/cardholders',
            token: issuerToken,
            payload: createPayload,
            name: 'create-gift-card-request'
        });

        const createResponse = await cardholderApi.createCardholder(createPayload, issuerToken);
        const createBody = await safeParseBody(createResponse);

        await attachJsonResponse(testInfo, {
            status: createResponse.status(),
            headers: createResponse.headers(),
            body: createBody,
            name: 'create-gift-card-response'
        });

        expect([200, 201]).toContain(createResponse.status());
        const cardId = extractCardId(createBody);
        expect(cardId).toBeDefined();
        console.log(`Created Gift Card ID: ${cardId}`);

        // Poll for card status to ensure it's ready (not PENDING and has PAN)
        const cardsApi = new CardsApi(apiClient);
        console.log(`Polling details for Card ID: ${cardId} using Issuer Token...`);

        let cardDetailsBody: any;
        let attempts = 0;
        const maxAttempts = 10;
        const delayMs = 2000;

        while (attempts < maxAttempts) {
            const cardDetailsResponse = await cardsApi.fetchCardDetails(cardId!, issuerToken);
            cardDetailsBody = await safeParseBody(cardDetailsResponse);

            console.log(`Attempt ${attempts + 1}: Status=${cardDetailsBody.status}, Last4=${cardDetailsBody.last4Digit}`);

            if (cardDetailsBody.status !== 'PENDING' && cardDetailsBody.last4Digit) {
                console.log('Card is ready for activation.');
                break;
            }

            await new Promise(resolve => setTimeout(resolve, delayMs));
            attempts++;
        }

        if (attempts === maxAttempts) {
            throw new Error(`Card stuck in PENDING state or missing PAN after ${maxAttempts} attempts. Status: ${cardDetailsBody?.status}`);
        }

        console.log(`Card Details Body: ${JSON.stringify(cardDetailsBody, null, 2)}`);

        // 3. Request Activation OTP
        const otpPayload = buildIobGcOtpPayload(cardId!);
        console.log('Requesting Activation OTP...');

        const otpTokenCandidates = [
            { label: 'issuer-token', token: issuerToken },
            { label: 'admin-token', token: tokenDetails.token },
        ];

        let otpTokenUsed: { label: string; token: string } | null = null;
        let otpBody: any;
        let otpResponseStatus: number | null = null;

        for (const candidate of otpTokenCandidates) {
            await attachJsonRequest(testInfo, {
                url: '/issuance/v2/cardholders/IOB/gc/otp',
                token: candidate.token,
                payload: otpPayload,
                name: `request-otp-request-${candidate.label}`
            });

            const otpResponse = await iobGcApi.requestActivationOtp(otpPayload, candidate.token);
            otpBody = await safeParseBody(otpResponse);
            otpResponseStatus = otpResponse.status();

            await attachJsonResponse(testInfo, {
                status: otpResponse.status(),
                headers: otpResponse.headers(),
                body: otpBody,
                name: `request-otp-response-${candidate.label}`
            });

            console.log(`OTP (${candidate.label}) Response Body:`, JSON.stringify(otpBody, null, 2));

            if (otpResponse.status() === 200) {
                otpTokenUsed = candidate;
                break;
            }

            if (![401, 403].includes(otpResponse.status())) {
                break;
            }
        }

        if (!otpTokenUsed) {
            const message = typeof otpBody === 'object' && otpBody?.message ? otpBody.message : JSON.stringify(otpBody);
            throw new Error(`Failed to request GC OTP. Status=${otpResponseStatus}. Response=${message}`);
        }

        await testInfo.attach('gc-otp-token-used', {
            contentType: 'text/plain',
            body: Buffer.from(otpTokenUsed.label, 'utf-8'),
        });

        expect(otpBody?.sessionId).toBeDefined();
        const sessionId = otpBody.sessionId;

        // 4. Verify Activation OTP
        const verifyPayload = buildIobGcOtpVerifyPayload(cardId!, '111111', sessionId);
        console.log(`Verifying OTP with Session ID: ${sessionId}`);

        const verifyTokenCandidates = [
            otpTokenUsed,
            ...otpTokenCandidates.filter((c) => c.label !== otpTokenUsed.label),
        ];

        let verifyBody: any;
        let verifyResponseStatus: number | null = null;
        let verifyTokenUsed: { label: string; token: string } | null = null;

        for (const candidate of verifyTokenCandidates) {
            await attachJsonRequest(testInfo, {
                url: '/issuance/v2/cardholders/IOB/gc/otp/verify',
                token: candidate.token,
                payload: verifyPayload,
                name: `verify-otp-request-${candidate.label}`
            });

            const verifyResponse = await iobGcApi.verifyActivationOtp(verifyPayload, candidate.token);
            verifyBody = await safeParseBody(verifyResponse);
            verifyResponseStatus = verifyResponse.status();

            await attachJsonResponse(testInfo, {
                status: verifyResponse.status(),
                headers: verifyResponse.headers(),
                body: verifyBody,
                name: `verify-otp-response-${candidate.label}`
            });

            if (verifyResponse.status() === 200) {
                verifyTokenUsed = candidate;
                break;
            }

            if (![401, 403].includes(verifyResponse.status())) {
                break;
            }
        }

        if (!verifyTokenUsed) {
            const message = typeof verifyBody === 'object' && verifyBody?.message ? verifyBody.message : JSON.stringify(verifyBody);
            throw new Error(`Failed to verify GC OTP. Status=${verifyResponseStatus}. Response=${message}`);
        }

        await testInfo.attach('gc-otp-verify-token-used', {
            contentType: 'text/plain',
            body: Buffer.from(verifyTokenUsed.label, 'utf-8'),
        });

        expect((verifyBody as any)?.message ?? '').toContain('success');
    });
});
