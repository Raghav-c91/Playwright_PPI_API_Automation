import { TestDataGenerator } from '../../../../utils/testDataGenerator';

export const IOB_DEMO_TXN_TYPES = ['ATM', 'ECOM', 'POS', 'TAP'] as const;
export type IobDemoTxnType = (typeof IOB_DEMO_TXN_TYPES)[number];

/** Demo auth for IOB — must match {@link AtmPinHelper} default ATM PIN (`1111`). */
export function buildIobDemoTxnPayload(
    cardId: string,
    txnType: IobDemoTxnType,
    amount: string
): Record<string, unknown> {
    return {
        cardId,
        txnType,
        amount,
        merchantName: `IOB Merchant ${TestDataGenerator.generateAlphaString(4)}`,
        merchantCity: 'ONLINE',
        merchantId: TestDataGenerator.generateRandomDigits(8),
        terminalId: TestDataGenerator.generateRandomDigits(8),
        merchantCategoryCode: TestDataGenerator.generateRandomDigits(4),
        pin: '1111',
    };
}
