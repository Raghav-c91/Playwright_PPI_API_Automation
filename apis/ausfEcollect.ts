import { ApiClient } from '../clients/apiClient';
import { APIResponse } from '@playwright/test';

export class AusfEcollectApi {
    constructor(private client: ApiClient) { }

    /**
     * Trigger AUSF e-collect callback to load money to org
     * @param payload - The callback payload
     * @param token - Optional issuer token for authentication
     * @returns API response
     */
    async triggerCallback(payload: Record<string, unknown>, token?: string): Promise<APIResponse> {
        return this.client.post('/issuance/v1/ausf/ecollect/callback', payload, {
            headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
    }
}
