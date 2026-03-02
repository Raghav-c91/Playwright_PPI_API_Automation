import { defineConfig, devices } from '@playwright/test';
import * as dotenv from 'dotenv';

dotenv.config();

const env = process.env.ENV?.toLowerCase();

const baseURL = env === 'qa'
  ? 'https://ppi-api.qual.card91.in/'
  : env === 'sb'
    ? 'https://ppi-api.sb.card91.in/'
    : process.env.BASE_URL || 'https://ppi-api.qual.card91.in/';

// needs modification to handle both API and UI tests
const iob_cust_baseurl =
  env === 'qual'
    ? 'https://customer-iob.qual.card91.in/'
    : env === 'sb'
      ? 'https://customer-iob.sb.card91.in/'
      : 'https://customer-iob.qual.card91.in/';


const isUITest = process.argv.some(arg => arg.includes('/ui/')); 

const finalBaseURL = isUITest ? iob_cust_baseurl : baseURL;

      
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
    // baseURL: finalBaseURL,    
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



