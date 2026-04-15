# LARS Webhook E2E Testing: Business Logic & Test Flow (PPI Lars Phonepe DB)

This document outlines the architecture, business logic, and testing workflow for the LARS (Ledger and Reconciliation System) NCMC transaction integration tests within the Card91 / PhonePe sandbox environment.

## 1. Overview & Objectives

The primary goal of the LARS E2E Webhook tests is to automatically validate the integration between the Card91 Switch and a Partner's (e.g., PhonePe) webhook endpoints.

Rather than relying on basic mock tests that only check HTTP response formatting, this test suite executes a true **end-to-end (E2E)** validation by:
1. Pushing simulated NCMC transactions via the LARS API.
2. Waiting for Card91 to correctly map that transaction and dispatch `validate-txn` and `notify-txn` webhooks over the network to the Partner.
3. Asserting that the Card91 internal core actually updates the cardholder's financial balance accurately based on the transaction type and the mocked Partner response.

---

## 2. File Structure

```
tests/api/phonepe/webhooks/
├── LARS_E2E_FLOW.md                  ← This file
├── payloads.ts                       ← Shared types, validators, buildLarsTxnPayload()
│
├── setup.spec.ts                     ← Webhook URL registration tests
├── cardWebhook.spec.ts               ← Card creation/activation webhooks (non-financial)
├── cardActions.spec.ts               ← Card lock/unlock/block webhooks (non-financial)
│
├── lars-e2e/                         ← 🆕 LARS-driven E2E tests
│   ├── larsHelpers.ts                ← Shared helpers (balance polling, LARS call wrapper)
│   ├── larsPositiveE2E.spec.ts       ← 20 positive flow & NCMC category-specific tests
│   └── larsNegativeE2E.spec.ts       ← 18 LARS API negative/edge-case tests
│
├── larsWebhookE2E.spec.ts            ← Original E2E file (superseded by lars-e2e/)
│
├── validateTxn.spec.ts               ← Schema-only simulation tests (lightweight)
├── notifyTxn.spec.ts                 ← Schema-only simulation tests (lightweight)
├── ncmcWebhook.spec.ts               ← Schema-only simulation tests (lightweight)
└── negative.spec.ts                  ← Schema-only simulation tests (lightweight)
```

### Simulation vs E2E Tests

| Type | Files | What It Does | Speed |
|------|-------|-------------|-------|
| **Schema-Only (Simulation)** | `validateTxn`, `notifyTxn`, `ncmcWebhook`, `negative` | POSTs payloads to webhook.site to test schema validation. No real Card91 transaction. | ~15s total |
| **LARS E2E** | `lars-e2e/*` | Triggers real LARS transactions → Card91 dispatches webhooks → balance changes verified. | ~5-10min per file |

Both test types serve different purposes and should both be maintained.

---

## 3. Testing Architecture Setup

To intercept network-bound webhooks without needing a permanent hosting infrastructure, the framework uses an automated **Webhook Site Receiver** pattern:

* **Webhook.site Integration**: During test setup, the automation requests unique, temporary UUID URLs from `webhook.site`.
* **Registration**: The automation uses the Card91 Admin API (via an OTP/session token) to register these temporary URLs for `VALIDATE_TXN` and `TXN_NOTIFY` events on the test organization.
* **Mocked Responses**: The suite programmatically configures the `webhook.site` endpoints to automatically respond to Card91's webhooks with specific `statusCode` values (e.g., `00` for Approval, `01` for Decline).
* **Polling**: The receiver seamlessly polls the webhook site to gather the incoming requests and makes their payloads available to the Playwright assertions.

---

## 4. The Core Execution Flow

A typical test scenario flows logically through 5 distinct phases:

1. **Balance Check Before Transaction**: Retrieves the current, real-time balance of the physical/virtual test card using the internal `/issuance/v1/cards/{id}` API.
2. **LARS Trigger**: Pushes a transaction (e.g., `MONEYADD_CASH`, `REVERSAL`) directly to the LARS API endpoint (`/lars/v2/txn/create`).
3. **Webhook Interception**: The test waits (up to 60 seconds) for the associated webhook to be captured by `webhook.site`.
4. **Schema Validations**: 
   * HMAC signature generation is strictly verified.
   * Incoming payload schemas are scanned against expected mandatory and optional properties (e.g., `origTxnId` for Reversals, `mcc` mapping depending on initial LARS payload).
5. **Balance Check After Transaction**: Polling the Cards API once more to assert that the balance mutated correctly (e.g. `+1` for load, `-1` for reversal) according to Card91's processing rules.

---

## 5. LARS Positive E2E Scenarios (`larsPositiveE2E.spec.ts`)

Tests run **serially** — some scenarios depend on state from previous tests (e.g., `txnId` for reversals).

| # | Scenario | Mock statusCode | Expected Outcome |
|---|----------|-----------------|------------------|
| 1 | MONEYADD_CASH approve | `00` | validate-txn + notify-txn fire; balance +1 |
| 2 | REVERSAL of #1 | — | notify-txn only (no validate-txn for reversals); balance -1 |
| 3 | OFFLINE_BALANCE_CHECK | `00` + ncmcDeltaBalance=20 | validate-txn + notify-txn; balance += 20 |
| 4 | MONEYADD_CASH decline | `01` | Both webhooks fire; notify-txn.txnStatus=FAILED; balance unchanged |
| 5 | MONEYADD_CASH + custom delta | `00` + ncmcDeltaBalance=50 | Balance increases by configured delta, not txn amount |
| 6 | Decline — wallet not active | `02` | Both webhooks fire; balance unchanged |
| 7 | Decline — txns not allowed | `03` | Both webhooks fire; balance unchanged |
| 8 | Decline — other reason | `04` | Both webhooks fire; balance unchanged |
| 9 | Duplicate txnId | — | LARS rejects or documents replay behavior |
| 10 | MONEYADD_CASH + ncmcDeltaBalance=0 | `00` + ncmcDeltaBalance=0 | Documents balance behavior with zero delta |
| 11 | MONEYADD_CASH + ncmcDeltaBalance=-50 | `00` + ncmcDeltaBalance=-50 | Documents balance behavior with negative delta |
| 12 | LARS → webhook field passthrough | `00` | Verifies merchant/mcc/mid/tid fields pass through from LARS to webhook |

---

## 6. NCMC Category E2E Scenarios (Merged into `larsPositiveE2E.spec.ts`)

Tests run **serially** within the main positive suite  — reversal tests depend on prior MONEYADD_CASH `txnId`.

| # | Category | What It Validates |
|---|----------|-------------------|
| 1 | MONEYADD_CASH | Full flow: validate-txn + notify-txn + balance increase |
| 2 | REVERSAL | notify-txn only; origTxnId/origTxnRRN presence; balance decrease |
| 3 | OFFLINE_BALANCE_CHECK | ncmcDeltaBalance-driven balance adjustment |
| 4 | MONEYADD_ACC | Full flow (may hit 5009 on sandbox — documented) |
| 5 | SERVICECREATION | Skipped — consistently 5009 on sandbox |
| 6 | MONEYADD_CASH failure | Validates failureCode/failureReason in notify-txn |
| 7 | REVERSAL schema | Validates origTxnId/origTxnRRN fields in notify-txn |
| 8 | SALE (POS purchase) | Full flow: validate-txn + notify-txn + balance decrease (handles 5009 on sb) |

---

## 7. LARS API Negative & Edge-Case Scenarios (`larsNegativeE2E.spec.ts`)

These tests call LARS directly with invalid or boundary payloads (e.g. missing attributes, negative amounts) in order to securely validate edge-case filtering logic.

### Invalid vs. Valid Execution Flows
In typical REST architectures, a corrupted JSON request predictably triggers an `HTTP 400 Bad Request`. **Card91's LARS gateway operates completely differently:** LARS intrinsically returns an `HTTP 200 Success` for almost every transaction attempt it receives! 
Instead of tracking external HTTP status codes natively, automation frameworks must deliberately evaluate the inner JSON block to calculate flow logic:

* **Valid Payload Tracking (`approve: true` / `code: 0000`)** 
  If mathematical parsing succeeds natively on the Card91 Core, Card91 suspends the execution and automatically dispatches a secure `validate-txn` webhook to the Partner explicitly negotiating approval authorization. **Action:** The testing suite aggressively inflates its wait window to *60 seconds* to guarantee it mathematically captures the impending webhook and strictly stress-tests the JSON schema standards via `validateTxnWebhookSchema()`.
  
* **Invalid Payload Tracking (`approve: false` / `code: 10XX-99XX`)** 
  If parsing inherently fails on the internal architecture layer natively, Card91 permanently terminates the integration attempt synchronously before making any API requests. **Action:** To correctly ensure no memory or session leaks exist in the phonepe routing tunnel, the testing suite mathematically utilizes a *10-second timeout* asserting strictly that NO webhook fires maliciously. Because they are automatically rejected, this rapid logic enables edge case checking to function blazingly fast while observing data limits.

Due to this requirement, these edge tracking tools now run **serially** natively, utilizing the central `WebhookSiteReceiver` continuously.

| # | Edge Case | Payload Tweak | Expected |
|---|-----------|---------------|----------|
| 1 | Negative amount | `amount: '-100'` | Rejected or documented |
| 2 | Zero amount | `amount: '0'` | Rejected or balance-check behavior |
| 3 | Decimal amount | `amount: '1.50'` | Accepted/rejected (documented) |
| 4 | Very large amount | `amount: '999999999'` | Rejected (insufficient balance) |
| 5 | Invalid txnType | `txnType: 'INVALID'` | Validation error |
| 6 | Invalid txnCategory | `txnCategory: 'FAKE_CATEGORY'` | Validation error |
| 7 | Empty cardId | `cardId: ''` | Card not found |
| 8 | Non-existent cardId | `cardId: 'INVALID_CARD_999'` | Card not found |
| 9 | Missing txnId | `delete txnId` | Required field error |
| 10 | Missing cardId | `delete cardId` | Required field error |
| 11 | Missing amount | `delete amount` | Required field error |
| 12 | Invalid txnDate | `txnDate: 'not-a-date'` | Rejected or ignored |
| 13 | Invalid network | `network: 'AMEX'` | Rejected or accepted |
| 14 | Empty body | `{}` | 400+ validation error |
| 15 | Special characters | `merchantName: '<script>...'` | Sanitized or rejected |
| 16 | Non-existent refTxnId | `refTxnId: 'NON_EXISTENT_TXN'` | Original txn not found |
| 17 | Invalid currencyCode | `currencyCode: '999'` | Rejected or accepted |
| 18 | Extremely long txnId | `txnId: 'A'.repeat(500)` | Field too long error |

> **Note**: These tests intentionally **document** LARS behavior rather than enforce strict pass/fail for every edge case, since Card91's LARS gateway may handle some inputs differently than expected. Each response is captured as a Playwright report attachment.

---

## 8. Sandbox Stability Strategies

### Token Recycling
The `WebhookSiteReceiver.recycleToken()` method destroys the old `webhook.site` token and creates a fresh one. This is essential when:
- The free-tier accumulates too many requests (throttling)
- Configuring a different mock response for a new test scenario

After recycling, the new URL must be **re-registered** with Card91's webhook config.

### LARS Queue Cooldown
The Card91 sandbox LARS gateway can return `5009 "Webhook call timed out"` when the same card receives rapid sequential transactions. The `larsCardCooldown()` helper adds a 10-second delay between tests to allow the gateway's internal queue to flush.

### Category-Specific Workarounds
- **MONEYADD_ACC** → May fail with `5009` or "Insufficient Pool Balance" on sandbox. Tests handle this gracefully.
- **SERVICECREATION** → Consistently `5009` on sandbox. Marked `.skip` with documentation.
- **MONEYADD_CASH** → Most reliable category for testing on sandbox.

---

## 9. Security & Optionality Validations

During testing, specific attention is given to payload formatting:
* **HMAC Signatures**: Every payload has its X-HMAC-Signature stripped and cryptographically recalculated locally by pulling the pre-set `WEBHOOK_SECRET`. The local recalculation must match Card91's signature explicitly.
* **Property Optionality**: Fields like `.mcc` (Merchant Category Code) are treated contextually. Since LARS mock requests occasionally omit the MCC, the schema assertions gracefully treat it as an optional property matching realistic integration environments.

---

## 10. Test Report Attachments Dictionary

When executing this suite, Playwright produces a detailed HTML report mapping each step. To ensure full visibility and debuggability, various custom text and JSON payloads are attached below each test.

Here is what each attachment represents (using `moneyadd-` as an example prefix):

1. **`configured-validate-txn-mock`**: The precise JSON configuration we sent to `webhook.site` instructing it on what HTTP `statusCode`, `message`, and `ncmcDeltaBalance` to return when Card91 hits it to validate the upcoming transaction.
2. **`moneyadd-balance-before-request/response`**: The raw HTTP request and response from the internal `/issuance/v1/cards/{id}` API, capturing the card's exact balance state before any LARS activity.
3. **`moneyadd-lars-request`**: The JSON payload submitted to the LARS `txn/create` endpoint simulating an offline transaction terminal triggering.
4. **`moneyadd-lars-response`**: The synchronous response from Card91's LARS gateway confirming internal validation acceptance or failure (e.g., `1016 Insufficient Balance`).
5. **`moneyadd-validate-txn-webhook`**: The actual raw JSON payload received by our simulated phonepe server on the `validate-txn` route containing the financial details of Card91's validation request.
6. **`moneyadd-validate-txn-schema`**: The output result of our structural validation script inside `payloads.ts` ensuring that Card91's payload had all expected keys (showing `{"valid": true, "missingFields": []}` if perfect).
7. **`moneyadd-notify-txn-webhook`**: The raw JSON payload received when Card91 signals the definitive, final status of the transaction on the `notify-txn` route (after parsing our mocked validation response).
8. **`moneyadd-balance-after-request/response`**: The raw HTTP request/response to the Issuance Cards API showing the card's updated balance state.
9. **`moneyadd-balance-summary`**: A concise JSON dump calculating exactly how the balance changed (`balanceBefore`, `balanceAfter`, and `actualDelta`), serving as the definitive mathematical proof of passage.

For negative tests, each test attaches:
- **`*-request`**: The exact LARS payload sent (including the invalid field)
- **`*-response`**: The LARS gateway's raw response
- **`*-result`**: A summary containing the input value, LARS status, approve flag, code, and reason
- **`*-leaked-validate-txn` / `*-validate-txn-webhook`**: Attached conditionally if webhooks prematurely bypassed LARS' internal filtering logic.
- **`*-validate-schema-check`**: Tracks formatting if an edge-case bypasses validation.

---

## 11. Running the Tests

```bash
# Run all LARS E2E tests
ENV=sb npx playwright test tests/api/phonepe/webhooks/lars-e2e/ --project=phonepe

# Run individual suites
ENV=sb npx playwright test tests/api/phonepe/webhooks/lars-e2e/larsPositiveE2E.spec.ts --project=phonepe
ENV=sb npx playwright test tests/api/phonepe/webhooks/lars-e2e/larsNegativeE2E.spec.ts --project=phonepe

# Run schema-only simulation tests (fast, no LARS)
ENV=sb npx playwright test tests/api/phonepe/webhooks/validateTxn.spec.ts --project=phonepe
ENV=sb npx playwright test tests/api/phonepe/webhooks/notifyTxn.spec.ts --project=phonepe

# Run non-financial webhook tests
ENV=sb npx playwright test tests/api/phonepe/webhooks/cardWebhook.spec.ts --project=phonepe
ENV=sb npx playwright test tests/api/phonepe/webhooks/cardActions.spec.ts --project=phonepe
```

### Prerequisites
- `DEFAULT_CARD_ID`, `DEFAULT_ORG_ID`, `DEFAULT_ORG_ADMIN_MOBILE` in `constants/phonepe/defaults.json`
- `WEBHOOK_SECRET` in defaults.json (optional — HMAC skipped if missing)
- `ENV=sb` (sandbox) or `ENV=qa`
