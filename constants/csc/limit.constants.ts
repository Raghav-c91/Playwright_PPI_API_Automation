export const CSC_LIMITS = {
    FULL_KYC: {
        MAX_BALANCE: 200000,
        LOAD: {
            PER_TXN: 50000,
            DAILY: 100000,
            MONTHLY: 1000000,
            YEARLY: 60000000
        },
        ATM: {
            PER_TXN: 2000,
            DAILY: 10000,
            MONTHLY: 10000,
            YEARLY: 120000
        },
        POS: {
            PER_TXN: 25000,
            DAILY: 50000,
            MONTHLY: 500000,
            YEARLY: 6000000
        },
        ECOM: {
            PER_TXN: 50000,
            DAILY: 200000,
            MONTHLY: 1000000,
            YEARLY: 6000000
        },
        TAP: {
            PER_TXN: 5000,
            DAILY: 10000,
            MONTHLY: 150000,
            YEARLY: 1800000
        }
    },
    MIN_KYC: {
        MAX_BALANCE: 10000,
        LOAD: {
            PER_TXN: 10000,
            MONTHLY: 10000,
            YEARLY: 120000
        }
    },
    NO_KYC_NCMC: {
        MAX_BALANCE: 3000,
        PER_TXN: 3000
    }
};
