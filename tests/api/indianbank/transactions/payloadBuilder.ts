import { TestDataGenerator } from '../../../../utils/testDataGenerator';

export const TXN_TYPES = ['ATM', 'ECOM', 'POS', 'TAP'] as const;
export type TxnType = (typeof TXN_TYPES)[number];

export function buildDemoTxnPayload(
    cardId: string,
    txnType: TxnType,
    amount: string = '2'
): Record<string, unknown> {
    return {
        cardId,
        txnType,
        amount,
        merchantName: `IB Merchant ${TestDataGenerator.generateAlphaString(4)}`,
        merchantCity: 'ONLINE',
        merchantId: TestDataGenerator.generateRandomDigits(8),
        terminalId: TestDataGenerator.generateRandomDigits(8),
        merchantCategoryCode: TestDataGenerator.generateRandomDigits(4),
        pin: '0001',
    };
}

/**
 * NCMC uses a separate demoNcmcTxn endpoint with a simpler payload
 */
export function buildNcmcTxnPayload(
    cardId: string,
    amount: string = '2'
): Record<string, unknown> {
    return {
        cardId,
        amount,
        merchantName: `IB NCMC Merchant ${TestDataGenerator.generateAlphaString(4)}`,
        merchantZipCode: TestDataGenerator.generateRandomDigits(9),
    };
}
