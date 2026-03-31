# Test execution — Sanity runs

This folder holds **sanity run** configuration and scripts to run a subset of tests per issuer (or all issuers) without running the full suite.

## Approach

- **Single config**: `sanity.config.json` defines which spec files are “sanity” for each issuer. No tags inside spec files; you control sanity by editing this file.
- **Single runner**: `run-sanity.js` runs sanity for one issuer or all, using the correct Playwright project (e.g. `phonepe` vs `default`).
- **Per-issuer scripts**: `sanity-<issuer>.sh` and `sanity-all.sh` call the runner so you can run from the command line or CI.

## How to run

From the **repo root**:

| Goal | Command |
|------|--------|
| One issuer | `npm run sanity:phonepe` or `node "Test execution/run-sanity.js" phonepe` |
| All issuers | `npm run sanity:all` or `node "Test execution/run-sanity.js" all` |
| Via shell script | `./"Test execution/sanity-phonepe.sh"` or `./"Test execution/sanity-all.sh"` |

**Passing environment variables:** Set them in the shell before the command; the runner forwards `process.env` to Playwright:

```bash
ENV=sb npm run sanity:phonepe
ENV=qa node "Test execution/run-sanity.js" all --workers 2
export ENV=sb; node "Test execution/run-sanity.js" phonepe
# Multiple vars:
ENV=sb BASE_URL=https://custom.example.com node "Test execution/run-sanity.js" phonepe
```

Your `playwright.config.ts` uses `ENV` (e.g. `qa`, `sb`) for base URLs; a `.env` file in the repo root is loaded by Playwright when it starts.

**Issuer names**: `phonepe`, `ausf`, `csc`, `iob`, `indianbank`, `junio`

### Running all issuers in parallel (separate workers)

When you run **all** issuers, each issuer runs in its **own process** at the same time (parallel), so they don’t share workers and finish faster:

```bash
npm run sanity:all
# or
node "Test execution/run-sanity.js" all
```

You can pass any Playwright options after the issuer. To control how many workers each issuer uses for its own specs:

```bash
node "Test execution/run-sanity.js" all --workers 1
node "Test execution/run-sanity.js" all --workers 2
```

So with `all`, you get one process per issuer (each with its own workers). With a single issuer, that one run uses the given `--workers` (or Playwright’s default).

## Changing sanity specs

Edit `sanity.config.json`:

- **Add/remove specs**: Update the `specs` array for the issuer. Paths are relative to the repo root (e.g. `tests/api/phonepe/orgs/orgs.spec.ts`).
- **Spec file order**: For every issuer, spec files are run in the order they appear in `specs`: one Playwright run per file (e.g. `orgs.spec.ts` first, then the rest). This ensures org/setup specs complete before dependent specs run.

- **Merged HTML report**: When an issuer has multiple sanity specs, the runner uses Playwright’s blob reporter and then merges all runs into a single HTML report. Single-issuer run → `reports/html`. When you run **all** issuers, each gets its own report at `reports/html-<issuer>` (e.g. `reports/html-iob`). Open with `npx playwright show-report reports/html` (or `reports/html-iob`).
- **New issuer**: Add a new key under `issuers` with `project` (`"phonepe"` or `"default"`) and `specs` (array of paths).

No changes are required in the spec files themselves.

## Files

| File | Purpose |
|------|--------|
| `sanity.config.json` | Defines sanity spec paths and Playwright project per issuer |
| `run-sanity.js` | Node runner: reads config and runs `npx playwright test` with the right project and paths |
| `sanity-<issuer>.sh` | Convenience script to run sanity for one issuer |
| `sanity-all.sh` | Runs sanity for all issuers in sequence |

Make scripts executable once if needed:  
`chmod +x "Test execution"/*.sh`
