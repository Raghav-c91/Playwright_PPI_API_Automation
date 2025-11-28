import { ApiClient } from '../clients/apiClient';
import { APIResponse } from '@playwright/test';

export class AusfEcollectApi {
    constructor(private client: ApiClient) { }

    /**
     * Trigger AUSF e-collect callback to load money to org
     * Note: This endpoint currently does not require authentication
     * @param payload - The callback payload
     * @returns API response
     */
    async triggerCallback(payload: Record<string, unknown>): Promise<APIResponse> {
        return this.client.post('/issuance/v1/ausf/ecollect/callback', payload);
    }
}
