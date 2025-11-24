import fs from 'fs';
import path from 'path';

// Environment-specific default values loaded from JSON
const ENV = process.env.ENV || 'qa';
const defaultsPath = path.join(__dirname, 'defaults.json');

let DEFAULTS: {
    FALLBACK_CARD_ID: string;
    DEFAULT_ORG_ID: string;
    DEFAULT_CARD_PROGRAM_ID: string;
    DEFAULT_WALLET_ID: string;
};

try {
    const defaultsData = JSON.parse(fs.readFileSync(defaultsPath, 'utf-8'));
    DEFAULTS = defaultsData[ENV.toLowerCase()] || defaultsData.qa;
} catch (error) {
    console.error('\nERROR❌: Failed to load defaults.json for CSC');
    console.error('Defaults not present for environment:', ENV.toUpperCase());
    console.error('\nSOLUTION: Run the following command to generate defaults:');
    console.error(`   ENV=${ENV} npx playwright test tests/api/csc/orgs/orgs.spec.ts\n`);
    throw new Error(`CSC defaults not found. Please run csc/orgs.spec.ts to generate default IDs for ${ENV.toUpperCase()} environment.`);
}

// Export environment-specific defaults
export const FALLBACK_CARD_ID = DEFAULTS.FALLBACK_CARD_ID;
export const DEFAULT_ORG_ID = DEFAULTS.DEFAULT_ORG_ID;
export const DEFAULT_CARD_PROGRAM_ID = DEFAULTS.DEFAULT_CARD_PROGRAM_ID;
export const DEFAULT_WALLET_ID = DEFAULTS.DEFAULT_WALLET_ID;
