import { test, expect } from '@playwright/test';
import { OnboardingPage } from '../../pages/OnboardingPage';

test.describe('Customer Onboarding Flow', () => {

  test('TC01 - Valid phone number generates OTP', async ({ page }) => {
    const onboarding = new OnboardingPage(page);

    await onboarding.navigate();
    await onboarding.enterPhoneNumber('6667778889');
    await onboarding.clickSignUp();

    await onboarding.expectOTPGenerated();
  });

  test('TC02 - Invalid phone number does not generate OTP', async ({ page }) => {
    const onboarding = new OnboardingPage(page);

    await onboarding.navigate();
    await onboarding.enterPhoneNumber('12345');
    await page.keyboard.press('Enter');

    await expect(
      page.getByText(/valid 10 digit phone number/i)
    ).toBeVisible();

    await expect(
      page.locator('input[type="number"]')
    ).toHaveCount(0);
  });

  test('TC03 - Successful onboarding flow', async ({ page }) => {
    const onboarding = new OnboardingPage(page);

    await onboarding.navigate();
    await onboarding.enterPhoneNumber('6667778889');
    await onboarding.clickSignUp();

    await onboarding.verifyOTP('111111');
    await onboarding.selectFirstCardProgram();
    await onboarding.selectGender();
    await onboarding.fillMandatoryFields();
    await onboarding.clickNext();

    await onboarding.expectSuccessMessage();
  });

  test('TC04 - No card program selected', async ({ page }) => {
    const onboarding = new OnboardingPage(page);

    await onboarding.navigate();
    await onboarding.enterPhoneNumber('6667778889');
    await onboarding.clickSignUp();

    await onboarding.verifyOTP('111111');
    await onboarding.fillMandatoryFields();
    await onboarding.clickNext();

    await onboarding.expectCardSelectionError();
  });

  test('TC05 - Mandatory fields missing', async ({ page }) => {
    const onboarding = new OnboardingPage(page);

    await onboarding.navigate();
    await onboarding.enterPhoneNumber('6667778889');
    await onboarding.clickSignUp();

    await onboarding.verifyOTP('111111');
    await onboarding.selectFirstCardProgram();
    await onboarding.clickNext();

    await expect(page.getByText('Full Name is required')).toBeVisible();
    await expect(page.getByText('Name On Card is required')).toBeVisible();
    await expect(page.getByText(/date of birth.*required/i)).toBeVisible();
    await expect(page.getByText(/gender.*required/i)).toBeVisible();
  });

  test('TC06 - Unregistered mobile number shows sign up message', async ({ page }) => {
    const onboarding = new OnboardingPage(page);

    const randomPhone = onboarding.generateRandomPhoneNumber();

    await onboarding.navigate();
    await onboarding.enterPhoneNumber(randomPhone);
    await onboarding.clickSignUp();

    await onboarding.expectNotRegisteredMessage();

    await expect(
      page.locator('input[type="number"]')
    ).toHaveCount(0);
  });

});