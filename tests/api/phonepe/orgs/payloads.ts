import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { PHONEPE_ISSUER_CODE, PHONEPE_PROGRAM_IDS } from '../../../../constants/issuer.constants';

export function buildPhonePeOrgPayload(): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const businessName = `Phoe pe ${uniqueSuffix}`;

    return {
        org: {
            name: `Business name-${uniqueSuffix}`,
            description: `Business name ${uniqueSuffix}`,
            businessType: 'PRIVATE',
            displayName: businessName,
            relationManagerId: null,
        },
        admin: {
            name: `Authgo ${uniqueSuffix}`,
            mobile: TestDataGenerator.generateMobileWithCountryCode(),
            email: TestDataGenerator.generateRandomEmail('phonepe-org'),
        },
        vanNumber: null,
        issuers: [
            {
                issuerCode: PHONEPE_ISSUER_CODE,
                issuerAccountNumber: '343253431343',
                issuerAccountIFSC: 'SBIN0070001',
                clientId: null,
                physicalGiftCardBusinessName: null,
                virtualGiftCardBusinessName: null,
                issuerAccountType: 'SAVING_ACCOUNT',
            },
        ],
        addresses: [
            {
                addressType: 'REGISTERED_ADDRESS',
                address1: `Address line 1 ${uniqueSuffix}`,
                address2: `Address line 2 ${uniqueSuffix}`,
                city: 'Automated City',
                countryISOCode: 'IND',
                pinCode: TestDataGenerator.generatePincode(),
                state: 'Automated State',
                landmark: `Landmark ${uniqueSuffix}`,
            },
        ],
        documents: [],
        branchId: null,
        walletBased: false,
        issuerManaged: false,
        visible: false,
    };
}

export function buildCardProgramPayload(orgId: string): Record<string, unknown> {
    return {
        orgId,
        name: 'Phonepe',
        issuerProgramId: PHONEPE_PROGRAM_IDS.GPR,
        fileType: '',
        approvedImageId: '',
        isDigitalOnly: false,
        enableNCMCWallet: true,
        fourthEmbossLineAllowed: false,
        pinMailer: false,
        rulesJson: {
            version: '1',
            zeroFilterMatchBehaviour: 'allow',
            rules: [],
        },
        cardOrientation: null,
        templateId: '',
        prefix: 'BL',
        cardImageUrl: null,
    };
}

export function buildCardProgramApprovalPayload(cardProgramId: string): Record<string, unknown> {
    return {
        entityId: cardProgramId,
        entityType: 'CARD_PROGRAM',
        issuerCode: PHONEPE_ISSUER_CODE,
    };
}

export function extractOrgId(body: unknown): string | null {
    if (!body || typeof body !== 'object') {
        return null;
    }

    const data = body as Record<string, any>;

    return (
        data.orgId ??
        data.orgID ??
        data.id ??
        data?.data?.orgId ??
        data?.data?.id ??
        null
    );
}

export function extractCardProgramId(body: unknown): string | null {
    if (!body || typeof body !== 'object') {
        return null;
    }

    const data = body as Record<string, any>;
    return data.cardProgramId ?? data.cardProgramID ?? data?.data?.cardProgramId ?? null;
}

export function extractVanNumber(body: unknown): string | null {
    if (!body || typeof body !== 'object') {
        return null;
    }

    const data = body as Record<string, any>;
    return (
        data.vanNumber ??
        data.businessVan ??
        data?.org?.vanNumber ??
        data?.data?.vanNumber ??
        null
    );
}

export function buildOrgApprovalPayload(orgId: string): Record<string, unknown> {
    return {
        entityId: orgId,
        entityType: 'ORG',
        issuerCode: PHONEPE_ISSUER_CODE,
    };
}

export function buildInstaKitInventoryPayload(
    orgId: string,
    cardProgramId: string,
    adminId: string,
    adminAddressId: string | number,
    quantity: number = 1
): Record<string, unknown> {
    const referenceId = TestDataGenerator.generateRandomString(6);
    return {
        orgId,
        cardProgramId,
        kitsQuantity: quantity,
        adminId,
        adminAddressId: String(adminAddressId),
        referenceId,
    };
}

export function buildAdminAddressPayload(): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    return {
        addressType: 'BUSINESS_ADDRESS',
        address1: `Address 1 ${uniqueSuffix}`,
        address2: `Address 2 ${uniqueSuffix}`,
        city: 'Automated City',
        district: 'Automated District',
        countryISOCode: 'IND',
        pinCode: TestDataGenerator.generatePincode(),
        state: 'Karnataka',
        landmark: `Landmark ${uniqueSuffix}`,
    };
}

export function extractAdminId(body: unknown): string | null {
    if (!body || typeof body !== 'object') {
        return null;
    }

    const data = body as Record<string, any>;

    // Check for direct user object (from /admins/{id})
    if (data.user && data.user.id) {
        return data.user.id;
    }

    // Check for admins list (from /orgs/{id}/admins)
    if (Array.isArray(data.admins) && data.admins.length > 0) {
        return data.admins[0].id;
    }

    return null;
}

export function extractAdminAddressId(body: unknown): string | null {
    if (!body || typeof body !== 'object') {
        return null;
    }

    const data = body as Record<string, any>;

    // Check for address list in admin details
    if (Array.isArray(data.address) && data.address.length > 0) {
        const businessAddress = data.address.find((addr: any) => addr.addressType === 'BUSINESS_ADDRESS');
        return businessAddress ? String(businessAddress.id) : String(data.address[0].id);
    }

    // Check for direct address response
    if (data.id) {
        return String(data.id);
    }

    return null;
}
