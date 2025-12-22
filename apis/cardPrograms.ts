import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class CardProgramApi {
  private readonly endpoint = '/issuance/v1/orgs/cardPrograms';

  constructor(private client: ApiClient) { }

  async createCardProgram(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
    return await this.client.post(this.endpoint, payload, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }
  async getCardPrograms(orgId: string, token: string): Promise<APIResponse> {
    return await this.client.get(this.endpoint, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      params: {
        orgId
      }
    });
  }

  async getCardProgramDetails(cardProgramId: string, token: string): Promise<APIResponse> {
    return await this.client.get(`${this.endpoint}/${cardProgramId}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
      timeout: 60000
    });
  }
}

