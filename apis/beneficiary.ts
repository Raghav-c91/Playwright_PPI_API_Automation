import type { APIRequestContext, APIResponse } from '@playwright/test';

export class BeneficiaryApi {
    constructor(private request: APIRequestContext) { }

    /**
     * Add a beneficiary to a cardholder
     * @param mobile - Cardholder mobile number
     * @param payload - Beneficiary details
     * @param token - Customer auth token
     */
    async addBeneficiary(
        mobile: string,
        payload: Record<string, any>,
        token: string
    ): Promise<APIResponse> {
        return this.request.post(`/issuance/v1/cardholders/${mobile}/beneficiary`, {
            data: payload,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': token, // Or use specific header if needed, usually Authorization or jwt_token
                'jwt_token': token
            },
        });
    }

    /**
     * Get beneficiaries for a cardholder
     * @param mobile - Cardholder mobile number
     * @param token - Customer auth token
     */
    async getBeneficiaries(
        mobile: string,
        token: string
    ): Promise<APIResponse> {
        return this.request.get(`/issuance/v1/cardholders/${mobile}/beneficiary`, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': token,
                'jwt_token': token
            },
        });
    }

    /**
     * Transfer money to a beneficiary via IMPS
     * @param cardId - Card ID
     * @param payload - Transfer details (beneficiaryId, amount, transferMethod, narration)
     * @param token - Customer auth token
     */
    async transferMoneyToBeneficiary(
        cardId: string,
        payload: Record<string, any>,
        token: string
    ): Promise<APIResponse> {
        return this.request.post(`/issuance/v1/cards/${cardId}/beneficiary`, {
            data: payload,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': token,
                'jwt_token': token
            },
        });
    }

    /**
     * Get transaction history for a beneficiary
     * @param beneficiaryId - Beneficiary ID
     * @param token - Admin auth token
     */
    async getBeneficiaryTransactions(
        beneficiaryId: string,
        token: string
    ): Promise<APIResponse> {
        return this.request.get(`/issuance/v1/beneficiary/${beneficiaryId}/transactions`, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': token
            },
        });
    }

    /**
     * Update beneficiary limits (daily transfer count and monthly amount limit)
     * @param beneficiaryId - Beneficiary ID
     * @param payload - Limits to update { maxMonthlyLimit, dailyTransferRequestAllowed }
     * @param token - Customer auth token
     */
    async updateBeneficiaryLimits(
        beneficiaryId: string,
        payload: { maxMonthlyLimit?: number; dailyTransferRequestAllowed?: number },
        token: string
    ): Promise<APIResponse> {
        return this.request.post(`/issuance/v1/beneficiary/${beneficiaryId}`, {
            data: payload,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': token,
                'jwt_token': token
            },
        });
    }
}
