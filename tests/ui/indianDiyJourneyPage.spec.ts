import { test, expect } from '@playwright/test';
import { indianDiyJourneypage, getExact18Dob } from '../../pages/indianDiyJourneypage';
import { TestDataGenerator } from '../../utils/testDataGenerator';

test.describe.parallel('Customer Signup & Onboarding Flow', () => {

  test('Positive - Digital Card (Address Optional)', async ({ page }) => {

    const onboarding = new indianDiyJourneypage(page);

    const genders = ['Male', 'Female', 'Transgender'] as const;
    const randomGender = genders[Math.floor(Math.random() * genders.length)];

    await onboarding.navigate();
    await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
    await onboarding.enterOtp();

    await onboarding.completeOnboarding({
      //cardName: 'Test card image two Type : GC',
      cardMode: 'Digital Card',

      fullName: TestDataGenerator.generateAlphaString(8),
      nameOnCard: TestDataGenerator.generateAlphaString(8),
      email: TestDataGenerator.generateRandomEmail(),
      dob: TestDataGenerator.generateRandomDOB(1980, 2004),
      gender: randomGender,

      // No address passed
    });

    await expect(onboarding.goToHomeButton).toBeVisible({ timeout: 15000 });
  });

  test('Positive - Physical Card (Address Mandatory)', async ({ page }) => {

    const onboarding = new indianDiyJourneypage(page);

    const genders = ['Male', 'Female', 'Transgender'] as const;
    const randomGender = genders[Math.floor(Math.random() * genders.length)];

    await onboarding.navigate();
    await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
    await onboarding.enterOtp();

    await onboarding.completeOnboarding({
      //cardName: 'Test card image two Type : GC',
      cardMode: 'Physical Card',

      fullName: TestDataGenerator.generateAlphaString(8),
      nameOnCard: TestDataGenerator.generateAlphaString(8),
      email: TestDataGenerator.generateRandomEmail(),
      dob: TestDataGenerator.generateRandomDOB(1980, 2004),
      gender: randomGender,

      address1: TestDataGenerator.generateAlphaString(12) + ' Street',
      address2: TestDataGenerator.generateAlphaString(10) + ' Avenue',
      landmark: TestDataGenerator.generateAlphaString(8) + ' Landmark',
      pincode: TestDataGenerator.generatePincode(),
      city: TestDataGenerator.generateAlphaString(6),
      state: TestDataGenerator.generateAlphaString(6),
    });

    await expect(onboarding.goToHomeButton).toBeVisible({ timeout: 15000 });
  });

  test('Positive - Minimum Age Boundary (Exactly 18)', async ({ page }) => {

    const onboarding = new indianDiyJourneypage(page);

    const genders = ['Male', 'Female', 'Transgender'] as const;
    const randomGender = genders[Math.floor(Math.random() * genders.length)];

    await onboarding.navigate();
    await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
    await onboarding.enterOtp();

    await onboarding.completeOnboarding({
      cardMode: 'Digital Card',

      fullName: TestDataGenerator.generateAlphaString(8),
      nameOnCard: TestDataGenerator.generateAlphaString(8),
      email: TestDataGenerator.generateRandomEmail(),
      dob: getExact18Dob(),   // Boundary value
      gender: randomGender
    });

    await expect(onboarding.goToHomeButton).toBeVisible({ timeout: 15000 });
  });

  test('Positive - Name on Card exactly 20 characters', async ({ page }) => {

    const onboarding = new indianDiyJourneypage(page);
    const name20 = TestDataGenerator.generateAlphaString(20);

    await onboarding.navigate();
    await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
    await onboarding.enterOtp();

    await onboarding.completeOnboarding({
      cardMode: 'Digital Card',
      fullName: TestDataGenerator.generateAlphaString(8),
      nameOnCard: name20,
      email: TestDataGenerator.generateRandomEmail(),
      dob: TestDataGenerator.generateRandomDOB(1980, 2004),
      gender: 'Male'
    });

    await expect(onboarding.goToHomeButton).toBeVisible({ timeout: 15000 });
  });

  test('Positive - Email Optional', async ({ page }) => {

    const onboarding = new indianDiyJourneypage(page);

    const genders = ['Male', 'Female', 'Transgender'] as const;
    const randomGender = genders[Math.floor(Math.random() * genders.length)];

    await onboarding.navigate();
    await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
    await onboarding.enterOtp();

    await onboarding.completeOnboarding({
      cardMode: 'Digital Card',

      fullName: TestDataGenerator.generateAlphaString(8),
      nameOnCard: TestDataGenerator.generateAlphaString(8),
      // Email intentionally not passed
      dob: TestDataGenerator.generateRandomDOB(1980, 2004),
      gender: randomGender
    });

    await expect(onboarding.goToHomeButton).toBeVisible({ timeout: 15000 });
  });

  const genders = ['Male', 'Female', 'Transgender'] as const;

  for (const gender of genders) {

    test(`Positive - Digital Card with Gender: ${gender}`, async ({ page }) => {

      const onboarding = new indianDiyJourneypage(page);

      await onboarding.navigate();
      await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
      await onboarding.enterOtp();

      await onboarding.completeOnboarding({
        cardMode: 'Digital Card',

        fullName: TestDataGenerator.generateAlphaString(8),
        nameOnCard: TestDataGenerator.generateAlphaString(8),
        email: TestDataGenerator.generateRandomEmail(),
        dob: TestDataGenerator.generateRandomDOB(1980, 2004),
        gender: gender
      });

      await expect(onboarding.goToHomeButton).toBeVisible({ timeout: 15000 });
    });
  }

  /* -------------------- NEGATIVE TESTS -------------------- */

  const cardModes = ['Digital Card', 'Physical Card'] as const;

  for (const mode of cardModes) {

    test(`Negative - Name on Card > 20 characters (${mode})`, async ({ page }) => {

      const onboarding = new indianDiyJourneypage(page);
      const name25 = TestDataGenerator.generateAlphaString(25);

      await onboarding.navigate();
      await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
      await onboarding.enterOtp();

      await onboarding.completeOnboarding({
        cardMode: mode,
        fullName: TestDataGenerator.generateAlphaString(8),
        nameOnCard: name25,
        dob: TestDataGenerator.generateRandomDOB(1980, 2004),
        gender: 'Male',

        ...(mode === 'Physical Card' && {
          address1: 'Street',
          address2: 'Area',
          pincode: '560001',
          city: 'City',
          state: 'State'
        })
      });

      await expect(onboarding.nameOnCardValidationError)
        .toContainText('Max of 20 characters');
    });
  }

  for (const mode of cardModes) {

    test(`Negative - Invalid Email (${mode})`, async ({ page }) => {

      const onboarding = new indianDiyJourneypage(page);

      await onboarding.navigate();
      await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
      await onboarding.enterOtp();

      await onboarding.completeOnboarding({
        cardMode: mode,
        fullName: TestDataGenerator.generateAlphaString(8),
        nameOnCard: TestDataGenerator.generateAlphaString(8),
        email: 'invalid@@mail',
        dob: TestDataGenerator.generateRandomDOB(1980, 2004),
        gender: 'Male',

        ...(mode === 'Physical Card' && {
          address1: 'Street',
          address2: 'Area',
          pincode: '560001',
          city: 'City',
          state: 'State'
        })
      });

      await expect(onboarding.invalidEmailError)
        .toContainText('Enter a valid email');
    });
  }

});