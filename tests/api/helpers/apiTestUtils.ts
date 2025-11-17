import type { TestInfo, APIResponse } from '@playwright/test';

function resolveBaseURL(testInfo: TestInfo): string {
  const baseURL = testInfo.project.use?.baseURL ?? process.env.BASE_URL ?? 'not-set';
  return baseURL.endsWith('/') ? baseURL.slice(0, -1) : baseURL;
}

export async function attachJsonRequest(
  testInfo: TestInfo,
  options: {
    url: string;
    payload?: unknown;
    token?: string | null;
    name?: string;
  }
) {
  const { url, payload, token, name = 'request-debug-log' } = options;
  const normalizedBaseURL = resolveBaseURL(testInfo);
  const resolvedUrl = url.startsWith('http')
    ? url
    : `${normalizedBaseURL}${url.startsWith('/') ? '' : '/'}${url}`;

  const debugLog = [
    `Request URL: ${resolvedUrl}`,
    token ? `Authorization Header: Bearer ${token.substring(0, 20)}...` : 'Authorization Header: <not-set>',
    `Request Payload: ${JSON.stringify(payload ?? {}, null, 2)}`,
  ].join('\n');

  await testInfo.attach(name, {
    contentType: 'text/plain',
    body: Buffer.from(debugLog, 'utf-8'),
  });
}

export async function attachJsonResponse(
  testInfo: TestInfo,
  options: {
    status: number;
    headers: Record<string, string>;
    body: unknown;
    name?: string;
  }
) {
  const { status, headers, body, name = 'response-debug-log' } = options;
  const debugLog = [
    `Response Status: ${status}`,
    `Response Headers: ${JSON.stringify(headers, null, 2)}`,
    `Response Body: ${typeof body === 'string' ? body : JSON.stringify(body, null, 2)}`,
  ].join('\n');

  await testInfo.attach(name, {
    contentType: 'text/plain',
    body: Buffer.from(debugLog, 'utf-8'),
  });
}

export async function safeParseBody(response: APIResponse) {
  try {
    return await response.json();
  } catch {
    try {
      return await response.text();
    } catch {
      return '<unreadable response body>';
    }
  }
}

