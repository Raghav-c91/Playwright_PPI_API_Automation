import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { AUSF_ISSUER_CODE, AUSF_ISSUER_PROGRAM_ID } from '../../../../constants/issuer.constants';

export function buildAusfOrgPayload(): Record<string, unknown> {
  const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
  const businessName = `AUSF Auto Org ${uniqueSuffix}`;
  return {
    org: {
      name: `AUSF-org-${uniqueSuffix}`,
      description: `Automated org ${uniqueSuffix}`,
      businessType: 'PRIVATE',
      displayName: businessName,
      relationManagerId: null,
    },
    admin: {
      name: `Admin ${uniqueSuffix}`,
      mobile: TestDataGenerator.generateMobileWithCountryCode(),
      email: TestDataGenerator.generateRandomEmail('ausf-org'),
    },
    issuers: [
      {
        issuerCode: AUSF_ISSUER_CODE,
        issuerAccountNumber: '2111249633995641',
        issuerAccountIFSC: 'SBIN0070001',
        clientId: TestDataGenerator.generateRandomDigits(5),//New changes for ausf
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
    vanNumber: TestDataGenerator.generateRandomDigits(11) //New changes for ausf
  };
}

export function buildCardProgramPayload(orgId: string): Record<string, unknown> {
  const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
  return {
    orgId,
    name: `cp-${uniqueSuffix}`,
    issuerProgramId: AUSF_ISSUER_PROGRAM_ID,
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
  const walletName = `wallet-${uniqueSuffix}`;
  return {
    splitTxn: 'ALLOW',
    orgId,
    allowCustomerMoneyLoad: true,
    allowLoadingFromBranch: false,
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
    issuerCode: AUSF_ISSUER_CODE,
  };
}

export function buildCardProgramApprovalPayload(cardProgramId: string): Record<string, unknown> {
  return {
    entityId: cardProgramId,
    entityType: 'CARD_PROGRAM',
    issuerCode: AUSF_ISSUER_CODE,
  };
}

export function buildOrgMoneyLoadPayload(orgId: string, amount: string = '1000000'): Record<string, unknown> {
  const transferDate = new Date().toISOString().split('T')[0];
  return {
    issuerCode: AUSF_ISSUER_CODE,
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
    txnRefNo: `ausfVan${TestDataGenerator.generateRandomString(8)}`,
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

export function extractOrgBalance(body: unknown, issuerCode: string = 'AUSF'): number | null {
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

export function buildAusfSubOrgPayload(parentOrgId: string): Record<string, unknown> {
  const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
  return {
    org: {
      name: `Sub_Org_AUSF_${uniqueSuffix}`,
      displayName: `AUSF_SubOrg${uniqueSuffix}`,
      description: `Automated Sub-Org ${uniqueSuffix}`,
      businessType: 'PRIVATE',
      parentOrgId: parentOrgId,
      orgCategory: 'BUSINESS',
    },
    admin: {
      name: `adminSubOrg${uniqueSuffix}`,
      mobile: TestDataGenerator.generateMobileWithCountryCode(),
      email: TestDataGenerator.generateRandomEmail('ausf-suborg'),
    },
    issuers: [
      {
        issuerCode: AUSF_ISSUER_CODE,
        issuerAccountNumber: '2111249633995645',
        issuerAccountIFSC: 'SBIN0070002',
        clientId: TestDataGenerator.generateRandomDigits(5),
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
    brandTag: '',
    vanNumber: TestDataGenerator.generateRandomDigits(11).toUpperCase(),
  };
}

export function extractClientId(body: unknown): string | null {
  if (!body || typeof body !== 'object') {
    return null;
  }

  const data = body as Record<string, any>;
  const issuers = data.issuers as Array<Record<string, any>> | undefined;

  if (Array.isArray(issuers) && issuers.length > 0) {
    return issuers[0].clientId || null;
  }

  // Also check if it's inside 'org' object if structure differs
  const org = data.org as Record<string, any> | undefined;
  // If needed, check deeper paths. For now, top-level issuers array is where we put it in payload.

  return null;
}
