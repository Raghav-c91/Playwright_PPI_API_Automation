import { ApiClient } from '../clients/apiClient';
import type { APIResponse } from '@playwright/test';

/**
 * Rule types for customer-issuer rules
 */
export type RuleOn = 'HOLDING_AMOUNT' | 'PER_TXN' | 'PER_DAY' | 'PER_MONTH' | 'PER_YEAR';
export type LimitType = 'AMOUNT' | 'COUNT';
export type TxnType = 'CARD_LOAD' | 'ATM' | 'POS' | 'ECOM' | 'CL';  // CL = Contactless (TAP)

/**
 * Individual rule configuration
 */
export interface CustomerRule {
    ruleOn: RuleOn;
    limitType: LimitType;
    value: number;
    message: string;
}

/**
 * Payload for creating customer-issuer rules
 */
export interface CustomerIssuerRulePayload {
    issuerCode: string;
    customerId: string;
    txnType: TxnType;
    rules: CustomerRule[];
}

/**
 * API helper for customer-issuer rules endpoints
 */
export class CustomerIssuerRulesApi {
    private readonly endpoint = '/issuance/v1/rules/customer-issuer';

    constructor(private client: ApiClient) { }

    /**
     * Create or update customer-issuer rules
     * @param payload - The rule payload
     * @param token - Authentication token
     * @returns API response
     */
    async createCustomerIssuerRule(payload: CustomerIssuerRulePayload, token: string): Promise<APIResponse> {
        return await this.client.post(this.endpoint, payload, {
            timeout: 60000,
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
        });
    }

    /**
     * Build a complete CARD_LOAD rules payload with all limit types
     * Note: HOLDING_AMOUNT is only valid for CARD_LOAD txnType
     */
    static buildCardLoadRulesPayload(
        customerId: string,
        issuerCode: string = 'CSC',
        options?: {
            holdingAmount?: number;
            perTxn?: number;
            perDay?: number;
            perMonth?: number;
            perYear?: number;
        }
    ): CustomerIssuerRulePayload {
        const defaults = {
            holdingAmount: 100000,
            perTxn: 25000,
            perDay: 50000,
            perMonth: 200000,
            perYear: 1000000,
        };

        const values = { ...defaults, ...options };

        return {
            issuerCode,
            customerId,
            txnType: 'CARD_LOAD',
            rules: [
                {
                    ruleOn: 'HOLDING_AMOUNT',
                    limitType: 'AMOUNT',
                    value: values.holdingAmount,
                    message: 'Card holding amount limit exceeded'
                },
                {
                    ruleOn: 'PER_TXN',
                    limitType: 'AMOUNT',
                    value: values.perTxn,
                    message: 'Per transaction card load limit exceeded'
                },
                {
                    ruleOn: 'PER_DAY',
                    limitType: 'AMOUNT',
                    value: values.perDay,
                    message: 'Daily card load limit exceeded'
                },
                {
                    ruleOn: 'PER_MONTH',
                    limitType: 'AMOUNT',
                    value: values.perMonth,
                    message: 'Monthly card load limit exceeded'
                },
                {
                    ruleOn: 'PER_YEAR',
                    limitType: 'AMOUNT',
                    value: values.perYear,
                    message: 'Yearly card load limit exceeded'
                }
            ]
        };
    }

    /**
     * Build a simple rules payload for non-CARD_LOAD transaction types
     * Note: HOLDING_AMOUNT is NOT valid for these transaction types
     */
    static buildTransactionRulesPayload(
        customerId: string,
        txnType: Exclude<TxnType, 'CARD_LOAD'>,
        issuerCode: string = 'CSC',
        options?: {
            perTxn?: number;
            perDay?: number;
            perMonth?: number;
            perYear?: number;
        }
    ): CustomerIssuerRulePayload {
        const defaults = {
            perTxn: 10000,
            perDay: 25000,
            perMonth: 100000,
            perYear: 500000,
        };

        const values = { ...defaults, ...options };

        return {
            issuerCode,
            customerId,
            txnType,
            rules: [
                {
                    ruleOn: 'PER_TXN',
                    limitType: 'AMOUNT',
                    value: values.perTxn,
                    message: `Per transaction ${txnType} limit exceeded`
                },
                {
                    ruleOn: 'PER_DAY',
                    limitType: 'AMOUNT',
                    value: values.perDay,
                    message: `Daily ${txnType} limit exceeded`
                },
                {
                    ruleOn: 'PER_MONTH',
                    limitType: 'AMOUNT',
                    value: values.perMonth,
                    message: `Monthly ${txnType} limit exceeded`
                },
                {
                    ruleOn: 'PER_YEAR',
                    limitType: 'AMOUNT',
                    value: values.perYear,
                    message: `Yearly ${txnType} limit exceeded`
                }
            ]
        };
    }

    /**
     * Build a minimal rules payload with only specified rules
     */
    static buildCustomRulesPayload(
        customerId: string,
        txnType: TxnType,
        rules: CustomerRule[],
        issuerCode: string = 'CSC'
    ): CustomerIssuerRulePayload {
        return {
            issuerCode,
            customerId,
            txnType,
            rules
        };
    }
}
