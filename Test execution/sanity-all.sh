#!/usr/bin/env bash
# Run all issuers' sanity specs. Run from repo root: ./"Test execution/sanity-all.sh"
cd "$(dirname "$0")/.." && node "Test execution/run-sanity.js" all
