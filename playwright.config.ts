import { defineConfig, devices } from '@playwright/test';
import * as dotenv from 'dotenv';

dotenv.config();

const env = process.env.ENV?.toLowerCase();

const baseURL = env === 'qa'
  ? 'https://ppi-api.qual.card91.in/'
  : env === 'sb'
    ? 'https://ppi-api.sb.card91.in/'
    : process.env.BASE_URL || 'https://ppi-api.qual.card91.in/';

// IOB Customer portal UR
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
    baseURL,
    extraHTTPHeaders: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
    },
    trace: 'retain-on-failure',
  },
  timeout: 30000,
  expect: {
    timeout: 10000,
  },
});



