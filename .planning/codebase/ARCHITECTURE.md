# Architecture

**Analysis Date:** 2026-04-14

## Patterns & Design

**Page Object Model (POM):**
- Used for UI tests. Located in `pages/`.
- Examples: `indianDiyJourneyPage.ts`, `iobDiyJourney.page.ts`.

**Domain-Specific API Wrappers:**
- API endpoints are abstracted into classes in `apis/`.
- Each class takes an `ApiClient` instance and provides methods for specific business actions.
- Example: `CardsApi`, `CustomersApi`.

**Modular Helper Pattern:**
- Reuseable logic for token generation, data generation, and validations is placed in `utils/`.
- Categorized by responsibility: `issuerTokenHelper.ts`, `testDataGenerator.ts`, etc.

## Layers

1. **Test Layer (`tests/`):**
   - High-level test scenarios.
   - Uses API wrappers and Page Objects.
   - Organized by Issuer (PhonePe, IndianBank, etc.).

2. **Abstraction Layer (`apis/`, `pages/`):**
   - Hides endpoint details and UI selectors.
   - Provides clean interfaces for tests.

3. **Client Layer (`clients/`):**
   - `ApiClient.ts` wraps Playwright's `APIRequestContext`.
   - Handles HTTP methods and generic request/response logic.

4. **Utility Layer (`utils/`, `constants/`):**
   - Support functions and static data.

## Data Flow

1. **Authentication:**
   - Test calls a Helper in `utils/` to get a token.
   - Helper calls the API via `ApiClient` and returns the token.

2. **Request Execution:**
   - Test calls a method in an `apis/` class.
   - API class calls `ApiClient.post()` (or other methods).
   - `ApiClient` uses Playwright's `request` to hit the endpoint.

3. **Logging & Validation:**
   - `apiTestUtils.ts` helpers are used to attach request/response logs to the `TestInfo`.
   - `responseValidators.ts` or inline assertions validate the response.

## Entry Points

- `playwright.config.ts`: Main configuration.
- `Test execution/run-sanity.js`: Custom runner for sanity suites.
- `package.json` scripts: Entry commands for starting tests.

---
*Architecture analysis: 2026-04-14*
