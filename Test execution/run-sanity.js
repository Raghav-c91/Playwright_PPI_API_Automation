/**
 * Run sanity specs for one issuer or all issuers.
 * Usage (from repo root):
 *   node "Test execution/run-sanity.js" [issuer-name|all] [playwright-options...]
 *   ENV=sb node "Test execution/run-sanity.js" phonepe
 *   node "Test execution/run-sanity.js" all --workers 1
 *
 * When running "all", each issuer runs in a separate process (parallel).
 * Pass --workers N to control parallelism within each issuer's run.
 *
 * Issuer names: phonepe, ausf, csc, iob, indianbank, junio
 */

const path = require('path');
const fs = require('fs');
const { spawnSync, spawn } = require('child_process');

const SCRIPT_DIR = __dirname;
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const CONFIG_PATH = path.join(SCRIPT_DIR, 'sanity.config.json');

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error('Missing sanity.config.json in Test execution folder.');
    process.exit(1);
  }
  return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
}

/** Pass-through args for Playwright (e.g. --workers 2, --reporter list). First argv element is issuer, rest are for Playwright. */
function getPlaywrightArgs(argv) {
  return argv.slice(1).filter(Boolean);
}

const BLOB_MERGE_DIR = path.join(ROOT_DIR, 'reports', 'blob-merge');
const HTML_REPORT_DIR = path.join(ROOT_DIR, 'reports', 'html');

function runOneSpec(issuerKey, project, specPath, playwrightArgs, index, total, blobFile) {
  const base = ['playwright', 'test'];
  if (blobFile) {
    base.push('--reporter=list', '--reporter=blob');
  }
  const args = [...base, `--project=${project}`, ...playwrightArgs, specPath];
  if (total > 1) {
    console.log(`\n[${issuerKey}] (${index + 1}/${total}) ${specPath}`);
  }
  const env = { ...process.env };
  if (blobFile) {
    env.PLAYWRIGHT_BLOB_OUTPUT_FILE = blobFile;
  }
  return spawnSync('npx', args, {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: false,
    env,
  });
}

function mergeBlobReports(issuerKey, blobDir, htmlOutputDir) {
  if (!fs.existsSync(blobDir)) return 0;
  const files = fs.readdirSync(blobDir).filter((f) => f.endsWith('.zip'));
  if (files.length === 0) return 0;
  const mergeReportDir = htmlOutputDir || HTML_REPORT_DIR;
  const env = { ...process.env, PLAYWRIGHT_HTML_OUTPUT_DIR: mergeReportDir };
  const result = spawnSync('npx', ['playwright', 'merge-reports', '--reporter=html', blobDir], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: false,
    env,
  });
  if (result.status === 0) {
    const relativePath = path.relative(ROOT_DIR, mergeReportDir);
    console.log(`\n[${issuerKey}] Merged report: ${relativePath}`);
    console.log(`  npx playwright show-report ${relativePath}`);
  }
  return result.status ?? 1;
}

function runSanitySync(issuerKey, config, playwrightArgs) {
  const issuer = config.issuers[issuerKey];
  if (!issuer) {
    console.error(`Unknown issuer: ${issuerKey}. Valid: ${Object.keys(config.issuers).join(', ')}`);
    process.exit(1);
  }

  const project = issuer.project || 'default';
  const specs = issuer.specs || [];
  if (specs.length === 0) {
    console.log(`No sanity specs for ${issuerKey}, skipping.`);
    return 0;
  }

  // Always run spec files in order, one Playwright run per file (e.g. orgs first, then rest).
  if (specs.length > 1) {
    console.log(`\n[${issuerKey}] Running ${specs.length} sanity spec(s) sequentially (project: ${project})`);
    const blobDir = path.join(BLOB_MERGE_DIR, issuerKey);
    fs.mkdirSync(blobDir, { recursive: true });
    let exitCode = 0;
    for (let i = 0; i < specs.length; i++) {
      const blobFile = path.join(blobDir, `report-${i}.zip`);
      const result = runOneSpec(issuerKey, project, specs[i], playwrightArgs, i, specs.length, blobFile);
      if (result.status !== 0) exitCode = result.status ?? 1;
    }
    // Always merge so reports/html shows this run (including failures), not a previous run.
    mergeBlobReports(issuerKey, blobDir);
    return exitCode;
  }

  const result = runOneSpec(issuerKey, project, specs[0], playwrightArgs, 0, 1, null);
  return result.status ?? 1;
}

function runSanityAsync(issuerKey, config, playwrightArgs) {
  return new Promise((resolve) => {
    const issuer = config.issuers[issuerKey];
    if (!issuer || !(issuer.specs || []).length) {
      resolve({ issuerKey, code: 0 });
      return;
    }

    const project = issuer.project || 'default';
    const specs = issuer.specs || [];

    // Always run spec files in order (same as sync path); merge report when multiple specs.
    (async () => {
      if (specs.length > 1) {
        console.log(`\n[${issuerKey}] Running ${specs.length} sanity spec(s) sequentially (project: ${project})`);
        const blobDir = path.join(BLOB_MERGE_DIR, issuerKey);
        fs.mkdirSync(blobDir, { recursive: true });
        let exitCode = 0;
        for (let i = 0; i < specs.length; i++) {
          const blobFile = path.join(blobDir, `report-${i}.zip`);
          const result = runOneSpec(issuerKey, project, specs[i], playwrightArgs, i, specs.length, blobFile);
          if (result.status !== 0) exitCode = result.status ?? 1;
        }
        const htmlDir = path.join(ROOT_DIR, 'reports', `html-${issuerKey}`);
        mergeBlobReports(issuerKey, blobDir, htmlDir);
        resolve({ issuerKey, code: exitCode });
      } else {
        const result = runOneSpec(issuerKey, project, specs[0], playwrightArgs, 0, 1, null);
        resolve({ issuerKey, code: result.status ?? 1 });
      }
    })();
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const issuerArg = (argv[0] || 'all').toLowerCase();
  const playwrightArgs = getPlaywrightArgs(argv);

  const config = loadConfig();
  const issuers = Object.keys(config.issuers);

  if (issuerArg === 'all') {
    console.log('Running all issuers in parallel (each in a separate process).');
    if (playwrightArgs.length) console.log('Playwright args:', playwrightArgs.join(' '));
    const results = await Promise.all(issuers.map((key) => runSanityAsync(key, config, playwrightArgs)));
    const failed = results.filter((r) => r.code !== 0);
    if (failed.length) {
      console.error('\nFailed issuer(s):', failed.map((r) => r.issuerKey).join(', '));
      process.exit(1);
    }
    return;
  }

  const code = runSanitySync(issuerArg, config, playwrightArgs);
  if (code !== 0) process.exit(code);
}

main();
