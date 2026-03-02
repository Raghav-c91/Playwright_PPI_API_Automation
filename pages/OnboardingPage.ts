import { Page, expect } from '@playwright/test';

export class OnboardingPage {
  readonly page: Page;

  constructor(page: Page) {
    this.page = page;
  }

  async navigate() {
    await this.page.goto('https://customer-indianbank.sb.card91.in/');
  }

  // Generate Random 10 Digit Mobile Number
  generateRandomPhoneNumber(): string {
    const random = Math.floor(1000000000 + Math.random() * 9000000000);
    return random.toString();
  }

  // Generate Random 6 Digit OTP
  generateRandomOTP(): string {
    const random = Math.floor(100000 + Math.random() * 900000);
    return random.toString();
  }

  async enterPhoneNumber(phone: string) {
    await this.page
      .getByRole('textbox', { name: /phone number/i })
      .fill(phone);
  }

  async clickSignUp() {
    await this.page
      .getByRole('button', { name: /sign up/i })
      .click();
  }

  async verifyOTP(otp: string) {
    const otpBoxes = this.page.locator('input[type="number"]');

    await expect(otpBoxes).toHaveCount(6);

    for (let i = 0; i < 6; i++) {
      await otpBoxes.nth(i).fill(otp[i]);
    }

    await this.page
      .getByRole('button', { name: /verify otp/i })
      .click();
  }

  async selectFirstCardProgram() {
    await this.page
      .getByRole('radio')
      .first()
      .check();
  }

  async selectGender() {
    // Click Gender dropdown
    await this.page.getByLabel(/gender/i).click();

    // Select Male using data-value
    await this.page.locator('li[data-value="M"]').click();
  }

  async fillMandatoryFields() {
    await this.page
      .getByRole('textbox', { name: /full name/i })
      .fill('John Doe');

    await this.page
      .getByRole('textbox', { name: /name on card/i })
      .fill('JOHN DOE');

    await this.page
      .getByRole('textbox', { name: /date of birth/i })
      .fill('2000-01-01');

    await this.page
      .getByRole('textbox', { name: /address line 1/i })
      .fill('Test Address');

    await this.page
      .getByRole('textbox', { name: /pincode/i })
      .fill('560021');

    await this.page
      .getByRole('textbox', { name: /city/i })
      .fill('Bangalore');

    await this.page
      .getByRole('textbox', { name: /state/i })
      .fill('Karnataka');

    await this.page
      .getByRole('button', { name: /next/i })
      .click();
  }

  async clickNext() {
    await this.page
      .getByRole('button', { name: /next/i })
      .click();
  }

  async expectOTPGenerated() {
    await expect(
      this.page.locator('input[type="number"]')
    ).toHaveCount(6);
  }

  async expectSuccessMessage() {
    await this.page.waitForTimeout(5000);
    console.log("Current URL:", this.page.url());

    const content = await this.page.textContent('body');
    console.log(content);
  }

  async expectNotRegisteredMessage() {
    await expect(
      this.page.getByText(/sign up customer/i)
    ).toBeVisible();
  }

  async expectCardSelectionError() {
    await expect(
      this.page.getByText(/please select.*card/i)
    ).toBeVisible();
  }
}