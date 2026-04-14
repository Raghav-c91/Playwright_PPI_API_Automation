# Coding Conventions

**Analysis Date:** 2026-04-14

## Code Style

**TypeScript:**
- Use explicit types where beneficial, but rely on inference for simple variables.
- Use interfaces or types for API payloads and responses.

**Naming:**
- Classes: PascalCase (e.g., `ApiClient`, `CardsApi`).
- Methods/Variables: camelCase (e.g., `attachJsonResponse`).
- Folder names: lowercase, sometimes using spaces or dashes (e.g., `Test execution`, `api-helpers`).

## Patterns

**Observability:**
- Every API request and response should be attached to the test report for debugging.
- Use `apiTestUtils.ts` helpers: `attachJsonRequest`, `attachJsonResponse`.

**Error Handling:**
- Use `safeParseBody` when dealing with API responses to prevent tests from crashing on unreadable bodies.
- Prefer descriptive assertions that explain what failed.

**Token Management:**
- Do not hardcode tokens. Use helper classes to fetch tokens dynamically or use environment variables.
- Tokens are usually cached or passed through `TestInfo` if needed.

## Directory Organization

- Keep domain logic in `apis/`.
- Keep purely visual/UI interactions in `pages/`.
- Keep complex orchestration or sequence-of-calls logic in `utils/` or as separate test helper functions.

---
*Conventions analysis: 2026-04-14*
