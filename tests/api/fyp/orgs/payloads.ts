import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import {
    FYP_ISSUER_CODE,
    FYP_PROGRAM_IDS,
    FYP_CLIENT_ID,
} from '../../../../constants/issuer.constants';

export type FypCardProgramType = 'FYP_GPR' | 'TCC_GPR' | 'TCC_GIFT';

export function buildFypOrgPayload(): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const businessName = `FYP Business ${uniqueSuffix}`;
    return {
        org: {
            name: `fyp-org-${uniqueSuffix}`,
            description: `Automated FYP org ${uniqueSuffix}`,
            businessType: 'PRIVATE',
            displayName: businessName,
            relationManagerId: null,
        },
        admin: {
            name: `FYP Admin ${uniqueSuffix}`,
            mobile: TestDataGenerator.generateMobileWithCountryCode(),
            email: TestDataGenerator.generateRandomEmail('fyp-org'),
        },
        issuers: [
            {
                issuerCode: FYP_ISSUER_CODE,
                issuerAccountNumber: TestDataGenerator.generateRandomDigits(10),
                issuerAccountIFSC: 'SBIN0002998',
                clientId: FYP_CLIENT_ID,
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
                docType: 'CIN',
                docValue: `L${TestDataGenerator.generateRandomDigits(5)}${TestDataGenerator.generateAlphaString(3).toUpperCase()}PLC${TestDataGenerator.generateRandomDigits(6)}`,
                docImage: '',
                countryISOCode: 'IND',
                issuerCode: FYP_ISSUER_CODE,
            },
            {
                docType: 'PAN',
                docValue: `${TestDataGenerator.generateAlphaString(5).toUpperCase()}${TestDataGenerator.generateRandomDigits(4)}${TestDataGenerator.generateAlphaString(1).toUpperCase()}`,
                docImage: '',
                countryISOCode: 'IND',
                issuerCode: FYP_ISSUER_CODE,
            },
            {
                docType: 'GST_CERT',
                docValue: `${TestDataGenerator.generateRandomDigits(2)}${TestDataGenerator.generateAlphaString(5).toUpperCase()}${TestDataGenerator.generateRandomDigits(4)}${TestDataGenerator.generateAlphaString(1).toUpperCase()}${TestDataGenerator.generateRandomDigits(3)}`,
                docImage: '',
                countryISOCode: 'IND',
                filename: null,
            },
            {
                docType: 'TAN',
                docValue: `${TestDataGenerator.generateAlphaString(4).toUpperCase()}${TestDataGenerator.generateRandomDigits(5)}${TestDataGenerator.generateAlphaString(1).toUpperCase()}`,
                docImage: '',
                countryISOCode: 'IND',
                filename: null,
            },
        ],
        walletBased: true,
        visible: false,
    };
}

const PROGRAM_CONFIG: Record<FypCardProgramType, { issuerProgramId: string; namePrefix: string; cardPrefix: string }> = {
    FYP_GPR:  { issuerProgramId: FYP_PROGRAM_IDS.GPR_RUPAY,           namePrefix: 'fyp-gpr-cp',  cardPrefix: 'FY' },
    TCC_GPR:  { issuerProgramId: FYP_PROGRAM_IDS.TCC_GPR_RUPAY,       namePrefix: 'tcc-gpr-cp',  cardPrefix: 'TC' },
    TCC_GIFT: { issuerProgramId: FYP_PROGRAM_IDS.TCC_NON_STATIC_GIFT, namePrefix: 'tcc-gift-cp', cardPrefix: 'TG' },
};

export function buildCardProgramPayload(orgId: string, programType: FypCardProgramType = 'FYP_GPR'): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const { issuerProgramId, namePrefix, cardPrefix } = PROGRAM_CONFIG[programType];

    if (programType === 'TCC_GIFT') {
        return {
            orgId,
            name: `${namePrefix}-${uniqueSuffix}`,
            issuerProgramId,
            cardImageUrl: null,
            fileType: '',
            approvedImageId: '',
            isDigitalOnly: false,
            enableNCMCWallet: false,
            fourthEmbossLineAllowed: false,
            pinMailer: true,
            rulesJson: {
                version: '1',
                zeroFilterMatchBehaviour: 'allow',
                rules: [],
            },
            staticProduct: false,
            maxCardsPerCustomer: 2,
        };
    }

    return {
        orgId,
        name: `${namePrefix}-${uniqueSuffix}`,
        issuerProgramId,
        cardImageUrl: '',
        fileType: '',
        approvedImageId: '',
        requireCardholderConsent: true,
        isDigitalOnly: false,
        enableNCMCWallet: false,
        rulesJson: {
            version: '1',
            zeroFilterMatchBehaviour: 'allow',
            rules: [],
        },
        staticProduct: false,
        fourthEmbossLineAllowed: true,
        pinMailer: true,
        maxCardsPerCustomer: 1,
        prefix: cardPrefix,
        onlyNCMC: false,
        cardOrientation: 'HORIZONTAL',
        templateId: '',
    };
}

export function buildCardProgramWalletPayload(orgId: string, cardProgramId: string, namePrefix: string = 'fyp'): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    return {
        splitTxn: 'ALLOW',
        orgId,
        allowCustomerMoneyLoad: true,
        allowLoadingFromBranch: false,
        ledgerOrgId: orgId,
        name: `${namePrefix}-wallet-${uniqueSuffix}`,
        description: `Automated ${namePrefix} wallet ${uniqueSuffix}`,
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
        issuerCode: FYP_ISSUER_CODE,
    };
}

export function buildCardProgramApprovalPayload(cardProgramId: string): Record<string, unknown> {
    return {
        entityId: cardProgramId,
        entityType: 'CARD_PROGRAM',
        issuerCode: FYP_ISSUER_CODE,
    };
}

export function buildOrgMoneyLoadPayload(orgId: string, amount: string = '1000000'): Record<string, unknown> {
    const transferDate = new Date().toISOString().split('T')[0];
    return {
        issuerCode: FYP_ISSUER_CODE,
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

export function extractOrgBalance(body: unknown, issuerCode: string = 'FYP'): number | null {
    if (!body || typeof body !== 'object') {
        return null;
    }
    const data = body as Record<string, any>;
    const org = data.org || data;

    const balanceList = org.balanceList as Array<Record<string, any>> | undefined;
    if (Array.isArray(balanceList)) {
        const issuerBalance = balanceList.find((item) => item.issuer === issuerCode);
        if (issuerBalance && issuerBalance.balance) {
            return parseFloat(issuerBalance.balance);
        }
    }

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
