import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import {
    CSC_ISSUER_CODE,
    CSC_ISSUER_PROGRAM_ID,
    CSC_ENABLE_NCMC_WALLET,
    CSC_ONLY_NCMC
} from '../../../../constants/issuer.constants';

export function buildCscOrgPayload(): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const businessName = `CSC Business ${uniqueSuffix}`;
    return {
        org: {
            name: `csc-org-${uniqueSuffix}`,
            description: `Automated CSC org ${uniqueSuffix}`,
            businessType: 'PRIVATE',
            displayName: businessName,
            relationManagerId: null,
        },
        admin: {
            name: `CSC Admin ${uniqueSuffix}`,
            mobile: TestDataGenerator.generateMobileWithCountryCode(),
            email: TestDataGenerator.generateRandomEmail('csc-org'),
        },
        issuers: [
            {
                issuerCode: CSC_ISSUER_CODE,
                issuerAccountNumber: TestDataGenerator.generateRandomDigits(11),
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
                landmark: '',
            },
        ],
        documents: [],
        branchId: null,
        walletBased: true,  // CSC is wallet-based
        visible: false,
        // Note: CSC does not have vanNumber like AUSF
    };
}

export function buildCardProgramPayload(orgId: string, isNcmc: boolean = false): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const namePrefix = isNcmc ? 'csc-no-kyc-ncmc-cp' : 'csc-cp';

    return {
        orgId,
        name: `${namePrefix}-${uniqueSuffix}`,
        issuerProgramId: CSC_ISSUER_PROGRAM_ID,
        cardImageUrl: '',
        fileType: '',
        approvedImageId: '',
        requireCardholderConsent: true,
        isDigitalOnly: false,
        enableNCMCWallet: isNcmc ? true : CSC_ENABLE_NCMC_WALLET,
        rulesJson: {
            version: '1',
            zeroFilterMatchBehaviour: 'allow',
            rules: [],
        },
        staticProduct: false,
        fourthEmbossLineAllowed: true,
        pinMailer: true,
        maxCardsPerCustomer: 1,
        prefix: 'BY',
        onlyNCMC: false,
        cardOrientation: 'HORIZONTAL',
        templateId: '',
    };
}

export function buildCardProgramWalletPayload(orgId: string, cardProgramId: string): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const walletName = `csc-wallet-${uniqueSuffix}`;
    return {
        splitTxn: 'ALLOW',
        orgId,
        allowCustomerMoneyLoad: true,
        allowLoadingFromBranch: false,
        ledgerOrgId: orgId,
        name: walletName,
        description: `Automated CSC wallet ${uniqueSuffix}`,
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
        issuerCode: CSC_ISSUER_CODE,
    };
}

export function buildCardProgramApprovalPayload(cardProgramId: string): Record<string, unknown> {
    return {
        entityId: cardProgramId,
        entityType: 'CARD_PROGRAM',
        issuerCode: CSC_ISSUER_CODE,
    };
}

export function buildOrgMoneyLoadPayload(orgId: string, amount: string = '1000000'): Record<string, unknown> {
    const transferDate = new Date().toISOString().split('T')[0];
    return {
        issuerCode: CSC_ISSUER_CODE,
        orgId,
        amount,
        utrNumber: TestDataGenerator.generateRandomDigits(12),
        transferDate,
        txnMode: 'IMPS',
    };
}

export function buildCustomerPayload(
    orgId: string,
    cardProgramId: string,
    walletId: string,
    initialAmount: string = '100'
): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(5);
    // CSC API requires fullName to contain only alphabets and spaces, max 25 chars
    const alphabeticSuffix = uniqueSuffix.replace(/[^A-Za-z]/g, '').toUpperCase().substring(0, 4);
    return {
        orgId,
        cardProgramId,
        fullName: `CSC User ${alphabeticSuffix || 'TEST'}`,  // Max ~13 chars
        gender: 'M',
        dateOfBirth: '1995-01-15',
        mobile: TestDataGenerator.generateValidMobileNumber(),
        email: TestDataGenerator.generateRandomEmail('csc-customer'),
        walletsInitBalance: [
            {
                walletId,
                amount: initialAmount,
            },
        ],
    };
}

export function buildCardholderPayload(
    orgId: string,
    cardProgramId: string,
    walletId: string,
    fullName: string,
    mobile: string,
    email: string,
    nameOnCard: string = 'Card Holder',
    isNoKyc: boolean = false
): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        orgId,
        cardProgramId,
        fullName,
        mobile,
        email,
        nameOnCard,
        cardMode: isNoKyc ? 'DIGITAL_ONLY_CARD' : 'PHYSICAL_NAMED_CARD',
        metaData: {
            walletsInitBalance: [
                {
                    walletId,
                    amount: 0,
                },
            ],
        },
    };

    if (!isNoKyc) {
        payload.addresses = [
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
        ];
    }

    return payload;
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

export function extractOrgBalance(body: unknown, issuerCode: string = 'CSC'): number | null {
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

export function extractCustomerId(body: unknown): string | null {
    if (!body || typeof body !== 'object') {
        return null;
    }

    const data = body as Record<string, any>;
    return (
        data.customerId ??
        data.customerID ??
        data.id ??
        data?.data?.customerId ??
        data?.data?.id ??
        null
    );
}

export function extractCardId(body: unknown): string | null {
    if (!body || typeof body !== 'object') {
        return null;
    }

    const data = body as Record<string, any>;
    return (
        data.cardId ??
        data.cardID ??
        data?.data?.cardId ??
        null
    );
}

