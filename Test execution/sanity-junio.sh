#!/usr/bin/env bash
# Run Junio sanity specs. Run from repo root: ./"Test execution/sanity-junio.sh"
cd "$(dirname "$0")/.." && node "Test execution/run-sanity.js" junio
