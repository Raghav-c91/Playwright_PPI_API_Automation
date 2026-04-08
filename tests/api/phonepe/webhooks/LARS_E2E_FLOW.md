# LARS Webhook E2E Testing: Business Logic & Test Flow

This document outlines the architecture, business logic, and testing workflow for the LARS (Local Area Recognition System) NCMC transaction integration tests within the Card91 / PhonePe sandbox environment.

## 1. Overview & Objectives

The primary goal of the LARS E2E Webhook tests is to automatically validate the integration between the Card91 Switch and a Partner’s (e.g., PhonePe) webhook endpoints.

Rather than relying on basic mock tests that only check HTTP response formatting, this test suite executes a true **end-to-end (E2E)** validation by:
1. Pushing simulated NCMC transactions via the LARS API.
2. Waiting for Card91 to correctly map that transaction and dispatch `validate-txn` and `notify-txn` webhooks over the network to the Partner.
3. Asserting that the Card91 internal core actually updates the cardholder's financial balance accurately based on the transaction type and the mocked Partner response.

## 2. Testing Architecture Setup

To intercept network-bound webhooks without needing a permanent hosting infrastructure, the framework uses an automated **Webhook Site Receiver** pattern:

* **Webhook.site Integration**: During test setup, the automation requests unique, temporary UUID URLs from `webhook.site`.
* **Registration**: The automation uses the Card91 Admin API (via an OTP/session token) to register these temporary URLs for `VALIDATE_TXN` and `TXN_NOTIFY` events on the test organization.
* **Mocked Responses**: The suite programmatically configures the `webhook.site` endpoints to automatically respond to Card91's webhooks with specific `statusCode` values (e.g., `00` for Approval, `01` for Decline).
* **Polling**: The receiver seamlessly polls the webhook site to gather the incoming requests and makes their payloads available to the Playwright assertions.

## 3. The Core Execution Flow

A typical test scenario flows logically through 5 distinct phases:

1. **Balance Check Before Transaction**: Retrieves the current, real-time balance of the physical/virtual test card using the internal `/issuance/v1/cards/{id}` API.
2. **LARS Trigger**: Pushes a transaction (e.g., `MONEYADD_CASH`, `REVERSAL`) directly to the LARS API endpoint (`/lars/v2/txn/create`).
3. **Webhook Interception**: The test waits (up to 60 seconds) for the associated webhook to be captured by `webhook.site`.
4. **Schema Validations**: 
   * HMAC signature generation is strictly verified.
   * Incoming payload schemas are scanned against expected mandatory and optional properties (e.g., `origTxnId` for Reversals, `mcc` mapping depending on initial LARS payload).
5. **Balance Check After Transaction**: Polling the Cards API once more to assert that the balance mutated correctly (e.g. `+1` for load, `-1` for reversal) according to Card91's processing rules.

## 4. Supported Scenarios & Execution Quirks

The suite is constructed using Playwright's `test.describe.serial` grouping because some scenarios (like Reversals) inherently rely on the `txnId` generated in earlier scenarios.

### A. `MONEYADD_CASH` (Load Approval)
* Tests the standard wallet top-up flow. 
* Triggers both `validate-txn` (which we map into a `00` response) and `notify-txn` in success.
* **Expected Result:** Payload schema validates successfully; the card balance strictly increases according to the *transaction amount* (and intelligently ignores custom `ncmcDeltaBalance` properties for financial operations).

### B. `REVERSAL` (Load Undo)
* Refers to the original `MONEYADD_CASH` transaction ID.
* Card91 natively **does not fire `validate-txn`** for Reversals. It immediately processes the reversal and only alerts via the `notify-txn` route.
* **Expected Result:** The incoming `notify-txn` payload exhibits Reversal-specific schema keys (like `origTxnId`). The card balance correctly decreases by the exact transaction amount.

### C. `OFFLINE_BALANCE_CHECK` 
* Designed to push an NCMC delta balance adjustment.
* **Sandbox Stability**: This scenario previously suffered from `5009 Webhook call timed out` errors. This was mitigated by adding a cooldown before the LARS call to let the backend settle.
* **Expected Result**: Card balance adjusts correctly by the `ncmcDeltaBalance` amount specified in the mock response.

### D. `MONEYADD_CASH` (Decline Flow)
* Simulates pushing a load that is explicitly declined by the Partner webhook. The framework configures `webhook.site` to output a `statusCode: "01"`.
* **Reliability Fixes**:
    1. **Token Recycling**: Fresh `webhook.site` tokens are generated and re-registered with Card91 before this test to prevent throttling.
    2. **Cooldown**: A 10-second delay is added before triggering LARS to ensure the Sandbox internal queue is flushed.
    3. **Category Choice**: Switched from `MONEYADD_ACC` to `MONEYADD_CASH` to bypass internal Sandbox "Insufficient Balance" errors on the pool account.
* **Expected Result**: Webhook validation completes with status `01`; `notify-txn` confirms failure; card balance remains completely unchanged.

## 5. Security & Optionality Validations

During testing, specific attention is given to payload formatting:
* **HMAC Signatures**: Every payload has its X-HMAC-Signature stripped and cryptographically recalculated locally by pulling the pre-set `WEBHOOK_SECRET`. The local recalculation must match Card91's signature explicitly.
* **Property Optionality**: Fields like `.mcc` (Merchant Category Code) are treated contextually. Since LARS mock requests occasionally omit the MCC, the schema assertions gracefully treat it as an optional property matching realistic integration environments.

## 6. Test Report Attachments Dictionary

When executing this suite, Playwright produces a detailed HTML report mapping each step. To ensure full visibility and debuggability, various custom text and JSON payloads are attached below each test.

Here is what each attachment represents (using `moneyadd-` as an example prefix):

1. **`configured-validate-txn-mock`**: The precise JSON configuration we sent to `webhook.site` instructing it on what HTTP `statusCode`, `message`, and `ncmcDeltaBalance` to return when Card91 hits it to validate the upcoming transaction.
2. **`moneyadd-balance-before-request/response`**: The raw HTTP request and response from the internal `/issuance/v1/cards/{id}` API, capturing the card's exact balance state before any LARS activity.
3. **`moneyadd-lars-request`**: The JSON payload submitted to the LARS `txn/create` endpoint simulating an offline offline transaction terminal triggering.
4. **`moneyadd-lars-response`**: The synchronous response from Card91's LARS gateway confirming internal validation acceptance or failure (e.g., `1016 Insufficient Balance`).
5. **`moneyadd-validate-txn-webhook`**: The actual raw JSON payload received by our simulated phonepe server on the `validate-txn` route containing the financial details of Card91's validation request.
6. **`moneyadd-validate-txn-schema`**: The output result of our structural validation script inside `payloads.ts` ensuring that Card91's payload had all expected keys (showing `{"valid": true, "missingFields": []}` if perfect).
7. **`moneyadd-notify-txn-webhook`**: The raw JSON payload received when Card91 signals the definitive, final status of the transaction on the `notify-txn` route (after parsing our mocked validation response).
8. **`moneyadd-balance-after-request/response`**: The raw HTTP request/response to the Issuance Cards API showing the card's updated balance state.
9. **`moneyadd-balance-summary`**: A concise JSON dump calculating exactly how the balance changed (`balanceBefore`, `balanceAfter`, and `actualDelta`), serving as the definitive mathematical proof of passage.
