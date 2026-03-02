import { test, expect } from '@playwright/test';
import { OnboardingPage, getExact18Dob } from '../../pages/onboarding.page';
import { TestDataGenerator } from '../../utils/testDataGenerator';


test.describe.parallel('Customer Signup & Onboarding Flow', () => {


test('Positive - Digital Card (Address Optional)', async ({ page }) => {

  const onboarding = new OnboardingPage(page);

  const genders = ['Male', 'Female', 'Transgender'] as const;
  const randomGender = genders[Math.floor(Math.random() * genders.length)];

  await onboarding.navigate();
  await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
  await onboarding.enterOtp();

  await onboarding.completeOnboarding({
    cardName: 'Test card image two Type : GC',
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

  const onboarding = new OnboardingPage(page);

  const genders = ['Male', 'Female', 'Transgender'] as const;
  const randomGender = genders[Math.floor(Math.random() * genders.length)];

  await onboarding.navigate();
  await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
  await onboarding.enterOtp();

  await onboarding.completeOnboarding({
    cardName: 'Test card image two Type : GC',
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

  const onboarding = new OnboardingPage(page);

  const genders = ['Male', 'Female', 'Transgender'] as const;
  const randomGender = genders[Math.floor(Math.random() * genders.length)];

  await onboarding.navigate();
  await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
  await onboarding.enterOtp();

  await onboarding.completeOnboarding({
    cardName: 'Test card image two Type : GC',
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

  const onboarding = new OnboardingPage(page);
  const name20 = TestDataGenerator.generateAlphaString(20);

  await onboarding.navigate();
  await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
  await onboarding.enterOtp();

  await onboarding.completeOnboarding({
    cardName: 'Test card image two Type : GC',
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

  const onboarding = new OnboardingPage(page);

  const genders = ['Male', 'Female', 'Transgender'] as const;
  const randomGender = genders[Math.floor(Math.random() * genders.length)];

  await onboarding.navigate();
  await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
  await onboarding.enterOtp();

  await onboarding.completeOnboarding({
    cardName: 'Test card image two Type : GC',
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

    const onboarding = new OnboardingPage(page);

    await onboarding.navigate();
    await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
    await onboarding.enterOtp();

    await onboarding.completeOnboarding({
      cardName: 'Test card image two Type : GC',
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

    const onboarding = new OnboardingPage(page);
    const name25 = TestDataGenerator.generateAlphaString(25);

    await onboarding.navigate();
    await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
    await onboarding.enterOtp();

    await onboarding.completeOnboarding({
      cardName: 'Test card image two Type : GC',
      cardMode: mode,
      fullName: TestDataGenerator.generateAlphaString(8),
      nameOnCard: name25,
      dob: TestDataGenerator.generateRandomDOB(1980, 2004),
      gender: 'Male',

      // Only required if physical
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

    const onboarding = new OnboardingPage(page);

    await onboarding.navigate();
    await onboarding.signupWithPhone(TestDataGenerator.generateValidMobileNumber());
    await onboarding.enterOtp();

    await onboarding.completeOnboarding({
      cardName: 'Test card image two Type : GC',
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





















// //exatly 18 years old should be accepted
// test('Positive - Exactly 18 years old is valid', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();
//   await onboarding.signupWithPhone('8861913702');
//   await onboarding.enterOtp();

//   await onboarding.completeOnboarding({
//     dob: getExact18Dob()
//   });

//   await expect(page).toHaveURL(/home|dashboard/i);
// });


// test('Positive - Boundary Pincode 6 digits', async ({ page }) => {
//     const onboarding = new OnboardingPage(page);

//     await onboarding.navigate();
//     await onboarding.signupWithPhone('8861913702');
//     await onboarding.enterOtp();

//     await onboarding.completeOnboarding({
//       pincode: '560001'
//     });
//     await expect(page).toHaveURL(/home|dashboard/i);
// });


// test('Positive - Different Gender (Female)', async ({ page }) => {
//     const onboarding = new OnboardingPage(page);

//     await onboarding.navigate();
//     await onboarding.signupWithPhone('8861913701');
//     await onboarding.enterOtp();

//     await onboarding.completeOnboarding({
//       gender: 'Female'
//     });

//     await expect(page).toHaveURL(/home|dashboard/i);
// });


// test('Positive - Different Card Selection', async ({ page }) => {
//     const onboarding = new OnboardingPage(page);

//     await onboarding.navigate();
//     await onboarding.signupWithPhone('8861913702');
//     await onboarding.enterOtp();

//     await onboarding.completeOnboarding({
//       cardName: 'Test card image one Type : GC'
//     });

//     await expect(page).toHaveURL(/home|dashboard/i);
// });


// test('Positive - Valid phone navigates to OTP screen', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();
//   await onboarding.signupWithPhone('8861913702');

//   await expect(onboarding.verifyOtpButton).toBeVisible();
// });


// test('Positive - Valid OTP navigates to onboarding page', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();
//   await onboarding.signupWithPhone('8861913702');
//   await onboarding.enterOtp();

//   await expect(onboarding.fullName).toBeVisible();
// });



// test('Negative - Invalid 10 digit phone validation', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();

//   await onboarding.phoneInput.fill('12345543');
//   await onboarding.phoneInput.press('Enter');

//   await expect(onboarding.phoneError).toBeVisible();

//   await onboarding.phoneInput.fill('12345543123');

//   await expect(onboarding.phoneError).toBeVisible();
// });


// test('Negative - Invalid OTP', async ({ page }) => {
//     const onboarding = new OnboardingPage(page);

//     await onboarding.navigate();
//     await onboarding.signupWithPhone('8861913702');
//     await onboarding.enterOtp('000000');

//     await expect(page.locator('text=Invalid OTP')).toBeVisible();
// });

// test('Negative - Empty phone number', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();
//   await onboarding.signupWithPhone('');

//   await expect(page.locator('text=required')).toBeVisible();
// });


// test('Negative - Phone with alphabets', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();
//   await onboarding.signupWithPhone('abcd12345');

//   await expect(page.locator('text=Invalid')).toBeVisible();
// });

// test('Phone accepted - OTP screen opens', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();
//   await onboarding.signupWithPhone('8861913702');

//   await expect(page.getByRole('button', { name: 'Verify OTP' }))
//     .toBeVisible();
// });


// test('Negative - Partial OTP', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();
//   await onboarding.signupWithPhone('8861913702');

//   await onboarding.enterOtp('123');
//   await expect(page.locator('text=Invalid OTP')).toBeVisible();
// });


// test('Negative - Submit empty onboarding form', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();
//   await onboarding.signupWithPhone('8861913702');
//   await onboarding.enterOtp('111111');

//   await onboarding.nextButton.click();

//   await expect(page.locator('text=Full Name')).toBeVisible();
// });

// test('Negative - Invalid email format', async ({ page }) => {
//   const onboarding = new OnboardingPage(page);

//   await onboarding.navigate();
//   await onboarding.signupWithPhone('8861913702');
//   await onboarding.enterOtp('111111');

//   await onboarding.cardRadio.check();
//   await onboarding.fullName.fill('Karthik');
//   await onboarding.nameOnCard.fill('Karthik');
//   await onboarding.email.fill('invalidemail');

//   await onboarding.nextButton.click();

//   await expect(page.locator('text=Invalid email')).toBeVisible();
// });




// // test('Negative - Future DOB', async ({ page }) => {
// //   const onboarding = new OnboardingPage(page);

// //   await onboarding.navigate();
// //   await onboarding.signupWithPhone('8861913702');
// //   await onboarding.enterOtp('111111');

// //   await onboarding.cardRadio.check();
// //   await onboarding.fullName.fill('Karthik');
// //   await onboarding.nameOnCard.fill('Karthik');
// //   await onboarding.dob.fill('2099-01-01');

// //   await onboarding.nextButton.click();

// //   await expect(page.locator('text=Invalid Date')).toBeVisible();
// // });


});
