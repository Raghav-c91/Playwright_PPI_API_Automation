import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

export class IndianBankGcApi {
    constructor(private client: ApiClient) { }

    /**
     * Request OTP for Gift Card activation
     * POST /issuance/v2/cardholders/INDIANBANK/gc/otp
     * @param payload - { cardId: string }
     * @param token - Auth token
     */
    async requestActivationOtp(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return await this.client.post('/issuance/v2/cardholders/INDIANBANK/gc/otp', payload, {
            headers: {
                Authorization: `Bearer ${token}`,
                login_token: token,
                'Login-Token': token,
                'login-token': token,
            },
        });
    }

    /**
     * Verify OTP for Gift Card activation
     * POST /issuance/v2/cardholders/INDIANBANK/gc/otp/verify
     * @param payload - { otp: string, sessionId: string, cardId: string }
     * @param token - Auth token
     */
    async verifyActivationOtp(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return await this.client.post('/issuance/v2/cardholders/INDIANBANK/gc/otp/verify', payload, {
            headers: {
                Authorization: `Bearer ${token}`,
                login_token: token,
                'Login-Token': token,
                'login-token': token,
            },
        });
    }
}
