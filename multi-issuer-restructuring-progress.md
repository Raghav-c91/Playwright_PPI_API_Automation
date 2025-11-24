# Multi-Issuer Restructuring Progress

## ✅ Completed

### 1. Folder Structure Created
```
tests/api/
├── ausf/          ✅ AUSF tests moved here
│   ├── cardholders/
│   ├── kyc/
│   ├── orgs/
│   ├── transactions/
│   └── workflows/
├── csc/           ✅ Ready for CSC tests
└── helpers/       ✅ Shared helpers

constants/
├── ausf/          ✅ AUSF-specific constants
│   ├── cardholder.constants.ts
│   ├── defaults.json
│   ├── defaults.ts
│   └── org.constants.ts
├── csc/           ✅ CSC-specific constants
│   ├── cardholder.constants.ts
│   ├── defaults.json
│   ├── defaults.ts
│   └── org.constants.ts
└── issuer.constants.ts  ✅ Shared issuer codes
```

### 2. Constants Updated
- ✅ Added CSC issuer code and program ID to `issuer.constants.ts`
- ✅ Created CSC defaults with placeholders
- ✅ Split AUSF and CSC cardholder constants

### 3. DefaultsManager Updated
- ✅ Now supports issuer parameter (defaults to 'ausf')
- ✅ Points to correct issuer-specific defaults.json file
- ✅ Usage: `DefaultsManager.updateDefaults(ENV, updates, 'ausf')`

### 4. Import Paths Fixed
- ✅ `tests/api/ausf/orgs/orgs.spec.ts`
- ✅ `tests/api/ausf/orgs/payloads.ts`

## ⏳ Remaining Import Path Fixes

The following AUSF files still need their import paths updated:

### Files to Fix:
1. `tests/api/ausf/cardholders/cardholders.spec.ts`
2. `tests/api/ausf/cardholders/payloadBuilder.ts`
3. `tests/api/ausf/transactions/demoTransactions.spec.ts`
4. `tests/api/ausf/transactions/payloadBuilder.ts`
5. `tests/api/ausf/kyc/kycLimits.spec.ts`
6. `tests/api/ausf/workflows/ausfOrgCardholder.runner.spec.ts`

### Import Path Changes Needed:

All above files need these updates:

**Constants:**
```typescript
// OLD
import { ... } from '../../../constants/...';

// NEW
import { ... } from '../../../../constants/ausf/...';
```

**Helpers:**
```typescript
// OLD  
import { ... } from '../helpers/...';

// NEW (for files in subdirectories like orgs/, cardholders/)
import { ... } from '../../helpers/...';
```

**APIs & Utils:** (Already at correct level)
```typescript
// These should already be correct with ../../../../
import { ... } from '../../../../apis/...';
import { ... } from '../../../../utils/...';
```

## 🎯 Next Steps

1. **Fix remaining AUSF import paths** (6 files)
2. **Test AUSF tests** to ensure they run correctly
3. **Create CSC test files** (copy from AUSF and modify)
4. **Update CSC defaults** with actual IDs once CSC tests run

## 🚀 Running Tests After Fix

```bash
# Run all AUSF tests
npx playwright test tests/api/ausf

# Run specific AUSF test
npx playwright test tests/api/ausf/orgs/orgs.spec.ts

# When CSC is ready
npx playwright test tests/api/csc

# Run both in parallel
npx playwright test tests/api
```

## 📝 Notes

- All git moves were tracked to preserve file history
- CSC constants have placeholder values that need to be updated
- DefaultsManager now supports both issuers with backward compatibility (defaults to 'ausf')
