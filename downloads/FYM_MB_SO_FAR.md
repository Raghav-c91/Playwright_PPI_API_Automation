# FYM / FYP Progress So Far

## Completed
- Created issuer flow aligned with CSC-style wallet-based architecture.
- Added and wired card programs:
  - FYP GPR Card Program - Rupay
  - TCC GPR Card Program - Rupay
  - TCC Non-Static Gift card
- Applied card program payload corrections for TCC gift:
  - `staticProduct: false`
  - `fourthEmbossLineAllowed: false`
  - `maxCardsPerCustomer: 2`
- Ensured NCMC-related flags are explicitly disabled for FYM/FYP flows.
- Added customer creation + card creation/linking flow similar to CSC.
- Added KYC update support and standardized `FYP_EKYC` naming.
- Added customer/card payload organization updates (moved payload builders as requested).
- Added customer-card coverage spec for all requested KYC/card combinations (GPR focus).

## KYC Limits Test Coverage (GPR)
- Implemented per-transaction, daily, monthly, and yearly suites.
- Covered channels: LOAD, POS, ECOM, TAP.
- Added channel-off/unsupported ATM scenarios as skipped where requested.
- Added helper-driven setup flow including:
  - customer creation
  - KYC update
  - card creation
  - auth + flags
  - ATM PIN setup (FULL_KYC path)
  - load and backdate utilities
- Added request/response attachment logging across KYC suites.

## Stability Improvements Added
- Cross-worker admin token caching via file cache (`.auth/`) to reduce login storms.
- Retry with backoff for transient auth/API failures (403/429/5xx) in key helpers.
- Better error messages for card creation/extraction failures to aid debugging.

## Current Known Risks
- Parallel runs with high worker count can still be unstable due to:
  - backend rate limiting / transient infra failures
  - concurrent headed-browser ATM PIN setup collisions for FULL_KYC
- Recommended for reliability:
  - lower workers for these specs (for example 2-3)
  - keep token file cache enabled
  - continue retry/backoff for transient endpoints

## Suggested Next Steps
- Optional: isolate FULL_KYC ATM PIN setup into a throttled/serial path.
- Optional: add per-suite worker guidance in docs or npm scripts.
- Re-run:
  - `ENV=qa npx playwright test tests/api/fyp/kyc/tcc-gpr-limits/perTransactionLimits.spec.ts --workers=2`
  - then scale to `--workers=3` if stable.
