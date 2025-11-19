import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class OrgMoneyLoadApi {
  private readonly endpoint = '/issuance/v1/orgs/money/load';

  constructor(private client: ApiClient) {}

  async loadMoney(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
    return await this.client.post(this.endpoint, payload, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }
}
