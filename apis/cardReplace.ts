import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export interface CardReplacePayload {
    reason: string;
    addressId: string;
    cardMode: string;
}

export class CardReplaceApi {
    constructor(private client: ApiClient) { }

    /**
     * Replace a card
     * @param cardId - Card ID to replace
     * @param payload - Replace payload with reason, addressId, and cardMode
     * @param token - Admin token for authorization
     * @returns API response
     */
    async replaceCard(cardId: string, payload: CardReplacePayload, token: string): Promise<APIResponse> {
        const endpoint = `/issuance/v1/cards/${cardId}/replace`;
        return await this.client.post(endpoint, payload, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Build replace payload
     * @param reason - Reason for replacement (e.g., LOST, DAMAGED, STOLEN)
     * @param addressId - Address ID for card delivery
     * @param cardMode - Card mode (e.g., DIGITAL_ONLY_CARD, PHYSICAL_CARD)
     * @returns Replace payload
     */
    static buildReplacePayload(
        reason: string = 'LOST',
        addressId: string = '45',
        cardMode: string = 'DIGITAL_ONLY_CARD'
    ): CardReplacePayload {
        return { reason, addressId, cardMode };
    }
}
