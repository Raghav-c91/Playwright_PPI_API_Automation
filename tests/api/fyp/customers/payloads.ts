import { TestDataGenerator } from '../../../../utils/testDataGenerator';

export function buildFypCustomerPayload(
    orgId: string,
    cardProgramId: string
): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateAlphaString(4).toUpperCase();
    return {
        orgId,
        cardProgramId,
        fullName: `FYP User ${uniqueSuffix}`,
        gender: 'M',
        dateOfBirth: '1995-01-15',
        mobile: TestDataGenerator.generateValidMobileNumber(),
        email: TestDataGenerator.generateRandomEmail('fyp-customer'),
    };
}

export function buildFypCardholderPayload(
    orgId: string,
    cardProgramId: string,
    walletId: string,
    fullName: string,
    mobile: string,
    email: string,
    nameOnCard: string = 'FYP Cardholder'
): Record<string, unknown> {
    return {
        orgId,
        cardProgramId,
        fullName,
        mobile,
        email,
        nameOnCard,
        cardMode: 'PHYSICAL_NAMED_CARD',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: 0,
                },
            ],
        },
        addresses: [
            {
                addressType: 'DELIVERY_ADDRESS',
                address1: `${TestDataGenerator.generateRandomDigits(3)} ${TestDataGenerator.generateAlphaString(5)} Street`,
                address2: `${TestDataGenerator.generateAlphaString(5)} Main Road`,
                landmark: `Near ${TestDataGenerator.generateAlphaString(5)}`,
                pincode: TestDataGenerator.generatePincode(),
                city: `City${TestDataGenerator.generateAlphaString(4)}`,
                state: `State${TestDataGenerator.generateAlphaString(4)}`,
                country: 'IND',
            },
        ],
    };
}
