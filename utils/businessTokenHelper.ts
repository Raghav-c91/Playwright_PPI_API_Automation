import type { APIRequestContext } from '@playwright/test';
import jwt from 'jsonwebtoken';

export interface BusinessTokenDetails {
    token: string;
    apiKey: string;
    apiSecretKey: string;
    orgId: string;
    userId?: string;
}

/**
 * BusinessTokenHelper — generates JWT-based business tokens for PhonePe.
 *
 * Flow:
 *   1. OTP login with org admin mobile → session token
 *   2. POST /issuance/v1/admins/api   → apiKey + apiSecretKey
 *   3. Sign JWT(apiKey, apiSecretKey)  → business token
 */
export class BusinessTokenHelper {
    private static tokenCache = new Map<string, BusinessTokenDetails>();

    constructor(private request: APIRequestContext) { }

    // ────────────────────────────────────────────────────────
    //  Public API
    // ────────────────────────────────────────────────────────

    /**
     * Get a business token for a PhonePe org.
     *
     * If apiKey/apiSecretKey are already known (e.g. from defaults.json),
     * pass them to skip the OTP + API-user-creation steps and just generate the JWT.
     */
    async fetchBusinessToken(options: {
        orgId: string;
        orgAdminMobile: string;
        otp?: string;
        existingApiKey?: string;
        existingApiSecretKey?: string;
        useCache?: boolean;
    }): Promise<BusinessTokenDetails> {
        const {
            orgId,
            orgAdminMobile,
            otp = '111111',
            existingApiKey,
            existingApiSecretKey,
            useCache = true,
        } = options;

        // Return cached if available
        if (useCache && BusinessTokenHelper.tokenCache.has(orgId)) {
            console.log(`Using cached business token for org ${orgId}`);
            return BusinessTokenHelper.tokenCache.get(orgId)!;
        }

        let apiKey: string;
        let apiSecretKey: string;
        let userId: string | undefined;

        if (existingApiKey && existingApiSecretKey) {
            // Skip OTP + API user creation — just use the provided keys
            console.log('Using existing apiKey/apiSecretKey to generate JWT');
            apiKey = existingApiKey;
            apiSecretKey = existingApiSecretKey;
        } else {
            // Step 1: OTP login with org admin mobile
            const otpToken = await this.otpLogin(orgAdminMobile, otp);

            // Step 2: Create API user
            const apiUser = await this.createApiUser(orgId, otpToken);
            apiKey = apiUser.apiKey;
            apiSecretKey = apiUser.apiSecretKey;
            userId = apiUser.userId;
        }

        // Step 3: Generate JWT
        const token = this.generateJwt(apiKey, apiSecretKey);

        const details: BusinessTokenDetails = {
            token,
            apiKey,
            apiSecretKey,
            orgId,
            userId,
        };

        if (useCache) {
            BusinessTokenHelper.tokenCache.set(orgId, details);
        }

        return details;
    }

    static clearCache(): void {
        BusinessTokenHelper.tokenCache.clear();
    }

    /**
     * Perform OTP login with the org admin mobile and return the raw session token.
     * Use this when the target API accepts the OTP session token directly
     * (e.g. PhonePe extp endpoints) rather than the JWT business token.
     */
    async fetchOtpToken(mobile: string, otp: string = '111111'): Promise<string> {
        return this.otpLogin(mobile, otp);
    }

    // ────────────────────────────────────────────────────────
    //  Private helpers
    // ────────────────────────────────────────────────────────

    /**
     * Step 1 — OTP login using org admin mobile.
     * Same endpoints as IssuerTokenHelper but returns the raw token.
     */
    private async otpLogin(mobile: string, otp: string): Promise<string> {
        console.log(`Business token: requesting OTP for mobile ${mobile}`);

        // Request OTP
        const otpResponse = await this.request.post('/issuance/v1/admins/otp', {
            data: { mobile },
            headers: { 'Content-Type': 'application/json' },
        });

        if (otpResponse.status() !== 200) {
            const body = await otpResponse.text();
            throw new Error(
                `OTP request failed (${otpResponse.status()}): ${body}`
            );
        }

        const otpBody = await otpResponse.json();
        const sessionId = otpBody.sessionId || 'OTPBLOCKED';

        // Verify OTP
        const verifyResponse = await this.request.post('/issuance/v1/admins/otp/verify', {
            data: { otp, mobile, sessionId },
            headers: { 'Content-Type': 'application/json' },
        });

        if (verifyResponse.status() !== 200) {
            const body = await verifyResponse.text();
            throw new Error(
                `OTP verify failed (${verifyResponse.status()}): ${body}`
            );
        }

        // Extract token from headers
        const headers = verifyResponse.headers();
        const rawToken =
            headers['authorization'] ??
            headers['login_token'] ??
            headers['Login-Token'] ??
            headers['login-token'] ??
            Object.entries(headers).find(([key]) =>
                ['authorization', 'login_token', 'login-token'].includes(key.toLowerCase())
            )?.[1];

        if (!rawToken) {
            throw new Error(
                `Token header not found in OTP verify response. Available: ${Object.keys(headers).join(', ')}`
            );
        }

        const token = rawToken.toString().replace(/^Bearer\s+/i, '');
        console.log('Business token: OTP login successful');
        return token;
    }

    /**
     * Step 2 — Create API user for the org.
     * POST /issuance/v1/admins/api
     */
    private async createApiUser(
        orgId: string,
        otpToken: string
    ): Promise<{ apiKey: string; apiSecretKey: string; userId?: string }> {
        console.log(`Business token: creating API user for org ${orgId}`);

        const response = await this.request.post('/issuance/v1/admins/api', {
            data: {
                name: 'AutoTest API User',
                orgId,
                roles: ['SUPER_ADMIN', 'CARD_ADMIN'],
            },
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${otpToken}`,
            },
        });

        if (![200, 201].includes(response.status())) {
            const body = await response.text();
            throw new Error(
                `API user creation failed (${response.status()}): ${body}`
            );
        }

        const body = await response.json();

        if (!body.apiKey || !body.apiSecretKey) {
            throw new Error(
                `API user response missing apiKey/apiSecretKey: ${JSON.stringify(body)}`
            );
        }

        console.log(`Business token: API user created (userId: ${body.userId})`);
        return {
            apiKey: body.apiKey,
            apiSecretKey: body.apiSecretKey,
            userId: body.userId,
        };
    }

    /**
     * Step 3 — Generate JWT from apiKey + apiSecretKey.
     * Signs with HS256 using apiSecretKey, with apiKey as the `iss` claim.
     */
    private generateJwt(apiKey: string, apiSecretKey: string): string {
        const now = Math.floor(Date.now() / 1000);
        const payload = {
            iss: apiKey,
            iat: now,
            exp: now + 3600, // 1-hour expiry
        };

        const token = jwt.sign(payload, apiSecretKey, { algorithm: 'HS256' });
        console.log('Business token: JWT generated successfully');
        return token;
    }
}
