#!/usr/bin/env bash
# Run PhonePe sanity specs. Run from repo root: ./"Test execution/sanity-phonepe.sh"
cd "$(dirname "$0")/.." && node "Test execution/run-sanity.js" phonepe
