import { TestDataGenerator } from '../../../../utils/testDataGenerator';
import { ORG_ID, CARD_PROGRAM_ID, CARD_PROGRAM_WALLET_ID, CLIENT_ID } from '../../../../constants/ausf/org.constants';
import {
  DEFAULT_ORG_ID,
  DEFAULT_CARD_PROGRAM_ID,
  DEFAULT_WALLET_ID,
} from '../../../../constants/ausf/defaults';

const GENDERS: Array<'M' | 'F' | 'T'> = ['M', 'F', 'T'];

export interface CardholderPayload extends Record<string, unknown> {
  orgId?: string;
  cardProgramId?: string;
  fullName?: string;
  mobile?: string;
  email?: string;
  nameOnCard?: string;
  dateOfBirth?: string;
  gender?: 'M' | 'F' | 'T';
  cardMode?: string;
  printNamedCardBeforeKyc?: boolean;
  cifId?: string;
  addresses?: Array<Record<string, unknown>>;
  metaData?: Record<string, unknown>;
  kyc?: Record<string, unknown>;
  clientId?: string;
}

export interface CardholderPayloadOverrides {
  orgId?: string | null;
  cardProgramId?: string | null;
  fullName?: string | null;
  mobile?: string | null;
  email?: string | null;
  nameOnCard?: string | null;
  dateOfBirth?: string | null;
  gender?: 'M' | 'F' | 'T' | null;
  cardMode?: string | null;
  printNamedCardBeforeKyc?: boolean | null;
  cifId?: string | null;
  walletsInitBalance?: Array<{ walletId: string; amount: string }> | null;
  addresses?: Array<Record<string, unknown>> | null;
  metaData?: Record<string, unknown> | null;
  kyc?: Record<string, unknown> | null;
  clientId?: string | null;
}

export function buildCardholderPayload(orgId?: string, overrides: CardholderPayloadOverrides = {}): CardholderPayload {
  const fullName = `Auto ${TestDataGenerator.generateAlphaString(5)}`;
  const mobile = "6361151465"//TestDataGenerator.generateValidMobileNumber();
  const email = TestDataGenerator.generateRandomEmail();
  const nameOnCard = `Card ${TestDataGenerator.generateAlphaString(5)}`;
  const dateOfBirth = TestDataGenerator.generateRandomDOB();
  const gender = GENDERS[Math.floor(Math.random() * GENDERS.length)];
  const cifId = TestDataGenerator.generateRandomString(14);
  const resolvedOrgId = orgId ?? ORG_ID ?? DEFAULT_ORG_ID;
  const resolvedCardProgramId = CARD_PROGRAM_ID ?? DEFAULT_CARD_PROGRAM_ID;
  const resolvedWalletId = CARD_PROGRAM_WALLET_ID ?? DEFAULT_WALLET_ID;
  const resolvedClientId = overrides.clientId || CLIENT_ID;

  const payload: CardholderPayload = {
    clientId: resolvedClientId || undefined,
    orgId: resolvedOrgId,
    cardProgramId: resolvedCardProgramId,
    fullName,
    mobile,
    email,
    nameOnCard,
    dateOfBirth,
    gender,
    cardMode: 'PHYSICAL_NAMED_CARD',
    //kitNumber: '260003102419',
    printNamedCardBeforeKyc: false,
    cifId,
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
    metaData: {
      walletsInitBalance: [
        {
          walletId: resolvedWalletId,
          amount: '100.00',
        },
      ],
    },
    kyc: {
      response: 'KYC success',
      kycStatus: 'S',
      kycType: 'AUSF_FULL_KYC',
      kycMode: 'AADHAAR',
      verifyOnType: TestDataGenerator.generateRandomDigits(12),
    },
  };

  Object.entries(overrides).forEach(([key, value]) => {
    if (value === null) {
      delete (payload as Record<string, unknown>)[key];
    } else if (value !== undefined) {
      (payload as Record<string, unknown>)[key] = value;
    }
  });

  return payload;
}

export function buildCardLoadPayload(
  cardId: string,
  walletId: string,
  amount: string = '100000'
): Record<string, unknown> {
  return {
    cardId,
    wallets: [
      {
        walletId,
        amount,
      },
    ],
    narration: `Automated load ${TestDataGenerator.generateAlphaString(3)}`,
    loadViaAccountSource: 'CORPORATE_ACC',
  };
}
