import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class NcmcLoadApi {
    private readonly endpoint = '/issuance/v1/demoNcmcMoneyLoad';

    constructor(private client: ApiClient) { }

    async loadNcmcCard(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return await this.client.post(this.endpoint, payload, {
            timeout: 60000,
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }
}
