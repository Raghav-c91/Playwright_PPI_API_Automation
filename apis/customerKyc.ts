import { ApiClient } from '../clients/apiClient';
import { APIResponse } from '@playwright/test';

export class CustomerKycApi {
    private apiClient: ApiClient;

    constructor(apiClient: ApiClient) {
        this.apiClient = apiClient;
    }

    async updateKyc(payload: Record<string, unknown>, token: string): Promise<APIResponse> {
        return this.apiClient.post('/issuance/v1/customers/updateKYC', payload, {
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
    }

    static buildKycUpdatePayload(
        mobile: string,
        kycType: 'CSC_FULL_KYC' | 'CSC_MIN_KYC',
        docValue: string,
        name: string = 'Automated User'
    ): Record<string, unknown> {
        // Sanitize name: remove numbers and special characters, keep only alphabets and spaces
        const sanitizedName = name.replace(/[^A-Za-z\s]/g, '').trim();

        return {
            mobile,
            kycType,
            status: 'COMPLETED',
            expiry: '2030-12-31',
            mode: 'DIGITAL',
            name: sanitizedName || 'Automated User', // Fallback if sanitization removes everything
            issuerCode: 'CSC',
            // requestedBy: "251013071826442ID1UID4835956", // Optional? If required, we need to know where to get it.
            accountInit: true,
            docType: 'AADHAAR',
            docValue,
        };
    }
}