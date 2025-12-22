import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class CardProgramWalletApi {
  private readonly endpoint = '/issuance/v1/orgs/cardPrograms/wallets';

  constructor(private client: ApiClient) { }

  async createWallet(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
    return await this.client.post(this.endpoint, payload, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }
  async getWallets(orgId: string, cardProgramId: string, token: string): Promise<APIResponse> {
    return await this.client.get(`/issuance/v1/orgs/cardPrograms/wallets`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      params: {
        orgId,
        cardProgramId
      }
    });
  }
}

