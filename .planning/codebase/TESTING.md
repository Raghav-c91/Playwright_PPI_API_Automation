# Testing Practices

**Analysis Date:** 2026-04-14

## Framework

**Playwright Test:**
- Version: ^1.56.1
- Configured in `playwright.config.ts`.
- Supports multi-project setup (e.g., `default`, `phonepe`).

## Test Structure

**API Tests:**
- Located in `tests/api/`.
- Organized by issuer (e.g., `ausf`, `indianbank`).
- Use `test.step()` for logical grouping of actions within a test.
- Heavily utilize API wrappers from `apis/`.

**UI Tests:**
- Located in `tests/ui/`.
- Use Page Object Model (POM) from `pages/`.

## Patterns

**Transaction Simulation (LARS):**
- Complex E2E flows involve simulating card transactions.
- Utilities like `larsApi.ts` are used to trigger simulated SALE, REFUND, and ADJUSTMENT transactions.

**Data Persistence:**
- Some tests use `defaults.json` or similar files to track state between test runs (e.g., which deals have been used).
- `defaultsManager.ts` handles reading/writing these JSON state files.

**Reporting:**
- HTML and JSON reporters are enabled.
- Artifacts (traces, console logs, request/response logs) are attached on failure or always (depending on config).

## Execution

- **Standard Playwright CLI:** `npx playwright test`.
- **Custom Sanity Runner:** `node "Test execution/run-sanity.js"`.
- **Parallelism:** Tests are generally run in parallel, though some issuer-specific suites may restrict this (e.g., `fullyParallel: false` in some configs).

---
*Testing analysis: 2026-04-14*
