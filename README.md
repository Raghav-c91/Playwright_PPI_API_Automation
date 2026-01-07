# Playwright API Automation Project

A comprehensive API automation testing framework built with Playwright and TypeScript for testing the Issuance API platform across multiple issuers (AUSF, CSC, IOB).

## 📋 Table of Contents

- [Features](#features)
- [Project Structure](#project-structure)
- [Test Catalog](#test-catalog)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Running Tests](#running-tests)
- [Test Coverage](#test-coverage)
- [Utilities](#utilities)
- [Reports](#reports)
- [CI/CD Integration](#cicd-integration)

## ✨ Features

- **TypeScript Support**: Fully typed test framework
- **Playwright Test Runner**: Fast and reliable test execution
- **Multi-Issuer Support**: Tests for AUSF, CSC, IOB, and Junio issuers
- **Reusable Utilities**: API helpers, validators, and test data generators
- **Modular Architecture**: Separation of concerns with API clients, payloads, and tests
- **Multiple Reporters**: HTML, JSON, and console reporting
- **Environment Configuration**: Easy configuration via environment variables
- **Serial & Parallel Execution**: Configurable execution modes for different test suites

## 📁 Project Structure

```
playwright-api-automation/
├── apis/                  # API abstraction layers
├── clients/               # Base API client wrapper
├── config/                # Configuration files
├── constants/             # Issuer-specific constants
│   ├── ausf/              # AUSF defaults
│   ├── csc/               # CSC defaults
│   ├── iob/               # IOB defaults
│   ├── junio/             # Junio defaults
│   └── issuer.constants.ts
├── tests/
│   └── api/
│       ├── ausf/          # AUSF tests (Org, Cards, KYC, Transactions)
│       ├── csc/           # CSC tests (Org, Customers, Transactions)
│       ├── iob/           # IOB tests (Org, Gift Card, NCMC)
│       ├── junio/         # Junio tests (Org, Card Programs)
│       └── helpers/       # Shared test helpers
├── utils/                 # Utilities (Login, Data Generation)
├── reports/               # Test reports (auto-generated)
├── TEST_CATALOG.md        # Comprehensive test documentation
├── playwright.config.ts   # Playwright configuration
└── package.json           # Project dependencies
```

## 📚 Test Catalog

See **[TEST_CATALOG.md](TEST_CATALOG.md)** for a comprehensive overview of all tests across AUSF, CSC, and IOB issuers.

## 🔧 Prerequisites

- Node.js (v16 or higher)
- npm or yarn

## 📦 Installation

1. Clone the repository:
```bash
git clone <your-repo-url>
cd playwright-api-automation
```

2. Install dependencies:
```bash
npm install
```

3. Create environment file:
```bash
cp .env.example .env
```

4. Update `.env` with your configuration:
```env
BASE_URL=https://ppi-api.qual.card91.in/
# Add other necessary environment variables
```

## ⚙️ Configuration

The project configuration is managed in `playwright.config.ts`. Key configurations include:

- **Base URL**: Configurable for QA, SB, and other environments.
- **Timeouts**: Global and expect timeouts.
- **Reporters**: HTML, JSON, and list reporters.
- **Trace**: Retain traces on failure for debugging.

## 🚀 Running Tests

Run all tests:
```bash
npx playwright test
```

Run specific test suites:
```bash
# Run Cardholder tests
npx playwright test tests/api/cardholders/cardholders.spec.ts

# Run Org and Card Program tests
npx playwright test tests/api/orgs/orgs.spec.ts

# Run KYC Limit tests
npx playwright test tests/api/kyc/kycLimits.spec.ts

# Run End-to-End Workflow
npx playwright test tests/api/workflows/ausfOrgCardholder.runner.spec.ts
```

Run tests in headed mode (for debugging):
```bash
npx playwright test --headed
```

Run tests in debug mode:
```bash
npx playwright test --debug
```

## 🧪 Test Coverage

The framework covers the following APIs and scenarios:

### 1. Cardholder API (`/issuance/v1/cardholders`)
- **Create Cardholder**: Verifies successful creation of a cardholder.
- **Validation Tests**:
  - Missing mobile number.
  - Missing CIF ID.
  - Duplicate mobile number prevention.
  - Duplicate CIF ID prevention.
  - Duplicate mobile + CIF ID combination prevention.
  - Duplicate `verifyOnType` (KYC document) prevention.

### 2. Organization & Program Management
- **Organization (`/issuance/v1/orgs`)**:
  - Create AUSF Organization.
  - Approve Organization (`/issuance/v1/issuer/approvals`).
  - Load Money to Organization (`/issuance/v1/orgs/money/load`).
- **Card Programs (`/issuance/v1/orgs/cardPrograms`)**:
  - Create Card Program.
  - Approve Card Program.
- **Wallets (`/issuance/v1/orgs/cardPrograms/wallets`)**:
  - Create Card Program Wallet.

### 3. Transactions & Limits
- **Demo Transactions (`/issuance/v1/demoTxn`)**:
  - Perform ATM, ECOM, POS, and TAP transactions.
- **KYC Limits**:
  - Enforce daily transaction counts for FULL_KYC ECOM operations.
  - Verify wallet balances after transactions.

### 4. End-to-End Workflows
- **AUSF Setup Runner**:
  - Complete flow: Create Org -> Approve Org -> Load Money -> Create Program -> Approve Program -> Create Wallet -> Create Cardholder -> Load Card.

## 🛠️ Utilities

### ApiClient
A wrapper around Playwright's `APIRequestContext` to handle common API operations.

### LoginTokenHelper
Handles authentication and token management, including caching tokens to speed up test execution.

### TestDataGenerator
Generates random data for tests:
- Random Mobile Numbers
- Random CIF IDs
- Random Strings/Digits

### API Helpers
Specific helper classes for each domain:
- `CardholderApi`
- `OrgApi`
- `CardProgramApi`
- `DemoTransactionApi`
- `IssuerApprovalsApi`
- `CardLoadApi`

## 📊 Reports

After running tests, view the HTML report:
```bash
npx playwright show-report reports/html
```

JSON report is available at:
```
reports/json/results.json
```

## 🔄 CI/CD Integration

The project is configured to run on CI environments (e.g., GitHub Actions). It supports:
- **Parallel Execution**: (Configurable in `playwright.config.ts`)
- **Retries**: Automatically retries failed tests in CI.
- **Artifacts**: Uploads test reports and traces.

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests for new features
5. Submit a pull request

## 📄 License

This project is licensed under the ISC License.
