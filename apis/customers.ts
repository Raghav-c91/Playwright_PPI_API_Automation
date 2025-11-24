import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class CustomerApi {
    constructor(private client: ApiClient) { }

    /**
     * Create a customer (CSC specific - required before creating cards)
     * @param payload - The customer payload
     * @param token - Authentication token
     * @returns API response
     */
    async createCustomer(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return await this.client.post('/issuance/v1/orgs/customers', payload, {
            timeout: 60000,
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
    }
}
