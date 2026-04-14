# Technical Concerns

**Analysis Date:** 2026-04-14

## Technical Debt

**Hardcoded URLs:**
- Some URLs in `playwright.config.ts` are marked with `TODO: confirm QA URL with team`.

**Syncing State with Files:**
- Some tests rely on JSON files (`defaults.json`) to track state (e.g., deal usage). This can lead to race conditions if tests run in parallel or if the file system is not synchronized.

**Directory Naming:**
- Some directories have spaces in names (e.g., `Test execution`), which can be problematic for some shell scripts and CLI tools.

## Fragile Areas

**Transaction Settlement Polling:**
- Asserting balance after a transaction relies on polling for settlement. If the polling timeout is too short or the API is slow, tests will fail flakily.

**Issuer-Specific Logic:**
- High amount of branching logic based on the `ENV` and `ISSUER` can make the configuration and helpers difficult to maintain.

## Security

**Token Handling:**
- Auth tokens are often logged in clear text to the `TestInfo` attachments. While useful for debugging, these logs should not be shared or committed to public repositories.

**Environment Variables:**
- `.env` file management is critical. Ensure `.env` is never committed (it is already in `.gitignore`).

---
*Concern analysis: 2026-04-14*
