import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { IOB_BRANCH_IDS } from '../../../../constants/issuer.constants';

export function buildGiftCardPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string,
    initAmount: string = '10000' // Default 10k, can be customized
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    // Determine branchId based on environment
    const branchId = IOB_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`IOB Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null, // Let system generate or optional
        cardProgramId,
        fullName: `IOB GC ${uniqueSuffix}`,
        mobile,
        email: `iob-gc-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IOB User ${uniqueSuffix}`,
        cardMode: 'DIGITAL_ONLY_CARD',
        printNamedCardBeforeKyc: false,
        addresses: [
            {
                addressType: 'DELIVERY_ADDRESS',
                address1: `Address 1 ${uniqueSuffix}`,
                address2: `Address 2 ${uniqueSuffix}`,
                landmark: 'Landmark',
                pincode: TestDataGenerator.generatePincode(),
                city: 'Bangalore',
                state: 'Karnataka',
                country: 'IND'
            }
        ],
        documents: [],
        dateOfBirth: '2000-01-01',
        gender: 'M',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: initAmount
                }
            ]
        }
    };
}

export function buildNoKycNcmcPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    // Determine branchId based on environment
    const branchId = IOB_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`IOB Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null,
        cardProgramId,
        fullName: `IOB NCMC ${uniqueSuffix}`,
        mobile,
        email: `iob-ncmc-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IOB NCMC User ${uniqueSuffix}`,
        cardMode: 'PHYSICAL_NO_NAMED_CARD', // Specific for NCMC Insta
        printNamedCardBeforeKyc: false,
        addresses: [
            {
                addressType: 'DELIVERY_ADDRESS',
                address1: `Address 1 ${uniqueSuffix}`,
                address2: `Address 2 ${uniqueSuffix}`,
                landmark: 'Landmark',
                pincode: TestDataGenerator.generatePincode(),
                city: 'Bangalore',
                state: 'Karnataka',
                country: 'IND'
            }
        ],
        documents: [],
        dateOfBirth: '2000-01-01', // Valid DOB
        gender: 'M',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: 0 // Zero balance init for NCMC usually
                }
            ]
        }
    };
}

export function buildIobGcOtpPayload(cardId: string): Record<string, unknown> {
    return {
        cardId
    };
}

export function buildIobGcOtpVerifyPayload(
    cardId: string,
    otp: string,
    sessionId: string
): Record<string, unknown> {
    return {
        cardId,
        otp,
        sessionId
    };
}

export function extractCardId(responseBody: any): string | null {
    if (!responseBody) return null;
    return responseBody.entityId || responseBody.cardId || (responseBody.card && responseBody.card.id) || null;
}

/**
 * Build payload for loading a Gift Card
 */
export function buildGiftCardLoadPayload(
    cardId: string,
    walletId: string,
    amount: string
): Record<string, unknown> {
    const refId = `GCL${Date.now()}${Math.random().toString(36).substr(2, 6)}`;
    return {
        cardId,
        wallets: [{ walletId, amount }],
        narration: 'Gift Card Load',
        refId
    };
}
