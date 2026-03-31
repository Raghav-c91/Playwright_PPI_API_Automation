import { ApiClient } from '../clients/apiClient';
import { APIResponse } from '@playwright/test';

export type FypKycType = 'FYP_MINIMUM' | 'FYP_FULL_KYC' | 'FYP_EKYC';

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
            accountInit: true,
            docType: 'AADHAAR',
            docValue,
        };
    }

    /**
     * Build KYC update payload for FYP issuer.
     * Unlike CSC, FYP KYC does not require docValue/docType/name.
     * @param mobile - Mobile with country code (e.g. "919876543210")
     * @param kycType - One of FYP_MINIMUM, FYP_FULL_KYC, FYP_E_KYC
     */
    static buildFypKycPayload(
        mobile: string,
        kycType: FypKycType
    ): Record<string, unknown> {
        return {
            mobile,
            kycType,
            status: 'COMPLETED',
            expiry: '2028-12-01',
            mode: 'VKYC',
            issuerCode: 'FYP',
        };
    }
}