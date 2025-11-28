# AUSF Test Catalog

This document provides a detailed overview of the test suites available for the AUSF project, their purpose, and execution guidelines.

## Test Execution Order

For a fresh environment or full regression, tests should ideally be run in this sequence:

1.  **`workflows/ausfOrgCardholder.runner.spec.ts`**: Sets up the foundational data (Org, Card Program, Wallet, Cardholder).
2.  **`orgs/orgs.spec.ts`**: Validates organization management APIs.
3.  **`cardholders/cardholders.spec.ts`**: Validates cardholder creation and constraints.
4.  **`cardholders/cardOperations.spec.ts`**: Validates card lifecycle operations (Lock, Block, Unload).
5.  **`transactions/demoTransactions.spec.ts`**: Basic transaction connectivity check.
6.  **`kyc/` Tests**: Validates limits and restrictions (can be run in any order relative to each other).

## Test Suite Details

| Test File | Description | Test Cases | Parallel | Workers |
| :--- | :--- | :---: | :---: | :---: |
| **`workflows/ausfOrgCardholder.runner.spec.ts`** | **End-to-End Setup**. Creates Org, approves it, loads money, creates Card Program & Wallet, creates Cardholder, enables flags, sets ATM PIN, and loads card. | 8 | ❌ | 1 |
| **`orgs/orgs.spec.ts`** | **Org Management**. Tests creation, approval, money load (direct & e-collect), and balance verification. Updates `defaults.json`. | 8 | ❌ | 1 |
| **`cardholders/cardholders.spec.ts`** | **Cardholder Validation**. Tests creation, missing fields (Mobile, CIF), and duplicate checks (Mobile, CIF, KYC). Updates `defaults.json`. | 7 | ❌ | 1 |
| **`cardholders/cardOperations.spec.ts`** | **Card Operations**. Tests Unload (balance deduction), Lock/Unlock (status change), and Block (irreversible + load/txn prevention). | 3 | ✅ | 3 |
| **`transactions/demoTransactions.spec.ts`** | **Basic Transactions**. Simple connectivity check for ECOM, POS, TAP, and ATM transactions using existing card. | 4 | ❌ | 1 |
| **`kyc/transactionLimits.spec.ts`** | **Daily Count Limits**. Verifies 25 daily txn limit for ECOM, POS, TAP, ATM. Includes ATM cooling period check and backdating. | 4 | ✅ | 4 |
| **`kyc/perTransactionLimits.spec.ts`** | **Amount Limits**. Verifies per-transaction amount limits (e.g., 50k for POS). Tests over-limit (fail) and at-limit (success). | 4 | ✅ | 4 |
| **`kyc/loadLimits.spec.ts`** | **Load Limits**. Verifies daily load amount (185k) and count (25) limits. Includes retry logic for stability. | 2 | ✅ | 2 |
| **`kyc/monthlyAmountLimits.spec.ts`** | **Monthly Amount Limits**. Verifies monthly transaction amount limits (e.g., 5L for POS/ATM/ECOM, 1.5L for TAP). Uses loop-based strategy and backdating. | 5 | ✅ | 5 |

## Parallelization Guide

- **✅ Parallel Supported**: These tests create their own isolated data (new cardholder per test) and can run concurrently. Recommended worker count is indicated above.
- **❌ Serial Only**: These tests either rely on shared state (e.g., `defaults.json`), perform sequential setup steps, or have dependencies that prevent isolation. Run these with a single worker.

## Notes

- **ATM Tests**: All ATM tests require the `AtmPinHelper` to set a PIN via the UI. This launches a browser instance.
- **Backdating**: ATM limit tests use the `CardBackdateApi` to bypass the 6-hour cooling period.
- **Backend Limits**: High concurrency (e.g., >4 workers) may cause "Request is under process" errors during cardholder creation. Use the recommended worker counts.
