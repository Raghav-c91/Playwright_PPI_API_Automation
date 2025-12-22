import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class InstaKitApi {
    private readonly endpoint = '/issuance/v1/instakit/inventory';

    constructor(private client: ApiClient) { }

    /**
     * Create Insta Kit Inventory
     * @param payload - The inventory payload
     * @param token - Authentication token
     * @returns API response
     */
    async createInventory(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return await this.client.post(this.endpoint, payload, {
            headers: {
                Authorization: `Bearer ${token}`,
                login_token: token,
                'Login-Token': token,
                'login-token': token,
            },
        });
    }

    async getInventoryDetails(instaKitRequestId: string, token: string): Promise<APIResponse> {
        return await this.client.get(`${this.endpoint}/${instaKitRequestId}`, {
            headers: {
                Authorization: `Bearer ${token}`,
                login_token: token,
                'Login-Token': token,
                'login-token': token,
            },
        });
    }
}
