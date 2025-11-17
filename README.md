# Playwright API Automation Project

A comprehensive API automation testing framework built with Playwright and TypeScript.

## 📋 Table of Contents

- [Features](#features)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Running Tests](#running-tests)
- [Writing Tests](#writing-tests)
- [Utilities](#utilities)
- [Reports](#reports)
- [CI/CD Integration](#cicd-integration)

## ✨ Features

- **TypeScript Support**: Fully typed test framework
- **Playwright Test Runner**: Fast and reliable test execution
- **Reusable Utilities**: API helpers, validators, and test data generators
- **Multiple Reporters**: HTML, JSON, and console reporting
- **Environment Configuration**: Easy configuration via environment variables
- **Parallel Execution**: Run tests in parallel for faster execution
- **CI/CD Ready**: Configured for continuous integration

## 📁 Project Structure

```
playwright-api-automation/
├── tests/
│   └── api/
│       ├── users.spec.ts      # User API tests
│       └── posts.spec.ts      # Post API tests
├── utils/
│   ├── apiHelpers.ts          # API request helpers
│   ├── responseValidators.ts  # Response validation utilities
│   └── testDataGenerator.ts   # Test data generation utilities
├── config/
├── reports/                    # Test reports (auto-generated)
├── playwright.config.ts        # Playwright configuration
├── tsconfig.json              # TypeScript configuration
├── .env.example               # Environment variables template
└── package.json               # Project dependencies
```

## 🔧 Prerequisites

- Node.js (v16 or higher)
- npm or yarn

## 📦 Installation

1. Clone the repository:
```bash
git clone <your-repo-url>
cd playwright-api-automation
```

2. Install dependencies:
```bash
npm install
```

3. Create environment file:
```bash
cp .env.example .env
```

4. Update `.env` with your configuration:
```env
BASE_URL=https://your-api-url.com
API_KEY=your_api_key_here
```

## ⚙️ Configuration

The project configuration is managed in `playwright.config.ts`. Key configurations include:

- **Base URL**: Set via environment variable or config file
- **Timeouts**: Test and expect timeouts
- **Retries**: Automatic retry on failure (CI mode)
- **Workers**: Parallel test execution
- **Reporters**: HTML, JSON, and list reporters

## 🚀 Running Tests

Run all tests:
```bash
npx playwright test
```

Run specific test file:
```bash
npx playwright test tests/api/users.spec.ts
```

Run tests in headed mode (for debugging):
```bash
npx playwright test --headed
```

Run tests with specific tag:
```bash
npx playwright test --grep @smoke
```

Run tests in debug mode:
```bash
npx playwright test --debug
```

## ✍️ Writing Tests

### Basic Test Structure

```typescript
import { test, expect } from '@playwright/test';
import { APIHelper } from '../../utils/apiHelpers';
import { ResponseValidator } from '../../utils/responseValidators';

test.describe('API Test Suite', () => {
  let apiHelper: APIHelper;

  test.beforeEach(async ({ request }) => {
    apiHelper = new APIHelper(request);
  });

  test('GET request example', async ({ request }) => {
    const response = await request.get('/endpoint');
    
    await ResponseValidator.validateStatusCode(response, 200);
    await ResponseValidator.validateContentType(response, 'application/json');
    
    const data = await response.json();
    expect(data).toHaveProperty('id');
  });
});
```

### Using API Helper

```typescript
// GET request
const response = await apiHelper.get('/users');

// POST request
const response = await apiHelper.post('/users', { name: 'John', email: 'john@example.com' });

// PUT request
const response = await apiHelper.put('/users/1', { name: 'Jane' });

// PATCH request
const response = await apiHelper.patch('/users/1', { email: 'jane@example.com' });

// DELETE request
const response = await apiHelper.delete('/users/1');
```

### Using Response Validators

```typescript
// Validate status code
await ResponseValidator.validateStatusCode(response, 200);

// Validate content type
await ResponseValidator.validateContentType(response, 'application/json');

// Validate response body
await ResponseValidator.validateResponseBody(response, expectedBody);

// Validate property exists
await ResponseValidator.validatePropertyExists(response, 'user.id');

// Validate property type
await ResponseValidator.validatePropertyType(response, 'name', 'string');
```

### Using Test Data Generator

```typescript
import { TestDataGenerator } from '../../utils/testDataGenerator';

// Generate random string
const randomString = TestDataGenerator.generateRandomString(10);

// Generate random email
const email = TestDataGenerator.generateRandomEmail();

// Generate random number
const number = TestDataGenerator.generateRandomNumber(1, 100);

// Generate UUID
const uuid = TestDataGenerator.generateUUID();

// Generate timestamp
const timestamp = TestDataGenerator.generateTimestamp();
```

## 🛠️ Utilities

### APIHelper

Provides methods for making HTTP requests:
- `get(endpoint, options)`
- `post(endpoint, data, options)`
- `put(endpoint, data, options)`
- `patch(endpoint, data, options)`
- `delete(endpoint, options)`

### ResponseValidator

Static methods for validating API responses:
- `validateStatusCode()`
- `validateContentType()`
- `validateResponseBody()`
- `validateHeader()`
- `validatePropertyExists()`
- `validatePropertyType()`

### TestDataGenerator

Static methods for generating test data:
- `generateRandomString()`
- `generateRandomEmail()`
- `generateRandomNumber()`
- `generateUUID()`
- `generateTimestamp()`

## 📊 Reports

After running tests, view the HTML report:
```bash
npx playwright show-report reports/html
```

JSON report is available at:
```
reports/json/results.json
```

## 🔄 CI/CD Integration

### GitHub Actions Example

```yaml
name: API Tests

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: 18
      - run: npm ci
      - run: npx playwright test
      - uses: actions/upload-artifact@v3
        if: always()
        with:
          name: test-reports
          path: reports/
```

## 📝 Best Practices

1. **Use meaningful test names**: Describe what the test does
2. **Keep tests independent**: Each test should run independently
3. **Use data generators**: For dynamic test data
4. **Validate responses thoroughly**: Check status, headers, and body
5. **Use proper assertions**: Use Playwright's expect for better error messages
6. **Handle async properly**: Always await async operations
7. **Clean up after tests**: Use afterEach hooks when needed

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests for new features
5. Submit a pull request

## 📄 License

This project is licensed under the ISC License.

## 🐛 Troubleshooting

### Common Issues

**Tests timing out:**
- Increase timeout in `playwright.config.ts`
- Check network connectivity

**Authentication errors:**
- Verify API credentials in `.env`
- Check token expiration

**Type errors:**
- Run `npm install` to ensure all types are installed
- Check `tsconfig.json` configuration

## 📧 Contact

For questions or issues, please open an issue in the repository.
