/**
 * LARS Transaction API client.
 *
 * LARS lives on a separate domain from the Card91 issuance APIs, so we use
 * raw `fetch()` instead of the Playwright APIRequestContext-backed ApiClient.
 *
 * Endpoint: POST /lars/v2/txn/create
 */

export interface LarsTxnPayload {
    txnId: string;
    amount: string;
    txnType: string;
    txnCategory: string;
    txnDate: string;
    cardId: string;
    currencyCode: string;
    rrn: string;
    merchantName: string;
    merchantCity: string;
    merchantState: string;
    merchantPostalCode: string;
    merchantCountryCode: string;
    merchantLat: string;
    merchantLong: string;
    mcc: string;
    network: string;
    mid: string;
    tid: string;
    acquirerCode: string;
    acquirerCountryCode: string;
    localDateTime: string;
    transmissionDate: string;
    refTxnId?: string;
}

export interface LarsTxnResponse {
    status: number;
    body: Record<string, unknown>;
}

export class LarsApi {
    private readonly endpoint = '/lars/v2/txn/create';

    constructor(private baseUrl: string) {}

    /**
     * Create a LARS transaction.
     *
     * Retries up to 3 times on transient network errors.
     */
    async createTransaction(payload: LarsTxnPayload): Promise<LarsTxnResponse> {
        const url = `${this.baseUrl}${this.endpoint}`;
        const body = JSON.stringify(payload);

        const maxAttempts = 3;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                const resp = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body,
                });

                let respBody: Record<string, unknown> = {};
                try {
                    respBody = (await resp.json()) as Record<string, unknown>;
                } catch {
                    const text = await resp.text().catch(() => '');
                    respBody = { rawText: text };
                }

                return { status: resp.status, body: respBody };
            } catch (err) {
                if (attempt < maxAttempts) {
                    const delayMs = attempt * 1000;
                    console.warn(
                        `[LARS] createTransaction attempt ${attempt} failed (${(err as Error).message}), retrying in ${delayMs}ms...`,
                    );
                    await new Promise((r) => setTimeout(r, delayMs));
                } else {
                    throw new Error(
                        `[LARS] createTransaction failed after ${maxAttempts} attempts: ${(err as Error).message}`,
                    );
                }
            }
        }

        // Should never reach here — the loop always returns or throws
        throw new Error('[LARS] createTransaction: unexpected control flow');
    }
}
