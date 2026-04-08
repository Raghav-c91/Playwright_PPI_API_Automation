import { expect, type TestInfo } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';
import { ApiClient } from '../../../../../clients/apiClient';
import { CustomerApi } from '../../../../../apis/customers';
import { CustomerKycApi, type FypKycType } from '../../../../../apis/customerKyc';
import { CardholderApi } from '../../../../../apis/cardholders';
import { CardsApi } from '../../../../../apis/cards';
import { AtmPinHelper } from '../../../../../utils/atmPinHelper';
import { CardFlagsApi, type CardFlags } from '../../../../../apis/cardFlags';
import { CardBackdateApi } from '../../../../../apis/cardBackdate';
import { DefaultsManager } from '../../../../../utils/defaultsManager';
import { TestDataGenerator } from '../../../../../utils/testDataGenerator';
import {
    ORG_ID,
    TCC_GPR_CARD_PROGRAM_ID,
    TCC_GPR_WALLET_ID,
} from '../../../../../constants/fyp/org.constants';
import { safeParseBody, attachJsonRequest, attachJsonResponse } from '../../../helpers/apiTestUtils';
import { DemoTransactionApi } from '../../../../../apis/demoTransactions';
import {
    buildFypCustomerPayload,
    buildFypCardholderPayload,
} from '../../customers/payloads';
import { extractCardId } from '../../orgs/payloads';
import { extractFypPrepaidBalance } from '../../cards/payloads';

const ENV = process.env.ENV || 'qa';

async function pollFypCardIssuanceReady(
    cardsApi: CardsApi,
    cardId: string,
    adminToken: string
): Promise<void> {
    for (let attempt = 0; attempt < 12; attempt++) {
        const res = await cardsApi.fetchCardDetails(cardId, adminToken);
        const lastBody = (await safeParseBody(res)) as Record<string, unknown>;
        const st = lastBody.status;
        const last4 = lastBody.last4Digit;
        console.log(`[fyp-tcc-gpr] issuance poll ${attempt + 1}: status=${st}, last4=${last4}`);
        if (st !== 'PENDING' && last4) return;
        await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error(`Card ${cardId} stuck in PENDING or missing last4`);
}

async function waitFypCardActive(
    cardsApi: CardsApi,
    cardId: string,
    adminToken: string,
    timeoutMs = 120000
): Promise<void> {
    const start = Date.now();
    let lastStatus: unknown;
    while (Date.now() - start < timeoutMs) {
        const res = await cardsApi.fetchCardDetails(cardId, adminToken);
        const body = (await safeParseBody(res)) as Record<string, unknown>;
        lastStatus = body.status;
        if (body.status === 'ACTIVE') return;
        await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error(`Card ${cardId} did not become ACTIVE in time (last status=${lastStatus})`);
}

/**
 * Create a fresh customer + KYC + **TCC GPR** card, re-sync KYC after issuance, wait ACTIVE, set flags (admin), ATM PIN for FULL_KYC / EKYC / MIN (POS/TAP demo txns).
 * Uses the TCC GPR card program under the FYP org (not FYP GPR).
 */
export async function createFreshFypKycCard(
    request: APIRequestContext,
    adminToken: string,
    kycType: FypKycType,
    flagsOverride?: Partial<CardFlags>,
    testInfo?: TestInfo
): Promise<{ cardId: string; walletId: string; mobile: string; accId: string }> {
    const defaults = DefaultsManager.getDefaults(ENV, 'fyp');
    const orgId = ORG_ID || defaults.DEFAULT_ORG_ID;
    const cardProgramId = TCC_GPR_CARD_PROGRAM_ID || defaults.DEFAULT_TCC_GPR_CARD_PROGRAM_ID;
    const walletId = TCC_GPR_WALLET_ID || defaults.DEFAULT_TCC_GPR_WALLET_ID;

    if (!orgId) throw new Error('ORG_ID not set. Run fyp/orgs/orgs.spec.ts first.');
    if (!cardProgramId) {
        throw new Error('TCC_GPR_CARD_PROGRAM_ID not set. Run fyp/orgs/orgs.spec.ts (TCC GPR wallet step) or set DEFAULT_TCC_GPR_CARD_PROGRAM_ID in constants/fyp/defaults.json.');
    }
    if (!walletId) {
        throw new Error('TCC_GPR_WALLET_ID not set. Run fyp/orgs/orgs.spec.ts (TCC GPR wallet step) or set DEFAULT_TCC_GPR_WALLET_ID in constants/fyp/defaults.json.');
    }

    const tempClient = new ApiClient(request);
    const customerApi = new CustomerApi(tempClient);
    const customerKycApi = new CustomerKycApi(tempClient);
    const cardholderApi = new CardholderApi(tempClient);

    const retryableCodes = [403, 429, 500, 502, 503, 504];

    // 1. Create customer (no initial balance)
    console.log(`[Setup] Creating fresh ${kycType} card...`);
    const customerPayload = buildFypCustomerPayload(orgId, cardProgramId);
    const mobile = customerPayload.mobile as string;
    const fullName = customerPayload.fullName as string;
    const email = customerPayload.email as string;
    const mobileWithCountry = mobile.length === 10 ? `91${mobile}` : mobile;

    let customerResponse;
    for (let attempt = 0; attempt <= 2; attempt++) {
        if (testInfo) await attachJsonRequest(testInfo, { url: 'createCustomer', token: adminToken, payload: customerPayload, name: `create-customer-req` });
        customerResponse = await customerApi.createCustomer(customerPayload, adminToken);
        const body = await safeParseBody(customerResponse);
        if (testInfo) await attachJsonResponse(testInfo, { status: customerResponse.status(), headers: customerResponse.headers(), body, name: `create-customer-res-${attempt}` });
        if (customerResponse.status() === 200) break;
        if (retryableCodes.includes(customerResponse.status()) && attempt < 2) {
            const delay = (attempt + 1) * 3000 + Math.random() * 1000;
            console.log(`Customer creation returned ${customerResponse.status()}. Retrying in ${Math.round(delay)}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
        }
        break;
    }
    if (!customerResponse || customerResponse.status() !== 200) {
        const errBody = await safeParseBody(customerResponse!);
        throw new Error(`Customer creation failed with status ${customerResponse?.status()}: ${JSON.stringify(errBody)}`);
    }
    const finalCustomerBody = await safeParseBody(customerResponse);
    const accId = (finalCustomerBody as any)?.accId as string;

    // 2. Apply KYC (required before createCardholder; repeated after card below so issuance picks it up)
    const kycPayload = CustomerKycApi.buildFypKycPayload(mobileWithCountry, kycType);
    let kycResponse;
    for (let attempt = 0; attempt <= 2; attempt++) {
        if (testInfo) await attachJsonRequest(testInfo, { url: 'updateKyc', token: adminToken, payload: kycPayload, name: `update-kyc-req` });
        kycResponse = await customerKycApi.updateKyc(kycPayload, adminToken);
        const body = await safeParseBody(kycResponse);
        if (testInfo) await attachJsonResponse(testInfo, { status: kycResponse.status(), headers: kycResponse.headers(), body, name: `update-kyc-res-${attempt}` });
        if ([200, 201].includes(kycResponse.status())) break;
        if (retryableCodes.includes(kycResponse.status()) && attempt < 2) {
            const delay = (attempt + 1) * 3000 + Math.random() * 1000;
            console.log(`KYC update returned ${kycResponse.status()}. Retrying in ${Math.round(delay)}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
        }
        break;
    }
    if (!kycResponse || ![200, 201].includes(kycResponse.status())) {
        const errBody = await safeParseBody(kycResponse!);
        throw new Error(`KYC update failed with status ${kycResponse?.status()}: ${JSON.stringify(errBody)}`);
    }

    await new Promise(r => setTimeout(r, 3000));

    // 3. Create card
    const cardPayload = buildFypCardholderPayload(orgId, cardProgramId, walletId, fullName, mobile, email);
    let cardResponse;
    let cardBody;
    for (let attempt = 0; attempt <= 2; attempt++) {
        if (testInfo) await attachJsonRequest(testInfo, { url: 'createCardholder', token: adminToken, payload: cardPayload, name: `create-card-req` });
        cardResponse = await cardholderApi.createCardholder(cardPayload, adminToken);
        cardBody = await safeParseBody(cardResponse);
        if (testInfo) await attachJsonResponse(testInfo, { status: cardResponse.status(), headers: cardResponse.headers(), body: cardBody, name: `create-card-res-${attempt}` });
        if ([200, 201, 202].includes(cardResponse.status())) break;
        if (retryableCodes.includes(cardResponse.status()) && attempt < 2) {
            const delay = (attempt + 1) * 3000 + Math.random() * 1000;
            console.log(`Card creation returned ${cardResponse.status()}. Retrying in ${Math.round(delay)}ms... (${attempt + 1}/2)`);
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
        }
        break;
    }
    if (!cardResponse || ![200, 201, 202].includes(cardResponse.status())) {
        throw new Error(`Card creation failed with status ${cardResponse?.status()}: ${JSON.stringify(cardBody)}`);
    }

    const cardId = extractCardId(cardBody);
    if (!cardId) throw new Error(`Failed to extract card ID from response: ${JSON.stringify(cardBody)}`);
    console.log(`Created card: ${cardId}`);

    await new Promise(r => setTimeout(r, 3000));

    // 4. Re-apply KYC after card exists — otherwise card can stay PENDING and flag updates fail
    console.log(`[Setup] Post-card KYC sync for ${cardId}...`);
    let kycPostResponse;
    for (let attempt = 0; attempt <= 2; attempt++) {
        if (testInfo) await attachJsonRequest(testInfo, { url: 'updateKyc (post-card)', token: adminToken, payload: kycPayload, name: `post-card-kyc-req` });
        kycPostResponse = await customerKycApi.updateKyc(kycPayload, adminToken);
        const body = await safeParseBody(kycPostResponse);
        if (testInfo) await attachJsonResponse(testInfo, { status: kycPostResponse.status(), headers: kycPostResponse.headers(), body, name: `post-card-kyc-res-${attempt}` });
        if ([200, 201].includes(kycPostResponse.status())) break;
        if (retryableCodes.includes(kycPostResponse.status()) && attempt < 2) {
            const delay = (attempt + 1) * 3000 + Math.random() * 1000;
            console.log(`Post-card KYC returned ${kycPostResponse.status()}. Retrying in ${Math.round(delay)}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
        }
        break;
    }
    if (!kycPostResponse || ![200, 201].includes(kycPostResponse.status())) {
        const errBody = await safeParseBody(kycPostResponse!);
        throw new Error(`Post-card KYC failed with status ${kycPostResponse?.status()}: ${JSON.stringify(errBody)}`);
    }

    await new Promise(r => setTimeout(r, 3000));

    const cardsApi = new CardsApi(tempClient);
    await pollFypCardIssuanceReady(cardsApi, cardId, adminToken);
    await waitFypCardActive(cardsApi, cardId, adminToken);

    // 5. Set card flags (admin token — avoids 403 while PENDING / cardholder not allowed)
    const cardFlagsApi = new CardFlagsApi(tempClient);
    let flagsPayload;

    if (flagsOverride) {
        flagsPayload = CardFlagsApi.buildCustomFlagsPayload(cardId, flagsOverride);
    } else if (kycType === 'FYP_MINIMUM') {
        flagsPayload = CardFlagsApi.buildCustomFlagsPayload(cardId, {
            ECOM_ENABLED: true,
            ATM_ENABLED: false,
            POS_ENABLED: true,
            CL_ENABLED: true,
        });
    } else {
        flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
    }

    if (testInfo) await attachJsonRequest(testInfo, { url: 'updateCardFlags', token: adminToken, payload: flagsPayload, name: `update-flags-req` });
    const flagsResponse = await cardFlagsApi.updateCardFlags(flagsPayload, adminToken);
    if (testInfo) await attachJsonResponse(testInfo, { status: flagsResponse.status(), headers: flagsResponse.headers(), body: await safeParseBody(flagsResponse), name: `update-flags-res` });
    expect(flagsResponse.status()).toBe(200);
    console.log(`Enabled flags for ${kycType}`);

    await new Promise(r => setTimeout(r, 3000));

    // 6. Set ATM PIN — issuer returns RC 05 on demo POS/TAP without it (FULL_KYC / EKYC / MIN all need this for those channels)
    if (kycType === 'FYP_FULL_KYC' || kycType === 'FYP_EKYC' || kycType === 'FYP_MINIMUM') {
        const atmPinHelper = new AtmPinHelper();
        await atmPinHelper.setAtmPin(mobile);
        console.log(`ATM PIN set (${kycType})`);
    }

    console.log(`[Setup] ${kycType} card creation complete: ${cardId}`);
    return { cardId, walletId, mobile, accId };
}

/** Default backdate hours for load operations (e.g., 24h = 1 day) */
const FYP_LOAD_BACKDATE_HOURS_DEFAULT = 24;

/**
 * Load money onto a card via /issuance/v1/card/load.
 * Splits into chunks if amount > perTxnLoadLimit.
 * When backdate is true, shifts load entries back (default 35d) so daily/monthly load limits are not exhausted before channel-limit steps.
 */
export async function loadFypCard(
    apiClient: ApiClient,
    adminToken: string,
    cardId: string,
    walletId: string,
    amount: number,
    perTxnLoadLimit: number,
    backdate: boolean = false,
    backdateHours?: number,
    testInfo?: TestInfo
): Promise<void> {
    if (amount > perTxnLoadLimit) {
        let remaining = amount;
        while (remaining > 0) {
            const chunk = Math.min(remaining, perTxnLoadLimit);
            await loadFypCard(apiClient, adminToken, cardId, walletId, chunk, perTxnLoadLimit, backdate, backdateHours, testInfo);
            remaining -= chunk;
        }
        return;
    }

    const loadPayload = {
        cardId,
        wallets: [{ walletId, amount: amount.toString() }],
        narration: `Load ${amount}`,
        refId: TestDataGenerator.generateRandomString(10).replace(/[^a-zA-Z0-9]/g, ''),
    };

    if (testInfo) await attachJsonRequest(testInfo, { url: '/issuance/v1/card/load', token: adminToken, payload: loadPayload, name: `helper-load-${amount}-req` });
    const response = await apiClient.post('/issuance/v1/card/load', loadPayload, {
        timeout: 60000,
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    });
    const body = await safeParseBody(response);
    if (testInfo) await attachJsonResponse(testInfo, { status: response.status(), headers: response.headers(), body, name: `helper-load-${amount}-res` });

    if (![200, 201, 202].includes(response.status())) {
        throw new Error(`card/load failed: HTTP ${response.status()} — ${JSON.stringify(body)}`);
    }

    if (backdate) {
        const hours = backdateHours ?? FYP_LOAD_BACKDATE_HOURS_DEFAULT;
        const cardBackdateApi = new CardBackdateApi(apiClient);
        const backdatePayload = CardBackdateApi.buildBackdatePayload(hours, 'Backdate load for limit test');
        if (testInfo) await attachJsonRequest(testInfo, { url: `backdateCardLoadEntries`, token: adminToken, payload: backdatePayload, name: `helper-backdate-req` });
        const backdateResponse = await cardBackdateApi.backdateCardLoadEntries(cardId, backdatePayload, adminToken);
        const backdateBody = await safeParseBody(backdateResponse);
        if (testInfo) await attachJsonResponse(testInfo, { status: backdateResponse.status(), headers: backdateResponse.headers(), body: backdateBody, name: `helper-backdate-res` });
        expect(backdateResponse.status()).toBe(200);
    }
}


export async function fetchFypCardPrepaidBalance(
    apiClient: ApiClient,
    cardId: string,
    adminToken: string
): Promise<number> {
    const cardsApi = new CardsApi(apiClient);
    const res = await cardsApi.fetchCardDetails(cardId, adminToken);
    const body = (await safeParseBody(res)) as Record<string, unknown>;
    return extractFypPrepaidBalance(body);
}

/**
 * Perform a demo transaction with automatic RC 69 retry logic.
 *
 * RC semantics:
 *   "00" → success, amount debited — count this txn
 *   "61" → KYC spend limit hit — count this txn (caller decides what to do)
 *   "69" → issuer timeout, txn never occurred — do NOT count, retry automatically
 *
 * On RC 69 the log attachment name is suffixed with "(Retry (69 case))" so it
 * is clearly visible in the Playwright test report.
 *
 * @returns { txnBody, skipped } — skipped=true means all retries got RC 69
 *          and the amount should NOT be added to any cumulative total.
 */
export async function performDemoTxnWithRetry(
    demoTxnApi: DemoTransactionApi,
    txnPayload: Record<string, unknown>,
    adminToken: string,
    testInfo: TestInfo,
    attachmentName: string,
    maxRetries: number = 3
): Promise<{ txnBody: Record<string, unknown>; skipped: boolean }> {
    let attempt = 0;
    while (attempt <= maxRetries) {
        const isRetry = attempt > 0;
        const reqName = isRetry ? `${attachmentName}-req(Retry (69 case))` : `${attachmentName}-req`;
        const resName = isRetry ? `${attachmentName}-res(Retry (69 case))` : `${attachmentName}-res`;

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/demoTxn',
            token: adminToken,
            payload: txnPayload,
            name: reqName,
        });

        const txnResponse = await demoTxnApi.performTransaction(txnPayload as any, adminToken);
        const txnBody = (await safeParseBody(txnResponse)) as Record<string, unknown>;

        await attachJsonResponse(testInfo, {
            status: txnResponse.status(),
            headers: txnResponse.headers(),
            body: txnBody,
            name: resName,
        });

        if (txnBody?.rc === '69') {
            console.log(`[RC 69] Timeout on attempt ${attempt + 1} — transaction never occurred, retrying...`);
            if (attempt < maxRetries) {
                await new Promise(r => setTimeout(r, 2000));
                attempt++;
                continue;
            }
            // Exhausted retries — skip this txn
            console.warn(`[RC 69] All ${maxRetries + 1} attempts returned RC 69. Skipping this transaction.`);
            return { txnBody, skipped: true };
        }

        // Any other RC (00, 61, etc.) — return normally
        return { txnBody, skipped: false };
    }
    return { txnBody: {}, skipped: true };

}

import { buildDemoTxnPayload } from '../../transactions/payloadBuilder';

/**
 * Perform a transaction targeting either a standard channel via Demo TXN API,
 * or the DIRECT channel via the customers/txns/create API.
 */
export async function performChannelTxnWithRetry(
    apiClient: ApiClient,
    adminToken: string,
    cardId: string,
    accId: string,
    walletId: string,
    channel: string,
    amount: string,
    testInfo: TestInfo,
    attachmentName: string,
    maxRetries: number = 3
): Promise<{ txnBody: Record<string, unknown>; skipped: boolean }> {
    let attempt = 0;
    while (attempt <= maxRetries) {
        const isRetry = attempt > 0;
        const reqName = isRetry ? `${attachmentName}-req(Retry (69 case))` : `${attachmentName}-req`;
        const resName = isRetry ? `${attachmentName}-res(Retry (69 case))` : `${attachmentName}-res`;

        if (channel === 'DIRECT') {
            const customerApi = new CustomerApi(apiClient);
            const now = new Date();
            const txnDate = now.toISOString().replace('T', ' ').substring(0, 19);
            const txnRefId = `DIR${TestDataGenerator.generateRandomDigits(9)}`;
            
            const directPayload = {
                txnId: txnRefId,
                accId,
                walletId,
                amount,
                txnType: 'DIRECT',
                txnCategory: 'SPEND',
                txnDate,
                merchantName: 'Amazon India',
                productName: 'ABCD',
                currencyCode: '356',
                mcc: '5411',
                mid: `MID${TestDataGenerator.generateRandomDigits(10)}`,
                tid: TestDataGenerator.generateRandomDigits(4),
                localDateTime: txnDate,
                merchantCity: 'Bangalore',
                merchantZipCode: '560102'
            };

            await attachJsonRequest(testInfo, { url: '/issuance/v1/customers/txns/create', token: adminToken, payload: directPayload, name: reqName });
            
            const txnResponse = await customerApi.createDirectTransaction(directPayload, adminToken);
            const txnBody = (await safeParseBody(txnResponse)) as Record<string, unknown>;
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: resName });

            const isSuccess = [200, 201].includes(txnResponse.status()) && txnBody?.txnStatus === 'SUCCESS';
            
            const mappedBody = {
                ...txnBody,
                rc: isSuccess ? '00' : (txnBody?.code || txnBody?.errorCode || '99'),
                txnId: isSuccess ? txnBody?.txnId : undefined
            };
            
            return { txnBody: mappedBody as Record<string, unknown>, skipped: false };
        } else {
            const demoTxnApi = new DemoTransactionApi(apiClient);
            const txnPayload = buildDemoTxnPayload(cardId, channel as any, amount);
            
            await attachJsonRequest(testInfo, { url: '/issuance/v1/demoTxn', token: adminToken, payload: txnPayload, name: reqName });
            const txnResponse = await demoTxnApi.performTransaction(txnPayload, adminToken);
            const txnBody = (await safeParseBody(txnResponse)) as Record<string, unknown>;
            await attachJsonResponse(testInfo, { status: txnResponse.status(), headers: txnResponse.headers(), body: txnBody, name: resName });

            if (txnBody?.rc === '69') {
                console.log(`[RC 69] Timeout on attempt ${attempt + 1} — transaction never occurred, retrying...`);
                if (attempt < maxRetries) {
                    await new Promise(r => setTimeout(r, 2000));
                    attempt++;
                    continue;
                }
                return { txnBody, skipped: true };
            }
            return { txnBody, skipped: false };
        }
    }
    return { txnBody: {}, skipped: true };
}
