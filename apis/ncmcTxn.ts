import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class NcmcTxnApi {
    private readonly endpoint = '/issuance/v1/demoNcmcTxn';

    constructor(private client: ApiClient) { }

    async performTransaction(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return await this.client.post(this.endpoint, payload, {
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }
}
