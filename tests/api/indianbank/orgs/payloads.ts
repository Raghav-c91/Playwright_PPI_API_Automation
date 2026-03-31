import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { INDIANBANK_ISSUER_CODE, INDIANBANK_BRANCH_IDS, INDIANBANK_PROGRAM_IDS } from '../../../../constants/issuer.constants';

export function generateRandomPAN(): string {
    const letters = TestDataGenerator.generateAlphaString(3).toUpperCase();
    const fourthLetter = 'P'; // P for Person/Firm
    const fifthLetter = TestDataGenerator.generateAlphaString(1).toUpperCase();
    const digits = TestDataGenerator.generateRandomDigits(4);
    const lastLetter = TestDataGenerator.generateAlphaString(1).toUpperCase();
    return `${letters}${fourthLetter}${fifthLetter}${digits}${lastLetter}`;
}

export function buildIndianBankOrgPayload(env: string = 'qa'): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const businessName = `Indian Bank Org ${uniqueSuffix}`;
    const pan = generateRandomPAN();

    const branchId = INDIANBANK_BRANCH_IDS[env] || INDIANBANK_BRANCH_IDS['qa'];

    return {
        org: {
            name: `IndianBank-${uniqueSuffix}`,
            description: `Automated Indian Bank org ${uniqueSuffix}`,
            businessType: 'PRIVATE',
            displayName: businessName,
            relationManagerId: null,
        },
        admin: {
            name: `Admin ${uniqueSuffix}`,
            mobile: TestDataGenerator.generateMobileWithCountryCode(),
            email: TestDataGenerator.generateRandomEmail('indianbank-org'),
        },
        vanNumber: null,
        issuers: [
            {
                issuerCode: INDIANBANK_ISSUER_CODE,
                issuerAccountNumber: '0879685764586970',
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
        documents: [
            {
                docType: 'PAN',
                docImage: '',
                countryISOCode: 'IND',
                filename: null,
                docValue: pan,
            },
        ],
        branchId: branchId,
        walletBased: false,
        issuerManaged: false,
        transactionVisibilityEnabled: true, //This is new field added for Indian Bank to enable transaction visibility in the UI od cooporate portal
        visible: true,
    };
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

export function buildCardProgramPayload(orgId: string, issuerProgramId: string): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();

    let namePrefix = 'cp';
    if (issuerProgramId === INDIANBANK_PROGRAM_IDS.NO_KYC_NCMC) {
        namePrefix = 'No Kyc NCMC';
    } else if (issuerProgramId === INDIANBANK_PROGRAM_IDS.GC_RUPAY) {
        namePrefix = 'Gift card';
    } else if (issuerProgramId === INDIANBANK_PROGRAM_IDS.GPR_RUPAY) {
        namePrefix = 'GPR';
    }

    const isNcmcProgram = issuerProgramId === INDIANBANK_PROGRAM_IDS.NO_KYC_NCMC;

    return {
        orgId,
        name: `${namePrefix}-${uniqueSuffix}`,
        issuerProgramId: issuerProgramId,
        fileType: '',
        approvedImageId: '',
        isDigitalOnly: false,
        enableNCMCWallet: isNcmcProgram,
        fourthEmbossLineAllowed: true,
        pinMailer: false,
        onlyNCMC: isNcmcProgram,
        rulesJson: {
            version: '1',
            zeroFilterMatchBehaviour: 'allow',
            rules: [],
        },
        cardOrientation: 'HORIZONTAL',
        templateId: '',
        cardImageUrl: null,
    };
}

export function buildCardProgramWalletPayload(orgId: string, cardProgramId: string): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const walletName = `wallet-${uniqueSuffix}`;
    return {
        splitTxn: 'ALLOW',
        orgId,
        allowCustomerMoneyLoad: true,
        allowLoadingFromBranch: true,
        ledgerOrgId: orgId,
        name: walletName,
        description: `Automated wallet ${uniqueSuffix}`,
        allowWalletToLink: true,
        balanceType: 'PREPAID',
        startingBalance: null,
        startingBalanceValidityPeriod: null,
        closedLoop: false,
        cardProgramId,
        rulesJson: {
            version: '1',
            zeroFilterMatchBehaviour: 'allow',
            balanceType: 'PREPAID',
            rules: [],
            cashbackRules: [],
        },
    };
}

export function buildOrgApprovalPayload(orgId: string): Record<string, unknown> {
    return {
        entityId: orgId,
        entityType: 'ORG',
        issuerCode: INDIANBANK_ISSUER_CODE,
    };
}

export function buildCardProgramApprovalPayload(cardProgramId: string): Record<string, unknown> {
    return {
        entityId: cardProgramId,
        entityType: 'CARD_PROGRAM',
        issuerCode: INDIANBANK_ISSUER_CODE,
    };
}

export function buildOrgMoneyLoadPayload(orgId: string, amount: string = '1000000'): Record<string, unknown> {
    const transferDate = new Date().toISOString().split('T')[0];
    return {
        issuerCode: INDIANBANK_ISSUER_CODE,
        orgId,
        amount,
        utrNumber: TestDataGenerator.generateRandomDigits(12),
        transferDate,
        txnMode: 'IMPS',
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

export function extractWalletId(body: unknown): string | null {
    if (!body || typeof body !== 'object') {
        return null;
    }

    const data = body as Record<string, any>;
    return (
        data.walletId ??
        data.walletID ??
        data.id ??
        data.appId ??
        data?.data?.walletId ??
        data?.data?.id ??
        data?.data?.appId ??
        null
    );
}

export function extractOrgBalance(body: unknown, issuerCode: string = 'INDIANBANK'): number | null {
    if (!body || typeof body !== 'object') {
        return null;
    }

    const data = body as Record<string, any>;
    const org = data.org || data;

    // Try to get balance from balanceList
    const balanceList = org.balanceList as Array<Record<string, any>> | undefined;
    if (Array.isArray(balanceList)) {
        const issuerBalance = balanceList.find((item) => item.issuer === issuerCode);
        if (issuerBalance && issuerBalance.balance) {
            return parseFloat(issuerBalance.balance);
        }
    }

    // Fallback to totalBalance
    if (org.totalBalance) {
        return parseFloat(org.totalBalance);
    }

    return null;
}

export function buildInstaKitInventoryPayload(
    orgId: string,
    cardProgramId: string,
    adminId: string,
    adminAddressId: string | number,
    quantity: number = 1
): Record<string, unknown> {
    return {
        orgId,
        cardProgramId,
        kitsQuantity: quantity,
        adminId,
        adminAddressId: String(adminAddressId),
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
