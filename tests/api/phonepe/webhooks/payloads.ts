// ─── Card Status (Non-Financial) Webhook ──────────────────────────────────────

export type CardStatus = 'PENDING' | 'ACTIVE' | 'LOCKED' | 'BLOCKED' | 'INACTIVE';
export type CardEventType = 'CREATED' | 'LOADED' | 'UNLOADED' | 'LOCKED' | 'UNLOCKED' | 'BLOCKED' | 'ACTIVATED' | 'INSTAKIT_MAPPED';

export interface CardWebhookPayload {
    cardId: string;
    cardStatus: CardStatus;
    cardEventType: CardEventType;
    cardProgramId: string;
    eventId: string;
    eventDate: string;
    description?: string;
    extCustomerRefId?: string;
    kitNumber?: string;
    metadata?: Record<string, unknown>;
}

// ─── Financial Webhook — Validate Transaction ─────────────────────────────────

export type TxnType = 'ATM' | 'POS' | 'ECOM' | 'CL';
export type TxnCategory =
    | 'SALE'
    | 'REVERSAL'
    | 'OFFLINE_BALANCE_CHECK'
    | 'MONEYADD_ACC'
    | 'MONEYADD_CASH'
    | 'SERVICECREATION';
export type Network = 'RUPAY' | 'VISA' | 'MASTERCARD';
export type TxnStatus = 'SUCCESS' | 'FAILED' | 'FAILURE';

export interface ValidateTxnWebhookPayload {
    eventId: string;
    txnId: string;
    amount: string;
    cardId: string;
    txnType: TxnType;
    txnCategory: TxnCategory;
    txnDate: string;
    merchantName: string;
    merchantCity: string;
    merchantState: string;
    merchantzipcode: string;
    merchantCountryCode: string;
    merchantLat: string | number;
    merchantLong: string | number;
    network: Network;
    mcc: string;
    mid: string;
    tid: string;
    currencyCode: string;
    rrn: string;
    acquirerId: string;
    cardLast4Digits?: string;
}

// ─── Financial Webhook — Notify Transaction ───────────────────────────────────

export interface NotifyTxnWebhookPayload extends ValidateTxnWebhookPayload {
    txnStatus: TxnStatus;
    failureCode?: string;
    failureReason?: string;
    origTxnId?: string;
    origTxnRRN?: string;
    origTxnDate?: string;
}

// ─── Validate Transaction Response ────────────────────────────────────────────

export type ValidateTxnStatusCode = '00' | '01' | '02' | '03' | '04';

export interface ValidateTxnResponse {
    statusCode: ValidateTxnStatusCode;
    message: string;
    ncmcDeltaBalance?: string;
}

export const VALIDATE_TXN_STATUS_MAP: Record<ValidateTxnStatusCode, string> = {
    '00': 'approved',
    '01': 'declined with no balance',
    '02': 'declined wallet not active',
    '03': 'declined transactions not allowed',
    '04': 'declined- with other reason',
};

// ─── Webhook Failure/Response Code Mapping ────────────────────────────────────

export const FAILURE_CODE_MAP: Record<string, string> = {
    '0000': 'Transaction Approved',
    '0001': 'Transaction Pending',
    '1001': 'Card Expired',
    '1002': 'Fraud Suspected',
    '1004': 'Card Stolen',
    '1005': 'Card blocked',
    '1016': 'Insufficient Funds',
    '1011': 'Card not found',
    '1017': 'Invalid PIN',
    '1200': 'Exceeded allowable invalid PIN tries (and card suspended)',
    '1201': 'Card Locked',
    '1804': 'Invalid Card',
    '1806': 'Card not active',
    '1810': 'Invalid Amount',
    '1817': 'Usage Limit Reached',
    '1822': 'Duplicate Transaction',
    '1829': 'Amount Limit Reached',
    '5004': 'Customer Cancellation',
    '5005': 'Invalid Response',
    '5007': 'Suspected Malfunction (ICVD Validation)',
    '5008': 'Acquirer Time-out',
    '5009': 'Webhook Time-out',
    '5010': 'Webhook format Error',
};

// ─── Mandatory Fields per Webhook Spec ────────────────────────────────────────

const CARD_WEBHOOK_MANDATORY_FIELDS: (keyof CardWebhookPayload)[] = [
    'cardId',
    'cardStatus',
    'cardEventType',
    'cardProgramId',
    'eventId',
    'eventDate',
];

const TXN_WEBHOOK_MANDATORY_FIELDS: string[] = [
    'txnId',
    'eventId',
    'amount',
    'txnType',
    'txnCategory',
    'txnDate',
    'network',
    'currencyCode',
    'rrn',
    'acquirerId',
];

const TXN_WEBHOOK_OPTIONAL_FIELDS: string[] = [
    'cardId',
    'mcc',
    'merchantName',
    'merchantCity',
    'merchantState',
    'merchantzipcode',
    'merchantCountryCode',
    'merchantLat',
    'merchantLong',
    'mid',
    'tid',
    'cardLast4Digits',
    'txnStatus',
];

// ─── Schema Validators ────────────────────────────────────────────────────────

export interface ValidationResult {
    valid: boolean;
    missingFields: string[];
}

/**
 * Validate mandatory fields for card (non-financial) webhooks.
 */
export function validateCardWebhookSchema(payload: Record<string, unknown>): ValidationResult {
    const missing = CARD_WEBHOOK_MANDATORY_FIELDS.filter(
        (f) => payload[f] === undefined || payload[f] === null
    );
    return { valid: missing.length === 0, missingFields: missing };
}

/**
 * Validate mandatory fields for financial transaction webhooks
 * (both validate-txn and notify-txn).
 */
export function validateTxnWebhookSchema(payload: Record<string, unknown>): ValidationResult {
    const missing = TXN_WEBHOOK_MANDATORY_FIELDS.filter(
        (f) => payload[f] === undefined || payload[f] === null
    );
    return { valid: missing.length === 0, missingFields: missing };
}

/**
 * Validate that a notify-txn payload with txnCategory=REVERSAL
 * contains the required origTxnId and origTxnRRN fields.
 */
export function validateReversalFields(payload: Record<string, unknown>): ValidationResult {
    const reversalMandatory = ['origTxnId', 'origTxnRRN'];
    const missing = reversalMandatory.filter(
        (f) => payload[f] === undefined || payload[f] === null || payload[f] === ''
    );
    return { valid: missing.length === 0, missingFields: missing };
}

/**
 * Validate that a notify-txn payload with txnStatus=FAILED
 * contains the required failureCode and failureReason fields.
 */
export function validateFailureFields(payload: Record<string, unknown>): ValidationResult {
    const failureMandatory = ['failureCode', 'failureReason'];
    const missing = failureMandatory.filter(
        (f) => payload[f] === undefined || payload[f] === null
    );
    return { valid: missing.length === 0, missingFields: missing };
}

/**
 * Validate the txnDate format: yyyy-MM-dd HH:mm:ss
 */
export function isValidTxnDateFormat(dateStr: string): boolean {
    const spaceFormat = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateStr);
    const isoFormat = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(dateStr);
    return spaceFormat || isoFormat;
}

/**
 * Validate the eventDate format: yyyy-MM-dd HH:mm:ss
 */
export function isValidEventDateFormat(dateStr: string): boolean {
    // Accept both documented format "yyyy-MM-dd HH:mm:ss" and ISO-8601 variants
    // that Card91 may send in practice (e.g. "2026-03-13T10:53:59" or with offset)
    const spaceFormat = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateStr);
    const isoFormat = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(dateStr);
    return spaceFormat || isoFormat;
}

// ─── Valid Enum Values ────────────────────────────────────────────────────────

const VALID_CARD_STATUSES: CardStatus[] = ['PENDING', 'ACTIVE', 'LOCKED', 'BLOCKED', 'INACTIVE'];
const VALID_CARD_EVENT_TYPES: CardEventType[] = ['CREATED', 'LOADED', 'UNLOADED', 'LOCKED', 'UNLOCKED', 'BLOCKED', 'ACTIVATED', 'INSTAKIT_MAPPED'];
const VALID_TXN_TYPES: TxnType[] = ['ATM', 'POS', 'ECOM', 'CL'];
const VALID_TXN_CATEGORIES: TxnCategory[] = ['SALE', 'REVERSAL', 'OFFLINE_BALANCE_CHECK', 'MONEYADD_ACC', 'MONEYADD_CASH', 'SERVICECREATION'];
const VALID_NETWORKS: Network[] = ['RUPAY', 'VISA', 'MASTERCARD'];
const VALID_TXN_STATUSES: TxnStatus[] = ['SUCCESS', 'FAILED', 'FAILURE'];

export function isValidCardStatus(s: string): s is CardStatus {
    return VALID_CARD_STATUSES.includes(s as CardStatus);
}

export function isValidCardEventType(e: string): e is CardEventType {
    return VALID_CARD_EVENT_TYPES.includes(e as CardEventType);
}

export function isValidTxnType(t: string): t is TxnType {
    return VALID_TXN_TYPES.includes(t as TxnType);
}

export function isValidTxnCategory(c: string): c is TxnCategory {
    return VALID_TXN_CATEGORIES.includes(c as TxnCategory);
}

export function isValidNetwork(n: string): n is Network {
    return VALID_NETWORKS.includes(n as Network);
}

export function isValidTxnStatus(s: string): s is TxnStatus {
    return VALID_TXN_STATUSES.includes(s as TxnStatus);
}

// ─── LARS Transaction Payload Builder ─────────────────────────────────────────

export interface LarsTxnPayloadInput {
    txnId?: string;
    amount?: string;
    txnType?: string;
    txnCategory?: string;
    txnDate?: string;
    cardId: string;
    currencyCode?: string;
    rrn?: string;
    merchantName?: string;
    merchantCity?: string;
    merchantState?: string;
    merchantPostalCode?: string;
    merchantCountryCode?: string;
    merchantLat?: string;
    merchantLong?: string;
    mcc?: string;
    network?: string;
    mid?: string;
    tid?: string;
    acquirerCode?: string;
    acquirerCountryCode?: string;
    localDateTime?: string;
    transmissionDate?: string;
    refTxnId?: string;
}

/**
 * Build a LARS transaction payload with sensible defaults.
 * txnId is auto-generated unique per call if not provided.
 */
export function buildLarsTxnPayload(
    cardId: string,
    overrides: Partial<LarsTxnPayloadInput> = {},
): Record<string, unknown> {
    const now = new Date();
    const dateStr = now.toISOString().replace('T', ' ').slice(0, 19); // yyyy-MM-dd HH:mm:ss
    const uniqueSuffix = `${Date.now()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const payload: Record<string, unknown> = {
        txnId: `LARS_${uniqueSuffix}`,
        amount: '1',
        txnType: 'CL',
        txnCategory: 'MONEYADD_CASH',
        txnDate: dateStr,
        cardId,
        currencyCode: '356',
        rrn: `${Date.now().toString().slice(-12)}`,
        merchantName: 'AMAZON',
        merchantCity: 'BNG',
        merchantState: 'KA',
        merchantPostalCode: '032',
        merchantCountryCode: 'IN',
        merchantLat: '001',
        merchantLong: '003',
        mcc: '6011',
        network: 'RUPAY',
        mid: '1001',
        tid: '1002',
        acquirerCode: '03',
        acquirerCountryCode: '032',
        localDateTime: dateStr,
        transmissionDate: dateStr,
        ...overrides,
    };

    // Ensure txnId uniqueness if caller provided an override
    if (overrides.txnId === undefined) {
        payload.txnId = `LARS_${uniqueSuffix}`;
    }

    return payload;
}
