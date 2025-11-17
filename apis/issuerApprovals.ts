import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class IssuerApprovalsApi {
  private readonly endpoint = '/issuance/v1/issuer/approvals';

  constructor(private client: ApiClient) {}

  async approveEntity(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
    return await this.client.post(this.endpoint, payload, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }
}

