import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class CardLoadApi {
  private readonly endpoint = '/issuance/v1/card/load/via-account';

  constructor(private client: ApiClient) { }

  async loadCard(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
    return await this.client.post(this.endpoint, payload, {
      timeout: 120000,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
    });
  }
}
