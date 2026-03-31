#!/usr/bin/env bash
# Run IOB sanity specs. Run from repo root: ./"Test execution/sanity-iob.sh"
cd "$(dirname "$0")/.." && node "Test execution/run-sanity.js" iob
