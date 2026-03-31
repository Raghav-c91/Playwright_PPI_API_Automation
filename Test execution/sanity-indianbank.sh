#!/usr/bin/env bash
# Run Indian Bank sanity specs. Run from repo root: ./"Test execution/sanity-indianbank.sh"
cd "$(dirname "$0")/.." && node "Test execution/run-sanity.js" indianbank
