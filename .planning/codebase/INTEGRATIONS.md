# Integrations

**Analysis Date:** 2026-04-14

## External APIs

**Card91 PPI API:**
- **URL:** Defined in `playwright.config.ts` (varies by environment: `qual.card91.in`, `sb.card91.in`)
- **Purpose:** Core banking/card issuance services
- **Auth:** Bearer tokens (JWT)

**Card91 LARS (Transaction Simulator):**
- **URL:** `ppi-lars.ppsb.card91.in` (and environment variations)
- **Purpose:** Simulating card transactions (SALE, REFUND, etc.)

**Customer Portals:**
- **URL:** `customer-iob.qual.card91.in`, `customer-indianbank.qual.card91.in`
- **Purpose:** Customer-facing journeys (UI automation)

**KYC Portals:**
- **URL:** `kyc-portal.qual.card91.in/indb`, `/iob`
- **Purpose:** KYC processing automation

## Services

**ngrok:**
- **Purpose:** Used to create public endpoints for webhook reception during local testing.
- **Config:** `NGROK_AUTH_TOKEN`, `NGROK_DOMAIN` in `.env`.

**Webhook Receiver:**
- **Purpose:** A local Express server (or remote site) that receives and validates callbacks from the API.

## Auth Providers

**Card91 Admin/Issuer/Cardholder:**
- Tokens are generated using helper utilities (`issuerTokenHelper.ts`, `businessTokenHelper.ts`, etc.) by calling the login endpoints of the Card91 API.

---
*Integration analysis: 2026-04-14*
