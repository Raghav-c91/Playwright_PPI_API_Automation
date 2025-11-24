import { TestDataGenerator } from '../../../../utils/testDataGenerator';

export const TXN_TYPES = ['ATM', 'ECOM', 'POS', 'TAP'] as const;
export type TxnType = (typeof TXN_TYPES)[number];

export type DemoTxnPayload = {
    cardId: string;
    txnType: TxnType;
    amount: string;
    merchantName: string;
    merchantCity: string;
    merchantId: string;
    terminalId: string;
    merchantCategoryCode: string;
    pin: string;
};

export function buildDemoTxnPayload(cardId: string, txnType: TxnType = 'ECOM', amount: string = '2'): DemoTxnPayload {
    return {
        cardId,
        txnType,
        amount,
        merchantName: `Limit Merchant ${TestDataGenerator.generateAlphaString(4)}`,
        merchantCity: 'ONLINE',
        merchantId: TestDataGenerator.generateRandomDigits(8),
        terminalId: TestDataGenerator.generateRandomDigits(8),
        merchantCategoryCode: TestDataGenerator.generateRandomDigits(4),
        pin: '0001',
    };
}
