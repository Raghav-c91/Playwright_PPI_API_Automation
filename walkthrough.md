# Walkthrough - Dynamic Default Values Implementation

## Summary
I have successfully implemented dynamic default values that automatically update when creating new entities during test runs. The system now supports environment-specific defaults for QA and SB environments.

## Changes Made

### 1. Created `constants/defaults.json`
A JSON file to store environment-specific default values that persist across test runs.

**Structure:**
```json
{
  "qa": {
    "FALLBACK_CARD_ID": "...",
    "DEFAULT_ORG_ID": "...",
    "DEFAULT_CARD_PROGRAM_ID": "...",
    "DEFAULT_WALLET_ID": "..."
  },
  "sb": {
    "FALLBACK_CARD_ID": "...",
    "DEFAULT_ORG_ID": "...",
    "DEFAULT_CARD_PROGRAM_ID": "...",
    "DEFAULT_WALLET_ID": "..."
  }
}
```

### 2. Created `utils/defaultsManager.ts`
A utility class to manage updates to the defaults JSON file.

**Features:**
- `updateDefaults(env, updates)`: Updates specific defaults for an environment
- `getDefaults(env)`: Retrieves all defaults for an environment
- Error handling with console logging
- Automatic creation of new environment entries if needed

### 3. Updated `constants/defaults.ts`
Modified to read from `defaults.json` instead of using hardcoded values.

**Key Changes:**
- Reads from JSON file using `fs` and `path` modules
- Falls back to hardcoded QA values if file read fails
- Environment determined by `ENV` environment variable (defaults to 'qa')

### 4. Updated `tests/api/orgs/orgs.spec.ts`
Added automatic updates to defaults when creating entities.

**Updates:**
- Imports `DefaultsManager` utility
- After org creation: Updates `DEFAULT_ORG_ID`
- After card program creation: Updates `DEFAULT_CARD_PROGRAM_ID`
- After wallet creation: Updates `DEFAULT_WALLET_ID`

### 5. Updated `tests/api/cardholders/cardholders.spec.ts`
Added automatic updates for card ID.

**Updates:**
- Imports `DefaultsManager` utility
- After cardholder creation: Updates `FALLBACK_CARD_ID`

## How It Works

### Running Tests
When you run tests with an environment:
```bash
ENV=qa npx playwright test tests/api/orgs/orgs.spec.ts
```

The system will:
1. Load defaults from `defaults.json` for the QA environment
2. Create new entities (org, card program, wallet)
3. Automatically update `defaults.json` with the new IDs
4. These IDs persist for future test runs

### Verification Results

I tested the implementation by running the org creation tests:
```bash
ENV=qa npx playwright test tests/api/orgs/orgs.spec.ts
```

**Test Output:**
- ✓ All 6 tests passed
- Console logs showed:
  - `Updated qa defaults: { DEFAULT_ORG_ID: '251119122140339ID1OID7991190' }`
  - `Updated qa defaults: { DEFAULT_CARD_PROGRAM_ID: '251119122142355ID1CP9229127' }`
  - `Updated qa defaults: { DEFAULT_WALLET_ID: 'aa3bb957-b77b-4abd-8c47-9e32af998cf6' }`

**defaults.json After Test Run:**
```json
{
  "qa": {
    "FALLBACK_CARD_ID": "251118095353135ID1CARD4739922",
    "DEFAULT_ORG_ID": "251119122140339ID1OID7991190",
    "DEFAULT_CARD_PROGRAM_ID": "251119122142355ID1CP9229127",
    "DEFAULT_WALLET_ID": "aa3bb957-b77b-4abd-8c47-9e32af998cf6"
  },
  "sb": {
    "FALLBACK_CARD_ID": "SB_CARD_ID_PLACEHOLDER",
    "DEFAULT_ORG_ID": "SB_ORG_ID_PLACEHOLDER",
    "DEFAULT_CARD_PROGRAM_ID": "SB_CARD_PROGRAM_ID_PLACEHOLDER",
    "DEFAULT_WALLET_ID": "SB_WALLET_ID_PLACEHOLDER"
  }
}
```

As you can see, the QA defaults were successfully updated with the new IDs created during the test run!

## Benefits

1. **No Manual Updates**: Default values update automatically when creating new entities
2. **Environment Isolation**: QA and SB defaults are completely separate
3. **Persistence**: Values persist across test runs
4. **Version Control**: The JSON file can be committed to track default values
5. **Fallback Protection**: If JSON file is missing or corrupted, the system falls back to hardcoded values

## Next Steps

To use this in the SB environment:
1. Run the org creation tests with `ENV=sb`:
   ```bash
   ENV=sb npx playwright test tests/api/orgs/orgs.spec.ts
   ```
2. The SB defaults will automatically update with the new IDs
3. Future tests in SB will use these updated defaults

## Files Created/Modified

- [NEW] `/constants/defaults.json`
- [NEW] `/utils/defaultsManager.ts`
- [MODIFIED] `/constants/defaults.ts`
- [MODIFIED] `/tests/api/orgs/orgs.spec.ts`
- [MODIFIED] `/tests/api/cardholders/cardholders.spec.ts`
