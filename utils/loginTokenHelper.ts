import { APIRequestContext } from '@playwright/test';
import { ApiClient } from '../clients/apiClient';

export interface LoginTokenDetails {
  token: string;
  userId?: string;
  loggedAdminName?: string;
  orgId?: string;
  loggedAdminType: 'ORG_ADMIN' | 'ISSUER_ADMIN' | 'MP_ADMIN';
  payload: any;
}

interface LoginCredentials {
  email?: string;
  password?: string;
}

// Map-based cache keyed by email so different credentials (e.g. PhonePe) are also cached
const tokenCache = new Map<string, LoginTokenDetails>();

interface FetchOptions {
  forceRefresh?: boolean;
  useCache?: boolean;
}

export function clearLoginTokenCache() {
  tokenCache.clear();
}

export class LoginTokenHelper {
  private client: ApiClient;

  constructor(private request: APIRequestContext) {
    this.client = new ApiClient(request);
  }

  async fetchLoginToken(credentials?: LoginCredentials, options?: FetchOptions): Promise<LoginTokenDetails> {
    const shouldUseCache = options?.useCache ?? true;
    const forceRefresh = options?.forceRefresh ?? false;

    const email = credentials?.email ?? process.env.ADMIN_EMAIL ?? 'pvanitha@mailinator.com';
    const password = credentials?.password ?? process.env.ADMIN_PASSWORD ?? 'Test@123';
    const cacheKey = email;

    if (shouldUseCache && !forceRefresh) {
      const cached = tokenCache.get(cacheKey);
      if (cached) {
        console.log(`Using cached login token for ${email}`);
        return cached;
      }
    }

    let response;
    let retries = 0;
    const maxRetries = 3;

    while (retries <= maxRetries) {
      response = await this.client.post('/issuance/v1/admins/email', { email, password });

      if (response.status() === 200) {
        break;
      }

      // Retry on 403 (Forbidden) or 429 (Too Many Requests) or 5xx
      if ([403, 429, 500, 502, 503, 504].includes(response.status()) && retries < maxRetries) {
        const delay = (retries + 1) * 2000 + Math.random() * 1000; // Exponential backoff + jitter
        console.log(`Login failed with ${response.status()}. Retrying in ${Math.round(delay)}ms... (Attempt ${retries + 1}/${maxRetries})`);
        await new Promise(resolve => setTimeout(resolve, delay));
        retries++;
      } else {
        break;
      }
    }

    if (!response || response.status() !== 200) {
      const body = await response?.text() || 'No response';
      const status = response?.status() || 'Unknown';
      console.error('--- Login Failed ---');
      console.error(`URL: /issuance/v1/admins/email`);
      console.error(`Email: ${email}`);
      console.error(`Status: ${status}`);
      console.error(`Response Body: ${body}`);
      if (response) {
        console.error(`Response Headers:`, JSON.stringify(response.headers(), null, 2));
      }
      throw new Error(`Login token request failed with status ${status}.`);
    }

    const headers = response.headers();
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
      const availableHeaders = Object.keys(headers).join(', ');
      throw new Error(`Authorization token not present in login response. Available headers: ${availableHeaders}`);
    }

    const tokenValue = token.toString().startsWith('Bearer ')
      ? token.toString().replace('Bearer ', '')
      : token.toString();

    const payload = await response.json();

    let loggedAdminType: 'ORG_ADMIN' | 'ISSUER_ADMIN' | 'MP_ADMIN' = 'MP_ADMIN';

    if (payload?.org) {
      loggedAdminType = 'ORG_ADMIN';
    } else if (Array.isArray(payload?.permissions) && payload.permissions.includes('IP_ALL')) {
      loggedAdminType = 'ISSUER_ADMIN';
    }

    const tokenDetails: LoginTokenDetails = {
      token: tokenValue,
      userId: payload?.user?.id,
      loggedAdminName: payload?.user?.name,
      orgId: payload?.org?.id,
      loggedAdminType,
      payload,
    };

    if (shouldUseCache && !forceRefresh) {
      tokenCache.set(cacheKey, tokenDetails);
    }

    return tokenDetails;
  }
}

