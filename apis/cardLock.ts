import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export interface CardLockPayload {
    cardId: string;
    lock: boolean;
}

export interface CardBlockPayload {
    cardId: string;
    reason: string;
}

export class CardLockApi {
    constructor(private client: ApiClient) { }

    /**
     * Lock or unlock a card (reversible)
     * @param payload - Lock payload with card ID and lock status
     * @param token - Admin token for authorization
     * @returns API response
     */
    async lockCard(payload: CardLockPayload, token: string): Promise<APIResponse> {
        const endpoint = '/issuance/v1/card/lock';
        return await this.client.put(endpoint, payload, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Block a card (irreversible)
     * @param payload - Block payload with card ID and reason
     * @param token - Admin token for authorization
     * @returns API response
     */
    async blockCard(payload: CardBlockPayload, token: string): Promise<APIResponse> {
        const endpoint = '/issuance/v1/card/block';
        return await this.client.put(endpoint, payload, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Build lock/unlock payload
     * @param cardId - Card ID
     * @param lock - True to lock, false to unlock
     * @returns Lock payload
     */
    static buildLockPayload(cardId: string, lock: boolean): CardLockPayload {
        return { cardId, lock };
    }

    /**
     * Build block payload
     * @param cardId - Card ID
     * @param reason - Reason for blocking (e.g., STOLEN, LOST, FRAUD)
     * @returns Block payload
     */
    static buildBlockPayload(cardId: string, reason: string = 'STOLEN'): CardBlockPayload {
        return { cardId, reason };
    }
}
