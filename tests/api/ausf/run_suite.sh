#!/bin/bash

# AUSF Test Suite Runner
# Usage: ./run_suite.sh [env]
# Example: ./run_suite.sh sb

ENV=${1:-sb} # Default to 'sb' if not provided

echo "🚀 Starting AUSF Test Suite in '$ENV' environment..."
echo "--------------------------------------------------"

# 1. Run Sanity / Setup Workflow (Must Pass)
echo "📦 [1/2] Running Setup & Sanity Workflow..."
ENV=$ENV npx playwright test tests/api/ausf/workflows/ausfOrgCardholder.runner.spec.ts

if [ $? -ne 0 ]; then
    echo "❌ Setup failed! Stopping execution."
    exit 1
fi

echo "✅ Setup passed. Proceeding to functional tests..."
echo "--------------------------------------------------"

# 2. Run Functional Tests (Can run in parallel)
echo "🧪 [2/2] Running Functional Tests (Org, Cardholders, KYC, Ops)..."

# We run these together so Playwright can parallelize them effectively
ENV=$ENV npx playwright test \
    tests/api/ausf/orgs/orgs.spec.ts \
    tests/api/ausf/cardholders/cardholders.spec.ts \
    tests/api/ausf/cardholders/cardOperations.spec.ts \
    tests/api/ausf/transactions/demoTransactions.spec.ts \
    tests/api/ausf/kyc/ \
    --workers=2

if [ $? -eq 0 ]; then
    echo "--------------------------------------------------"
    echo "🎉 All AUSF tests completed successfully!"
else
    echo "--------------------------------------------------"
    echo "⚠️  Some functional tests failed. Check the report."
    exit 1
fi
