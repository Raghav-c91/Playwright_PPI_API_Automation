import { TestDataGenerator } from '../../../../utils/testDataGenerator';

/**
 * Build PhonePe cardholder payload
 * Uses PHYSICAL_NO_NAMED_CARD mode with kitNumber, last4Digits, and NCMC wallet init balance
 */
export function buildPhonePeCardPayload(
    orgId: string,
    cardProgramId: string,
    walletId: string,
    kitNumber: string,
    last4Digits: string,
    userId: string = ''
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    return {
        branchId: '',
        orgId,
        userId: userId || null,
        cardProgramId,
        fullName: `PhonePe ${uniqueSuffix}`,
        mobile,
        email: `phonepe-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `PP ${uniqueSuffix}`,
        cardMode: 'PHYSICAL_NO_NAMED_CARD',
        printNamedCardBeforeKyc: false,
        addresses: [
            {
                addressType: 'DELIVERY_ADDRESS',
                address1: `Address 1 ${uniqueSuffix}`,
                address2: `Address 2 ${uniqueSuffix}`,
                landmark: `Landmark ${uniqueSuffix}`,
                pincode: TestDataGenerator.generatePincode(),
                city: 'Bangalore',
                state: 'Karnataka',
                country: 'IND',
            },
        ],
        documents: [],
        kitNumber,
        last4Digits,
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: 0,
                },
            ],
        },
    };
}

export function extractCardId(responseBody: any): string | null {
    if (!responseBody) return null;
    return responseBody.entityId || responseBody.cardId || (responseBody.card && responseBody.card.id) || null;
}

export function extractLast4Digits(responseBody: any): string | null {
    if (!responseBody) return null;
    return responseBody.last4Digit || responseBody.last4Digits || null;
}

export function extractKitLast4Digits(kit: any): string | null {
    if (!kit) return null;
    // Try dedicated fields first
    if (kit.last4digits) return kit.last4digits;
    if (kit.kitNumber && kit.kitNumber.length >= 4) {
        return kit.kitNumber.slice(-4);
    }
    return null;
}

export function buildNcmcLoadPayload(
    cardId: string,
    amount: string = '100'
): Record<string, unknown> {
    return {
        cardId,
        amount,
        merchantName: 'AutoTest Merchant',
        merchantZipCode: '342343243',
    };
}

export function buildNcmcTxnPayload(
    cardId: string,
    amount: string = '10'
): Record<string, unknown> {
    return {
        cardId,
        amount,
        merchantName: `PhonePe NCMC Merchant ${TestDataGenerator.generateAlphaString(4)}`,
        merchantZipCode: TestDataGenerator.generateRandomDigits(9),
    };
}
