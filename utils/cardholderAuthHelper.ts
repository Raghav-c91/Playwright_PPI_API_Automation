import type { APIRequestContext } from '@playwright/test';
import { DEFAULT_CARDHOLDER_MPIN, DEFAULT_CARDHOLDER_OTP } from './cardholderTestCredentials';

export { DEFAULT_CARDHOLDER_MPIN, DEFAULT_CARDHOLDER_OTP } from './cardholderTestCredentials';

export interface CardholderAuthDetails {
    token: string;
    mobile: string;
    customerId?: string;
    cardId?: string;
}

export class CardholderAuthHelper {
    private static tokenCache: Map<string, CardholderAuthDetails> = new Map();

    constructor(private request: APIRequestContext) { }

    /**
     * Authenticate cardholder and get login token
     * Flow:
     * 1. Check MPIN status
     * 2. If MPIN doesn't exist: Request OTP -> Verify OTP -> Set MPIN
     * 3. Login with MPIN
     * 
     * @param mobile - Cardholder mobile number
     * @param mpin - MPIN for login (default: DEFAULT_CARDHOLDER_MPIN from cardholderTestCredentials)
     * @param otp - OTP for verification if MPIN setup needed (default: DEFAULT_CARDHOLDER_OTP)
     * @param options - Additional options like useCache
     */
    async authenticateCardholder(
        mobile: string,
        mpin: string = DEFAULT_CARDHOLDER_MPIN,
        otp: string = DEFAULT_CARDHOLDER_OTP,
        options: { useCache?: boolean } = {}
    ): Promise<CardholderAuthDetails> {
        const cacheKey = `${mobile}-${mpin}`;

        // Return cached token if available and requested
        if (options.useCache && CardholderAuthHelper.tokenCache.has(cacheKey)) {
            const cached = CardholderAuthHelper.tokenCache.get(cacheKey)!;
            console.log(`Using cached cardholder token for ${mobile}`);
            return cached;
        }

        console.log(`Authenticating cardholder: ${mobile}`);

        const retryableCodes = [403, 429, 500, 502, 503, 504];
        const maxRetries = 3;

        // Step 1: Check MPIN status (with retry)
        let mpinStatusResponse;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            mpinStatusResponse = await this.request.get(`/issuance/v1/cardholders/${mobile}/mpin/status`);
            if (mpinStatusResponse.status() === 200) break;
            if (retryableCodes.includes(mpinStatusResponse.status()) && attempt < maxRetries) {
                const delay = (attempt + 1) * 2000 + Math.random() * 1000;
                console.log(`MPIN status check returned ${mpinStatusResponse.status()}. Retrying in ${Math.round(delay)}ms... (${attempt + 1}/${maxRetries})`);
                await new Promise(resolve => setTimeout(resolve, delay));
                continue;
            }
            break;
        }

        if (!mpinStatusResponse || mpinStatusResponse.status() !== 200) {
            throw new Error(`MPIN status check failed with status ${mpinStatusResponse?.status()}`);
        }

        const mpinStatus = await mpinStatusResponse.json();
        console.log(`MPIN status for ${mobile}:`, mpinStatus);

        // Step 2: Setup MPIN if it doesn't exist
        if (!mpinStatus.mpinExists) {
            console.log(`MPIN does not exist for ${mobile}. Setting up MPIN...`);
            await this.setupMpin(mobile, mpin, otp);
        }

        // Step 3: Login with MPIN (with retry)
        let loginResponse;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            loginResponse = await this.request.post('/issuance/v1/cardholders/login/mpin', {
                data: { mobile, mpin },
                headers: { 'Content-Type': 'application/json' },
            });
            if (loginResponse.status() === 200) break;
            if (retryableCodes.includes(loginResponse.status()) && attempt < maxRetries) {
                const delay = (attempt + 1) * 2000 + Math.random() * 1000;
                console.log(`Cardholder login returned ${loginResponse.status()}. Retrying in ${Math.round(delay)}ms... (${attempt + 1}/${maxRetries})`);
                await new Promise(resolve => setTimeout(resolve, delay));
                continue;
            }
            break;
        }

        if (!loginResponse || loginResponse.status() !== 200) {
            const errorBody = await loginResponse?.text() || 'No response';
            throw new Error(`Cardholder login failed with status ${loginResponse?.status()}. Response: ${errorBody}`);
        }

        // Extract token from response headers - prefer jwt_token for card flags operations
        const headers = loginResponse.headers();

        const token = headers['jwt_token']
            ?? headers['JWT_TOKEN']
            ?? headers['jwt-token']
            ?? headers['authorization']
            ?? headers['Authorization']
            ?? headers['login_token']
            ?? headers['LOGIN_TOKEN']
            ?? headers['Login-Token']
            ?? headers['login-token']
            ?? Object.entries(headers).find(([key]) =>
                ['jwt_token', 'jwt-token', 'authorization', 'login_token', 'login-token'].includes(key.toLowerCase())
            )?.[1];

        if (!token) {
            throw new Error('Login token not found in cardholder login response headers.');
        }

        // Clean up Bearer prefix if present
        const tokenValue = token.toString().startsWith('Bearer ')
            ? token.toString().replace('Bearer ', '')
            : token.toString();

        // Extract customer and card info from response body
        const loginBody = await loginResponse.json();
        const customerId = loginBody.customer?.id;
        const cardId = loginBody.cards?.[0]?.id;

        const authDetails: CardholderAuthDetails = {
            token: tokenValue,
            mobile,
            customerId,
            cardId,
        };

        // Cache the token
        CardholderAuthHelper.tokenCache.set(cacheKey, authDetails);
        console.log(`Cardholder authenticated successfully for ${mobile}`);

        return authDetails;
    }

    /**
     * Setup MPIN for a cardholder (internal method)
     * Steps: Request OTP -> Verify OTP -> Set MPIN
     */
    private async setupMpin(mobile: string, mpin: string, otp: string): Promise<void> {
        // Step 1: Request OTP
        const otpResponse = await this.request.post('/issuance/v1/cardholders/password/otp', {
            data: { mobile },
            headers: {
                'Content-Type': 'application/json',
            },
        });

        if (otpResponse.status() !== 200) {
            const errorBody = await otpResponse.text();
            throw new Error(`OTP request failed with status ${otpResponse.status()}. Response: ${errorBody}`);
        }

        const otpBody = await otpResponse.json();
        const sessionId = otpBody.sessionId || 'OTPBLOCKED';

        // Step 2: Verify OTP
        const verifyResponse = await this.request.post('/issuance/v1/cardholders/password/otp/verify', {
            data: {
                mobile,
                sessionId,
                otp,
            },
            headers: {
                'Content-Type': 'application/json',
            },
        });

        if (verifyResponse.status() !== 200) {
            const errorBody = await verifyResponse.text();
            throw new Error(`OTP verification failed with status ${verifyResponse.status()}. Response: ${errorBody}`);
        }

        // Step 3: Set MPIN
        const resetResponse = await this.request.post('/issuance/v1/cardholders/password/reset', {
            data: {
                mobile,
                sessionId,
                mpin,
            },
            headers: {
                'Content-Type': 'application/json',
            },
        });

        if (resetResponse.status() !== 200) {
            const errorBody = await resetResponse.text();
            throw new Error(`MPIN setup failed with status ${resetResponse.status()}. Response: ${errorBody}`);
        }

        console.log(`MPIN setup completed for ${mobile}`);
    }

    /**
     * Clear cached tokens
     */
    static clearCache(): void {
        CardholderAuthHelper.tokenCache.clear();
    }
}
