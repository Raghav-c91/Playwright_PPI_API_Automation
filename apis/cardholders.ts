import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class CardholderApi {
  private readonly endpoint = '/issuance/v1/cardholders';

  constructor(private client: ApiClient) { }

  async createCardholder(payload: Record<string, any>, token: string): Promise<APIResponse> {
    return await this.client.post(this.endpoint, payload, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  async createAusfCardholder(payload: Record<string, any>, token: string): Promise<APIResponse> {
    return await this.client.post('/issuance/v1/AUSF/cards', payload, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  async fetchCardholderDetails(cardholderId: string, token: string): Promise<APIResponse> {
    return await this.client.get(`${this.endpoint}/${cardholderId}`, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  async mapKit(payload: Record<string, any>, token: string): Promise<APIResponse> {
    return await this.client.post(`${this.endpoint}/map`, payload, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }
}
