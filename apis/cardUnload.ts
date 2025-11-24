import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export interface CardUnloadWallet {
    walletId: string;
    amount: string;
}

export interface CardUnloadPayload {
    cardId: string;
    wallets: CardUnloadWallet[];
    narration: string;
    refId: string;
}

export class CardUnloadApi {
    constructor(private client: ApiClient) { }

    /**
     * Unload amount from a card (deducts from card balance)
     * @param payload - Unload payload with card ID, wallets, amount
     * @param token - Admin token for authorization
     * @returns API response
     */
    async unloadCard(payload: CardUnloadPayload, token: string): Promise<APIResponse> {
        const endpoint = '/issuance/v1/card/unload';
        return await this.client.post(endpoint, payload, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Build unload payload
     * @param cardId - Card ID to unload from
     * @param walletId - Wallet ID
     * @param amount - Amount to unload
     * @param narration - Optional narration
     * @returns Unload payload
     */
    static buildUnloadPayload(
        cardId: string,
        walletId: string,
        amount: string,
        narration: string = 'Card unload'
    ): CardUnloadPayload {
        // Generate alphanumeric-only refId (no underscores or special chars)
        const timestamp = Date.now().toString();
        const random = Math.random().toString(36).substr(2, 9);
        const refId = `UNL${timestamp}${random}`;

        return {
            cardId,
            wallets: [{ walletId, amount }],
            narration,
            refId,
        };
    }
}
