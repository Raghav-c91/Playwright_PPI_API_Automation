import type { APIRequestContext } from '@playwright/test';
import { ISSUER_LOGIN_CREDENTIALS } from '../constants/issuer.constants';

export interface IssuerTokenDetails {
    token: string;
    issuerCode: string;
    mobile: string;
}

export class IssuerTokenHelper {
    private static tokenCache: Map<string, IssuerTokenDetails> = new Map();

    constructor(private request: APIRequestContext) { }

    /**
     * Fetch issuer token using 2-step OTP flow
     * @param issuerCode - The issuer code (e.g., 'AUSF', 'CSC')
     * @param mobile - Mobile number for OTP (optional, defaults to issuer-specific mobile from constants)
     * @param otp - OTP code (optional, defaults to issuer-specific OTP from constants)
     * @param options - Additional options like useCache
     */
    async fetchIssuerToken(
        issuerCode: string = 'AUSF',
        mobile?: string,
        otp?: string,
        options: { useCache?: boolean } = {}
    ): Promise<IssuerTokenDetails> {
        // Get issuer-specific credentials from constants
        const issuerCredentials = ISSUER_LOGIN_CREDENTIALS[issuerCode as keyof typeof ISSUER_LOGIN_CREDENTIALS];
        if (!issuerCredentials) {
            throw new Error(`No login credentials found for issuer: ${issuerCode}. Please add credentials to constants/issuer.constants.ts`);
        }

        // Use provided values or fall back to issuer-specific defaults
        const resolvedMobile = mobile ?? issuerCredentials.mobile;
        const resolvedOtp = otp ?? issuerCredentials.otp;
        const cacheKey = `${issuerCode}-${resolvedMobile}`;

        // Return cached token if available and requested
        if (options.useCache && IssuerTokenHelper.tokenCache.has(cacheKey)) {
            const cached = IssuerTokenHelper.tokenCache.get(cacheKey)!;
            console.log(`Using cached issuer token for ${issuerCode}`);
            return cached;
        }

        const otpEndpoint = `/issuance/v1/admins/otp`;

        console.log(`Requesting OTP from: ${otpEndpoint}`);

        // Step 1: Request OTP
        const otpResponse = await this.request.post(otpEndpoint, {
            data: { mobile: resolvedMobile },
            headers: {
                'Content-Type': 'application/json',
            },
        });

        if (otpResponse.status() !== 200) {
            const errorBody = await otpResponse.text();
            throw new Error(`OTP request failed with status ${otpResponse.status()}. URL: ${otpEndpoint}, Response: ${errorBody}`);
        }

        const otpBody = await otpResponse.json();
        const sessionId = otpBody.sessionId || 'OTPBLOCKED';

        // Step 2: Verify OTP and get token
        const verifyResponse = await this.request.post(`/issuance/v1/admins/otp/verify`, {
            data: {
                otp: resolvedOtp,
                mobile: resolvedMobile,
                sessionId,
                issuerCode,
            },
            headers: {
                'Content-Type': 'application/json',
            },
        });

        if (verifyResponse.status() !== 200) {
            throw new Error(`OTP verification failed with status ${verifyResponse.status()}.`);
        }

        const headers = verifyResponse.headers();

        // Try to find token in various header keys
        const token = headers['authorization']
            ?? headers['Authorization']
            ?? headers['login_token']
            ?? headers['LOGIN_TOKEN']
            ?? headers['Login-Token']
            ?? headers['login-token']
            ?? Object.entries(headers).find(([key]) =>
                ['authorization', 'login_token', 'login-token'].includes(key.toLowerCase())
            )?.[1];

        if (!token) {
            throw new Error('Login-Token header not found in OTP verification response.');
        }

        // Clean up Bearer prefix if present
        const tokenValue = token.toString().startsWith('Bearer ')
            ? token.toString().replace('Bearer ', '')
            : token.toString();

        const tokenDetails: IssuerTokenDetails = {
            token: tokenValue,
            issuerCode,
            mobile: resolvedMobile,
        };

        // Cache the token
        IssuerTokenHelper.tokenCache.set(cacheKey, tokenDetails);

        return tokenDetails;
    }

    /**
     * Clear cached tokens
     */
    static clearCache(): void {
        IssuerTokenHelper.tokenCache.clear();
    }
}
