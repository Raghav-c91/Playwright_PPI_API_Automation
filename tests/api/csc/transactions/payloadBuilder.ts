import { TestDataGenerator } from '../../../../utils/testDataGenerator';

export type TxnType = 'ATM' | 'ECOM' | 'POS' | 'TAP';

export function buildDemoTxnPayload(
    cardId: string,
    txnType: TxnType,
    amount: string
): Record<string, unknown> {
    return {
        cardId,
        txnType,
        amount,
        merchantName: `CSC Merchant ${TestDataGenerator.generateAlphaString(4)}`,
        merchantCity: 'ONLINE',
        merchantId: TestDataGenerator.generateRandomDigits(8),
        terminalId: TestDataGenerator.generateRandomDigits(8),
        merchantCategoryCode: TestDataGenerator.generateRandomDigits(4),
        pin: '1111'  // Must match the PIN set by AtmPinHelper
    };
}
