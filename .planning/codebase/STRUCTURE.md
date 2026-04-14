# Directory Structure

**Analysis Date:** 2026-04-14

## High-Level Layout

```text
.
├── apis/               # Domain-specific API wrappers
├── clients/            # Base API client wrapping Playwright
├── constants/          # Issuer-specific constants and defaults
├── pages/              # Page Object Models for UI tests
├── tests/              # Test specifications
│   ├── api/            # API Test suites (grouped by issuer)
│   └── ui/             # UI Test suites
├── utils/              # Helper utilities (auth, data gen, etc.)
├── Test execution/     # Sanity scripts and custom runners
├── reports/            # Generated test reports (HTML, JSON)
└── .planning/          # GSD planning and codebase map (this dir)
```

## Key Locations

**API Definitions:**
- `apis/cards.ts`: Card management endpoints.
- `apis/customers.ts`: Customer onboarding endpoints.
- `apis/larsApi.ts`: Transaction simulation.

**Issuer-Specific Configuration:**
- `constants/indianbank/`: Default configurations for Indian Bank.
- `constants/phonepe/`: Default configurations for PhonePe.

**Authentication Helpers:**
- `utils/issuerTokenHelper.ts`: Logic for getting issuer tokens.
- `utils/businessTokenHelper.ts`: Logic for PhonePe business tokens.

**Test Entry Points:**
- `tests/api/indianbank/`: Indian Bank API test suites.
- `tests/api/phonepe/`: PhonePe API test suites.

## Naming Conventions

**Files:**
- Test specs: `*.spec.ts`
- Page Objects: `*Page.ts` or `*.page.ts`
- API wrappers: `*Api.ts` or `*.ts` in `apis/`
- Constants: `*.constants.ts`

**Methods:**
- Use descriptive camelCase for test helpers (e.g., `attachJsonRequest`).
- API methods usually match the business action (e.g., `fetchCardDetails`).

---
*Structure analysis: 2026-04-14*
