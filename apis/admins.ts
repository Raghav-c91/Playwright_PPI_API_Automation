import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class AdminsApi {
    constructor(private client: ApiClient) { }

    /**
     * Get admin details
     * @param adminId - The admin ID
     * @param token - Authentication token
     * @returns API response with admin details
     */
    async getAdminDetails(adminId: string, token: string): Promise<APIResponse> {
        return await this.client.get(`/issuance/v1/admins/${adminId}`, {
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
    }

    /**
     * Add address to admin
     * @param adminId - The admin ID
     * @param payload - The address payload
     * @param token - Authentication token
     * @returns API response
     */
    async addAdminAddress(adminId: string, payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return await this.client.post(`/issuance/v1/admins/addresses/${adminId}`, payload, {
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
    }
}
