//This test also adds Defaults in defaults.json file. The ids stored will be used if independant test cases runs

import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { OrgApi } from '../../../../apis/orgs';
import { CardProgramApi } from '../../../../apis/cardPrograms';
import { CardProgramWalletApi } from '../../../../apis/cardProgramWallets';
import { IssuerApprovalsApi } from '../../../../apis/issuerApprovals';
import { OrgMoneyLoadApi } from '../../../../apis/orgMoneyLoad';
import { CardLoadApi } from '../../../../apis/cardLoad';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import {
    ORG_ID,
    CARD_PROGRAM_ID,
    CARD_PROGRAM_WALLET_ID,
    VAN_NUMBER,
    setOrgId,
    setCardProgramId,
    setCardProgramWalletId,
    setVanNumber,
} from '../../../../constants/indianbank/org.constants';
import {
    attachJsonRequest,
    attachJsonResponse,
    safeParseBody,
} from '../../helpers/apiTestUtils';
import {
    buildIndianBankOrgPayload,
    buildCardProgramApprovalPayload,
    buildCardProgramPayload,
    buildCardProgramWalletPayload,
    buildOrgApprovalPayload,
    buildOrgMoneyLoadPayload,
    extractCardProgramId,
    extractOrgId,
    extractWalletId,
    extractVanNumber,
    extractOrgBalance,
    generateRandomPAN,
    buildInstaKitInventoryPayload,
    buildAdminAddressPayload,
    extractAdminId,
    extractAdminAddressId
} from './payloads';
import { AdminsApi } from '../../../../apis/admins';
import { InstaKitApi } from '../../../../apis/instaKit';
import { DefaultsManager } from '../../../../utils/defaultsManager';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let orgApi: OrgApi;
let cardProgramApi: CardProgramApi;
let cardProgramWalletApi: CardProgramWalletApi;
let issuerApprovalsApi: IssuerApprovalsApi;
let orgMoneyLoadApi: OrgMoneyLoadApi;
let cardLoadApi: CardLoadApi;
let tokenDetails: LoginTokenDetails;
let issuerToken: string;
let orgApproved = false;
let cardProgramCreated = false;
let cardProgramWalletCreated = false;

test.describe('Indian Bank Org API', () => {
    test.describe.configure({ mode: 'serial', timeout: 120000 });

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

        const issuerTokenHelper = new IssuerTokenHelper(request);
        const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('INDIANBANK', undefined, undefined, { useCache: true });
        issuerToken = issuerTokenDetails.token;
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        orgApi = new OrgApi(apiClient);
        cardProgramApi = new CardProgramApi(apiClient);
        cardProgramWalletApi = new CardProgramWalletApi(apiClient);
        issuerApprovalsApi = new IssuerApprovalsApi(apiClient);
        orgMoneyLoadApi = new OrgMoneyLoadApi(apiClient);
        cardLoadApi = new CardLoadApi(apiClient);
    });

    test('should create Indian Bank org successfully', async ({ }, testInfo) => {
        const payload = buildIndianBankOrgPayload(ENV);

        // Store the VAN number from payload if available
        const vanFromPayload = payload.vanNumber as string;
        if (vanFromPayload) {
            setVanNumber(vanFromPayload);
        }

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/primary/saveOrgDetails',
            token: tokenDetails.token,
            payload,
        });

        const response = await orgApi.createOrg(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        const createdOrgId = extractOrgId(body);
        if (createdOrgId) {
            setOrgId(createdOrgId);
            DefaultsManager.updateDefaults(ENV, { DEFAULT_ORG_ID: createdOrgId }, 'indianbank');
            await testInfo.attach('created-org-id', {
                contentType: 'text/plain',
                body: Buffer.from(createdOrgId, 'utf-8'),
            });
        }

        // Also try to extract VAN from response (fallback)
        const vanFromResponse = extractVanNumber(body);
        if (vanFromResponse && !vanFromPayload) {
            setVanNumber(vanFromResponse);
        }
    });

    test('should approve Indian Bank org successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        const payload = buildOrgApprovalPayload(ORG_ID);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/issuer/approvals',
            token: tokenDetails.token,
            payload,
            name: 'org-approval-request-debug-log',
        });

        const response = await issuerApprovalsApi.approveEntity(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'org-approval-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
        orgApproved = true;
    });

    test('should load money to Indian Bank org successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        const payload = buildOrgMoneyLoadPayload(ORG_ID, '1000000');
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/money/load',
            token: tokenDetails.token,
            payload,
            name: 'org-money-load-request-debug-log',
        });

        const response = await orgMoneyLoadApi.loadMoney(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: 'org-money-load-response-debug-log',
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();

        // Verify balance after money load
        const orgDetailsResponse = await orgApi.getOrgDetails(ORG_ID, tokenDetails.token);
        const orgDetailsBody = await safeParseBody(orgDetailsResponse);

        await attachJsonResponse(testInfo, {
            status: orgDetailsResponse.status(),
            headers: orgDetailsResponse.headers(),
            body: orgDetailsBody,
            name: 'org-details-after-load-response',
        });

        expect([200, 201, 202]).toContain(orgDetailsResponse.status());
        const balance = extractOrgBalance(orgDetailsBody, 'INDIANBANK');
        expect(balance).not.toBeNull();
        expect(balance).toBeGreaterThanOrEqual(1000000); // At least the amount we loaded
    });

    test('should create card programs for Indian Bank org successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        if (!orgApproved) {
            throw new Error('Org not approved. Run the org approval test first to set approval state.');
        }

        // Import the program IDs map
        const { INDIANBANK_PROGRAM_IDS } = require('../../../../constants/issuer.constants');
        const programIds = Object.values(INDIANBANK_PROGRAM_IDS) as string[];

        // Store created IDs for subsequent tests
        const createdProgramIdsMap: Record<string, string> = {};

        for (const issuerProgramId of programIds) {
            const payload = buildCardProgramPayload(ORG_ID, issuerProgramId);
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/orgs/cardPrograms',
                token: tokenDetails.token,
                payload,
                name: `card-program-request-${issuerProgramId}`,
            });

            console.log(`Creating Card Program for Issuer Program ID: ${issuerProgramId}`);
            const response = await cardProgramApi.createCardProgram(payload, tokenDetails.token);
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: `card-program-response-${issuerProgramId}`,
            });

            expect([200, 201, 202]).toContain(response.status());
            expect(body).toBeTruthy();

            const createdCardProgramId = extractCardProgramId(body);
            if (createdCardProgramId) {
                createdProgramIdsMap[issuerProgramId] = createdCardProgramId;

                // Determine program key for defaults
                let programKey = 'UNKNOWN';
                if (issuerProgramId === INDIANBANK_PROGRAM_IDS.NO_KYC_NCMC) programKey = 'NO_KYC_NCMC';
                else if (issuerProgramId === INDIANBANK_PROGRAM_IDS.GC_RUPAY) programKey = 'GC_RUPAY';
                else if (issuerProgramId === INDIANBANK_PROGRAM_IDS.GPR_RUPAY) programKey = 'GPR';

                const defaultsUpdates: Record<string, string> = {
                    [`${programKey}_DEFAULT_CARD_PROGRAM_ID`]: createdCardProgramId
                };

                setCardProgramId(createdCardProgramId);

                DefaultsManager.updateDefaults(ENV, defaultsUpdates, 'indianbank');

                await testInfo.attach(`created-card-program-id-${programKey}`, {
                    contentType: 'text/plain',
                    body: Buffer.from(createdCardProgramId, 'utf-8'),
                });
            }
        }

        if (Object.keys(createdProgramIdsMap).length > 0) {
            cardProgramCreated = true;
            (global as any).createdIndianBankCardProgramIdsMap = createdProgramIdsMap;
            (global as any).createdIndianBankCardProgramIds = Object.values(createdProgramIdsMap);
        }
    });

    test('should approve all card programs successfully', async ({ }, testInfo) => {
        const cardProgramIds = (global as any).createdIndianBankCardProgramIds as string[];

        if (!cardProgramIds || cardProgramIds.length === 0) {
            // Fallback to single ID if flow was different
            if (CARD_PROGRAM_ID) {
                cardProgramIds.push(CARD_PROGRAM_ID);
            } else {
                throw new Error('No Card Program IDs found to approve.');
            }
        }

        if (!cardProgramCreated && !CARD_PROGRAM_ID) {
            throw new Error('Card program not created. Run the card program creation test first.');
        }

        for (const cpId of cardProgramIds) {
            const payload = buildCardProgramApprovalPayload(cpId);
            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/issuer/approvals',
                token: tokenDetails.token,
                payload,
                name: `card-program-approval-request-${cpId}`,
            });

            console.log(`Approving Card Program ID: ${cpId}`);
            const response = await issuerApprovalsApi.approveEntity(payload, tokenDetails.token);
            const body = await safeParseBody(response);

            await attachJsonResponse(testInfo, {
                status: response.status(),
                headers: response.headers(),
                body,
                name: `card-program-approval-response-${cpId}`,
            });

            expect([200, 201, 202]).toContain(response.status());
            expect(body).toBeTruthy();
        }
    });

    test('should create wallets for all card programs successfully', async ({ }, testInfo) => {
        if (!ORG_ID) {
            throw new Error('ORG_ID not set. Run the org creation test first to capture orgId.');
        }

        const createdProgramIdsMap = (global as any).createdIndianBankCardProgramIdsMap as Record<string, string>;
        const cardProgramIds = (global as any).createdIndianBankCardProgramIds as string[];

        const { INDIANBANK_PROGRAM_IDS } = require('../../../../constants/issuer.constants');

        if (!cardProgramIds || cardProgramIds.length === 0) {
            // Fallback
            if (CARD_PROGRAM_ID) {
                console.warn("Using fallback CARD_PROGRAM_ID. NCMC check might be bypassed if not in map.");
                await createWalletForCp(CARD_PROGRAM_ID, undefined, testInfo);
            } else {
                throw new Error('No Card Program IDs found for wallet creation.');
            }
        } else if (createdProgramIdsMap) {
            for (const [issuerProgramId, cpId] of Object.entries(createdProgramIdsMap)) {
                let programKey = 'UNKNOWN';
                if (issuerProgramId === INDIANBANK_PROGRAM_IDS.NO_KYC_NCMC) programKey = 'NO_KYC_NCMC';
                else if (issuerProgramId === INDIANBANK_PROGRAM_IDS.GC_RUPAY) programKey = 'GC_RUPAY';
                else if (issuerProgramId === INDIANBANK_PROGRAM_IDS.GPR_RUPAY) programKey = 'GPR';

                if (issuerProgramId === INDIANBANK_PROGRAM_IDS.NO_KYC_NCMC) {
                    console.log(`Fetching Card Program Details for NCMC Card Program ID: ${cpId}`);

                    await attachJsonRequest(testInfo, {
                        url: `/issuance/v1/orgs/cardPrograms/${cpId}`,
                        token: tokenDetails.token,
                        payload: null,
                        name: `ncmc-card-program-details-request-${cpId}`,
                    });

                    const cpResponse = await cardProgramApi.getCardProgramDetails(cpId, tokenDetails.token);
                    const cpBody = await safeParseBody(cpResponse);

                    await attachJsonResponse(testInfo, {
                        status: cpResponse.status(),
                        headers: cpResponse.headers(),
                        body: cpBody,
                        name: `ncmc-card-program-details-response-${cpId}`,
                    });

                    console.log(`NCMC CP Details Status: ${cpResponse.status()}`);
                    expect(cpResponse.status()).toBe(200);

                    let walletIdToSave: string | null = null;
                    if (cpBody.ncmcWallets && Array.isArray(cpBody.ncmcWallets) && cpBody.ncmcWallets.length > 0) {
                        walletIdToSave = cpBody.ncmcWallets[0].appId;
                        console.log(`Extracted NCMC Wallet ID from ncmcWallets array: ${walletIdToSave}`);
                    }

                    if (walletIdToSave) {
                        const defaultsUpdates: Record<string, string> = {
                            [`${programKey}_DEFAULT_WALLET_ID`]: walletIdToSave
                        };
                        DefaultsManager.updateDefaults(ENV, defaultsUpdates, 'indianbank');
                    } else {
                        console.warn(`Could not find wallet for NCMC Program: ${cpId}`);
                    }
                } else {
                    console.log(`Creating Wallet for Card Program ID: ${cpId} (Issuer ID: ${issuerProgramId})`);
                    await createWalletForCp(cpId, programKey, testInfo);
                }
            }
        } else {
            for (const cpId of cardProgramIds) {
                await createWalletForCp(cpId, undefined, testInfo);
            }
        }
    });

    async function createWalletForCp(cpId: string, programKey: string | undefined, testInfo: any) {
        const payload = buildCardProgramWalletPayload(ORG_ID!, cpId);
        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/orgs/cardPrograms/wallets',
            token: tokenDetails.token,
            payload,
            name: `card-program-wallet-request-${cpId}`,
        });

        console.log(`Creating Wallet for Card Program ID: ${cpId}`);
        const response = await cardProgramWalletApi.createWallet(payload, tokenDetails.token);
        const body = await safeParseBody(response);

        await attachJsonResponse(testInfo, {
            status: response.status(),
            headers: response.headers(),
            body,
            name: `card-program-wallet-response-${cpId}`,
        });

        expect([200, 201, 202]).toContain(response.status());
        expect(body).toBeTruthy();
        const createdWalletId = extractWalletId(body);
        if (createdWalletId) {
            setCardProgramWalletId(createdWalletId);

            const defaultsUpdates: Record<string, string> = {};

            if (programKey) {
                defaultsUpdates[`${programKey}_DEFAULT_WALLET_ID`] = createdWalletId;
            }

            DefaultsManager.updateDefaults(ENV, defaultsUpdates, 'indianbank');
            cardProgramWalletCreated = true;
            await testInfo.attach(`created-card-program-wallet-id-${cpId}`, {
                contentType: 'text/plain',
                body: Buffer.from(createdWalletId, 'utf-8'),
            });
        }
    }

    test('should create Insta Kit successfully', async ({ request }, testInfo) => {
        const client = new ApiClient(request);
        const orgApi = new OrgApi(client);
        const adminsApi = new AdminsApi(client);
        const instaKitApi = new InstaKitApi(client);

        const indianBankDefaults = DefaultsManager.getDefaults(ENV, 'indianbank');
        const orgId = indianBankDefaults.DEFAULT_ORG_ID;

        // Get all created card program IDs from global map
        const createdProgramIdsMap = (global as any).createdIndianBankCardProgramIdsMap as Record<string, string>;
        const cardProgramIds = Object.values(createdProgramIdsMap || {});

        // Fallback if map is empty
        if (cardProgramIds.length === 0 && indianBankDefaults.DEFAULT_CARD_PROGRAM_ID) {
            cardProgramIds.push(indianBankDefaults.DEFAULT_CARD_PROGRAM_ID);
        }

        expect(orgId).toBeDefined();
        expect(cardProgramIds.length).toBeGreaterThan(0);

        console.log(`Creating Insta Kits for Org: ${orgId}. Card Programs count: ${cardProgramIds.length}`);

        // 1. Get Org Admins to find an Admin ID
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/orgs/${orgId}/admins`,
            token: issuerToken,
            payload: null,
            name: 'get-org-admins-request',
        });

        const adminsResponse = await orgApi.getAdmins(orgId, issuerToken);
        const adminsBody = await safeParseBody(adminsResponse);

        await attachJsonResponse(testInfo, {
            status: adminsResponse.status(),
            headers: adminsResponse.headers(),
            body: adminsBody,
            name: 'get-org-admins-response',
        });

        expect(adminsResponse.status()).toBe(200);
        const adminId = extractAdminId(adminsBody);
        expect(adminId).toBeTruthy();
        console.log(`Found Admin ID: ${adminId}`);

        // 2. Get Admin Details to find Address ID
        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/admins/${adminId}`,
            token: issuerToken,
            payload: null,
            name: 'get-admin-details-request',
        });

        const adminDetailsResponse = await adminsApi.getAdminDetails(adminId!, issuerToken);
        const adminDetailsBody = await safeParseBody(adminDetailsResponse);

        await attachJsonResponse(testInfo, {
            status: adminDetailsResponse.status(),
            headers: adminDetailsResponse.headers(),
            body: adminDetailsBody,
            name: 'get-admin-details-response',
        });

        expect(adminDetailsResponse.status()).toBe(200);
        let adminAddressId = extractAdminAddressId(adminDetailsBody);

        // 3. If no address, create one
        if (!adminAddressId) {
            console.log('No address found for admin, creating one...');
            const addressPayload = buildAdminAddressPayload();

            await attachJsonRequest(testInfo, {
                url: `/issuance/v1/admins/${adminId}/address`,
                token: issuerToken,
                payload: addressPayload,
                name: 'create-admin-address-request',
            });

            const addAddressResponse = await adminsApi.addAdminAddress(adminId!, addressPayload, issuerToken);
            const addAddressBody = await safeParseBody(addAddressResponse);

            await attachJsonResponse(testInfo, {
                status: addAddressResponse.status(),
                headers: addAddressResponse.headers(),
                body: addAddressBody,
                name: 'create-admin-address-response',
            });

            expect(addAddressResponse.status()).toBe(200);

            // Re-fetch admin details to get the new address ID
            const updatedAdminDetailsResponse = await adminsApi.getAdminDetails(adminId!, issuerToken);
            const updatedAdminDetailsBody = await safeParseBody(updatedAdminDetailsResponse);

            await attachJsonResponse(testInfo, {
                status: updatedAdminDetailsResponse.status(),
                headers: updatedAdminDetailsResponse.headers(),
                body: updatedAdminDetailsBody,
                name: 'get-updated-admin-details-response',
            });

            expect(updatedAdminDetailsResponse.status()).toBe(200);
            adminAddressId = extractAdminAddressId(updatedAdminDetailsBody);
        }

        expect(adminAddressId).toBeTruthy();
        console.log(`Using Admin Address ID: ${adminAddressId}`);

        // 4. Create Insta Kit Inventory for EACH card program
        for (const cardProgramId of cardProgramIds) {
            console.log(`Creating Insta Kit for Card Program: ${cardProgramId}`);
            const inventoryPayload = buildInstaKitInventoryPayload(
                orgId,
                cardProgramId,
                adminId!,
                adminAddressId!
            );

            await attachJsonRequest(testInfo, {
                url: '/issuance/v1/instakits/inventory',
                token: issuerToken,
                payload: inventoryPayload,
                name: `instakit-inventory-request-${cardProgramId}`,
            });

            const inventoryResponse = await instaKitApi.createInventory(inventoryPayload, issuerToken);
            const inventoryBody = await safeParseBody(inventoryResponse);

            await attachJsonResponse(testInfo, {
                status: inventoryResponse.status(),
                headers: inventoryResponse.headers(),
                body: inventoryBody,
                name: `instakit-inventory-response-${cardProgramId}`,
            });

            console.log(`Insta Kit Response for ${cardProgramId}:`, JSON.stringify(inventoryBody, null, 2));

            expect(inventoryResponse.status()).toBe(200);
            expect(inventoryBody).toBeDefined();
        }
    });

});
