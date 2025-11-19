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

let cachedTokenDetails: LoginTokenDetails | null = null;

interface FetchOptions {
  forceRefresh?: boolean;
  useCache?: boolean;
}

export function clearLoginTokenCache() {
  cachedTokenDetails = null;
}

export class LoginTokenHelper {
  private client: ApiClient;

  constructor(private request: APIRequestContext) {
    this.client = new ApiClient(request);
  }

  async fetchLoginToken(credentials?: LoginCredentials, options?: FetchOptions): Promise<LoginTokenDetails> {
    const shouldUseCache = options?.useCache ?? true;
    const forceRefresh = options?.forceRefresh ?? false;

    if (shouldUseCache && !forceRefresh && !credentials && cachedTokenDetails) {
      return cachedTokenDetails;
    }

    const email = credentials?.email ?? process.env.ADMIN_EMAIL ?? 'pvanitha@mailinator.com';
    const password = credentials?.password ?? process.env.ADMIN_PASSWORD ?? 'Test@123';

    const response = await this.client.post('/issuance/v1/admins/email', { email, password });

    if (response.status() !== 200) {
      throw new Error(`Login token request failed with status ${response.status()}.`);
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

    if (shouldUseCache && !forceRefresh && !credentials) {
      cachedTokenDetails = tokenDetails;
    }

    return tokenDetails;
  }
}
