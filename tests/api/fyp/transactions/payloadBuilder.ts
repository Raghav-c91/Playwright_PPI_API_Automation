import { TestDataGenerator } from '../../../../utils/testDataGenerator';

export type TxnType = 'ATM' | 'ECOM' | 'POS' | 'TAP' | 'DIRECT';

export function buildDemoTxnPayload(
    cardId: string,
    txnType: TxnType,
    amount: string
): Record<string, unknown> {
    return {
        cardId,
        txnType,
        amount,
        merchantName: `FYP Merchant ${TestDataGenerator.generateAlphaString(4)}`,
        merchantCity: 'ONLINE',
        merchantId: TestDataGenerator.generateRandomDigits(8),
        terminalId: TestDataGenerator.generateRandomDigits(8),
        merchantCategoryCode: TestDataGenerator.generateRandomDigits(4),
        pin: '1111',
    };
}
