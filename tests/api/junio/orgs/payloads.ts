import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { JUNIO_ISSUER_CODE, JUNIO_ISSUER_PROGRAM_ID } from '../../../../constants/issuer.constants';

export function buildJunioOrgPayload(): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    const businessName = `Junio Auto Org ${uniqueSuffix}`;
    return {
        org: {
            name: `junio-org-${uniqueSuffix}`,
            description: `Automated Junio org ${uniqueSuffix}`,
            businessType: 'PRIVATE',
            displayName: businessName,
            relationManagerId: null,
        },
        admin: {
            name: `Admin ${uniqueSuffix}`,
            mobile: TestDataGenerator.generateMobileWithCountryCode(),
            email: TestDataGenerator.generateRandomEmail('junio-org'),
        },
        issuers: [
            {
                issuerCode: JUNIO_ISSUER_CODE,
                issuerAccountNumber: '2111249633995641', // Using placeholder/generic account number matching AUSF for now
                issuerAccountIFSC: 'SBIN0070001',
                clientId: 'A2344',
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
        walletBased: false,
        visible: false,
        brandTag: "",
        vanNumber: 'ZAGLE002PS'
    };
}

export function buildCardProgramPayload(orgId: string): Record<string, unknown> {
    const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
    return {
        orgId,
        name: `cp-junio-${uniqueSuffix}`,
        issuerProgramId: JUNIO_ISSUER_PROGRAM_ID, // Using the new constant
        fileType: '',
        approvedImageId: '',
        isDigitalOnly: false,
        enableNCMCWallet: false,
        fourthEmbossLineAllowed: true,
        pinMailer: false,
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
    const walletName = `wallet-junio-${uniqueSuffix}`;
    return {
        splitTxn: 'ALLOW',
        orgId,
        allowCustomerMoneyLoad: true,
        allowLoadingFromBranch: false,
        ledgerOrgId: orgId,
        name: walletName,
        description: `Automated Junio wallet ${uniqueSuffix}`,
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
        issuerCode: JUNIO_ISSUER_CODE,
    };
}

export function buildCardProgramApprovalPayload(cardProgramId: string): Record<string, unknown> {
    return {
        entityId: cardProgramId,
        entityType: 'CARD_PROGRAM',
        issuerCode: JUNIO_ISSUER_CODE,
    };
}

export function buildOrgMoneyLoadPayload(orgId: string, amount: string = '1000000'): Record<string, unknown> {
    const transferDate = new Date().toISOString().split('T')[0];
    return {
        issuerCode: JUNIO_ISSUER_CODE,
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

export function extractOrgBalance(body: unknown, issuerCode: string = 'JUNIO'): number | null {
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
