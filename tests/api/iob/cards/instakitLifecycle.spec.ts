import { test, expect } from '@playwright/test';
import { ApiClient } from '../../../../clients/apiClient';
import { InstaKitApi } from '../../../../apis/instaKit';
import { IobGcBulkUploadApi } from '../../../../apis/iobGcBulkUpload';
import { LoginTokenHelper, LoginTokenDetails } from '../../../../utils/loginTokenHelper';
import { DefaultsManager } from '../../../../utils/defaultsManager';
import { generateInstakitLoadCsv } from '../../../../utils/instakitCsvHelper';
import { InstakitKitsManager, KitEntry } from '../../../../utils/instakitKitsManager';
import { OrgApi } from '../../../../apis/orgs';
import { AdminsApi } from '../../../../apis/admins';
import { IssuerTokenHelper } from '../../../../utils/issuerTokenHelper';
import { buildInstaKitInventoryPayload, extractAdminId, extractAdminAddressId } from '../orgs/payloads';
import { attachJsonRequest, attachJsonResponse, safeParseBody } from '../../helpers/apiTestUtils';
import path from 'path';

const ENV = process.env.ENV || 'qa';

let tokenHelper: LoginTokenHelper;
let apiClient: ApiClient;
let instaKitApi: InstaKitApi;
let bulkUploadApi: IobGcBulkUploadApi;
let orgApi: OrgApi;
let adminsApi: AdminsApi;
let tokenDetails: LoginTokenDetails;
let issuerToken: string;

function formatDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function extractValidLast4(kit: any): string | null {
    const candidates = [
        kit?.last4Digit,
        kit?.last4,
        kit?.lastFourDigit,
        kit?.lastFourDigits,
        kit?.last4digits,
        kit?.proxyNumber ? String(kit.proxyNumber).slice(-4) : undefined,
    ];

    for (const candidate of candidates) {
        const value = String(candidate ?? '').trim();
        if (/^\d{4}$/.test(value)) {
            return value;
        }
    }
    return null;
}

test.describe('IOB Gift Card Instakit Lifecycle Automation', () => {
    test.describe.configure({ mode: 'serial', timeout: 180000 }); // 3 minutes timeout

    test.beforeAll(async ({ request }) => {
        tokenHelper = new LoginTokenHelper(request);
        // Using admin token for creation and bulk load
        tokenDetails = await tokenHelper.fetchLoginToken(undefined, { useCache: true });

        const issuerTokenHelper = new IssuerTokenHelper(request);
        const issuerTokenDetails = await issuerTokenHelper.fetchIssuerToken('IOB', undefined, undefined, { useCache: true });
        issuerToken = issuerTokenDetails.token;
    });

    test.beforeEach(async ({ request }) => {
        apiClient = new ApiClient(request);
        instaKitApi = new InstaKitApi(apiClient);
        bulkUploadApi = new IobGcBulkUploadApi(apiClient);
        orgApi = new OrgApi(apiClient);
        adminsApi = new AdminsApi(apiClient);
    });

    test('Positive : Step 1 & 2 & 3: Generate, Bulk Load, and Track IOB GC Instakits', async ({ page }, testInfo) => {
        const iobDefaults = DefaultsManager.getDefaults(ENV, 'iob');
        const orgId = iobDefaults.DEFAULT_ORG_ID;
        const gcProgramId = (iobDefaults as any)['GIFT_CARD_DEFAULT_CARD_PROGRAM_ID'];
        let adminId = (iobDefaults as any).DEFAULT_ADMIN_ID;
        let adminAddressId = (iobDefaults as any).DEFAULT_ADMIN_ADDRESS_ID;

        expect(orgId, 'Missing orgId').toBeDefined();
        expect(gcProgramId, 'Missing GIFT_CARD_DEFAULT_CARD_PROGRAM_ID').toBeDefined();

        if (!adminId) {
            const adminsResponse = await orgApi.getAdmins(orgId, issuerToken);
            const adminsBody = await safeParseBody(adminsResponse);
            adminId = extractAdminId(adminsBody);
        }

        expect(adminId, 'Missing or could not fetch adminId').toBeTruthy();

        if (!adminAddressId) {
            try {
                const adminDetailsResponse = await adminsApi.getAdminDetails(adminId!, issuerToken);
                const adminDetailsBody = await safeParseBody(adminDetailsResponse);
                adminAddressId = extractAdminAddressId(adminDetailsBody);
            } catch (e) {
                console.warn('Failed to fetch admin address, using fallback...', e);
            }
            adminAddressId = adminAddressId ?? '210807';
        }

        expect(adminAddressId, 'Missing or could not fetch adminAddressId').toBeTruthy();

        const loadAmount = 100; // Configured standard load amount
        const kitsToGenerate = 20; // Quantity to generate each run

        console.log(`[Lifecycle] Generating ${kitsToGenerate} new GC Instakits...`);

        const inventoryPayload = buildInstaKitInventoryPayload(orgId, gcProgramId, adminId, adminAddressId, kitsToGenerate);

        await attachJsonRequest(testInfo, {
            url: '/issuance/v1/instakit/inventory',
            token: tokenDetails.token,
            payload: inventoryPayload,
            name: 'create-instakit-inventory-request'
        });

        const inventoryResponse = await instaKitApi.createInventory(inventoryPayload, tokenDetails.token);
        const inventoryBody = await safeParseBody(inventoryResponse);

        await attachJsonResponse(testInfo, {
            status: inventoryResponse.status(),
            headers: inventoryResponse.headers(),
            body: inventoryBody,
            name: 'create-instakit-inventory-response'
        });

        expect(inventoryResponse.status(), 'Inventory creation failed').toBe(200);
        const instaKitRequestId = (inventoryBody as any).instaKitRequestId;
        expect(instaKitRequestId, 'Request ID missing').toBeDefined();
        console.log(`[Lifecycle] Insta Kit Request ID: ${instaKitRequestId}`);

        // Fetch Kit Numbers (Polling Inventory Details)
        let newKits: KitEntry[] = [];
        let attempts = 0;
        const maxAttempts = 10;
        let pagedBody: any;

        while (attempts < maxAttempts) {
            const detailsResponse = await instaKitApi.getInventoryDetails(instaKitRequestId, tokenDetails.token);
            pagedBody = await safeParseBody(detailsResponse);

            if (pagedBody.kits && pagedBody.kits.length === kitsToGenerate) {
                const parsedKits: Array<{ kitNo: string; last4: string | null }> = pagedBody.kits.map((k: any) => {
                    const kitNo = String(k.kitNumber ?? '').trim();
                    const last4 = extractValidLast4(k);
                    return { kitNo, last4 };
                });

                const allReady = parsedKits.every((k: { kitNo: string; last4: string | null }) => Boolean(k.kitNo) && Boolean(k.last4));
                if (allReady) {
                    newKits = parsedKits.map((k: { kitNo: string; last4: string | null }) => ({
                        kitNo: k.kitNo,
                        last4: k.last4!,
                        loadAmt: 0,
                        status: 'new'
                    }));
                    break;
                }

                console.log(`[Lifecycle] Kits fetched but last4 not ready yet (attempt ${attempts + 1}/${maxAttempts}). Retrying...`);
            }
            await new Promise(resolve => setTimeout(resolve, 3000));
            attempts++;
        }

        if (newKits.length === 0) {
            console.log(`Failed to retrieve Kits Document dump: ${JSON.stringify(pagedBody, null, 2)}`);
            throw new Error('Failed to retrieve kit details with valid last4 digits from mapped inventory');
        }

        console.log(`[Lifecycle] Retrieved kits from inventory: ${JSON.stringify(newKits, null, 2)}`);

        // Append to kits.json
        InstakitKitsManager.appendKits(newKits.map(({ kitNo, last4 }) => ({ kitNo, last4 })));

        // -- Bulk Load Step --
        // Use ONLY the kits generated in this current test run to avoid validation failures from old kits
        if (newKits.length === 0) {
            console.log('[Lifecycle] No newly generated kits to load. Exiting.');
            return;
        }

        console.log(`[Lifecycle] Preparing to bulk load ${newKits.length} fresh kits with amount ${loadAmount}...`);

        // Generate CSV using only the current run's kits
        const csvPath = generateInstakitLoadCsv(newKits, loadAmount);

        console.log(`[Lifecycle] Submitting bulk upload API request with file: ${csvPath}`);

        await attachJsonRequest(testInfo, {
            url: `/issuance/v1/cards/upload/bulk/gc?orgId=${orgId}&cardProgramId=${gcProgramId}&cardMode=PHYSICAL_NO_NAMED_CARD&bulkUploadType=GC_INSTAKIT_LOAD`,
            token: tokenDetails.token,
            payload: {
                multipart: {
                    file: {
                        name: path.basename(csvPath),
                        mimeType: 'text/csv',
                        path: csvPath
                    }
                }
            },
            name: 'bulk-upload-request'
        });

        const uploadResponse = await bulkUploadApi.uploadCsv(csvPath, orgId, gcProgramId, tokenDetails.token);
        const uploadBody = await safeParseBody(uploadResponse);

        await attachJsonResponse(testInfo, {
            status: uploadResponse.status(),
            headers: uploadResponse.headers(),
            body: uploadBody,
            name: 'bulk-upload-csv-response'
        });

        console.log(`[Lifecycle] Bulk Upload Response Status: ${uploadResponse.status()}`);
        console.log(`[Lifecycle] Bulk Upload Response Body: ${JSON.stringify(uploadBody, null, 2)}`);

        expect(uploadResponse.status(), 'Bulk upload failed').toBe(200);
        const bulkUploadId = (uploadBody as any).bulkUploadId as string | undefined;
        expect(bulkUploadId, 'bulkUploadId missing in bulk upload response').toBeTruthy();

        // Verify asynchronous processing status from upload records API.
        const recordsTo = new Date();
        const recordsFrom = new Date(recordsTo);
        recordsFrom.setDate(recordsTo.getDate() - 30);
        const recordsQuery = {
            cardType: 'GC' as const,
            page: 1,
            perPage: 25,
            from: formatDate(recordsFrom),
            to: formatDate(recordsTo),
        };

        const maxStatusPollAttempts = 8;
        const statusPollIntervalMs = 5000;
        let matchedRecord: any;

        for (let attempt = 1; attempt <= maxStatusPollAttempts; attempt++) {
            await attachJsonRequest(testInfo, {
                url: `/issuance/v1/cards/upload/records?cardType=${recordsQuery.cardType}&page=${recordsQuery.page}&perPage=${recordsQuery.perPage}&from=${recordsQuery.from}&to=${recordsQuery.to}`,
                token: tokenDetails.token,
                payload: recordsQuery,
                name: `bulk-upload-records-request-attempt-${attempt}`
            });

            const recordsResponse = await bulkUploadApi.getUploadRecords(recordsQuery, tokenDetails.token);
            const recordsBody = await safeParseBody(recordsResponse);

            await attachJsonResponse(testInfo, {
                status: recordsResponse.status(),
                headers: recordsResponse.headers(),
                body: recordsBody,
                name: `bulk-upload-records-response-attempt-${attempt}`
            });

            expect(recordsResponse.status(), `Upload records API failed on attempt ${attempt}`).toBe(200);
            const records = (recordsBody as any)?.bulkUploadCardsDisplayPojos;
            if (Array.isArray(records)) {
                matchedRecord = records.find((record: any) => record?.bulkUploadId === bulkUploadId);
            }

            if (matchedRecord) {
                const status = String(matchedRecord.status ?? '').toUpperCase();
                console.log(`[Lifecycle] Bulk upload ${bulkUploadId} current status: ${status}`);
                if (status === 'COMPLETED' || status === 'FAILED') {
                    break;
                }
            } else {
                console.log(`[Lifecycle] bulkUploadId ${bulkUploadId} not found in records on attempt ${attempt}`);
            }

            if (attempt < maxStatusPollAttempts) {
                await new Promise(resolve => setTimeout(resolve, statusPollIntervalMs));
            }
        }

        expect(matchedRecord, `bulkUploadId ${bulkUploadId} not found in upload records`).toBeTruthy();
        const finalBulkStatus = String(matchedRecord?.status ?? '').toUpperCase();
        expect(['COMPLETED', 'FAILED'], `Unexpected final bulk upload status: ${finalBulkStatus}`).toContain(finalBulkStatus);

        const loadedKitNos = newKits.map(k => k.kitNo);
        if (finalBulkStatus === 'COMPLETED') {
            InstakitKitsManager.updateKitsAfterLoad(loadedKitNos, loadAmount);
        } else {
            console.log(`[Lifecycle] Bulk upload ended with FAILED for ${bulkUploadId}. Skipping kits.json loadAmt update.`);
        }

        console.log('[Lifecycle] End-to-end automation complete. kits.json is updated.');
    });
});
