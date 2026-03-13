import { TestDataGenerator } from '../../../../utils/testDataGenerator';

// ─── Instakit Issuance ────────────────────────────────────────────────────────

export interface InstakitPayload extends Record<string, unknown> {
    kitNumber: string;
    last4Digits: string;
    extCardRefNo: string;
    extCustomerRefNo: string;
    name?: string;
}

/**
 * Builds a payload for POST /issuance/v1/extp/instakit.
 * kitNumber and last4Digits come from the pre-issued inventory stored in defaults.json.
 */
export function buildInstakitPayload(
    kitNumber: string,
    last4Digits: string
): InstakitPayload {
    const suffix = TestDataGenerator.generateRandomDigits(6);
    return {
        kitNumber,
        last4Digits,
        extCardRefNo: `PPCARD${suffix}`,
        extCustomerRefNo: `PPCUST${suffix}`,
        name: `PhonePe Customer ${suffix}`,
    };
}

// ─── Personalised Card ────────────────────────────────────────────────────────

export interface PersonalizedCardPayload extends Record<string, unknown> {
    cardProgramId: string;
    name: string;
    nameOnCard: string;
    extCardRefNo: string;
    extCustomerRefNo: string;
    addresses: {
        addressType: 'DELIVERY_ADDRESS';
        address1: string;
        address2: string;
        landmark?: string;
        pincode: string;
        city: string;
        state: string;
        countryISOCode: string;
    };
}

/**
 * Builds a payload for POST /issuance/v1/extp/card.
 * cardProgramId comes from defaults.json.
 */
export function buildPersonalizedCardPayload(
    cardProgramId: string
): PersonalizedCardPayload {
    const suffix = TestDataGenerator.generateRandomDigits(6);
    const alpha = TestDataGenerator.generateAlphaString(4);
    return {
        cardProgramId,
        name: `PhonePe Customer ${alpha}`,
        nameOnCard: `PP${alpha}`,
        extCardRefNo: `PPCARD${suffix}`,
        extCustomerRefNo: `PPCUST${suffix}`,
        addresses: {
            addressType: 'DELIVERY_ADDRESS',
            address1: `Flat ${suffix} Tower A`,
            address2: `Sector ${TestDataGenerator.generateRandomDigits(2)} Area`,
            landmark: 'Near Metro Station',
            pincode: TestDataGenerator.generatePincode(),
            city: 'Bangalore',
            state: 'Karnataka',
            countryISOCode: 'IND',
        },
    };
}

// ─── Address (Steps 11–12) ────────────────────────────────────────────────────

export interface AddressPayload extends Record<string, unknown> {
    addressType: 'BUSINESS_ADDRESS';
    address1: string;
    address2: string;
    city: string;
    countryISOCode: string;
    pinCode: string;
    state: string;
    landmark?: string;
}

/**
 * Builds a payload for POST /issuance/v1/extp/address.
 */
export function buildAddressPayload(): AddressPayload {
    return {
        addressType: 'BUSINESS_ADDRESS',
        address1: 'HSR Layout',
        address2: 'Sector 6',
        city: 'Bengaluru',
        countryISOCode: 'IND',
        pinCode: '560102',
        state: 'Karnataka',
        landmark: 'Near Apollo pharmacy',
    };
}

export function extractAddressId(body: any): string | null {
    if (!body) return null;
    return body.addressId ?? null;
}

/**
 * Returns the first addressId from the addresses list response.
 */
export function extractFirstAddressId(body: any): string | null {
    if (!body?.addresses?.length) return null;
    return body.addresses[0].id ?? null;
}

// ─── Inventory (Steps 8–10) ───────────────────────────────────────────────────

export interface InventoryPayload extends Record<string, unknown> {
    cardProgramId: string;
    numberOfKits: number;
    addressId: string;
    orderReferenceId: string;
}

/**
 * Builds a payload for POST /issuance/v1/extp/instakit/inventory.
 */
export function buildInventoryPayload(
    cardProgramId: string,
    addressId: string,
    numberOfKits: number = 10
): InventoryPayload {
    const suffix = TestDataGenerator.generateRandomDigits(8);
    return {
        cardProgramId,
        numberOfKits,
        addressId,
        orderReferenceId: `PPOrder${suffix}`,
    };
}

export function extractInventoryId(body: any): string | null {
    if (!body) return null;
    return body.inventoryId ?? null;
}

/**
 * From a fetched inventory response, returns the first kit with kitStatus = CREATED
 * (not yet issued, so available for Instakit issuance).
 */
export function extractAvailableKit(body: any): { kitNumber: string; last4digits: string } | null {
    if (!Array.isArray(body?.kits)) return null;
    const kit = body.kits.find(
        (k: any) => k.kitStatus === 'CREATED' && k.kitNumber && k.last4digits
    );
    return kit ? { kitNumber: kit.kitNumber, last4digits: kit.last4digits } : null;
}

// ─── Kit Validation (Step 2) ──────────────────────────────────────────────────

export interface ValidateKitPayload extends Record<string, unknown> {
    kitNumber: string;
    last4Digits: string;
}

export function buildValidateKitPayload(
    kitNumber: string,
    last4Digits: string
): ValidateKitPayload {
    return { kitNumber, last4Digits };
}

/** status=0000 → kit is unmapped and available */
export function isKitAvailable(body: any): boolean {
    return body?.status === '0000';
}

/** status=0011 → kit is already mapped to a card */
export function isKitAlreadyMapped(body: any): boolean {
    return body?.status === '0011';
}

// ─── Card Lock / Unlock (Step 5) ──────────────────────────────────────────────

export interface LockCardPayload extends Record<string, unknown> {
    cardId: string;
    lock: boolean;
}

export function buildLockCardPayload(cardId: string, lock: boolean): LockCardPayload {
    return { cardId, lock };
}

/** status=0000 → operation applied; status=0022 → already in that state */
export function isCardActionApplied(body: any): boolean {
    return body?.status === '0000' || body?.status === '0022';
}

// ─── Card Block (Step 6) ──────────────────────────────────────────────────────

export type BlockReason = 'LOST' | 'STOLEN' | 'DAMAGED' | 'NOT_REQUIRED';

export interface BlockCardPayload extends Record<string, unknown> {
    cardId: string;
    reason: BlockReason;
}

export function buildBlockCardPayload(cardId: string, reason: BlockReason = 'LOST'): BlockCardPayload {
    return { cardId, reason };
}

// ─── Card Programs (Step 7) ───────────────────────────────────────────────────

export function extractCardPrograms(body: any): any[] {
    if (!Array.isArray(body?.cardPrograms)) return [];
    return body.cardPrograms;
}

// ─── Shared response helpers ──────────────────────────────────────────────────

export function extractCardIdFromBizResponse(body: any): string | null {
    if (!body) return null;
    return body.cardId ?? null;
}

export function extractCustomerIdFromBizResponse(body: any): string | null {
    if (!body) return null;
    return body.customerId ?? null;
}

export function extractExtCustomerRefNo(body: any): string | null {
    if (!body) return null;
    return body.extCustomerRefNo ?? null;
}

export function extractExtCardRefNo(body: any): string | null {
    if (!body) return null;
    return body.extCardRefNo ?? null;
}

/**
 * From a getCustomerStatus response, returns the first card entry.
 */
export function extractFirstCardFromCustomer(body: any): any | null {
    if (!Array.isArray(body?.cards) || body.cards.length === 0) return null;
    return body.cards[0];
}

export function isBizResponseSuccess(body: any): boolean {
    return body?.status === '0000';
}
