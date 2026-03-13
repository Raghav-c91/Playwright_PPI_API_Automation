import express, { Request, Response } from 'express';
import http from 'http';
import { EventEmitter } from 'events';
import { validateHmacSignature } from './webhookSignature';

// ─── Types ────────────────────────────────────────────────────────────────────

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
    /** Only for OFFLINE_BALANCE_CHECK responses */
    ncmcDeltaBalance?: string;
    /** Artificial delay in ms before responding (to test timeout behaviour) */
    delayMs?: number;
}

interface WebhookServerOptions {
    port?: number;
    hmacSecret: string;
}

// ─── WebhookServer ────────────────────────────────────────────────────────────

export class WebhookServer {
    private app = express();
    private server: http.Server | null = null;
    private tunnel: { close: () => Promise<void>; url: () => string } | null = null;
    private emitter = new EventEmitter();
    private events: WebhookEvent[] = [];
    private port: number;
    private hmacSecret: string;

    private validateTxnStrategy: ValidateTxnStrategy = {
        statusCode: '00',
        message: 'approved',
    };

    constructor(options: WebhookServerOptions) {
        this.port = options.port || 4091;
        this.hmacSecret = options.hmacSecret;
        this.setupRoutes();
    }

    // ─── Public API ───────────────────────────────────────────────────────────

    /**
     * Start the Express server and optionally create a public tunnel.
     */
    async start(options?: { tunnel?: boolean }): Promise<{ localUrl: string; publicUrl?: string }> {
        return new Promise((resolve, reject) => {
            this.server = this.app.listen(this.port, async () => {
                const localUrl = `http://localhost:${this.port}`;
                console.log(`Webhook server listening on ${localUrl}`);

                let publicUrl: string | undefined;

                if (options?.tunnel) {
                    try {
                        publicUrl = await this.createTunnel();
                        console.log(`Tunnel active: ${publicUrl}`);
                    } catch (err) {
                        console.error('Tunnel creation failed — webhook server running locally only:', err);
                    }
                }

                resolve({ localUrl, publicUrl });
            });

            this.server.on('error', reject);
        });
    }

    /**
     * Set the response strategy for validate-txn webhooks.
     * Call this before triggering a transaction to control approve/reject behaviour.
     */
    setValidateTxnResponse(strategy: ValidateTxnStrategy): void {
        this.validateTxnStrategy = strategy;
    }

    /**
     * Wait for a webhook event matching an optional predicate.
     * Resolves with the first matching event or rejects on timeout.
     */
    async waitForEvent(options: {
        route: WebhookRoute;
        predicate?: (event: WebhookEvent) => boolean;
        timeoutMs?: number;
    }): Promise<WebhookEvent> {
        const { route, predicate, timeoutMs = 60000 } = options;

        const match = this.events.find(
            (e) => e.route === route && (!predicate || predicate(e))
        );
        if (match) return match;

        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this.emitter.removeListener(route, handler);
                reject(
                    new Error(
                        `Webhook timeout: no '${route}' event received within ${timeoutMs}ms. ` +
                        `Total events captured: ${this.events.length}. ` +
                        `Events on this route: ${this.events.filter((e) => e.route === route).length}.`
                    )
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

    /** Clear all stored events (call between tests to avoid cross-contamination). */
    clearEvents(): void {
        this.events = [];
    }

    /** Gracefully stop the server and close the tunnel. */
    async stop(): Promise<void> {
        if (this.tunnel) {
            try { await this.tunnel.close(); } catch { /* ignore */ }
            this.tunnel = null;
        }

        return new Promise((resolve) => {
            if (this.server) {
                this.server.close(() => {
                    this.server = null;
                    console.log('Webhook server stopped');
                    resolve();
                });
            } else {
                resolve();
            }
        });
    }

    // ─── Private ──────────────────────────────────────────────────────────────

    private setupRoutes(): void {
        // Parse raw body for HMAC validation, then JSON
        this.app.use(express.raw({ type: 'application/json' }));

        this.app.get('/health', (_req: Request, res: Response) => {
            res.status(200).json({ status: 'ok' });
        });

        this.app.post('/webhook/card-status', (req: Request, res: Response) => {
            const event = this.processWebhook(req, 'card-status');
            this.storeAndEmit(event);
            res.status(200).json({ statusCode: '00' });
        });

        this.app.post('/webhook/validate-txn', async (req: Request, res: Response) => {
            const event = this.processWebhook(req, 'validate-txn');
            this.storeAndEmit(event);

            const strategy = this.validateTxnStrategy;
            if (strategy.delayMs && strategy.delayMs > 0) {
                await new Promise((r) => setTimeout(r, strategy.delayMs));
            }

            const responseBody: Record<string, string> = {
                statusCode: strategy.statusCode,
                message: strategy.message,
            };
            if (strategy.ncmcDeltaBalance !== undefined) {
                responseBody.ncmcDeltaBalance = strategy.ncmcDeltaBalance;
            }

            res.status(200).json(responseBody);
        });

        this.app.post('/webhook/notify-txn', (req: Request, res: Response) => {
            const event = this.processWebhook(req, 'notify-txn');
            this.storeAndEmit(event);
            res.status(200).json({ statusCode: '00' });
        });
    }

    private processWebhook(req: Request, route: WebhookRoute): WebhookEvent {
        const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf-8') : String(req.body);
        const receivedSig = (req.headers['x-c91-signature-sha256'] as string) || '';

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
        } catch {
            console.warn(`Failed to parse webhook body on route '${route}':`, rawBody.slice(0, 200));
        }

        return {
            route,
            payload,
            rawBody,
            headers: req.headers as Record<string, string | string[] | undefined>,
            hmacValid,
            receivedAt: new Date(),
        };
    }

    private storeAndEmit(event: WebhookEvent): void {
        this.events.push(event);
        this.emitter.emit(event.route, event);
        console.log(
            `[webhook] ${event.route} | hmacValid=${event.hmacValid} | ` +
            `keys=${Object.keys(event.payload).join(',')}`
        );
    }

    private async createTunnel(): Promise<string> {
        const ngrok = await import('@ngrok/ngrok');

        const authToken = process.env.NGROK_AUTH_TOKEN;
        if (!authToken) {
            throw new Error(
                'NGROK_AUTH_TOKEN environment variable is not set. ' +
                'Get a free token at https://dashboard.ngrok.com/get-started/your-authtoken ' +
                'and add it to your .env file as NGROK_AUTH_TOKEN=<token>',
            );
        }

        const domain = process.env.NGROK_DOMAIN;

        const listener = await ngrok.forward({
            addr: this.port,
            authtoken: authToken,
            ...(domain ? { domain } : {}),
        });

        const url = listener.url();
        if (!url) throw new Error('ngrok did not return a public URL');

        this.tunnel = {
            close: () => listener.close(),
            url: () => url,
        };

        return url;
    }
}
