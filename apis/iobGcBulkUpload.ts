import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';
import * as fs from 'fs';
import path from 'path';

export class IobGcBulkUploadApi {
    private readonly uploadEndpoint = '/issuance/v1/cards/upload/bulk/gc';
    private readonly recordsEndpoint = '/issuance/v1/cards/upload/records';

    constructor(private client: ApiClient) { }

    /**
     * Upload a CSV file for GC Instakit load.
     * @param filePath Absolute path to the CSV file
     * @param orgId Organization ID
     * @param cardProgramId Card Program ID
     * @param token Bearer token for authorization
     */
    async uploadCsv(filePath: string, orgId: string, cardProgramId: string, token: string): Promise<APIResponse> {
        const queryParams = new URLSearchParams({
            orgId,
            cardProgramId,
            cardMode: 'PHYSICAL_NO_NAMED_CARD',
            bulkUploadType: 'GC_INSTAKIT_LOAD'
        }).toString();

        const endpoint = `${this.uploadEndpoint}?${queryParams}`;

        return await this.client.post(endpoint, undefined, {
            headers: {
                Authorization: `Bearer ${token}`,
                login_token: token,
                'Login-Token': token,
                'login-token': token,
            },
            multipart: {
                file: {
                    // Use the generated CSV filename in multipart form-data.
                    name: path.basename(filePath),
                    mimeType: 'text/csv',
                    buffer: fs.readFileSync(filePath)
                }
            }
        });
    }

    /**
     * Get bulk upload records list and match by bulkUploadId in caller.
     */
    async getUploadRecords(
        params: {
            cardType: 'GC';
            page: number;
            perPage: number;
            from: string; // yyyy-mm-dd
            to: string;   // yyyy-mm-dd
        },
        token: string
    ): Promise<APIResponse> {
        const queryParams = new URLSearchParams({
            cardType: params.cardType,
            page: String(params.page),
            perPage: String(params.perPage),
            from: params.from,
            to: params.to,
        }).toString();

        return await this.client.get(`${this.recordsEndpoint}?${queryParams}`, {
            headers: {
                Authorization: `Bearer ${token}`,
                login_token: token,
                'Login-Token': token,
                'login-token': token,
            },
        });
    }
}
