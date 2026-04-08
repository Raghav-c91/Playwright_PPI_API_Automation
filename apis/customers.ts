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

    /**
     * Create a transaction (CSC IMPS transfer)
     * @param payload - The transaction payload
     * @param token - Authentication token (customer token)
     * @returns API response
     */
    async createTransaction(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return await this.client.post('/issuance/v1/customers/txn/beneficiary', payload, {
            timeout: 60000,
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
    }

    /**
     * Create a direct spend transaction
     * @param payload - The direct spend transaction payload
     * @param token - Authentication token
     * @returns API response
     */
    async createDirectTransaction(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return await this.client.post('/issuance/v1/customers/txns/create', payload, {
            timeout: 60000,
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
    }
}

