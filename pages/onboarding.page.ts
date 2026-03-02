import { Page, Locator } from '@playwright/test';


export function getExact18Dob(): string {
  const today = new Date();

  const dob = new Date(
    today.getFullYear() - 18,
    today.getMonth(),
    today.getDate()
  );

  return dob.toISOString().split('T')[0];
}

//Generating random OTP of 6 digits
function generateRandomOtp(length: number = 6): string {
  return Array.from({ length }, () =>
    Math.floor(Math.random() * 10).toString()
  ).join('');
}



export type OnboardingData = {
  fullName?: string;
  nameOnCard?: string;
  email?: string;
  gender?: 'Male' | 'Female' | 'Transgender';
  dob?: string;
  pincode?: string;

  address1?: string;
  address2?: string;
  landmark?: string;
  city?: string;
  state?: string;

  cardMode?: 'Physical Card' | 'Digital Card';
  cardName?: string;
};


export class OnboardingPage {
  readonly page: Page;

  // Login / Signup
  readonly phoneInput: Locator;
  readonly signUpButton: Locator;
  readonly phoneError: Locator;

  // OTP
  readonly otpInputs: Locator;
  readonly verifyOtpButton: Locator;

  // Card Selection
  readonly cardRadio: Locator;

  // Basic Details
  readonly fullName: Locator;
  readonly nameOnCard: Locator;
  readonly nameOnCardValidationError: Locator;

  readonly email: Locator;
  readonly invalidEmailError: Locator;
  readonly cardModeDropdown: Locator;
  readonly genderDropdown: Locator;
  readonly dob: Locator;

  // Address
  readonly address1: Locator;
  readonly address2: Locator;
  readonly landmark: Locator;
  readonly pincode: Locator;
  readonly city: Locator;
  readonly state: Locator;

  // Buttons
  readonly nextButton: Locator;
  readonly goToHomeButton: Locator;

  constructor(page: Page) {
    this.page = page;

    this.phoneInput = page.getByRole('textbox', { name: 'Phone number' });
    this.signUpButton = page.getByRole('button', { name: 'Sign Up' });
    this.phoneError = page.getByText('Enter a valid 10 digit phone');

   // this.otpInputs = page.getByRole('spinbutton');
   this.otpInputs = page.getByRole('spinbutton');

    this.verifyOtpButton = page.getByRole('button', { name: 'Verify OTP' });

    this.cardRadio = page.getByRole('radio', { name: /Test card image two/i });

    this.fullName = page.getByRole('textbox', { name: 'Full Name' });
    this.nameOnCard = page.getByRole('textbox', { name: 'Name On Card' });
    this.nameOnCardValidationError = page.locator('#nameOnCard-helper-text');


    this.email = page.getByRole('textbox', { name: 'Email (Optional)' });
    this.invalidEmailError = page.locator('#email-helper-text');
    this.cardModeDropdown = page.getByRole('combobox', { name: 'Digital Card' });
    this.genderDropdown = page.getByRole('combobox', { name: 'Select Gender' });
    this.dob = page.getByRole('textbox', { name: 'Date of Birth' });

    this.address1 = page.getByRole('textbox', { name: 'Address Line 1' });
    this.address2 = page.getByRole('textbox', { name: 'Address Line 2' });
    this.landmark = page.getByRole('textbox', { name: 'Landmark (Optional)' });
    this.pincode = page.getByRole('textbox', { name: 'Pincode' });
    this.city = page.getByRole('textbox', { name: 'City' });
    this.state = page.getByRole('textbox', { name: 'State' });

    this.nextButton = page.getByRole('button', { name: 'Next' });
    this.goToHomeButton = page.getByRole('button', { name: 'Go to Home' });
  }


  async navigate() {
  await this.page.goto('https://customer-iob.qual.card91.in/');
}



  async signupWithPhone(phone: string) {
    await this.phoneInput.fill(phone);
    await this.signUpButton.click();
  }


 async enterOtp() {
  const finalOtp =  generateRandomOtp(6);

  // Wait for OTP inputs to be visible
  await this.page.getByRole('spinbutton').first().waitFor({ state: 'visible' });

  const inputs = this.page.getByRole('spinbutton');

  for (let i = 0; i < finalOtp.length; i++) {
    await inputs.nth(i).fill(finalOtp[i]);
  }

  await this.verifyOtpButton.click();

  console.log('Entered OTP:', finalOtp);
}


async fillBasicDetails(data: OnboardingData = {}) {
  if (data.fullName) await this.fullName.fill(data.fullName);
  if (data.nameOnCard) await this.nameOnCard.fill(data.nameOnCard);
  if (data.email) await this.email.fill(data.email);
}

async submitForm() {
  await this.nextButton.click();
}



  // async completeOnboarding(data: OnboardingData = {}) {
  //   // Card Selection
  //   await this.page.getByRole('radio', {
  //     name: data.cardName || 'Test card image two Type : GC'
  //   }).check();

  //   await this.fullName.fill(data.fullName || 'Karthik');
  //   await this.nameOnCard.fill(data.nameOnCard || 'Karthik');

  //   if (data.email !== undefined) {
  //     await this.email.fill(data.email);
  //   }

  //   // Card Mode
  //   await this.cardModeDropdown.click();
  //   await this.page.getByRole('option', {
  //     name: data.cardMode || 'Physical Card'
  //   }).click();

  //   // Gender
  //   const gender = data.gender ?? 'Male';
  //   await this.genderDropdown.click();
  //   // Wait for listbox to be visible
  //   await this.page.waitForSelector('[role="listbox"]', { state: 'visible' });
  //   // Click exact matching option
  //   await this.page
  //   .getByRole('option', { name: gender, exact: true })
  //   .click();

  //   // DOB (Must be below 25/02/2008)
  //   await this.dob.fill(data.dob || getExact18Dob());

  //   await this.address1.fill('Address Line 1');
  //   await this.address2.fill('Address Line 2');
  //   await this.pincode.fill(data.pincode || '560001');
  //   await this.city.fill('Bangalore');
  //   await this.state.fill('Karnataka');
  //   await this.nextButton.click();
  // }



  async completeOnboarding(data: OnboardingData) {

  // Card Selection
  await this.page.getByRole('radio', {
    name: data.cardName!
  }).check();

  await this.fullName.fill(data.fullName!);
  await this.nameOnCard.fill(data.nameOnCard!);

  if (data.email) {
    await this.email.fill(data.email);
  }

  // Card Mode
  await this.cardModeDropdown.click();
  await this.page.getByRole('option', {
    name: data.cardMode!
  }).click();

  // Gender
  await this.genderDropdown.click();
  await this.page.waitForSelector('[role="listbox"]', { state: 'visible' });
  await this.page
    .getByRole('option', { name: data.gender!, exact: true })
    .click();

  await this.dob.fill(data.dob!);

  // 🟢 Address ONLY if Physical Card
  if (data.cardMode === 'Physical Card') {
    await this.address1.fill(data.address1!);
    await this.address2.fill(data.address2!);
    await this.landmark.fill(data.landmark || '');
    await this.pincode.fill(data.pincode!);
    await this.city.fill(data.city!);
    await this.state.fill(data.state!);
  }

  await this.nextButton.click();
}




  async goToHome() {
    await this.goToHomeButton.waitFor({ state: 'visible' });
    await this.goToHomeButton.click();
  }
}
