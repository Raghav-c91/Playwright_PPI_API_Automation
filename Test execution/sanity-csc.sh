#!/usr/bin/env bash
# Run CSC sanity specs. Run from repo root: ./"Test execution/sanity-csc.sh"
cd "$(dirname "$0")/.." && node "Test execution/run-sanity.js" csc
