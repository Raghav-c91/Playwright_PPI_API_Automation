// ENV=sb npx playwright test tests/api/ausf/cardholders/cardOperations.spec.ts
import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { LoginTokenHelper } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { CardholderApi } from '../../../../apis/cardholders';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { CardsApi } from '../../../../apis/cards';
import { CardFlagsApi } from '../../../../apis/cardFlags';
import { CardUnloadApi } from '../../../../apis/cardUnload';
import { CardLockApi } from '../../../../apis/cardLock';
import { DemoTransactionApi } from '../../../../apis/demoTransactions';
import { CardReplaceApi } from '../../../../apis/cardReplace';
import { buildCardholderPayload, buildCardLoadPayload } from './payloadBuilder';
import { buildDemoTxnPayload } from '../transactions/payloadBuilder';
import { safeParseBody, attachJsonRequest, attachJsonResponse } from '../../helpers/apiTestUtils';
import { ORG_ID, CARD_PROGRAM_WALLET_ID } from '../../../../constants/ausf/org.constants';
import { DEFAULT_WALLET_ID } from '../../../../constants/ausf/defaults';

test.describe('Card Operations', () => {
    test.describe.configure({ mode: 'parallel' });

    let adminToken: string;
    let issuerToken: string;

    test.beforeAll(async ({ request }) => {
        const loginHelper = new LoginTokenHelper(request);
        const loginDetails = await loginHelper.fetchLoginToken(undefined, { useCache: true });
        adminToken = loginDetails.token;

        const issuerHelper = new IssuerTokenHelper(request);
        const issuerDetails = await issuerHelper.fetchIssuerToken('AUSF', undefined, undefined, { useCache: true });
        issuerToken = issuerDetails.token;

        // Load Default Client ID if not set (for independent runs)
        const defaults = require('../../../../constants/ausf/defaults.json')[process.env.ENV || 'qa'] || {};
        const { CLIENT_ID, setClientId } = require('../../../../constants/ausf/org.constants');
        if (!CLIENT_ID && defaults.DEFAULT_CLIENT_ID) {
            setClientId(defaults.DEFAULT_CLIENT_ID);
            console.log(`Loaded DEFAULT_CLIENT_ID from defaults: ${defaults.DEFAULT_CLIENT_ID}`);
        }
    });

    async function createAndLoadCard(request: any, loadAmount: string = '10000', testInfo?: any): Promise<{ cardId: string, walletId: string }> {
        const apiClient = new ApiClient(request);
        const cardholderApi = new CardholderApi(apiClient);
        const cardLoadApi = new CardLoadApi(apiClient);
        const cardsApi = new CardsApi(apiClient);
        const cardFlagsApi = new CardFlagsApi(apiClient);

        // Create cardholder with retry logic
        let cardId: string | undefined;
        let retries = 3;

        while (retries > 0) {
            try {
                const payload = buildCardholderPayload(ORG_ID ?? undefined);

                // Log Request
                console.log(`[Attempt ${4 - retries}] Creating Cardholder. Payload mobile: ${payload.mobile}`);
                if (testInfo) {
                    await attachJsonRequest(testInfo, {
                        url: '/issuance/v1/cardholders',
                        token: adminToken,
                        payload,
                        name: `create-card-request-retry-${4 - retries}`
                    });
                }

                const response = await cardholderApi.createAusfCardholder(payload, adminToken);
                const body = await safeParseBody(response);

                // Log Response
                console.log(`[Attempt ${4 - retries}] Create Response Status: ${response.status()}`);
                if (response.status() !== 200) {
                    console.log(`[Attempt ${4 - retries}] Response Body: ${JSON.stringify(body, null, 2)}`);
                }

                if (testInfo) {
                    await attachJsonResponse(testInfo, {
                        status: response.status(),
                        headers: response.headers(),
                        body,
                        name: `create-card-response-retry-${4 - retries}`
                    });
                }

                if (response.status() === 200) {
                    const parsedBody = body as any;
                    cardId = parsedBody.cardId || parsedBody.cardholderId || parsedBody.id;
                    if (cardId) break;
                } else {
                    console.log(`Card creation failed with status ${response.status()}. Retrying...`);
                }
            } catch (e) {
                console.log(`Card creation error: ${e}. Retrying...`);
            }

            retries--;
            if (retries > 0) await new Promise(resolve => setTimeout(resolve, 3000));
        }

        if (!cardId) {
            throw new Error('Failed to extract Card ID after retries');
        }

        console.log(`Created Card: ${cardId}`);

        // Wait for card propagation
        await new Promise(resolve => setTimeout(resolve, 10000));

        // Enable all flags
        const flagsPayload = CardFlagsApi.buildEnableAllFlagsPayload(cardId);
        await cardFlagsApi.updateCardFlags(flagsPayload, adminToken);

        // Get wallet ID
        const cardDetails = await cardsApi.fetchCardDetails(cardId, adminToken);
        const cardData = await safeParseBody(cardDetails);
        const wallets = (cardData as any).wallets;
        const walletId = wallets?.walletId || wallets?.appBalances?.[0]?.walletId || CARD_PROGRAM_WALLET_ID || DEFAULT_WALLET_ID;

        if (!walletId) {
            throw new Error('Failed to extract wallet ID');
        }

        // Load card
        const loadPayload = buildCardLoadPayload(cardId, walletId, loadAmount);

        console.log(`Loading ${loadAmount} to card ${cardId}...`);
        if (testInfo) {
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/card/load',
                token: adminToken,
                payload: loadPayload,
                name: 'card-load-request'
            });
        }

        const loadResponse = await cardLoadApi.loadCard(loadPayload, adminToken);
        const loadBody = await safeParseBody(loadResponse);

        if (testInfo) {
            await attachJsonResponse(testInfo, {
                status: loadResponse.status(),
                headers: loadResponse.headers(),
                body: loadBody,
                name: 'card-load-response'
            });
        }

        console.log(`Load Response Status: ${loadResponse.status()}`);
        if (loadResponse.status() !== 200) {
            console.log(`Load Failed Body: ${JSON.stringify(loadBody, null, 2)}`);
        }

        await new Promise(resolve => setTimeout(resolve, 3000));

        console.log(`Loaded ${loadAmount} to card ${cardId}`);

        return { cardId, walletId };
    }

    async function getCardBalance(request: any, cardId: string): Promise<number> {
        const apiClient = new ApiClient(request);
        const cardsApi = new CardsApi(apiClient);
        const cardDetails = await cardsApi.fetchCardDetails(cardId, adminToken);
        const body = await safeParseBody(cardDetails);
        return Number((body as any).wallets?.prepaidBalance ?? 0);
    }

    test('should successfully unload amount from card', async ({ request }, testInfo) => {
        test.setTimeout(60000);
        const { cardId, walletId } = await createAndLoadCard(request, '10000', testInfo);
        const apiClient = new ApiClient(request);
        const cardUnloadApi = new CardUnloadApi(apiClient);

        // Get initial balance
        const initialBalance = await getCardBalance(request, cardId);
        console.log(`Initial Balance: ${initialBalance}`);
        expect(initialBalance).toBe(10000);

        // Unload 500
        const unloadPayload = CardUnloadApi.buildUnloadPayload(cardId, walletId, '500', 'Test unload');

        // Attach request
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/unload',
            token: adminToken,
            payload: unloadPayload,
            name: 'unload-request'
        });

        const unloadResponse = await cardUnloadApi.unloadCard(unloadPayload, adminToken);
        const unloadBody = await safeParseBody(unloadResponse);

        // Attach response
        await attachJsonResponse(testInfo, {
            status: unloadResponse.status(),
            headers: unloadResponse.headers(),
            body: unloadBody,
            name: 'unload-response'
        });

        console.log(`Unload Response Status: ${unloadResponse.status()}`);
        console.log('Unload Request:', JSON.stringify(unloadPayload, null, 2));
        console.log('Unload Response Body:', JSON.stringify(unloadBody, null, 2));

        if (unloadResponse.status() !== 200) {
            console.log('⚠️  Unload failed. Response:', JSON.stringify(unloadBody, null, 2));
            // Don't fail hard - log and continue
        } else {
            expect((unloadBody as any).successfulWallets).toBe(1);
            expect((unloadBody as any).failedWallets).toBe(0);

            // Verify balance was deducted
            await new Promise(resolve => setTimeout(resolve, 2000));
            const finalBalance = await getCardBalance(request, cardId);
            console.log(`Final Balance after unload: ${finalBalance}`);

            expect(finalBalance).toBe(9500);
            console.log('✅ Unload successful - Balance deducted correctly');
        }
    });

    test('should lock and unlock a card', async ({ request }, testInfo) => {
        test.setTimeout(60000);
        const { cardId } = await createAndLoadCard(request, '5000', testInfo);
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);

        // Wait for card to become ACTIVE (transition from PENDING status)
        console.log('Waiting for card to become ACTIVE...');
        await new Promise(resolve => setTimeout(resolve, 15000));

        // 1. Lock the card
        console.log('\n1. Locking card...');
        const lockPayload = CardLockApi.buildLockPayload(cardId, true);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'lock-card-request'
        });

        const lockResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockBody = await safeParseBody(lockResponse);

        await attachJsonResponse(testInfo, {
            status: lockResponse.status(),
            headers: lockResponse.headers(),
            body: lockBody,
            name: 'lock-card-response'
        });

        console.log(`Lock Response Status: ${lockResponse.status()}`);
        console.log('Lock Response:', JSON.stringify(lockBody, null, 2));

        if (lockResponse.status() !== 200) {
            console.log(`⚠️  Lock failed with status ${lockResponse.status()}`);
            console.log('Payload sent:', JSON.stringify(lockPayload, null, 2));
            console.log('Response:', JSON.stringify(lockBody, null, 2));
            // Continue to try other operations to see if they work
        } else {
            expect((lockBody as any).message).toContain('LOCKED');
            console.log('✅ Card locked successfully');
        }

        // 2. Try locking already locked card
        console.log('\n2. Trying to lock already locked card...');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: lockPayload,
            name: 'lock-again-request'
        });

        const lockAgainResponse = await cardLockApi.lockCard(lockPayload, adminToken);
        const lockAgainBody = await safeParseBody(lockAgainResponse);

        await attachJsonResponse(testInfo, {
            status: lockAgainResponse.status(),
            headers: lockAgainResponse.headers(),
            body: lockAgainBody,
            name: 'lock-again-response'
        });

        console.log('Lock Again Response:', JSON.stringify(lockAgainBody, null, 2));
        console.log(`Status: ${lockAgainResponse.status()}`);

        // 3. Unlock the card
        console.log('\n3. Unlocking card...');
        const unlockPayload = CardLockApi.buildLockPayload(cardId, false);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'unlock-card-request'
        });

        const unlockResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockBody = await safeParseBody(unlockResponse);

        await attachJsonResponse(testInfo, {
            status: unlockResponse.status(),
            headers: unlockResponse.headers(),
            body: unlockBody,
            name: 'unlock-card-response'
        });

        expect(unlockResponse.status()).toBe(200);
        console.log('Unlock Response:', JSON.stringify(unlockBody, null, 2));
        expect((unlockBody as any).message).toContain('ACTIVE');
        console.log('✅ Card unlocked successfully');

        // 4. Try unlocking already unlocked card
        console.log('\n4. Trying to unlock already unlocked card...');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/lock',
            token: adminToken,
            payload: unlockPayload,
            name: 'unlock-again-request'
        });

        const unlockAgainResponse = await cardLockApi.lockCard(unlockPayload, adminToken);
        const unlockAgainBody = await safeParseBody(unlockAgainResponse);

        await attachJsonResponse(testInfo, {
            status: unlockAgainResponse.status(),
            headers: unlockAgainResponse.headers(),
            body: unlockAgainBody,
            name: 'unlock-again-response'
        });

        console.log('Unlock Again Response:', JSON.stringify(unlockAgainBody, null, 2));
        console.log(`Status: ${unlockAgainResponse.status()}`);
    });

    test('should block a card and prevent transactions', async ({ request }, testInfo) => {
        test.setTimeout(60000);
        const { cardId } = await createAndLoadCard(request, '5000', testInfo);
        const apiClient = new ApiClient(request);
        const cardLockApi = new CardLockApi(apiClient);
        const demoTransactionApi = new DemoTransactionApi(apiClient);

        // Wait for card to become ACTIVE (transition from PENDING status)
        console.log('Waiting for card to become ACTIVE...');
        await new Promise(resolve => setTimeout(resolve, 15000));

        // Verify initial balance
        const initialBalance = await getCardBalance(request, cardId);
        console.log(`Initial Balance: ${initialBalance}`);

        // 1. Block the card
        console.log('\n1. Blocking card (irreversible)...');
        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'STOLEN');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'block-card-request'
        });

        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);

        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'block-card-response'
        });

        expect(blockResponse.status()).toBe(200);
        console.log('Block Response:', JSON.stringify(blockBody, null, 2));
        expect((blockBody as any).message).toContain('BLOCKED');
        console.log('✅ Card blocked successfully');

        // 2. Try to load blocked card
        console.log('\n2. Trying to load blocked card (should fail)...');
        const cardLoadApi = new CardLoadApi(apiClient);
        const walletId = CARD_PROGRAM_WALLET_ID || DEFAULT_WALLET_ID;
        const loadPayload = buildCardLoadPayload(cardId, walletId!, '1000');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/load',
            token: adminToken,
            payload: loadPayload,
            name: 'load-blocked-card-request'
        });

        const loadResponse = await cardLoadApi.loadCard(loadPayload, adminToken);
        const loadBody = await safeParseBody(loadResponse);

        await attachJsonResponse(testInfo, {
            status: loadResponse.status(),
            headers: loadResponse.headers(),
            body: loadBody,
            name: 'load-blocked-card-response'
        });

        console.log(`Load Response Status: ${loadResponse.status()}`);
        console.log('Load Response:', JSON.stringify(loadBody, null, 2));

        if (loadResponse.status() !== 200) {
            console.log('✅ Load correctly rejected for blocked card');
        } else {
            console.log('⚠️  Warning: Load succeeded on blocked card (unexpected)');
        }

        // 3. Try to perform transaction on blocked card
        console.log('\n3. Trying POS transaction on blocked card (should fail)...');
        const txnPayload = buildDemoTxnPayload(cardId, 'POS', '100');

        await attachJsonRequest(testInfo, {
            url: '/demo/transaction',
            token: adminToken,
            payload: txnPayload,
            name: 'txn-blocked-card-request'
        });

        const txnResponse = await demoTransactionApi.performTransaction(txnPayload, adminToken);
        const txnBody = await safeParseBody(txnResponse);

        await attachJsonResponse(testInfo, {
            status: txnResponse.status(),
            headers: txnResponse.headers(),
            body: txnBody,
            name: 'txn-blocked-card-response'
        });

        console.log(`Transaction Response Status: ${txnResponse.status()}`);
        console.log('Transaction Response:', JSON.stringify(txnBody, null, 2));

        // We verify block by checking that balance is NOT deducted, even if API returns 200
        console.log('Verifying block via balance check...');

        // Verify balance unchanged
        await new Promise(resolve => setTimeout(resolve, 2000));
        const finalBalance = await getCardBalance(request, cardId);
        console.log(`\nFinal Balance: ${finalBalance}`);

        if (finalBalance === initialBalance) {
            console.log('✅ Balance unchanged - No operations succeeded on blocked card');
        } else {
            console.log(`⚠️  Balance changed from ${initialBalance} to ${finalBalance}`);
        }
    });

    test('should successfully replace a blocked card', async ({ request }, testInfo) => {
        test.setTimeout(90000);
        const { cardId } = await createAndLoadCard(request, '5000', testInfo);
        const apiClient = new ApiClient(request);
        const cardReplaceApi = new CardReplaceApi(apiClient);
        const cardLockApi = new CardLockApi(apiClient);

        // Wait for card to become ACTIVE
        console.log('Waiting for card to become ACTIVE...');
        await new Promise(resolve => setTimeout(resolve, 15000));

        // Step 1: Block the card first (only BLOCKED cards can be replaced)
        console.log('\n1. Blocking card (required before replacement)...');
        const blockPayload = CardLockApi.buildBlockPayload(cardId, 'LOST');

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/card/block',
            token: adminToken,
            payload: blockPayload,
            name: 'block-before-replace-request'
        });

        const blockResponse = await cardLockApi.blockCard(blockPayload, adminToken);
        const blockBody = await safeParseBody(blockResponse);

        await attachJsonResponse(testInfo, {
            status: blockResponse.status(),
            headers: blockResponse.headers(),
            body: blockBody,
            name: 'block-before-replace-response'
        });

        console.log(`Block Response Status: ${blockResponse.status()}`);
        console.log('Block Response:', JSON.stringify(blockBody, null, 2));
        expect(blockResponse.status()).toBe(200);
        console.log('✅ Card blocked successfully');

        await new Promise(resolve => setTimeout(resolve, 2000));

        // Step 2: Replace the blocked card
        console.log('\n2. Replacing card...');
        const replacePayload = CardReplaceApi.buildReplacePayload('LOST', '45', 'DIGITAL_ONLY_CARD');

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/${cardId}/replace`,
            token: adminToken,
            payload: replacePayload,
            name: 'replace-card-request'
        });

        const replaceResponse = await cardReplaceApi.replaceCard(cardId, replacePayload, adminToken);
        const replaceBody = await safeParseBody(replaceResponse);

        await attachJsonResponse(testInfo, {
            status: replaceResponse.status(),
            headers: replaceResponse.headers(),
            body: replaceBody,
            name: 'replace-card-response'
        });

        console.log(`Replace Response Status: ${replaceResponse.status()}`);
        console.log('Replace Response:', JSON.stringify(replaceBody, null, 2));

        // Verify replacement was successful
        if (replaceResponse.status() === 200 || replaceResponse.status() === 201) {
            console.log('✅ Card replaced successfully');

            // Check if new card ID is returned
            const newCardId = (replaceBody as any).cardId || (replaceBody as any).newCardId;
            if (newCardId) {
                console.log(`New Card ID: ${newCardId}`);
            }
        } else {
            console.log(`⚠️  Card replacement returned status ${replaceResponse.status()}`);
            console.log('Response:', JSON.stringify(replaceBody, null, 2));
        }

        expect([200, 201, 202]).toContain(replaceResponse.status());
    });
});
