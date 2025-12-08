import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export interface BackdateCardPayload {
    backDateTime: string;
    narration: string;
}

export class CardBackdateApi {
    constructor(private client: ApiClient) { }

    /**
     * Backdate a card's activation date (to bypass cooldown periods)
     * @param cardId - The card ID to backdate
     * @param payload - Contains backDateTime and narration
     * @param token - Admin token for authorization
     * @returns API response
     */
    async backdateCard(cardId: string, payload: BackdateCardPayload, token: string): Promise<APIResponse> {
        const endpoint = `/issuance/v1/cards/${cardId}/date`;
        return await this.client.put(endpoint, payload, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Backdate card load entries (to bypass load-related cooldowns/limits)
     * @param cardId - The card ID to backdate load entries for
     * @param payload - Contains backDateTime and narration
     * @param token - Admin token for authorization
     * @returns API response
     */
    async backdateCardLoadEntries(cardId: string, payload: BackdateCardPayload, token: string): Promise<APIResponse> {
        const endpoint = `/issuance/v1/cardholder/card-load-entries/${cardId}`;
        return await this.client.put(endpoint, payload, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Backdate a specific card transaction (to simulate historical transactions for monthly limit testing)
     * @param cardId - The card ID
     * @param txnId - The transaction ID to backdate
     * @param payload - Contains backDateTime and narration
     * @param token - Admin token for authorization
     * @returns API response
     */
    async backdateCardTransaction(cardId: string, txnId: string, payload: BackdateCardPayload, token: string): Promise<APIResponse> {
        const endpoint = `/issuance/v1/cardholder/card-txn-entries/${cardId}/${txnId}`;
        return await this.client.put(endpoint, payload, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Backdate a fund transfer/IMPS transaction
     * @param cardId - The card ID
     * @param txnId - The fund transfer reference ID (txnReferenceId from IMPS response)
     * @param payload - Contains backDateTime and narration
     * @param token - Admin token for authorization
     * @returns API response
     */
    async backdateFundTransfer(cardId: string, txnId: string, payload: BackdateCardPayload, token: string): Promise<APIResponse> {
        // Try the fund-transfer-entries endpoint for IMPS transactions
        const endpoint = `/issuance/v1/cardholder/fund-transfer-entries/${cardId}/${txnId}`;
        return await this.client.put(endpoint, payload, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Build payload for backdating a card or card load entries
     * @param hoursBack - Number of hours to backdate (default: 7 hours to bypass 6-hour cooldown)
     * @param narration - Optional narration (default: "ATM Test Backdate")
     * @returns Payload object
     */
    static buildBackdatePayload(hoursBack: number = 7, narration: string = 'ATM Test Backdate'): BackdateCardPayload {
        const backDateTime = new Date();
        backDateTime.setHours(backDateTime.getHours() - hoursBack);

        return {
            backDateTime: backDateTime.toISOString(),
            narration,
        };
    }
}
