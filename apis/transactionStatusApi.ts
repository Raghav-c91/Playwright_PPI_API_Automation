import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

/**
 * TransactionStatusApi
 * 
 * Use Case:
 * This API is used to fetch the current status of a transaction using its transaction_id.
 * It is particularly useful for verifying the lifecycle of LARS transactions (SALE, REFUND, REVERSAL, etc.)
 * or any other financial/non-financial transaction within the Card91 ecosystem.
 * 
 * Authorization: Admin token or Issuer token.
 * 
 * Example Response:
 * {
 *     "message": "Transaction fetched successfully",
 *     "status": "SUCCESS",
 *     "data": {
 *         "amount": "1.00",
 *         "transaction_id": "LARS_1776071009373D270",
 *         "account_id": "260325132855438ID1CARD7756846",
 *         "transaction_type": "ECOM",
 *         "transaction_category": "REFUND",
 *         "transaction_status": "SUCCESS",
 *         "txn_date": "2026-04-13T09:03:30.000+00:00"
 *     }
 * }
 */
export class TransactionStatusApi {
  constructor(private client: ApiClient) {}

  /**
   * Fetches the status of a transaction.
   * 
   * @param txnId - The unique transaction ID to query.
   * @param token - Bearer token for authorization.
   * @returns Promise<APIResponse>
   */
  async fetchTransactionStatus(txnId: string, token: string): Promise<APIResponse> {
    return await this.client.get(`/issuance/v1/customers/txns/status`, {
      params: {
        transaction_id: txnId
      },
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
  }
}
