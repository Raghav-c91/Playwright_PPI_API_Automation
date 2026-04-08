/**
 * Webhook receiver backed by webhook.site (no local server/tunnel required).
 *
 * Creates one webhook.site token per route, configures the default response,
 * and polls the webhook.site API for incoming events.
 *
 * How validate-txn / notify-txn payload validation works:
 * - The { "statusCode": "00" } you see on webhook.site is the DEFAULT RESPONSE
 *   we configure: it is what webhook.site returns to the caller (Card91 or our
 *   simulateWebhook POST). It is NOT the data we use for validation.
 * - When someone POSTs to the token URL, webhook.site (1) stores that request
 *   (full body + headers) and (2) replies with the default response. We then
 *   fetch the list of received requests via GET .../token/{uuid}/requests
 *   (see pollAll()). Each request's "content" is the incoming payload (e.g. the
 *   full validate-txn or notify-txn JSON). We parse it, push it into events,
 *   and tests validate event.payload (schema, fields, etc.). So validation is
 *   done on the REQUEST body from the Requests API, not on the response body.
 *
 * Usage:
 *   const receiver = new WebhookSiteReceiver({ hmacSecret });
 *   const urls = await receiver.start();
 *   // Register urls['card-status'] as CARD_EVENTS with Card91
 *   // Trigger an action...
 *   const event = await receiver.waitForEvent({ route: 'card-status' });
 *   await receiver.stop();
 *
 * Note: setValidateTxnResponse() is async — must be awaited before triggering
 * the transaction so the webhook.site token has the correct default response.
 */
import { EventEmitter } from 'events';
import { validateHmacSignature, generateHmacSignature } from './webhookSignature';

// ─── Types (compatible with webhookServer.ts) ──────────────────────────────────

export type WebhookRoute = 'card-status' | 'validate-txn' | 'notify-txn';

export interface WebhookEvent {
    route: WebhookRoute;
    payload: Record<string, unknown>;
    rawBody: string;
    headers: Record<string, string | string[] | undefined>;
    hmacValid: boolean;
    receivedAt: Date;
}

export interface ValidateTxnStrategy {
    statusCode: '00' | '01' | '02' | '03' | '04';
    message: string;
    ncmcDeltaBalance?: string;
    /** Not supported in webhook.site mode (response is always immediate) */
    delayMs?: number;
}

// ─── Constants ─────────────────────────────────────────────────────────────────

const API_BASE = 'https://webhook.site';
const POLL_INTERVAL_MS = 2000;

// ─── WebhookSiteReceiver ──────────────────────────────────────────────────────

export class WebhookSiteReceiver {
    private tokens = new Map<WebhookRoute, string>();
    private seenIds = new Set<string>();
    private events: WebhookEvent[] = [];
    private emitter = new EventEmitter();
    private hmacSecret: string;
    private pollTimer: ReturnType<typeof setInterval> | null = null;

    private validateTxnStrategy: ValidateTxnStrategy = {
        statusCode: '00',
        message: 'approved',
    };

    constructor(options: { hmacSecret: string }) {
        this.hmacSecret = options.hmacSecret;
    }

    /**
     * Create webhook.site tokens for each route and start background polling.
     * Returns a map of route → public URL to register with Card91.
     */
    async start(): Promise<Record<WebhookRoute, string>> {
        const routeConfigs: Array<{ route: WebhookRoute; response: object }> = [
            { route: 'card-status', response: { statusCode: '00' } },
            {
                route: 'validate-txn',
                response: {
                    statusCode: this.validateTxnStrategy.statusCode,
                    message: this.validateTxnStrategy.message,
                },
            },
            { route: 'notify-txn', response: { statusCode: '00' } },
        ];

        const urls = {} as Record<WebhookRoute, string>;

        for (const { route, response } of routeConfigs) {
            const resp = await fetch(`${API_BASE}/token`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                body: JSON.stringify({
                    default_status: 200,
                    default_content: JSON.stringify(response),
                    default_content_type: 'application/json',
                }),
            });

            if (!resp.ok) {
                const text = await resp.text();
                throw new Error(
                    `[webhook.site] Failed to create token for "${route}": ${resp.status} ${text}`,
                );
            }

            const data = (await resp.json()) as { uuid: string };
            this.tokens.set(route, data.uuid);
            urls[route] = `${API_BASE}/${data.uuid}`;
            console.log(`[webhook.site] ${route} → ${urls[route]}`);
        }

        this.pollTimer = setInterval(() => this.pollAll(), POLL_INTERVAL_MS);
        console.log(`[webhook.site] Polling started (every ${POLL_INTERVAL_MS}ms)`);

        return urls;
    }

    /**
     * Update the default response for the validate-txn token.
     * MUST be awaited before triggering the transaction.
     * Retries up to 3 times on transient network errors (e.g. "other side closed").
     */
    async setValidateTxnResponse(strategy: ValidateTxnStrategy): Promise<void> {
        this.validateTxnStrategy = strategy;
        const uuid = this.tokens.get('validate-txn');
        if (!uuid) return;

        const content: Record<string, string> = {
            statusCode: strategy.statusCode,
            message: strategy.message,
        };
        if (strategy.ncmcDeltaBalance !== undefined) {
            content.ncmcDeltaBalance = strategy.ncmcDeltaBalance;
        }

        const body = JSON.stringify({
            default_status: 200,
            default_content: JSON.stringify(content),
            default_content_type: 'application/json',
        });

        const maxAttempts = 3;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                const resp = await fetch(`${API_BASE}/token/${uuid}`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body,
                });
                if (!resp.ok) {
                    console.warn(`[webhook.site] Failed to update validate-txn response: ${resp.status}`);
                }
                return;
            } catch (err) {
                if (attempt < maxAttempts) {
                    const delayMs = attempt * 1000;
                    console.warn(`[webhook.site] setValidateTxnResponse attempt ${attempt} failed (${(err as Error).message}), retrying in ${delayMs}ms...`);
                    await new Promise((r) => setTimeout(r, delayMs));
                } else {
                    console.warn(`[webhook.site] setValidateTxnResponse failed after ${maxAttempts} attempts: ${(err as Error).message}`);
                }
            }
        }
    }

    /**
     * Wait for a webhook event on the given route, with optional predicate.
     * Resolves with the first matching event or rejects on timeout.
     */
    async waitForEvent(options: {
        route: WebhookRoute;
        predicate?: (event: WebhookEvent) => boolean;
        timeoutMs?: number;
    }): Promise<WebhookEvent> {
        const { route, predicate, timeoutMs = 60000 } = options;

        const existing = this.events.find(
            (e) => e.route === route && (!predicate || predicate(e)),
        );
        if (existing) return existing;

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.emitter.removeListener(route, handler);
                reject(
                    new Error(
                        `Webhook timeout: no '${route}' event received within ${timeoutMs}ms. ` +
                        `Total events captured: ${this.events.length}. ` +
                        `Events on this route: ${this.events.filter((e) => e.route === route).length}.`,
                    ),
                );
            }, timeoutMs);

            const handler = (event: WebhookEvent) => {
                if (!predicate || predicate(event)) {
                    clearTimeout(timer);
                    this.emitter.removeListener(route, handler);
                    resolve(event);
                }
            };

            this.emitter.on(route, handler);
        });
    }

    /** Get all captured events, optionally filtered by route. */
    getEvents(route?: WebhookRoute): WebhookEvent[] {
        return route ? this.events.filter((e) => e.route === route) : [...this.events];
    }

    /** Clear local event store (seenIds preserved to avoid re-processing). */
    clearEvents(): void {
        this.events = [];
    }

    /**
     * Recycle a webhook.site token — delete the old one and create a fresh one.
     * This is needed because webhook.site free tier throttles tokens that have
     * served too many requests.
     * Returns the new public URL (caller must re-register with Card91 if needed).
     */
    async recycleToken(route: WebhookRoute, defaultResponse?: object): Promise<string> {
        const oldUuid = this.tokens.get(route);

        // Delete old token
        if (oldUuid) {
            try {
                await fetch(`${API_BASE}/token/${oldUuid}`, { method: 'DELETE' });
            } catch { /* ignore */ }
        }

        // Create a fresh token
        const response = defaultResponse || { statusCode: '00' };
        const resp = await fetch(`${API_BASE}/token`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
                default_status: 200,
                default_content: JSON.stringify(response),
                default_content_type: 'application/json',
            }),
        });

        if (!resp.ok) {
            const text = await resp.text();
            throw new Error(`[webhook.site] Failed to recycle token for "${route}": ${resp.status} ${text}`);
        }

        const data = (await resp.json()) as { uuid: string };
        this.tokens.set(route, data.uuid);
        const newUrl = `${API_BASE}/${data.uuid}`;
        console.log(`[webhook.site] Recycled ${route} → ${newUrl}`);
        return newUrl;
    }

    /** Stop polling and delete webhook.site tokens. */
    async stop(): Promise<void> {
        if (this.pollTimer) {
            clearInterval(this.pollTimer);
            this.pollTimer = null;
        }

        for (const [route, uuid] of this.tokens) {
            try {
                await fetch(`${API_BASE}/token/${uuid}`, { method: 'DELETE' });
            } catch { /* ignore */ }
            console.log(`[webhook.site] Deleted token for ${route}`);
        }
        this.tokens.clear();
        console.log('[webhook.site] Receiver stopped');
    }

    /** Return the webhook.site URL for a specific route (for manual inspection). */
    getTokenUrl(route: WebhookRoute): string | undefined {
        const uuid = this.tokens.get(route);
        return uuid ? `${API_BASE}/${uuid}` : undefined;
    }

    /**
     * Simulate an incoming webhook by POSTing a payload directly to the
     * webhook.site URL for the given route.
     *
     * Signs the payload with HMAC-SHA256 using the receiver's hmacSecret (if set),
     * mimicking exactly what Card91 would send. The next pollAll() cycle picks it up.
     */
    async simulateWebhook(
        route: WebhookRoute,
        payload: Record<string, unknown>,
    ): Promise<void> {
        const uuid = this.tokens.get(route);
        if (!uuid) throw new Error(`[webhook.site] No token for route "${route}" — call start() first`);

        const url = `${API_BASE}/${uuid}`;
        const body = JSON.stringify(payload);

        const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            'x-c91-signature-algo': 'HMAC-SHA256',
        };

        if (this.hmacSecret) {
            headers['x-c91-signature-sha256'] = generateHmacSignature(body, this.hmacSecret);
        }

        const maxAttempts = 3;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                const resp = await fetch(url, { method: 'POST', headers, body });
                if (!resp.ok) {
                    const text = await resp.text();
                    throw new Error(`[webhook.site] simulateWebhook POST failed for "${route}": ${resp.status} ${text}`);
                }
                return;
            } catch (err) {
                if (attempt < maxAttempts) {
                    const delayMs = attempt * 1000;
                    console.warn(`[webhook.site] simulateWebhook attempt ${attempt} failed (${(err as Error).message}), retrying in ${delayMs}ms...`);
                    await new Promise((r) => setTimeout(r, delayMs));
                } else {
                    throw err;
                }
            }
        }
    }

    // ─── Private ───────────────────────────────────────────────────────────────

    private async pollAll(): Promise<void> {
        for (const [route, uuid] of this.tokens) {
            try {
                const resp = await fetch(
                    `${API_BASE}/token/${uuid}/requests?sorting=newest&per_page=50`,
                    { headers: { Accept: 'application/json' } },
                );
                if (!resp.ok) continue;

                const data = (await resp.json()) as { data: any[] };

                for (const req of data.data || []) {
                    if (this.seenIds.has(req.uuid)) continue;
                    this.seenIds.add(req.uuid);

                    const rawBody: string = req.content || '';

                    const headers: Record<string, string | string[] | undefined> = {};
                    if (req.headers) {
                        for (const [key, values] of Object.entries(req.headers)) {
                            const lk = key.toLowerCase();
                            headers[lk] = Array.isArray(values)
                                ? (values as string[]).length === 1
                                    ? (values as string[])[0]
                                    : (values as string[])
                                : String(values);
                        }
                    }

                    const receivedSig = (headers['x-c91-signature-sha256'] as string) || '';
                    let hmacValid = false;
                    if (receivedSig && this.hmacSecret) {
                        try {
                            hmacValid = validateHmacSignature(rawBody, this.hmacSecret, receivedSig);
                        } catch {
                            hmacValid = false;
                        }
                    }

                    let payload: Record<string, unknown> = {};
                    try {
                        payload = JSON.parse(rawBody);
                    } catch { /* non-JSON body */ }

                    const event: WebhookEvent = {
                        route,
                        payload,
                        rawBody,
                        headers,
                        hmacValid,
                        receivedAt: new Date(req.created_at),
                    };

                    this.events.push(event);
                    this.emitter.emit(route, event);
                    console.log(
                        `[webhook.site] ${route} | hmacValid=${hmacValid} | ` +
                        `keys=${Object.keys(payload).join(',')}`,
                    );
                }
            } catch {
                /* network/rate-limit error — skip this cycle */
            }
        }
    }
}
