# PhonePe Business API — Test Guide

## Overview

All PhonePe tests live under `tests/api/phonepe/` and run under the **`phonepe` Playwright project**, which routes to the PhonePe-specific base URL (`https://ppi-api.ppsb.card91.in/` on `sb`).

Test state is shared across runs via `constants/phonepe/defaults.json`. Positive suites must run **in order** and with `--workers=1`.

---

## Playwright Project Routing

| Project | Matches | Base URL (sb) |
|---------|---------|---------------|
| `default` | Everything outside `phonepe/` | `https://ppi-api.sb.card91.in/` |
| `phonepe` | `**/phonepe/**/*.spec.ts` | `https://ppi-api.ppsb.card91.in/` |

PhonePe specs are automatically picked up by the `phonepe` project only — no `--project` flag needed.

---

## Execution Sequence (Positive Suites)

Run these **in order** with `--workers=1`. Each phase writes values to `defaults.json` that the next phase depends on.

---

### Phase 1 — Org Setup *(one-time per env)*

```bash
ENV=sb npx playwright test tests/api/phonepe/orgs/orgs.spec.ts
```

**Writes to `defaults.json`:**
- `DEFAULT_ORG_ID`
- `DEFAULT_CARD_PROGRAM_ID`
- `DEFAULT_API_KEY`
- `DEFAULT_API_SECRET_KEY`
- `DEFAULT_ORG_ADMIN_MOBILE`

**Tests (5):**
| # | Test |
|---|------|
| 1 | should save PhonePe org details successfully |
| 2 | should approve PhonePe org successfully |
| 3 | should create card program for PhonePe org successfully |
| 4 | should approve card program successfully |
| 5 | should generate business API credentials |

---

### Phase 2 — Inventory *(get a fresh unmapped kit)*

```bash
ENV=sb npx playwright test tests/api/phonepe/business/instakitInventory.spec.ts
```

**Depends on:** Phase 1 (`DEFAULT_ORG_ADMIN_MOBILE`, `DEFAULT_CARD_PROGRAM_ID`)

**Writes to `defaults.json`:**
- `DEFAULT_KIT_NUMBER`
- `DEFAULT_KIT_LAST4`

**Tests (5):**
| # | Test |
|---|------|
| 1 | Positive : should fetch addresses and reuse existing, or note that none exist |
| 2 | Positive : should add a business address for inventory (if not already present) |
| 3 | Positive : should place an instakit inventory request |
| 4 | Positive : should list all inventory requests for the card program |
| 5 | Positive : should poll inventory by ID until APPROVED and save a kit to defaults |

---

### Phase 3 — Card Issuance *(map the kit, create a card)*

```bash
ENV=sb npx playwright test tests/api/phonepe/business/cardIssuance.spec.ts
```

**Depends on:** Phase 2 (needs a fresh unmapped `DEFAULT_KIT_NUMBER` / `DEFAULT_KIT_LAST4`)

**Writes to `defaults.json`:**
- `DEFAULT_CARD_ID`
- `DEFAULT_EXT_CUSTOMER_REF_NO`
- `DEFAULT_EXT_CARD_REF_NO`

**Tests (2):**
| # | Test |
|---|------|
| 1 | Positive : should issue an Instakit card (create customer + map kit) |
| 2 | Positive : should issue a Personalised card (create customer + card) |

> **Note:** If the instakit test returns 400 (kit already mapped), re-run Phase 2 first to get a fresh kit.

---

### Phase 4 — Card Details *(read-only)*

```bash
ENV=sb npx playwright test tests/api/phonepe/business/cardDetails.spec.ts
```

**Depends on:** Phase 3 (`DEFAULT_CARD_ID`, `DEFAULT_EXT_CUSTOMER_REF_NO`)

**Tests (2):**
| # | Test |
|---|------|
| 1 | Positive : should get customer status and all cards by extCustomerRefNo |
| 2 | Positive : should get card details by cardId |

---

### Phase 5 — Card Programs *(read-only)*

```bash
ENV=sb npx playwright test tests/api/phonepe/business/cardPrograms.spec.ts
```

**Depends on:** Phase 1 (`DEFAULT_ORG_ID`)

**Tests (2):**
| # | Test |
|---|------|
| 1 | Positive : get card programs — should return all card programs for the org |
| 2 | Positive : get card programs — each program has required fields |

---

### Phase 6 — Card Actions *(lock / unlock / block)*

```bash
ENV=sb npx playwright test tests/api/phonepe/business/cardActions.spec.ts
```

**Depends on:** Phase 3 (`DEFAULT_CARD_ID`, `DEFAULT_KIT_NUMBER`)

**Card lifecycle:**
- `DEFAULT_CARD_ID` → lock → lock-again (208) → **unlock** → left **ACTIVE** ✅
- `throwawayCardId` (fresh personalised card) → block → block-again → **BLOCKED** (discarded)

**Tests (7):**
| # | Test |
|---|------|
| 1 | Positive : validate kit — unmapped kit returns status 0000 |
| 2 | Positive : validate kit — already-mapped kit returns status 0011 |
| 3 | Positive : lock card — should lock card successfully |
| 4 | Positive : lock card — locking already-locked card returns status 0022 |
| 5 | Positive : unlock card — should unlock card successfully |
| 6 | Positive : block card — should permanently block throwaway card with reason LOST |
| 7 | Positive : block card — blocking already-blocked card returns status 0022 |

> **Note:** Block tests (6–7) use a throwaway personalised card issued in `beforeAll`. `DEFAULT_CARD_ID` is never permanently blocked. If the throwaway card is still in `CREATED/PRINTING` state, block tests skip gracefully.

---

### Phase 7 — Webhooks

Webhook tests use **webhook.site** as the hosted receiver (no local server or tunnel).
Each spec creates its own webhook.site tokens, registers the URLs with Card91 via the API,
and either triggers real card actions (card-status) or simulates webhook payloads by POSTing
to the same URLs. **No manual dashboard configuration** is required.

#### Request / Response / Received attachments

Every webhook test attaches three artifacts to the HTML report for debugging:

| Attachment | Description |
|------------|-------------|
| **`*-request (Card91 → PhonePe)`** | Payload sent to the webhook URL (what Card91 sends, or what we simulate). |
| **`*-response (PhonePe → Card91)`** | Response body our system returns (e.g. `{ statusCode: '00' }` for approve). |
| **`*-received (webhook.site capture)`** | The event payload as captured by webhook.site. |

Names vary by route: `validate-txn-*`, `notify-txn-*`, `card-status-*`.

#### What is `WEBHOOK_SECRET`?

When Card91 registers a webhook for your org, they generate a private secret key and share
it with you out-of-band (e.g. over email or Slack). Card91 uses this secret to sign every
outgoing webhook payload with HMAC-SHA256 and puts the hex digest in the
`x-c91-signature-sha256` request header. Your webhook receiver recomputes
`HMAC-SHA256(rawBody, secret)` and compares it to the header value — if they match, the
payload is authentic and hasn't been tampered with. Set `WEBHOOK_SECRET` in
`constants/phonepe/defaults.json` to whatever key Card91 shares with you.

If Card91 has not yet provided a secret, leave `WEBHOOK_SECRET` as `""`. HMAC checks
will be skipped and all events will be captured normally.

#### Webhook Registration API

Card91 exposes a REST endpoint to register webhooks programmatically:

```
POST /issuance/v1/orgs/{orgId}/webhooks
Authorization: Bearer <admin-login-token>

{
  "webhooks": [
    { "url": "https://webhook.site/<uuid>", "type": "CARD_EVENTS" },
    { "url": "https://webhook.site/<uuid>", "type": "VALIDATE_TXN" },
    { "url": "https://webhook.site/<uuid>", "type": "TXN_NOTIFY" }
  ]
}
```

`PhonePeBusinessApi.registerWebhooks()` wraps this endpoint. Each webhook spec
calls it automatically in `beforeAll` after creating webhook.site tokens.

**Depends on:** Phase 3 (`DEFAULT_CARD_ID`, `DEFAULT_ORG_ADMIN_MOBILE`); Phase 1 (`DEFAULT_ORG_ID`) for registration.

#### Phase 7a — Webhook Setup (optional standalone)

Run this standalone to register all three URLs in one go and verify they persist:

```bash
ENV=sb npx playwright test tests/api/phonepe/webhooks/setup.spec.ts --project=phonepe
```

**Tests (5):**
| # | Test |
|---|------|
| 1 | Positive : register webhook — CARD_EVENTS URL registered successfully |
| 2 | Positive : register webhook — VALIDATE_TXN URL registered successfully |
| 3 | Positive : register webhook — TXN_NOTIFY URL registered successfully |
| 4 | Positive : register webhook — all three types registered in single call |
| 5 | Positive : get webhooks — returns all registered webhook URLs for the org |

#### Phase 7b — Card Status Webhooks (Non-Financial)

```bash
ENV=sb npx playwright test tests/api/phonepe/webhooks/cardWebhook.spec.ts --project=phonepe
```

Issues cards via the extp API and validates the resulting card-status webhook events.
Auto-registers `CARD_EVENTS` webhook in `beforeAll`.

**Tests (3):**
| # | Test |
|---|------|
| 1 | Positive : card creation webhook — should receive CREATED event after instakit issuance |
| 2 | Positive : card activation webhook — should receive ACTIVATED event after card activation |
| 3 | Positive : HMAC validation — card webhook signature matches expected HMAC-SHA256 |

#### Phase 7c — Validate Transaction Webhooks (Financial — Real-Time)

```bash
ENV=sb npx playwright test tests/api/phonepe/webhooks/validateTxn.spec.ts --project=phonepe
```

Simulates validate-txn webhooks by POSTing sample payloads to webhook.site. Configures
approve/reject response via `setValidateTxnResponse()`. Validates payload schema and
category-specific fields. Auto-registers `VALIDATE_TXN` webhook in `beforeAll`.

**Tests (4):**
| # | Test |
|---|------|
| 1 | Positive : validate txn — MONEYADD_CASH payload has valid mandatory fields |
| 2 | Positive : validate txn — MONEYADD_ACC payload — respond with statusCode 01 (no balance) |
| 3 | Positive : validate txn — OFFLINE_BALANCE_CHECK responds with ncmcDeltaBalance |
| 4 | Positive : validate txn — merchant and amount fields are well-formed |

#### Phase 7d — Notify Transaction Webhooks (Financial — Post-Transaction)

```bash
ENV=sb npx playwright test tests/api/phonepe/webhooks/notifyTxn.spec.ts --project=phonepe
```

Simulates notify-txn webhooks by POSTing sample payloads to webhook.site. Validates
SUCCESS, FAILED, and REVERSAL payload schema and failure/reversal fields.
Auto-registers `VALIDATE_TXN` + `TXN_NOTIFY` webhooks in `beforeAll`.

**Tests (4):**
| # | Test |
|---|------|
| 1 | Positive : notify txn — SUCCESS payload has valid schema and txnStatus |
| 2 | Positive : notify txn — FAILED payload has failureCode and failureReason |
| 3 | Positive : notify txn — REVERSAL payload has origTxnId and origTxnRRN |
| 4 | Positive : notify txn — failureCode maps to documented failureReason |

#### Phase 7e — NCMC Webhook Payloads

```bash
ENV=sb npx playwright test tests/api/phonepe/webhooks/ncmcWebhook.spec.ts --project=phonepe
```

Validates NCMC-specific webhook payloads: SERVICECREATION, OFFLINE_BALANCE_CHECK,
MONEYADD_CASH, and MONEYADD_ACC — both success and failure variants.
Auto-registers `VALIDATE_TXN` + `TXN_NOTIFY` webhooks in `beforeAll`.

**Tests (8):**
| # | Test |
|---|------|
| 1 | Positive : NCMC — SERVICECREATION success webhook has valid schema |
| 2 | Positive : NCMC — SERVICECREATION failure webhook contains failureCode |
| 3 | Positive : NCMC — OFFLINE_BALANCE_CHECK success webhook has amount 0.00 |
| 4 | Positive : NCMC — OFFLINE_BALANCE_CHECK failure webhook contains failure fields |
| 5 | Positive : NCMC — MONEYADD_CASH success webhook has valid amount |
| 6 | Positive : NCMC — MONEYADD_CASH failure webhook contains failure fields |
| 7 | Positive : NCMC — MONEYADD_ACC success webhook has valid amount |
| 8 | Positive : NCMC — MONEYADD_ACC failure webhook contains failure fields |

#### Phase 7f — Card Action Webhooks (LOCKED / UNLOCKED / BLOCKED)

```bash
ENV=sb npx playwright test tests/api/phonepe/webhooks/cardActions.spec.ts --project=phonepe
```

Triggers lock / unlock / block via the business API and validates the corresponding
CARD_EVENTS webhooks received at webhook.site. Auto-registers `CARD_EVENTS` in `beforeAll`.
Uses `DEFAULT_CARD_ID` for lock/unlock (left ACTIVE) and a throwaway card for block.

**Tests (4):**
| # | Test |
|---|------|
| 1 | Positive : card lock webhook — should receive LOCKED event after locking card |
| 2 | Positive : card unlock webhook — should receive UNLOCKED event after unlocking card |
| 3 | Positive : card block webhook — should receive BLOCKED event after permanently blocking throwaway card |
| 4 | Positive : card lock webhook — re-locking already-locked card still fires LOCKED webhook |

---

## Run Everything End-to-End

```bash
ENV=sb npx playwright test \
  tests/api/phonepe/orgs/orgs.spec.ts \
  tests/api/phonepe/business/instakitInventory.spec.ts \
  tests/api/phonepe/business/cardIssuance.spec.ts \
  tests/api/phonepe/business/cardDetails.spec.ts \
  tests/api/phonepe/business/cardPrograms.spec.ts \
  tests/api/phonepe/business/cardActions.spec.ts \
  --workers=1
```

**Total positive tests: 23**

---

## Dependency Map

```
orgs.spec.ts  (Phase 1)
    │
    ├── instakitInventory.spec.ts  (Phase 2)
    │       └── cardIssuance.spec.ts  (Phase 3)
    │               ├── cardDetails.spec.ts  (Phase 4)
    │               ├── cardActions.spec.ts  (Phase 6)
    │               └── webhooks/  (Phase 7 — needs DEFAULT_CARD_ID + WEBHOOK_SECRET)
    │                       ├── setup.spec.ts         (7a — optional standalone setup)
    │                       ├── cardWebhook.spec.ts   (7b)
    │                       ├── validateTxn.spec.ts   (7c)
    │                       ├── notifyTxn.spec.ts     (7d)
    │                       ├── ncmcWebhook.spec.ts   (7e)
    │                       ├── cardActions.spec.ts   (7f)
    │                       └── negative.spec.ts      (webhook negative — invalid payloads)
    │
    └── cardPrograms.spec.ts  (Phase 5 — only needs DEFAULT_ORG_ID)
```

---

## Negative & Edge Case Suites

These are **independent** — no data dependencies, no ordering requirement. Can run at any time, in any order.

```bash
ENV=sb npx playwright test \
  tests/api/phonepe/business/cardActions.negative.spec.ts \
  tests/api/phonepe/business/cardPrograms.negative.spec.ts \
  tests/api/phonepe/business/cardDetails.negative.spec.ts \
  tests/api/phonepe/business/cardIssuance.negative.spec.ts \
  tests/api/phonepe/business/instakitInventory.negative.spec.ts \
  tests/api/phonepe/webhooks/negative.spec.ts
```

**Total negative/edge case tests: 195**

---

### `cardActions.negative.spec.ts` — 55 tests

**Validate Kit (Step 2) — 17 tests**
| Test |
|------|
| Negative : validate kit — missing kitNumber |
| Negative : validate kit — missing last4Digits |
| Negative : validate kit — empty request body |
| Negative : validate kit — non-existent kitNumber |
| Negative : validate kit — kitNumber exceeds max 12 chars |
| Negative : validate kit — last4Digits exceeds max 4 chars |
| Negative : validate kit — last4Digits too short (3 chars) |
| Negative : validate kit — last4Digits non-numeric |
| Negative : validate kit — no authorization header (401) |
| Negative : validate kit — invalid token (401) |
| Negative : validate kit — kitNumber with special characters |
| Negative : validate kit — kitNumber as empty string |
| Negative : validate kit — last4Digits as empty string |
| Negative : validate kit — kitNumber as null |
| Negative : validate kit — last4Digits as null |
| Negative : validate kit — last4Digits with special characters |
| Negative : validate kit — last4Digits mismatch on valid kitNumber |

**Lock / Unlock Card (Step 5) — 13 tests**
| Test |
|------|
| Negative : lock card — missing cardId |
| Negative : lock card — missing lock field |
| Negative : lock card — invalid cardId (non-existent) |
| Negative : lock card — lock field as string instead of boolean |
| Negative : lock card — empty request body |
| Negative : lock card — no authorization header (401) |
| Negative : lock card — invalid token (401) |
| Negative : lock card — cardId as null |
| Negative : lock card — cardId as empty string |
| Negative : lock card — lock field as null |
| Negative : lock card — lock field as integer (1) |
| Negative : lock card — cardId with special characters |
| Negative : lock card — very long cardId (100 chars) |

**Block Card (Step 6) — 15 tests**
| Test |
|------|
| Negative : block card — missing cardId |
| Negative : block card — missing reason |
| Negative : block card — invalid reason value |
| Negative : block card — invalid cardId (non-existent) |
| Negative : block card — empty request body |
| Negative : block card — no authorization header (401) |
| Negative : block card — invalid token (401) |
| Negative : block card — reason as lowercase (lost) |
| Negative : block card — reason as empty string |
| Negative : block card — reason as null |
| Negative : block card — cardId as null |
| Negative : block card — cardId as empty string |
| Negative : block card — cardId with special characters |
| Negative : block card — very long cardId (100 chars) |
| Negative : block card — reason with numeric value |

**Get Card Programs (Step 7) — 10 tests**
| Test |
|------|
| Negative : get card programs — invalid orgId |
| Negative : get card programs — non-existent orgId |
| Negative : get card programs — orgId belonging to different issuer |
| Negative : get card programs — empty orgId |
| Negative : get card programs — no authorization header (401) |
| Negative : get card programs — invalid token (401) |
| Negative : get card programs — orgId with special characters |
| Negative : get card programs — very long orgId (200 chars) |
| Negative : get card programs — SQL injection in orgId |
| Negative : get card programs — orgId as whitespace only |

---

### `cardDetails.negative.spec.ts` — 18 tests

**Get Customer Status (Step 3) — 9 tests**
| Test |
|------|
| Negative : get customer status — non-existent extCustomerRefNo |
| Negative : get customer status — empty extCustomerRefNo |
| Negative : get customer status — special characters in extCustomerRefNo |
| Negative : get customer status — very long extCustomerRefNo (100 chars) |
| Negative : get customer status — no authorization header (401) |
| Negative : get customer status — invalid token (401) |
| Negative : get customer status — extCustomerRefNo exceeds max 30 chars |
| Negative : get customer status — SQL injection in extCustomerRefNo |
| Negative : get customer status — whitespace only extCustomerRefNo |

**Get Card Details (Step 4) — 9 tests**
| Test |
|------|
| Negative : get card details — non-existent cardId |
| Negative : get card details — completely invalid cardId format |
| Negative : get card details — empty cardId |
| Negative : get card details — special characters in cardId |
| Negative : get card details — very long cardId (100 chars) |
| Negative : get card details — no authorization header (401) |
| Negative : get card details — invalid token (401) |
| Negative : get card details — SQL injection in cardId |
| Negative : get card details — whitespace only cardId |

---

### `cardIssuance.negative.spec.ts` — 58 tests

**Instakit Issuance (Step 1 — Option A) — 21 tests**
| Test |
|------|
| Negative : instakit — missing kitNumber |
| Negative : instakit — missing last4Digits |
| Negative : instakit — missing extCardRefNo |
| Negative : instakit — missing extCustomerRefNo |
| Negative : instakit — empty request body |
| Negative : instakit — invalid kitNumber (non-existent) |
| Negative : instakit — last4Digits mismatch with kitNumber |
| Negative : instakit — last4Digits exceeds max length (5 chars) |
| Negative : instakit — extCardRefNo exceeds max length (31 chars) |
| Negative : instakit — extCustomerRefNo exceeds max length (31 chars) |
| Negative : instakit — no authorization header (401) |
| Negative : instakit — invalid token (401) |
| Negative : instakit — kitNumber exceeds max 12 chars |
| Negative : instakit — kitNumber with special characters |
| Negative : instakit — last4Digits non-numeric |
| Negative : instakit — last4Digits too short (3 chars) |
| Negative : instakit — null kitNumber |
| Negative : instakit — null last4Digits |
| Negative : instakit — extCardRefNo as empty string |
| Negative : instakit — extCustomerRefNo as empty string |
| Negative : instakit — name exceeds max 200 chars |

**Personalised Card Issuance (Step 1 — Option B) — 37 tests**
| Test |
|------|
| Negative : personalized card — missing cardProgramId |
| Negative : personalized card — invalid cardProgramId |
| Negative : personalized card — missing name |
| Negative : personalized card — missing nameOnCard |
| Negative : personalized card — nameOnCard exceeds max 20 chars ⚠️ |
| Negative : personalized card — missing extCardRefNo |
| Negative : personalized card — missing extCustomerRefNo |
| Negative : personalized card — missing addresses object |
| Negative : personalized card — address missing pincode |
| Negative : personalized card — invalid pincode (3 digits) |
| Negative : personalized card — invalid countryISOCode |
| Negative : personalized card — empty request body |
| Negative : personalized card — no authorization header (401) |
| Negative : personalized card — name exceeds max 200 chars |
| Negative : personalized card — address1 too short (1 char, min 2) |
| Negative : personalized card — address1 exceeds max 40 chars |
| Negative : personalized card — invalid token (401) |
| Negative : personalized card — invalid addressType |
| Negative : personalized card — address missing address1 |
| Negative : personalized card — address missing address2 |
| Negative : personalized card — address missing city |
| Negative : personalized card — address missing state |
| Negative : personalized card — address missing countryISOCode |
| Negative : personalized card — address2 too short (1 char, min 2) |
| Negative : personalized card — address2 exceeds max 40 chars |
| Negative : personalized card — city too short (1 char, min 2) |
| Negative : personalized card — city exceeds max 40 chars |
| Negative : personalized card — state too short (1 char, min 2) |
| Negative : personalized card — state exceeds max 40 chars |
| Negative : personalized card — countryISOCode too short (1 char) |
| Negative : personalized card — pincode non-numeric |
| Negative : personalized card — pincode exceeds max 6 chars |
| Negative : personalized card — extCardRefNo exceeds max 30 chars |
| Negative : personalized card — extCustomerRefNo exceeds max 30 chars |
| Negative : personalized card — null cardProgramId |
| Negative : personalized card — null name |
| Negative : personalized card — null nameOnCard |

> ⚠️ `nameOnCard exceeds max 20 chars` — API does not enforce the documented 20-char limit. This test will **fail** as a known API/doc mismatch until the server enforces validation.

---

### `instakitInventory.negative.spec.ts` — 59 tests

**Add Address (Step 11) — 17 tests**
| Test |
|------|
| Negative : add address — missing address1 |
| Negative : add address — missing address2 |
| Negative : add address — missing city |
| Negative : add address — missing state |
| Negative : add address — missing pinCode |
| Negative : add address — missing countryISOCode |
| Negative : add address — address1 too short (1 char, min 2) |
| Negative : add address — address1 exceeds max 40 chars |
| Negative : add address — pinCode exceeds 6 digits |
| Negative : add address — invalid countryISOCode (4 chars) |
| Negative : add address — empty request body |
| Negative : add address — no authorization header (401) |
| Negative : add address — invalid token (401) |
| Negative : add address — missing addressType |
| Negative : add address — invalid addressType |
| Negative : add address — address2 too short (1 char, min 2) |
| Negative : add address — address2 exceeds max 40 chars |
| Negative : add address — city too short (1 char, min 2) |
| Negative : add address — city exceeds max 40 chars |
| Negative : add address — state too short (1 char, min 2) |
| Negative : add address — state exceeds max 40 chars |
| Negative : add address — pinCode non-numeric |
| Negative : add address — landmark too short (1 char, min 2) |
| Negative : add address — landmark exceeds max 40 chars |
| Negative : add address — null address1 |
| Negative : add address — pinCode too short (3 digits, min 6) |

**List Addresses (Step 12) — 2 tests**
| Test |
|------|
| Negative : list addresses — no authorization header (401) |
| Negative : list addresses — invalid token (401) |

**Create Inventory (Step 8) — 14 tests**
| Test |
|------|
| Negative : create inventory — missing cardProgramId |
| Negative : create inventory — invalid cardProgramId |
| Negative : create inventory — missing numberOfKits |
| Negative : create inventory — numberOfKits = 0 |
| Negative : create inventory — negative numberOfKits |
| Negative : create inventory — missing addressId |
| Negative : create inventory — invalid addressId |
| Negative : create inventory — empty request body |
| Negative : create inventory — no authorization header (401) |
| Negative : create inventory — invalid token (401) |
| Negative : create inventory — numberOfKits as string |
| Negative : create inventory — numberOfKits as null |
| Negative : create inventory — addressId as empty string |
| Negative : create inventory — missing orderReferenceId |

**Get Inventory by ID (Step 9) — 6 tests**
| Test |
|------|
| Negative : get inventory — invalid inventoryId |
| Negative : get inventory — non-existent inventoryId |
| Negative : get inventory — no authorization header (401) |
| Negative : get inventory — invalid token (401) |
| Negative : get inventory — empty inventoryId |
| Negative : get inventory — inventoryId with special characters |

**Get Inventory by Reference (Step 9) — 5 tests**
| Test |
|------|
| Negative : get inventory by reference — invalid orderReferenceId |
| Negative : get inventory by reference — non-existent orderReferenceId |
| Negative : get inventory by reference — empty orderReferenceId |
| Negative : get inventory by reference — no authorization header (401) |
| Negative : get inventory by reference — invalid token (401) |

**List Inventory by Card Program (Step 10) — 6 tests**
| Test |
|------|
| Negative : list inventory — invalid cardProgramId |
| Negative : list inventory — no authorization header (401) |
| Negative : list inventory — invalid token (401) |
| Negative : list inventory — non-existent cardProgramId |
| Negative : list inventory — empty cardProgramId |
| Negative : list inventory — cardProgramId with special characters |

---

### `webhooks/negative.spec.ts` — 5 tests

Webhook payload validation: invalid or incomplete payloads; schema and reversal/failure field checks. Uses webhook.site; each test attaches request, response, and received.

| Test |
|------|
| Negative : validate txn — payload missing txnId fails schema validation |
| Negative : validate txn — payload missing amount fails schema validation |
| Negative : notify txn — payload missing txnCategory fails schema validation |
| Negative : notify txn — REVERSAL without origTxnId/origTxnRRN fails reversal validation |
| Negative : notify txn — FAILED without failureCode/failureReason fails failure validation |

---

## Key Rules

| Rule | Reason |
|------|--------|
| Always run `instakitInventory.spec.ts` before `cardIssuance.spec.ts` | Kit number is single-use — once mapped it can't be reused |
| `--workers=1` is mandatory for positive suites | Tests are serial and share `defaults.json` state |
| `cardActions.spec.ts` always leaves `DEFAULT_CARD_ID` **ACTIVE** | Lock → unlock cycle restores card state; safe to re-run |
| Block tests use a throwaway personalised card | `DEFAULT_CARD_ID` is never permanently blocked |
| Negative suites are fully independent | Use invalid/random data; write nothing to `defaults.json` |
| Phase 1 (`orgs.spec.ts`) is one-time per env | Re-run only if org/card program IDs change |
| Webhook tests require `WEBHOOK_SECRET` in `defaults.json` | HMAC-SHA256 signature validation needs the key from Card91; leave `""` to skip HMAC checks |
| Webhook tests use **webhook.site** (no local server) | Each spec creates tokens, registers URLs with Card91, and simulates or receives events |
| Webhook URLs are auto-registered via Card91 API in each spec's `beforeAll` | `PhonePeBusinessApi.registerWebhooks()` handles registration — no manual dashboard step needed |
| Run `setup.spec.ts` standalone to pre-register all three webhook types | Useful for debugging or when running specs individually without auto-registration |
| Every webhook test attaches request / response / received to the report | See Phase 7 "Request / Response / Received attachments" for naming and meaning |

---

## Test Count Summary

| Suite | Type | Tests |
|-------|------|-------|
| `orgs.spec.ts` | Positive | 5 |
| `instakitInventory.spec.ts` | Positive | 5 |
| `cardIssuance.spec.ts` | Positive | 2 |
| `cardDetails.spec.ts` | Positive | 2 |
| `cardPrograms.spec.ts` | Positive | 2 |
| `cardActions.spec.ts` | Positive | 7 |
| `webhooks/setup.spec.ts` | Positive (Webhook) | 5 |
| `webhooks/cardWebhook.spec.ts` | Positive (Webhook) | 3 |
| `webhooks/validateTxn.spec.ts` | Positive (Webhook) | 4 |
| `webhooks/notifyTxn.spec.ts` | Positive (Webhook) | 4 |
| `webhooks/ncmcWebhook.spec.ts` | Positive (Webhook) | 8 |
| `webhooks/cardActions.spec.ts` | Positive (Webhook) | 4 |
| `webhooks/negative.spec.ts` | Negative (Webhook) | 5 |
| `cardActions.negative.spec.ts` | Negative | 55 |
| `cardDetails.negative.spec.ts` | Negative | 18 |
| `cardIssuance.negative.spec.ts` | Negative | 58 |
| `instakitInventory.negative.spec.ts` | Negative | 59 |
| **Total** | | **246** |
