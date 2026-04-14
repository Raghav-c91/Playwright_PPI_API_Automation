# Technology Stack

**Analysis Date:** 2026-04-14

## Languages

**Primary:**
- TypeScript 5.9.3 - All application code and tests
- Node.js 24.10.1 - Execution environment

## Runtime

**Environment:**
- Node.js v24.9.0 (Current environment)
- Playwright Test Runner

**Package Manager:**
- npm 10.x
- Lockfile: `package-lock.json` present

## Frameworks

**Core:**
- Express 5.2.1 - Used for webhook server simulation

**Testing:**
- Playwright 1.56.1 - Core testing framework (API and UI)

**Build/Dev:**
- TypeScript 5.9.3 - Compilation and type checking

## Key Dependencies

**Critical:**
- `@playwright/test` - Test runner and API request context
- `jsonwebtoken` - Token generation and validation
- `dotenv` - Environment variable management
- `@ngrok/ngrok` - Tunneling for webhook tests

**Infrastructure:**
- `express` - Webhook server logic

## Configuration

**Environment:**
- `.env` files - Local and environment-specific configuration
- `playwright.config.ts` - Main test runner configuration

**Build:**
- `tsconfig.json` - TypeScript compiler options

## Platform Requirements

**Development:**
- macOS/Linux/Windows with Node.js 20+
- `node` and `npm` must be in PATH (Note: Homebrew path `/opt/homebrew/bin/` used in this environment)

---
*Stack analysis: 2026-04-14*
