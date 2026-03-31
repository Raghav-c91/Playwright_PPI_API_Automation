import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { IOB_ISSUER_CODE, IOB_BRANCH_IDS, IOB_PROGRAM_IDS } from '../../../../constants/issuer.constants';

export function generateRandomPAN(): string {
    const letters = TestDataGenerator.generateAlphaString(3).toUpperCase();
    const fourthLetter = 'P'; // P for Person/Firm
    const fifthLetter = TestDataGenerator.generateAlphaString(1).toUpperCase();
    const digits = TestDataGenerator.generateRandomDigits(4);
    const lastLetter = TestDataGenerator.generateAlphaString(1).toUpperCase();
    return `${letters}${fourthLetter}${fifthLetter}${digits}${lastLetter}`;
}

export function generateRandomCIN(): string {
    // Format: U + 5 digits + TN + 2024 + PTC + 6 digits
    // Example: U12345TN2025PTC123456
    const listingStatus = 'U';
    const industryCode = TestDataGenerator.generateRandomDigits(5);
    const stateCode = 'TN';
    const year = '2025';
    const ownership = 'PTC';
    const regNumber = TestDataGenerator.generateRandomDigits(6);

    return `${listingStatus}${industryCode}${stateCode}${year}${ownership}${regNumber}`;
}

export function buildIobOrgPayload(env: string = 'qa'): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const businessName = `IOB Org ${uniqueSuffix}`;
    const pan = generateRandomPAN();
    const cin = generateRandomCIN();

    const branchId = IOB_BRANCH_IDS[env] || IOB_BRANCH_IDS['qa'];

    return {
        org: {
            name: `IOB-${uniqueSuffix}`,
            description: `Automated IOB org ${uniqueSuffix}`,
            businessType: 'PRIVATE',
            displayName: businessName,
            relationManagerId: null,
        },
        admin: {
            name: `Admin ${uniqueSuffix}`,
            mobile: TestDataGenerator.generateMobileWithCountryCode(),
            email: TestDataGenerator.generateRandomEmail('iob-org'),
        },
        issuers: [
            {
                issuerCode: IOB_ISSUER_CODE,
                issuerAccountNumber: '90720131036001',
                issuerAccountIFSC: 'IOBA0000001',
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
                landmark: '',
            },
        ],
        documents: [
            {
                docType: 'PAN',
                docImage: '',
                countryISOCode: 'IND',
                filename: null,
                docValue: pan,
                orgId: null
            },
            {
                docType: 'CIN',
                docImage: '',
                countryISOCode: 'IND',
                filename: null,
                docValue: cin,
                orgId: null
            }
        ],
        branchId: branchId,
        walletBased: false,
        visible: true,
        brandTag: "",
        vanNumber: TestDataGenerator.generateRandomDigits(11)
    };
}

/** Optional overrides when creating an IOB card program (e.g. GPR Rupay with NCMC wallet enabled). */
export interface BuildIobCardProgramOptions {
    /** When set, overrides derived `enableNCMCWallet` (default: true only for No-KYC NCMC issuer program). */
    enableNCMCWallet?: boolean;
    /** When set, overrides derived `onlyNCMC` (default: true only for No-KYC NCMC issuer program). */
    onlyNCMC?: boolean;
}

export function buildCardProgramPayload(
    orgId: string,
    issuerProgramId: string,
    options?: BuildIobCardProgramOptions
): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();

    const isNoKycNcmcIssuer = issuerProgramId === IOB_PROGRAM_IDS.NO_KYC_NCMC;

    let namePrefix = 'cp';
    if (isNoKycNcmcIssuer) {
        namePrefix = 'No Kyc NCMC';
    } else if (issuerProgramId === IOB_PROGRAM_IDS.GIFT_CARD) {
        namePrefix = 'Gift card';
    } else if (issuerProgramId === IOB_PROGRAM_IDS.GPR_RUPAY) {
        const ncmcGpr = options?.enableNCMCWallet === true;
        namePrefix = ncmcGpr ? 'GPR-NCMC' : 'GPR';
    }

    const enableNCMCWallet = options?.enableNCMCWallet ?? isNoKycNcmcIssuer;
    const onlyNCMC = options?.onlyNCMC ?? isNoKycNcmcIssuer;

    return {
        orgId,
        name: `${namePrefix}-${uniqueSuffix}`,
        issuerProgramId: issuerProgramId,
        fileType: '',
        approvedImageId: '',
        isDigitalOnly: false,
        enableNCMCWallet,
        fourthEmbossLineAllowed: true,
        pinMailer: false,
        onlyNCMC,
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
        issuerCode: IOB_ISSUER_CODE,
    };
}

export function buildCardProgramApprovalPayload(cardProgramId: string): Record<string, unknown> {
    return {
        entityId: cardProgramId,
        entityType: 'CARD_PROGRAM',
        issuerCode: IOB_ISSUER_CODE,
    };
}

export function buildOrgMoneyLoadPayload(orgId: string, amount: string = '1000000'): Record<string, unknown> {
    const transferDate = new Date().toISOString().split('T')[0];
    return {
        issuerCode: IOB_ISSUER_CODE,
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

export function buildEcollectCallbackPayload(vanNumber: string, amount: string = '10000'): Record<string, unknown> {
    return {
        businessVan: vanNumber,
        txnType: 'IMPS',
        txnAmount: parseFloat(amount),
        txnRefNo: `iobVan${TestDataGenerator.generateRandomString(8)}`,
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

export function extractOrgBalance(body: unknown, issuerCode: string = 'IOB'): number | null {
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
        state: 'Karnataka', // Using a valid state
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
        // Return ID of the first BUSINESS_ADDRESS or just the first address
        const businessAddress = data.address.find((addr: any) => addr.addressType === 'BUSINESS_ADDRESS');
        return businessAddress ? String(businessAddress.id) : String(data.address[0].id);
    }

    // Check for direct address response (if applicable, usually returns ID in response to POST)
    if (data.id) {
        return String(data.id);
    }

    return null;
}
