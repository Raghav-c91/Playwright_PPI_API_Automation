#!/bin/bash

# AUSF Test Suite Runner
# Usage: ./run_suite.sh [env] & ./tests/api/ausf/run_suite.sh sb sanity
# Example: ./run_suite.sh sb

ENV=${1:-sb} # Default to 'sb' if not provided

echo "🚀 Starting AUSF Test Suite in '$ENV' environment..."
echo "--------------------------------------------------"

MODE=${2:-functional} # Default to 'functional', pass 'sanity' to run setup workflow

# 1. Run Setup & Org Tests
echo "📦 [1/2] Running Initial Tests..."

PID_SETUP=""
if [ "$MODE" == "sanity" ]; then
    echo "   - Starting Sanity/Setup Workflow..."
    ENV=$ENV npx playwright test tests/api/ausf/workflows/ausfOrgCardholder.runner.spec.ts &
    PID_SETUP=$!
else
    echo "   - Skipping Sanity/Setup Workflow (pass 'sanity' as 2nd arg to run it)"
fi

echo "   - Starting Org Tests..."
ENV=$ENV npx playwright test tests/api/ausf/orgs/orgs.spec.ts &
PID_ORGS=$!

# Wait for processes
STATUS_SETUP=0
if [ ! -z "$PID_SETUP" ]; then
    wait $PID_SETUP
    STATUS_SETUP=$?
fi

wait $PID_ORGS
STATUS_ORGS=$?

if [ $STATUS_SETUP -ne 0 ] || [ $STATUS_ORGS -ne 0 ]; then
    echo "❌ Initial tests failed! Stopping execution."
    exit 1
fi

echo "✅ Setup passed. Proceeding to functional tests..."
echo "--------------------------------------------------"

# 3. Run Functional Tests (Can run in parallel)
echo "🧪 [2/2] Running Functional Tests (Org, Cardholders, KYC, Ops)..."

# We run these together so Playwright can parallelize them effectively
ENV=$ENV npx playwright test \
    tests/api/ausf/orgs/orgs.spec.ts \
    tests/api/ausf/cardholders/cardholders.spec.ts \
    tests/api/ausf/cardholders/cardOperations.spec.ts \
    tests/api/ausf/transactions/demoTransactions.spec.ts \
    tests/api/ausf/kyc/monthlyAmountLimits.spec.ts \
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
