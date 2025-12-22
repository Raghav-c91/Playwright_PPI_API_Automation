# AUSF API Automation Project

This project contains automated API tests for the AUSF (AU Small Finance Bank) integration, covering the full lifecycle of organization setup, cardholder management, card operations, and transaction processing.

> **See [TEST_CATALOG.md](../../../TEST_CATALOG.md) for a comprehensive overview of all tests across AUSF, CSC, and IOB issuers.**

## Project Structure

The tests are organized by functional area within `tests/api/ausf`:

- **`orgs/`**: Organization management (Create, Approve, Load Money).
- **`cardholders/`**: Cardholder creation, validation, and card operations (Lock, Block, Unload).
- **`kyc/`**: KYC limits and restrictions (Transaction limits, Load limits).
- **`transactions/`**: Transaction processing (ECOM, POS, TAP, ATM).
- **`workflows/`**: End-to-end scenarios (e.g., Full setup from Org to Card Load).

## Key Features

- **Parallel Execution**: High-volume tests (like transaction limits) are optimized to run in parallel using Playwright workers.
- **Dynamic Data**: Uses `TestDataGenerator` to create unique data for each run, minimizing conflicts.
- **Resilience**: Includes retry logic for flaky API endpoints (e.g., card creation, load).
- **Token Management**: Automated handling of Admin and Issuer tokens.
- **UI Integration**: `AtmPinHelper` automates the UI flow for setting ATM PINs, which is required for ATM transactions.

## Setup & Configuration

1.  **Environment Variables**: Ensure your `.env` file is configured with the target environment (e.g., `ENV=sb`).
2.  **Dependencies**: Run `npm install` to install required packages.

## Running Tests

### Run All AUSF Tests
```bash
ENV=sb npx playwright test tests/api/ausf
```

### Run Specific Suites
```bash
# Card Operations (Unload, Lock, Block) - Runs in Parallel
ENV=sb npx playwright test tests/api/ausf/cardholders/cardOperations.spec.ts --workers=3

# Transaction Limits - Runs in Parallel
ENV=sb npx playwright test tests/api/ausf/kyc/transactionLimits.spec.ts --workers=4

# Full Setup Workflow - Runs Serially
ENV=sb npx playwright test tests/api/ausf/workflows/ausfOrgCardholder.runner.spec.ts
```

## Troubleshooting

- **"Request is under process"**: If you see this during card creation, it means the backend is overwhelmed. Reduce the worker count or use the built-in retry logic.
- **ATM PIN UI Failures**: The `AtmPinHelper` launches a headed browser. Ensure your environment supports this or configure it for headless execution if running in CI.
