import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export interface CardFlags {
    ATM_ENABLED: boolean;
    POS_ENABLED: boolean;
    ECOM_ENABLED: boolean;
    CL_ENABLED: boolean;
}

export interface UpdateCardFlagsPayload {
    cardId: string;
    cardFlags: CardFlags;
}

export class CardFlagsApi {
    private readonly endpoint = '/issuance/v1/cardholders/cards/v2/flags';

    constructor(private client: ApiClient) { }

    /**
     * Update card flags to enable/disable transaction types
     * @param payload - Contains cardId and cardFlags to update
     * @param token - Admin/LOGIN_TOKEN for authorization
     * @returns API response
     */
    async updateCardFlags(payload: UpdateCardFlagsPayload, token: string): Promise<APIResponse> {
        return await this.client.post(this.endpoint, payload, {
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Build payload to enable all card flags (ATM, POS, ECOM, CL)
     * @param cardId - The card ID to update flags for
     * @returns Payload object ready to send to API
     */
    static buildEnableAllFlagsPayload(cardId: string): UpdateCardFlagsPayload {
        return {
            cardId,
            cardFlags: {
                ATM_ENABLED: true,
                POS_ENABLED: true,
                ECOM_ENABLED: true,
                CL_ENABLED: true,
            },
        };
    }

    /**
     * Build custom card flags payload
     * @param cardId - The card ID to update flags for
     * @param flags - Custom flag settings
     * @returns Payload object ready to send to API
     */
    static buildCustomFlagsPayload(cardId: string, flags: Partial<CardFlags>): UpdateCardFlagsPayload {
        return {
            cardId,
            cardFlags: {
                ATM_ENABLED: flags.ATM_ENABLED ?? false,
                POS_ENABLED: flags.POS_ENABLED ?? false,
                ECOM_ENABLED: flags.ECOM_ENABLED ?? false,
                CL_ENABLED: flags.CL_ENABLED ?? false,
            },
        };
    }
}
