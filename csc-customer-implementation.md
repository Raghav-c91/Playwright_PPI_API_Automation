# CSC Customer Creation Implementation

## Summary

Added CSC-specific customer creation flow, which is required before creating cards in CSC (unlike AUSF where you can create cards directly).

## Key Difference: CSC vs AUSF

### AUSF Flow:
```
Org → Card Program → Wallet → Cardholder (Card)
```

### CSC Flow:
```
Org → Card Program → Wallet → **Customer** → Card
```

## What Was Implemented

### 1. Customer API (`apis/customers.ts`)
- `createCustomer()` method
- Endpoint: `POST /issuance/v1/orgs/customers`

### 2. Customer Payload Builder (`tests/api/csc/orgs/payloads.ts`)
- `buildCustomerPayload()` function
- `extractCustomerId()` function
- Includes:
  - orgId, cardProgramId, walletId
  - fullName, gender, dateOfBirth
  - mobile, email
  - walletsInitBalance (array with initial amount)

### 3. Customer Constants (`constants/csc/customer.constants.ts`)
- `CUSTOMER_ID` variable
- `setCustomerId()` function

### 4. CSC Org Test (`tests/api/csc/orgs/orgs.spec.ts`)
- Added customer creation test
- Runs after wallet creation
- Stores customer ID for future use

### 5. NCMC Configuration (`constants/issuer.constants.ts`)
- `AUSF_ENABLE_NCMC_WALLET` - false (can be changed)
- `AUSF_ONLY_NCMC` - false
- `CSC_ENABLE_NCMC_WALLET` - false (can be changed)
- `CSC_ONLY_NCMC` - false

### 6. Updated Card Program Payloads
Both AUSF and CSC now support:
- `enableNCMCWallet` - configurable per issuer
- `onlyNCMC` - for NoKYC NCMC card programs
- `maxCardsPerCustomer`
- `prefix`
- `staticProduct`
- `requireCardholderConsent`

## Current Status

✅ **Completed:**
1. Customer API created
2. Customer payload builders added
3. Customer constants created
4. Customer test added to CSC flow
5. NCMC configuration options added

⏳ **Issue:**
- CSC card program creation is returning 400 error
- This might be related to:
  - issuerProgramId might not be correct for QA environment
  - NCMC settings might need adjustment
  -Additional CSC-specific validation

## Files Created/Modified

### Created:
- `apis/customers.ts`
- `constants/csc/customer.constants.ts`

### Modified:
- `constants/issuer.constants.ts` - Added NCMC configuration
- `tests/api/csc/orgs/payloads.ts` - Added customer payload and extractors
- `tests/api/csc/orgs/orgs.spec.ts` - Added customer creation test
-  Card program payloads updated with new fields

## Next Steps

1. **Debug CSC Card Program Creation:**
   - Check if CSC issuer program ID is valid for QA environment
   - Verify required vs optional fields for CSC
   - Check if NCMC settings are correct

2. **Once Card Program Works:**
   - Complete the CSC flow with card creation
   - Test end-to-end CSC workflow

3. **Future Enhancements:**
   - Add CSC cardholders tests
   - Add CSC transactions tests
   - Add CSC workflows
