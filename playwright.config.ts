import { defineConfig, devices } from '@playwright/test';
import * as dotenv from 'dotenv';

dotenv.config();

const env = process.env.ENV?.toLowerCase();

// Default base URL (all issuers except PhonePe)
const baseURL = env === 'qa'
  ? 'https://ppi-api.qual.card91.in/'
  : env === 'sb'
    ? 'https://ppi-api.sb.card91.in/'
    : process.env.BASE_URL || 'https://ppi-api.qual.card91.in/';

// PhonePe has a separate API domain
const phonepeBaseURL = env === 'qa'
  ? 'https://ppi-api.ppqa.card91.in/'      // TODO: confirm QA URL with team
  : env === 'sb'
    ? 'https://ppi-api.ppsb.card91.in/'
    : process.env.PHONEPE_BASE_URL || 'https://ppi-api.ppsb.card91.in/';

// LARS (transaction simulation) — PhonePe-specific domain
export const larsBaseURL = env === 'qa'
  ? 'https://ppi-lars.ppqa.card91.in'
  : env === 'sb'
    ? 'https://ppi-lars.ppsb.card91.in'
    : process.env.LARS_BASE_URL || 'https://ppi-lars.ppsb.card91.in';

// Standard issuer LARS URL — same domain as the base API (no separate LARS domain)
export const standardLarsBaseURL = baseURL.replace(/\/$/, '');

// IOB Customer portal URL
export const iobCustomerBaseUrl = env === 'qa'
  ? 'https://customer-iob.qual.card91.in/'
  : env === 'sb'
    ? 'https://customer-iob.sb.card91.in/'
    : 'https://customer-iob.qual.card91.in/';

// INDIAN BANK Customer portal UR
export const indianCustomerBaseUrl = env === 'qa'
  ? 'https://customer-indianbank.qual.card91.in/'
  : env === 'sb'
    ? 'https://customer-indianbank.sb.card91.in/'
    : 'https://customer-indianbank.qual.card91.in/';

//Indian Bank KYC portal
export const kycPortalUrl = env === 'qa'
  ? 'https://kyc-portal.qual.card91.in/indb'
  : env === 'sb'
    ? 'https://kyc-portal.sb.card91.in/indb'
    : 'https://kyc-portal.qual.card91.in/indb';

// IOB KYC portal (Min KYC)
export const iobKycPortalUrl = env === 'qa'
  ? 'https://kyc-portal.qual.card91.in/iob'
  : env === 'sb'
    ? 'https://kyc-portal.sb.card91.in/iob'
    : 'https://kyc-portal.qual.card91.in/iob';

//Base Cust Portal
export const customerPortalUrl = env === 'qa'
  ? 'https://ppi-customer-portal.qual.card91.in/'
  : env === 'sb'
    ? 'https://ppi-customer-portal.sb.card91.in/'
    : 'https://ppi-customer-portal.qual.card91.in/';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.WORKERS ? parseInt(process.env.WORKERS) : 1,
  reporter: [
    ['html', { outputFolder: 'reports/html' }],
    ['json', { outputFile: 'reports/json/results.json' }],
    ['list']
  ],
  use: {
    extraHTTPHeaders: {
      'Accept': 'application/json',
    },
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'default',
      testIgnore: '**/phonepe/**/*.spec.ts',
      use: { baseURL },
    },
    {
      name: 'phonepe',
      testMatch: '**/phonepe/**/*.spec.ts',
      use: { baseURL: phonepeBaseURL },
    },
  ],
  timeout: 30000,
  expect: {
    timeout: 10000,
  },
});



