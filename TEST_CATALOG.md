# API Automation Test Catalog

This document provides a comprehensive overview of all test suites available for the API automation project across all issuers (CSC, AUSF, IOB).

## Quick Summary

| Issuer | Test Files | Status |
|:-------|:----------:|:------:|
| **AUSF** | 15 | ✅ Complete |
| **CSC** | 11 | ✅ Complete |
| **IOB** | 10 | 🔄 In Progress |
| **Junio** | 1 | ✅ Complete |

---

## AUSF Tests

| Test File | Description | Test Cases |
|:----------|:------------|:----------:|
| `workflows/ausfOrgCardholder.runner.spec.ts` | End-to-End Setup: Org, Card Program, Wallet, Cardholder, ATM PIN | 8 |
| `orgs/orgs.spec.ts` | Org Management: creation, approval, money load | 8 |
| `orgs/suborg.spec.ts` | Sub-Organization Management | TBD |
| `cardholders/cardholders.spec.ts` | Cardholder validation: creation, missing fields, duplicates | 7 |
| `cardholders/cardOperations.spec.ts` | Card Operations: Unload, Lock/Unlock, Block, Replace | 4 |
| `beneficiary/beneficiary.spec.ts` | Beneficiary management: add, limit (max 3) | 2 |
| `transactions/demoTransactions.spec.ts` | Basic transactions: ECOM, POS, TAP, ATM | 4 |
| `transactions/impsTransactions.spec.ts` | IMPS transactions: fund transfer, validation | 3 |
| `kyc/transactionLimits.spec.ts` | Daily count limits (25 txns) | 4 |
| `kyc/perTransactionLimits.spec.ts` | Per-transaction amount limits | 4 |
| `kyc/loadLimits.spec.ts` | Daily load limits (₹185k, 25 count) | 2 |
| `kyc/monthlyLimits.spec.ts` | Monthly count limits (99 txns) | 4 |
| `kyc/monthlyAmountLimits.spec.ts` | Monthly amount limits | 5 |
| `kyc/impsLimits.spec.ts` | IMPS limits: per-txn, daily, monthly, yearly, beneficiary | 6 |
| `kyc/impsCountLimits.spec.ts` | IMPS count limits: daily (25), monthly (99) | 3 |
| `kyc/yearlyAmountLimits.spec.ts` | Yearly amount limits | 4 |
| `kyc/yearlyCountLimits.spec.ts` | Yearly count limits | 4 |

---

## CSC Tests

| Test File | Description | Test Cases |
|:----------|:------------|:----------:|
| `orgs/orgs.spec.ts` | Org Management: creation, approval, No KYC NCMC Setup | 7 |
| `customers/customercard.spec.ts` | Customer & Card creation (Full KYC, Min KYC, No KYC NCMC) | 5 |
| `beneficiary/beneficiary.spec.ts` | Beneficiary management: add, limit (max 3) | 2 |
| `transactions/demoTransactions.spec.ts` | Transactions & Monthly limits: ECOM, POS, TAP, ATM | 10+ |
| `kyc/dailyLimits.spec.ts` | Daily transaction limits | TBD |
| `kyc/perTransactionLimits.spec.ts` | Per-transaction amount limits | TBD |
| `kyc/monthlyLimits.spec.ts` | Monthly count limits (99 txns) | 4 |
| `kyc/yearlyLimits.spec.ts` | Yearly limits | 4 |
| `kyc/noKycNcmcLimits.spec.ts` | No KYC NCMC specific limits | TBD |
| `kyc/customerIssuerRules.spec.ts` | Customer Issuer Rules: Velocity & Transaction Limits | 1 |

---

## Junio Tests

| Test File | Description | Test Cases | Status |
|:----------|:------------|:----------:|:------:|
| `orgs/orgs.spec.ts` | Org Management: creation, approval, programs, wallets | 4 | ✅ |

---

## IOB Tests

| Test File | Description | Test Cases | Status |
|:----------|:------------|:----------:|:------:|
| `orgs/orgs.spec.ts` | Org Management: creation, approval, NCMC/GC/GPR programs | 8 | ✅ |
| `cards/giftCard.spec.ts` | Gift Card: creation, activation (OTP flow) | 1 | ✅ |
| `cards/gprRupay.spec.ts` | GPR Rupay: defaults, cardholder creation, Min KYC via headed browser (`iobKycPortalUrl`: `/iob`) | 2 | ✅ |
| `cards/noKycNcmc.spec.ts` | No KYC NCMC: creation, InstaKit OTP, kit mapping | 2 | ✅ |
| `cards/giftCardLimits.spec.ts` | Gift Card load limits: max ₹10k, count 1 | 5 | 🔄 |
| `cards/cardOperations.spec.ts` | Lock/unlock & block per product: fresh GC, NCMC, GPR; block verified via rejected load + balance; GPR uses headed Min KYC | 6 | ✅ |
| `kyc/gpr-min-kyc/perTransaction.spec.ts` | GPR Min KYC — **per-tx**: LOAD, POS, ECOM, POS+ECOM, TAP (ATM N/A — API blocks flag) | 5 | 🔄 |
| `kyc/gpr-min-kyc/dailyLimits.spec.ts` | GPR Min KYC — **daily amount**: LOAD, POS, ECOM, POS+ECOM, TAP (ATM N/A) | 5 | 🔄 |
| `kyc/gpr-min-kyc/monthlyLimits.spec.ts` | GPR Min KYC — **monthly**: LOAD, POS, ECOM, POS+ECOM, TAP (ATM N/A Min KYC) | 5 | 🔄 |
| `kyc/gpr-min-kyc/transactionCount.spec.ts` | GPR Min KYC — **daily txn count**: LOAD, POS+ECOM, TAP | 3 | 🔄 |

### IOB Card Programs
- **Gift Card**: Virtual card with OTP activation
- **NCMC**: Physical card with InstaKit mapping
- **GPR (Rupay)**: General Purpose Reloadable

---

## Test Execution Order

### First-Time Setup
```bash
# 1. Run org/program setup
ENV=qa npx playwright test tests/api/{issuer}/orgs/orgs.spec.ts

# 2. Run cardholder tests
ENV=qa npx playwright test tests/api/{issuer}/cardholders/

# 3. Run transaction tests
ENV=qa npx playwright test tests/api/{issuer}/transactions/

# 4. Run limit tests
ENV=qa npx playwright test tests/api/{issuer}/kyc/
```

### Run All Tests for an Issuer
```bash
ENV=qa npx playwright test tests/api/ausf/
ENV=qa npx playwright test tests/api/csc/
ENV=qa npx playwright test tests/api/iob/
```

---

## Notes

- **Environment**: Use `ENV=qa` for QA, `ENV=sb` for Sandbox
- **ATM Tests**: Require `AtmPinHelper` (launches browser for PIN setup)
- **Backdating**: Uses `CardBackdateApi` to bypass cooling periods
- **Defaults**: Tests store IDs in `constants/{issuer}/defaults.json`
