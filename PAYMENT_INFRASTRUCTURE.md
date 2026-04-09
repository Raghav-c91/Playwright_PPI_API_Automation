# Payment Infrastructure & Testing Coverage

This document outlines the architectural payment flows modeled across the automation framework, strictly isolating how Card91 processes transactions inherently for standard issuing banks versus partner-managed infrastructures like PhonePe.

## 1. Standard Issuer Flow (Internal Processor)
**Issuers:** Indian Bank, IOB, etc.

For standard clients, Card91 manages the core ledger mathematically. A "Demo Transaction" API mimics the real-time card swipe at a merchant terminal. Because Card91 manages the financial logic internally, the transaction validates limits, debits standard buckets, and verifies states **natively without calling external webhooks.**

### Architecture Flow Diagram
```mermaid
flowchart TD
    TA[Test Automation] -->|POST /issuance/v1/demoTxn| D_API[Demo Txn API]
    D_API -->|Forward Payload| IP[Issuer Processor]
    IP -->|Pre-auth Limits| SW[Switch]
    SW -->|Route Mapping| LARS[LARS Gateway]
    LARS -->|Bank settlement| BIS[Bank Integration Service]
    
    subgraph Card91 Internal Network
        IP
        SW
        LARS
        BIS
    end
    
    BIS -.->|HTTP 200 Authorized| TA
```
**Test Coverage Integration:** 
* Represented via: `tests/api/indianbank/transactions/demoTransactions.spec.ts`

---

## 2. Partner-Managed Co-Brand Flow (PhonePe)
**Issuers/Partners:** PhonePe

For deeply integrated co-brand partners, Card91 delegates authorization limits explicitly to the partner. Here, a mock transaction is fired into LARS directly via our API framework. Card91 suspends the transaction internally and **mathematically offloads validation** by firing active HTTP signatures out to the Partner's registered Webhook endpoints.
The partner's return payload (e.g., `00` vs `01` decline and `ncmcDeltaBalance`) explicitly dictates if Card91 finalizes or reverts the balance ledger.

### Architecture Flow Diagram
```mermaid
flowchart TD
    TA[Test Automation] -->|POST /lars/v2/txn/create| LARS[LARS API]
    LARS -->|Lock transaction & suspend| Core[Card91 Core Engine]
    
    subgraph Card91 Execution Network
        LARS
        Core
    end
    
    subgraph Partner System
        Web[PhonePe Webhook Servers]
        Lim[Authorization & Balance Ledger]
    end
    
    Core -->|POST /validate-txn| Web
    Web -->|Propagate validation| Lim
    Lim -->|Calculate approval limits & Delta| Web
    Web -->|HTTP 200 statusCode: 00| Core
    
    Core -->|Unlock & apply physical balance mutation natively| Core
    Core -->|POST /notify-txn| Web
    
    Core -.->|Finalize Sandbox Sync| TA
```

**Test Coverage Integration:** 
* Represented via: `tests/api/phonepe/webhooks/lars-e2e/larsPositiveE2E.spec.ts`
* Edge Cases: `tests/api/phonepe/webhooks/lars-e2e/larsNegativeE2E.spec.ts` 

---

## 3. Automation Strategy Breakdown
| Topology | API Gateway | Flow Controller | Execution Pipeline | Observation Layer |
|----------|-------------|-----------------|--------------------|-------------------|
| **Standard Bank** | `/issuance/v1/demoTxn` | Card91 Core Engine | Synchronous API Response | Direct API asserts (`demoTransactions.spec.ts`)
| **Partner (PhonePe)**| `/lars/v2/txn/create` | Partner Server Webhooks | Suspended State Callback | Proxy HTTP Sniffer + Schema Validations (`larsPositiveE2E.spec.ts`)

Instead of validating purely REST responses, for partner programs the E2E framework actively spawns temporary backend domains (via `WebhookSiteReceiver`) and attaches them to the sandbox routing table, essentially impersonating PhonePe servers to track and audit the final schema shapes sent by Card91 during an active callback hook.
