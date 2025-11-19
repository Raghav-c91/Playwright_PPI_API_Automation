import { TestDataGenerator } from '../../../utils/testDataGenerator';
import { AUSF_ISSUER_CODE, AUSF_ISSUER_PROGRAM_ID } from '../../../constants/issuer.constants';

export function buildAusfOrgPayload(): Record<string, unknown> {
  const uniqueSuffix = TestDataGenerator.generateRandomString(6).toLowerCase();
  const businessName = `Auto Org ${uniqueSuffix}`;
  return {
    org: {
      name: `org-${uniqueSuffix}`,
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
    walletBased : false,
    visible: false,
    brandTag: "",
    vanNumber: TestDataGenerator.generateRandomDigits(11)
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
    pinMailer: true,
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

