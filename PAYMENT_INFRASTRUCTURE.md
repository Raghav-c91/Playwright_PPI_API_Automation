# Payment Infrastructure & Testing Coverage

This document outlines the architectural payment flows modeled across the automation framework, strictly isolating how Card91 processes transactions inherently for standard issuing banks versus partner-managed infrastructures like PhonePe.

## 1. Standard Issuer Flow (Internal Processor)
**Issuers:** Indian Bank, IOB, etc.

For standard clients, Card91 manages the complete transaction authorization pipeline. A "Demo Transaction" API mimics the real-time card swipe at a merchant terminal. The transaction flows through multiple validation layers before reaching the issuing bank for final authorization.

### Architecture Flow Diagram
```mermaid
flowchart TD
    TA[Test Automation] -->|POST /issuance/v1/demoTxn| D_API[Demo Txn API]
    D_API -->|Forward Payload| IP[Issuer Processor]
    IP -->|Route Transaction| SW[Switch]
    SW -->|Forward to LARS| LARS[LARS Gateway]
    
    LARS -->|Step 1| BV[Basic Validation]
    BV -->|Step 2| RE[Rule Engine]
    RE -->|Step 3| VW[Validate Webhook]
    
    VW -->|Step 4 If Configured| WH[Partner Webhook]
    WH -->|Response: statusCode| VW
    
    VW -->|Step 5| BC[Bank Call - BIS]
    BC -->|Issuer Specific Integration| BANK[Issuing Bank]
    
    BANK -->|Authorization Response| BC
    BC -->|If Approved| LE[Ledger Entries]
    BC -->|If Declined| FAIL1[Issuer Declined]
    
    LE -->|All Ledgers Created| SUCCESS[Success Response]
    LE -->|Ledger Failure| FAIL2[Transaction Failed]
    
    SUCCESS -->|Return Path| LARS
    LARS -->|Response| SW
    SW -->|Response| IP
    IP -->|HTTP 200 Success| D_API
    D_API -.->|Final Response| TA
    
    BV -->|Validation Failed| FAIL3[Basic Validation Failed]
    RE -->|Rule Failed| FAIL4[Rule Engine Failed]
    VW -->|Webhook Declined| FAIL5[Webhook Validation Failed]
    
    style FAIL1 fill:#ff6b6b
    style FAIL2 fill:#ff6b6b
    style FAIL3 fill:#ff6b6b
    style FAIL4 fill:#ff6b6b
    style FAIL5 fill:#ff6b6b
    style SUCCESS fill:#51cf66
```

### Failure Points
| Stage | Failure Type | Result |
| --- | --- | --- |
| Basic Validation | Format/Limits/Card State | Transaction Rejected |
| Rule Engine | Business Rules Violation | Transaction Declined |
| Validate Webhook | Partner Decline (if configured) | Transaction Declined |
| Bank Call | Issuer Authorization Failure | Issuer Declined |
| Ledger Entries | Ledger Creation Failure | Transaction Failed |

**Test Coverage Integration:**
Represented via: `tests/api/indianbank/transactions/demoTransactions.spec.ts`

---

## 2. Partner-Managed Co-Brand Flow (PhonePe - NCMC Cards)
**Issuers/Partners:** PhonePe

For deeply integrated co-brand partners using NCMC (National Common Mobility Card), the transaction flow directly hits LARS, bypassing the standard entry points (Demo Txn API, Issuer Processor, Switch). NCMC cards are exclusive to PhonePe and never require bank authorization regardless of issuer.

### Key Differentiators
✅ **Direct LARS Entry** - Skips Demo Txn → Issuer Processor → Switch
✅ **No Rule Engine** - Rule engine validation is NOT present for PhonePe
✅ **No Bank Call** - NCMC cards bypass Bank Integration Service entirely
✅ **Conditional Webhook** - Validation/Notify skipped if not configured at org level

### Architecture Flow Diagram
```mermaid
flowchart TD
    TA[Test Automation] -->|POST /lars/v2/txn/create| LARS[LARS API - Direct Entry]
    
    LARS -->|Step 1| BV[Basic Validation]
    BV -->|Step 2 SKIPPED| RE[❌ Rule Engine NOT PRESENT]
    
    BV -->|Step 3 If Webhook Configured| VW[Validate Webhook]
    BV -->|If Webhook NOT Configured| SKIP[Skip Webhook Validation]
    
    VW -->|HTTP POST /validate-txn| WH[PhonePe Webhook Server]
    
    subgraph Partner System
        WH[PhonePe Webhook]
        PL[Partner Ledger & Limits]
    end
    
    WH -->|Query Balance & Limits| PL
    PL -->|Calculate ncmcDeltaBalance| WH
    WH -->|statusCode: 00/01 + Delta| VW
    
    VW -->|Step 4 SKIPPED| BC[❌ Bank Call NOT APPLICABLE for NCMC]
    SKIP -->|Direct to Ledger| LE
    
    VW -->|Webhook Approved| LE[Ledger Entries]
    VW -->|Webhook Declined| FAIL2[Webhook Validation Failed]
    
    LE -->|Apply ncmcDeltaBalance| LE
    LE -->|All Ledgers Created| SUCCESS[Success Response]
    LE -->|Ledger Failure| FAIL3[Transaction Failed]
    
    SUCCESS -->|POST /notify-txn| WH
    WH -.->|Acknowledgment| SUCCESS
    
    SUCCESS -.->|HTTP 200 Final Response| TA
    
    BV -->|Validation Failed| FAIL1[Basic Validation Failed]
    
    style RE fill:#ffd43b,stroke:#333,stroke-dasharray: 5 5
    style BC fill:#ffd43b,stroke:#333,stroke-dasharray: 5 5
    style FAIL1 fill:#ff6b6b
    style FAIL2 fill:#ff6b6b
    style FAIL3 fill:#ff6b6b
    style SUCCESS fill:#51cf66
    style SKIP fill:#74c0fc
```

### PhonePe NCMC Flow Sequence
* **Direct LARS Entry** - Test hits `/lars/v2/txn/create` (no Demo Txn/Issuer Processor/Switch)
* **Basic Validation** - Format, card state, transaction limits
* **Rule Engine** - ❌ NOT PRESENT for PhonePe flow
* **Validate Webhook** - Only if configured at org level:
  * Card91 → `POST /validate-txn` → PhonePe Webhook
  * PhonePe calculates `ncmcDeltaBalance` and returns `statusCode: 00` (approve) or `01` (decline)
  * If NOT configured → Skip entirely
* **Bank Call** - ❌ SKIPPED (NCMC cards never hit Bank Integration Service)
* **Ledger Entries** - Create ledgers using `ncmcDeltaBalance` from webhook
* **Notify Webhook** - `POST /notify-txn` to PhonePe with final transaction status
* **Success Response** - Return to test automation

### Failure Points
|                 Stage | Failure Type | Result |
| --- | --- | --- |
| Basic Validation | Format/Card State | Transaction Rejected |
| Validate Webhook | Partner Decline (`statusCode: 01`) | Transaction Declined |
| Ledger Entries   | Ledger Creation Failure          | Transaction Failed |

**Test Coverage Integration:**
Represented via: `tests/api/phonepe/webhooks/lars-e2e/larsPositiveE2E.spec.ts`
Edge Cases: `tests/api/phonepe/webhooks/lars-e2e/larsNegativeE2E.spec.ts`

---

## 3. Automation Strategy Breakdown

| Topology | API Gateway | Flow Controller | Skipped Components | Execution Pipeline | Observation Layer |
| --- | --- | --- | --- | --- | --- |
| **Standard Bank** | `/issuance/v1/demoTxn` | Card91 Core Engine | None | Demo Txn → IP → Switch → LARS → Rules → Webhook → Bank → Ledger | Direct API asserts (`demoTransactions.spec.ts`) |
| **Partner (PhonePe NCMC)** | `/lars/v2/txn/create` | Partner Webhook (if configured) | Demo Txn, IP, Switch, Rule Engine, Bank Call | LARS → Basic Validation → Webhook → Ledger | Proxy HTTP Sniffer + Schema Validations (`larsPositiveE2E.spec.ts`) |

### Advanced Testing: Webhook Impersonation
For partner programs, the E2E framework actively spawns temporary backend domains (via `WebhookSiteReceiver`) and attaches them to the sandbox routing table, essentially impersonating PhonePe servers to track and audit the final schema shapes sent by Card91 during active callback hooks (`/validate-txn` and `/notify-txn`).

---

## 4. Decision Matrix: NCMC Special Handling

```mermaid
flowchart LR
    START[Transaction Initiated] -->|Check Card Type| NCMC{NCMC Card?}
    NCMC -->|Yes - PhonePe Only| SKIP_BANK[Skip Bank Call]
    NCMC -->|No - Standard Card| BANK[Call Bank Integration]
    
    SKIP_BANK -->|Check Config| WH{Webhook Configured?}
    WH -->|Yes| VALIDATE[Call Partner Webhook]
    WH -->|No| LEDGER[Direct to Ledger]
    
    VALIDATE -->|statusCode: 00| LEDGER
    VALIDATE -->|statusCode: 01| DECLINE[Decline Transaction]
    
    BANK -->|Approved| LEDGER
    BANK -->|Declined| DECLINE
    
    LEDGER -->|Success| NOTIFY[Notify Webhook if Configured]
    LEDGER -->|Failed| DECLINE
    
    NOTIFY --> FINAL[Return Success]
    
    style NCMC fill:#fab005
    style SKIP_BANK fill:#74c0fc
    style DECLINE fill:#ff6b6b
    style FINAL fill:#51cf66
```

### Summary of Key Differences

| Aspect | Standard Issuer Flow | PhonePe NCMC Flow |
| --- | --- | --- |
| **Entry Point** | `/issuance/v1/demoTxn` | `/lars/v2/txn/create` |
| **Demo Txn API** | ✅ Required | ❌ Skipped |
| **Issuer Processor** | ✅ Required | ❌ Skipped |
| **Switch** | ✅ Required | ❌ Skipped |
| **Basic Validation** | ✅ Required | ✅ Required |
| **Rule Engine** | ✅ Required | ❌ NOT Present |
| **Validate Webhook** | ✅ If Configured | ✅ If Configured (Org Level) |
| **Bank Call (BIS)** | ✅ Required | ❌ Never Called (NCMC) |
| **Ledger Entries** | ✅ Required | ✅ Required (uses `ncmcDeltaBalance`) |
| **Notify Webhook** | ✅ If Configured | ✅ If Configured |
| **Card Type** | Standard Debit/Credit | NCMC Only |
