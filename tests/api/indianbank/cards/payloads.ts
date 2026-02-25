import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { INDIANBANK_BRANCH_IDS, INDIANBANK_PROGRAM_IDS } from '../../../../constants/issuer.constants';

/**
 * Build GPR (Physical Named Card) payload for Indian Bank //DIGITAL_ONLY_CARD
 * Uses PHYSICAL_NAMED_CARD mode with branchId, printNamedCardBeforeKyc, and embossLine4
 */
export function buildGprCardPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string,
    initAmount: string = '1000'
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    const branchId = INDIANBANK_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`INDIANBANK Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null,
        cardProgramId,
        fullName: `IB GPR ${uniqueSuffix}`,
        mobile,
        email: `ib-gpr-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IB GPR ${uniqueSuffix}`,
        cardMode: 'PHYSICAL_NAMED_CARD',
        printNamedCardBeforeKyc: true,
        addresses: [
            {
                addressType: 'DELIVERY_ADDRESS',
                address1: `Address 1 ${uniqueSuffix}`,
                address2: `Address 2 ${uniqueSuffix}`,
                landmark: 'Landmark',
                pincode: TestDataGenerator.generatePincode(),
                city: 'Bangalore',
                state: 'Karnataka',
                country: 'IND',
            },
        ],
        documents: [],
        pinMailer: false,
        dateOfBirth: '2000-01-15',
        gender: 'M',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: initAmount,
                },
            ],
            narration: `GPR card creation ${uniqueSuffix}`,
        },
        embossLine4: null,
    };
}

/**
 * Build Gift Card (GC Rupay) payload for Indian Bank
 * Uses DIGITAL_ONLY_CARD mode
 */
export function buildGiftCardPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string,
    initAmount: string = '1000'
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    const branchId = INDIANBANK_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`INDIANBANK Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null,
        cardProgramId,
        fullName: `IB GC ${uniqueSuffix}`,
        mobile,
        email: `ib-gc-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IB GC ${uniqueSuffix}`,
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
                country: 'IND',
            },
        ],
        documents: [],
        dateOfBirth: '2000-01-01',
        gender: 'M',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: initAmount,
                },
            ],
        },
    };
}

/**
 * Build No KYC NCMC Card payload for Indian Bank
 * Uses PHYSICAL_NO_NAMED_CARD mode (InstaKit-based)
 */
export function buildNoKycNcmcPayload(
    env: string,
    orgId: string,
    cardProgramId: string,
    walletId: string
): Record<string, unknown> {
    const mobile = TestDataGenerator.generateMobileWithCountryCode();
    const uniqueSuffix = TestDataGenerator.generateAlphaString(6).toLowerCase();

    const branchId = INDIANBANK_BRANCH_IDS[env];
    if (!branchId) {
        throw new Error(`INDIANBANK Branch ID not found for environment: ${env}`);
    }

    return {
        branchId,
        orgId,
        userId: null,
        cardProgramId,
        fullName: `IB NCMC ${uniqueSuffix}`,
        mobile,
        email: `ib-ncmc-${uniqueSuffix}@mailinator.com`,
        nameOnCard: `IB NCMC ${uniqueSuffix}`,
        cardMode: 'PHYSICAL_NO_NAMED_CARD',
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
                country: 'IND',
            },
        ],
        documents: [],
        dateOfBirth: '2000-01-01',
        gender: 'M',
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

export function buildGcOtpPayload(cardId: string): Record<string, unknown> {
    return {
        cardId,
    };
}

export function buildGcOtpVerifyPayload(
    cardId: string,
    otp: string,
    sessionId: string
): Record<string, unknown> {
    return {
        otp,
        sessionId,
        cardId,
    };
}

export function extractCardId(responseBody: any): string | null {
    if (!responseBody) return null;
    return responseBody.entityId || responseBody.cardId || (responseBody.card && responseBody.card.id) || null;
}
