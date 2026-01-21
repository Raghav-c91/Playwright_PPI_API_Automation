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

  /**
   * Associate a card program with an organization (typically for sub-orgs)
   * @param orgId - The organization ID to associate the card program with
   * @param cardProgramId - The card program ID to associate
   * @param token - Authentication token
   * @returns API response
   */
  async associateCardProgram(orgId: string, cardProgramId: string, token: string): Promise<APIResponse> {
    return await this.client.post(`${this.endpoint}/associate`,
      { orgId, cardProgramId },
      {
        timeout: 60000,
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
  }
}

