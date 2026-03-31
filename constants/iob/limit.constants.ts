/**
 * IOB GPR — Min KYC programme limits (loading / spend).
 *
 * - POS and ECOM: separate amount buckets (per txn / daily / monthly) and separate daily counts (10 each).
 * - TAP: per-txn ₹5,000; daily count 20 (not shared with POS).
 * - TAP **amount** (daily & monthly) is subject to the **same overall cap as POS** — POS+TAP amounts share
 *   one pool; ECOM is independent. Counts are not combined (TAP keeps its own daily count).
 * - ATM: not permitted for Min KYC.
 */
export const IOB_MIN_KYC_LIMITS = {
    LOAD_RELOAD: {
        PER_TXN: 10_000,
        DAILY_AMT: 10_000,
        MONTHLY_AMT: 10_000,
        DAILY_COUNT: 3,
    },
    POS: {
        PER_TXN: 10_000,
        DAILY_AMT: 10_000,
        MONTHLY_AMT: 10_000,
        DAILY_COUNT: 10,
    },
    ECOM: {
        PER_TXN: 10_000,
        DAILY_AMT: 10_000,
        MONTHLY_AMT: 10_000,
        DAILY_COUNT: 10,
    },
    ATM: {
        PERMITTED: false,
    },
    TAP: {
        PER_TXN: 5_000,
        /** Upper bound for TAP spend; still limited by shared POS+TAP amount bucket (daily/monthly). */
        DAILY_AMT: 10_000,
        MONTHLY_AMT: 10_000,
        DAILY_COUNT: 20,
    },
} as const;
