import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class CardsApi {
  constructor(private client: ApiClient) {}

  async fetchCardDetails(cardId: string, token: string): Promise<APIResponse> {
    return await this.client.get(`/issuance/v1/cards/${cardId}`, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }
}
