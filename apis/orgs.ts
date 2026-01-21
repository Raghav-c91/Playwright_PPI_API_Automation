import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class OrgApi {
  private readonly endpoint = '/issuance/v1/orgs/primary/saveOrgDetails';

  constructor(private client: ApiClient) { }

  async createOrg(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
    return await this.client.post(this.endpoint, payload, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  /**
   * Get org details including balance information
   * @param orgId - The organization ID
   * @param token - Authentication token
   * @returns API response with org details
   */
  async getOrgDetails(orgId: string, token: string): Promise<APIResponse> {
    return await this.client.get(`/issuance/v1/orgs/${orgId}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  /**
   * Get admins of an organization
   * @param orgId - The organization ID
   * @param token - Authentication token
   * @returns API response with list of admins
   */
  async getAdmins(orgId: string, token: string): Promise<APIResponse> {
    return await this.client.get(`/issuance/v1/orgs/${orgId}/admins`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }

  /**
   * Create a sub-organization under an existing organization
   * @param payload - Sub-org creation payload
   * @param token - Authentication token
   * @returns API response with created sub-org details
   */
  async createSubOrg(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
    return await this.client.post('/issuance/v1/orgs/primary/saveSubOrgDetails', payload, {
      timeout: 60000,
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }
}

