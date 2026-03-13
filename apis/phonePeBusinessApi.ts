import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

/**
 * PhonePe External Partner (extp) Business APIs.
 * All endpoints require an OTP session token (Bearer <token>).
 */
export class PhonePeBusinessApi {
    private static readonly BASE = '/issuance/v1/extp';

    constructor(private client: ApiClient) { }

    private headers(token: string) {
        return { Authorization: `Bearer ${token}` };
    }

    // ─── Card Issuance ────────────────────────────────────────────────────────

    /**
     * POST /issuance/v1/extp/instakit
     * Creates a customer and maps the pre-issued kit (Instakit Issuance).
     */
    async issueInstakit(
        payload: Record<string, unknown>,
        token: string
    ): Promise<APIResponse> {
        return this.client.post(`${PhonePeBusinessApi.BASE}/instakit`, payload, {
            timeout: 60000,
            headers: this.headers(token),
        });
    }

    /**
     * POST /issuance/v1/extp/card
     * Creates a customer and a personalised card (no pre-issued kit required).
     */
    async issuePersonalizedCard(
        payload: Record<string, unknown>,
        token: string
    ): Promise<APIResponse> {
        return this.client.post(`${PhonePeBusinessApi.BASE}/card`, payload, {
            timeout: 60000,
            headers: this.headers(token),
        });
    }

    // ─── Instakit Inventory (Steps 8–10) ─────────────────────────────────────

    /**
     * POST /issuance/v1/extp/instakit/inventory
     * Places an inventory request for instakits.
     */
    async createInventory(
        payload: Record<string, unknown>,
        token: string
    ): Promise<APIResponse> {
        return this.client.post(`${PhonePeBusinessApi.BASE}/instakit/inventory`, payload, {
            timeout: 60000,
            headers: this.headers(token),
        });
    }

    /**
     * GET /issuance/v1/extp/instakit/inventory/{inventoryId}
     * Fetches inventory details by the C91-generated inventoryId.
     */
    async getInventoryById(inventoryId: string, token: string): Promise<APIResponse> {
        return this.client.get(
            `${PhonePeBusinessApi.BASE}/instakit/inventory/${inventoryId}`,
            { timeout: 60000, headers: this.headers(token) }
        );
    }

    /**
     * GET /issuance/v1/extp/instakit/inventory/reference/{orderReferenceId}
     * Fetches inventory details by the partner's orderReferenceId.
     */
    async getInventoryByReference(orderReferenceId: string, token: string): Promise<APIResponse> {
        return this.client.get(
            `${PhonePeBusinessApi.BASE}/instakit/inventory/reference/${orderReferenceId}`,
            { timeout: 60000, headers: this.headers(token) }
        );
    }

    /**
     * GET /issuance/v1/extp/instakit/{cardProgramId}?page=&perPage=&from=&to=
     * Fetches all inventory requests for a card program.
     */
    async listInventoryByCardProgram(
        cardProgramId: string,
        token: string,
        params: { page?: number; perPage?: number; from?: string; to?: string } = {}
    ): Promise<APIResponse> {
        const query = new URLSearchParams();
        if (params.page !== undefined) query.set('page', String(params.page));
        if (params.perPage !== undefined) query.set('perPage', String(params.perPage));
        if (params.from) query.set('from', params.from);
        if (params.to) query.set('to', params.to);
        const qs = query.toString() ? `?${query.toString()}` : '';
        return this.client.get(
            `${PhonePeBusinessApi.BASE}/instakit/${cardProgramId}${qs}`,
            { timeout: 60000, headers: this.headers(token) }
        );
    }

    // ─── Address (Steps 11–12) ────────────────────────────────────────────────

    /**
     * POST /issuance/v1/extp/address
     * Adds a business address for inventory requests.
     */
    async addAddress(
        payload: Record<string, unknown>,
        token: string
    ): Promise<APIResponse> {
        return this.client.post(`${PhonePeBusinessApi.BASE}/address`, payload, {
            timeout: 60000,
            headers: this.headers(token),
        });
    }

    /**
     * GET /issuance/v1/extp/address?page=&perPage=
     * Fetches all addresses.
     */
    async listAddresses(
        token: string,
        params: { page?: number; perPage?: number } = {}
    ): Promise<APIResponse> {
        const query = new URLSearchParams();
        if (params.page !== undefined) query.set('page', String(params.page));
        if (params.perPage !== undefined) query.set('perPage', String(params.perPage));
        const qs = query.toString() ? `?${query.toString()}` : '';
        return this.client.get(
            `${PhonePeBusinessApi.BASE}/address${qs}`,
            { timeout: 60000, headers: this.headers(token) }
        );
    }

    // ─── Customer & Card Status (Steps 3–4) ──────────────────────────────────

    /**
     * GET /issuance/v1/extp/customer/{extCustomerRefNo}
     * Returns all cards issued to a customer by their external reference number.
     */
    async getCustomerStatus(extCustomerRefNo: string, token: string): Promise<APIResponse> {
        return this.client.get(
            `${PhonePeBusinessApi.BASE}/customer/${encodeURIComponent(extCustomerRefNo)}`,
            { timeout: 60000, headers: this.headers(token) }
        );
    }

    /**
     * GET /issuance/v1/extp/card/{cardId}
     * Returns details and wallet info for a specific card by its C91 cardId.
     */
    async getCardDetails(cardId: string, token: string): Promise<APIResponse> {
        return this.client.get(
            `${PhonePeBusinessApi.BASE}/card/${cardId}`,
            { timeout: 60000, headers: this.headers(token) }
        );
    }

    // ─── Kit Validation (Step 2) ──────────────────────────────────────────────

    /**
     * POST /issuance/v1/extp/instakit/validate
     * Validates a kit number against its last 4 digits.
     * status=0000 → kit exists and is unmapped (available).
     * status=0011 → kit is already mapped to a card.
     */
    async validateKit(
        payload: Record<string, unknown>,
        token: string
    ): Promise<APIResponse> {
        return this.client.post(`${PhonePeBusinessApi.BASE}/instakit/validate`, payload, {
            timeout: 60000,
            headers: this.headers(token),
        });
    }

    // ─── Card Actions (Steps 5–6) ─────────────────────────────────────────────

    /**
     * POST /issuance/v1/extp/card/lock
     * Temporarily locks (lock=true) or unlocks (lock=false) a card.
     * status=0000 → operation applied. status=0022 → card already in that state.
     */
    async lockUnlockCard(
        payload: Record<string, unknown>,
        token: string
    ): Promise<APIResponse> {
        return this.client.post(`${PhonePeBusinessApi.BASE}/card/lock`, payload, {
            timeout: 60000,
            headers: this.headers(token),
        });
    }

    /**
     * POST /issuance/v1/extp/card/block
     * Permanently blocks a card. Reasons: LOST | STOLEN | DAMAGED | NOT_REQUIRED.
     * status=0000 → blocked. status=0022 → already blocked.
     */
    async blockCard(
        payload: Record<string, unknown>,
        token: string
    ): Promise<APIResponse> {
        return this.client.post(`${PhonePeBusinessApi.BASE}/card/block`, payload, {
            timeout: 60000,
            headers: this.headers(token),
        });
    }

    // ─── Card Programs (Step 7) ───────────────────────────────────────────────

    /**
     * GET /issuance/v1/extp/org/{orgId}/cardprograms
     * Fetches all card programs configured for the org.
     */
    async getCardPrograms(orgId: string, token: string): Promise<APIResponse> {
        return this.client.get(
            `${PhonePeBusinessApi.BASE}/org/${orgId}/cardprograms`,
            { timeout: 60000, headers: this.headers(token) }
        );
    }

    // ─── Webhook Registration ─────────────────────────────────────────────────

    /**
     * POST /issuance/v1/orgs/{orgId}/webhooks
     * Registers one or more webhook URLs for the org.
     *
     * Supported types: CARD_EVENTS | VALIDATE_TXN | TXN_NOTIFY
     *
     * Example payload:
     *   { "webhooks": [{ "url": "https://...", "type": "CARD_EVENTS" }] }
     *
     * Response shape:
     *   { "success": [{ "type": "CARD_EVENTS", "url": "..." }], "failures": null }
     */
    async registerWebhooks(
        orgId: string,
        webhooks: Array<{ url: string; type: WebhookType }>,
        token: string
    ): Promise<APIResponse> {
        return this.client.post(
            `/issuance/v1/orgs/${orgId}/webhooks`,
            { webhooks },
            { timeout: 60000, headers: this.headers(token) }
        );
    }

    /**
     * GET /issuance/v1/orgs/{orgId}/webhooks
     * Returns all registered webhook URLs for the org.
     */
    async getWebhooks(orgId: string, token: string): Promise<APIResponse> {
        return this.client.get(
            `/issuance/v1/orgs/${orgId}/webhooks`,
            { timeout: 60000, headers: this.headers(token) }
        );
    }
}

// ─── Webhook Types ────────────────────────────────────────────────────────────

export type WebhookType = 'CARD_EVENTS' | 'VALIDATE_TXN' | 'TXN_NOTIFY';
