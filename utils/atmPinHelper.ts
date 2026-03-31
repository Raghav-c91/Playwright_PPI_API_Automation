import { chromium, Browser, Page } from '@playwright/test';
import { customerPortalUrl } from '../playwright.config';
import { DEFAULT_CARDHOLDER_MPIN, DEFAULT_CARDHOLDER_OTP } from './cardholderTestCredentials';

export class AtmPinHelper {
    private baseUrl: string;

    constructor(_env?: string) {
        this.baseUrl = customerPortalUrl;
    }

    /**
     * Sets ATM PIN for a cardholder via the customer portal UI
     * Launches its own browser in HEADED mode for reliability
     * @param mobile - Cardholder mobile number (10 digits, without country code)
     * @param mpin - 6-digit MPIN for login
     * @param otp - 6-digit OTP for verification
     * @param atmPin - 4-digit ATM PIN to set
     */
    async setAtmPin(
        mobile: string,
        mpin: string = DEFAULT_CARDHOLDER_MPIN,
        otp: string = DEFAULT_CARDHOLDER_OTP,
        atmPin: string = '1111'
    ): Promise<void> {
        if (!mobile) {
            throw new Error('Mobile number is required for ATM PIN setup');
        }

        let browser: Browser | undefined;
        let page: Page | undefined;

        try {
            console.log(`Setting ATM PIN for cardholder: ${mobile}`);
            console.log('Launching browser in HEADED mode for UI automation...');

            // Launch browser in headed mode (works better than headless for this UI)
            browser = await chromium.launch({ headless: false });
            const context = await browser.newContext();
            page = await context.newPage();

            // Navigate to customer portal
            console.log(`Navigating to ${this.baseUrl}...`);
            await page.goto(this.baseUrl, { waitUntil: 'networkidle', timeout: 30000 });

            // Enter mobile number (remove country code if present)
            // Only remove '91' if mobile is 12 digits (country code + 10 digit number)
            const cleanMobile = (mobile.startsWith('91') && mobile.length === 12) ? mobile.substring(2) : mobile;
            console.log(`Entering mobile: ${cleanMobile}`);

            const phoneInput = page.getByRole('textbox', { name: 'Phone number' });
            await phoneInput.waitFor({ state: 'visible', timeout: 10000 });
            await phoneInput.click();
            await phoneInput.type(cleanMobile);

            // Check if we need to register (Verify OTP button appears) or login (MPIN fields appear)
            console.log('Checking if registration is needed...');
            await page.waitForTimeout(2000); // Wait for UI to react

            const verifyOtpBtn = page.getByRole('button', { name: 'Verify OTP' });

            if (await verifyOtpBtn.isVisible()) {
                console.log('New user detected. Proceeding with registration...');

                // 1. Enter OTP for Registration
                console.log('Entering Registration OTP...');
                const otpDigits = otp.split('');
                // The OTP inputs might be spinbuttons or textboxes depending on the UI library
                // Based on codegen: page.getByRole('spinbutton').first().fill('1');
                const otpInputs = page.getByRole('spinbutton');
                if (await otpInputs.count() > 0) {
                    for (let i = 0; i < 6; i++) {
                        await otpInputs.nth(i).fill(otpDigits[i]);
                        await page.waitForTimeout(100);
                    }
                } else {
                    // Fallback to textboxes if spinbuttons aren't found
                    const textInputs = page.locator('input[type="text"], input[type="tel"]');
                    // Filter to likely OTP inputs (usually 6 in a row)
                    for (let i = 0; i < 6; i++) {
                        await textInputs.nth(i).fill(otpDigits[i]);
                        await page.waitForTimeout(100);
                    }
                }

                await verifyOtpBtn.click();

                // 2. Set MPIN (New MPIN + Confirm MPIN)
                console.log('Setting new MPIN...');
                await page.waitForTimeout(2000);

                // Based on codegen, these might be textboxes or generic inputs
                // Codegen showed: page.locator('[id=":rg:"]').fill('1'); which is brittle.
                // But later showed: page.getByRole('textbox').first().fill('1');
                // There should be 12 inputs total (6 for new, 6 for confirm)

                const mpinInputs = page.locator('input'); // Generic locator to catch all
                // We expect 12 inputs for MPIN setup

                const mpinDigits = mpin.split('');

                // Fill first 6 (New MPIN)
                for (let i = 0; i < 6; i++) {
                    // We might need to be more specific if there are other inputs
                    // Using .nth() on generic inputs is risky but matches the codegen pattern of sequential filling
                    // Let's try to find inputs that look like MPIN fields (usually type password or tel)
                    // Codegen used getByRole('textbox') for the second set.

                    // Let's try filling the first 12 visible inputs that are not the phone number
                    // Actually, the phone number field might still be there or gone.

                    // Safer approach: Wait for "Submit" button to be visible, implying the form is loaded
                    await page.getByRole('button', { name: 'Submit' }).waitFor();

                    // Fill all 12 inputs found in the main area
                    // We'll use a broad selector and filter by visibility
                }

                // Refined MPIN Set Logic based on Codegen
                // page.locator('[id=":rg:"]').fill('1'); ...
                // page.getByRole('textbox').first().fill('1'); ...

                // Let's try to find all inputs that are empty and fill them
                const allInputs = page.locator('input:not([type="hidden"])');
                const inputCount = await allInputs.count();
                console.log(`Found ${inputCount} inputs for MPIN setup.`);

                if (inputCount >= 12) {
                    // Fill New MPIN (First 6)
                    for (let i = 0; i < 6; i++) {
                        await allInputs.nth(i).fill(mpinDigits[i]);
                        await page.waitForTimeout(50);
                    }
                    // Fill Confirm MPIN (Next 6)
                    for (let i = 0; i < 6; i++) {
                        await allInputs.nth(i + 6).fill(mpinDigits[i]);
                        await page.waitForTimeout(50);
                    }
                } else {
                    // Fallback: Try to fill any visible input that isn't filled
                    // This is tricky. Let's assume standard 12 inputs.
                    console.log('Warning: Unexpected number of inputs for MPIN setup.');
                }

                await page.getByRole('button', { name: 'Submit' }).click();

                // 3. Now we are back to Login Screen
                console.log('Registration complete. Proceeding to Login...');
                await page.waitForTimeout(3000);

                // Re-enter mobile if needed (Codegen showed entering mobile again)
                const phoneInputLogin = page.getByRole('textbox', { name: 'Phone number' });
                if (await phoneInputLogin.isVisible()) {
                    await phoneInputLogin.click();
                    await phoneInputLogin.fill(cleanMobile);
                }
            }

            // --- Login Flow (Standard) ---
            console.log('Waiting for MPIN fields (Login)...');
            await page.waitForTimeout(2000);

            // Enter MPIN (6 digits) — use pressSequentially so controlled inputs trigger validation and enable Submit
            console.log('Entering MPIN for Login...');
            const mpinDigits = mpin.split('');
            let passwordInputs = page.locator('input[type="password"]');
            if (await passwordInputs.count() < 6) {
                passwordInputs = page.locator('input:not([name="mobile"]):not([type="hidden"])');
            }
            for (let i = 0; i < 6; i++) {
                const input = passwordInputs.nth(i);
                if (await input.isVisible().catch(() => false)) {
                    await input.click();
                    await input.pressSequentially(mpinDigits[i], { delay: 80 });
                    await page.waitForTimeout(100);
                }
            }
            await page.waitForTimeout(500);

            // Submit login — wait for button to become enabled then click
            console.log('Submitting login...');
            const loginSubmitBtn = page.getByRole('button', { name: 'Submit' });
            await loginSubmitBtn.waitFor({ state: 'visible', timeout: 10000 });
            await loginSubmitBtn.click({ timeout: 20000 });

            // Wait for login to complete and dashboard to load
            console.log('Waiting for dashboard...');
            await page.waitForLoadState('networkidle', { timeout: 30000 });
            await page.waitForTimeout(5000); // Increased from 3s to 5s

            // Select newly created card from dropdown
            console.log('Selecting newly created card from dropdown...');
            try {
                // Click on the card dropdown
                const cardDropdown = page.locator('//*[@id="active-card-open-select"]');
                if (await cardDropdown.isVisible({ timeout: 5000 })) {
                    await cardDropdown.click();
                    await page.waitForTimeout(1000);

                    // Press down arrow to navigate to the last card (newly created)
                    // Typically press down arrow 8-9 times to reach the bottom
                    console.log('Navigating to newly created card (bottom of list)...');
                    for (let i = 0; i < 10; i++) {
                        await page.keyboard.press('ArrowDown');
                        await page.waitForTimeout(200);
                    }

                    // Press Enter to select the card
                    await page.keyboard.press('Enter');
                    await page.waitForTimeout(1000);
                    console.log('✅ Selected newly created card');
                } else {
                    console.log('⚠️ Card dropdown not found, proceeding with default card');
                }
            } catch (e) {
                console.log(`⚠️ Failed to select card from dropdown: ${e}. Proceeding with default card.`);
            }

            console.log('Clicking Set / Reset PIN button...');

            // Try multiple button selectors (button text might vary)
            const buttonSelectors = [
                page.getByRole('button', { name: 'Set / Reset PIN' }),
                page.getByRole('button', { name: /set.*pin/i }),
                page.getByRole('button', { name: /reset.*pin/i }),
                page.locator('button:has-text("Set / Reset PIN")'),
                page.locator('button:has-text("Set PIN")'),
                page.locator('button:has-text("Reset PIN")'),
            ];

            let buttonClicked = false;
            for (const selector of buttonSelectors) {
                try {
                    if (await selector.isVisible({ timeout: 60000 })) {
                        await selector.click({ timeout: 60000 });
                        buttonClicked = true;
                        console.log('✅ Found and clicked PIN button');
                        break;
                    }
                } catch (e) {
                    // Try next selector
                    continue;
                }
            }

            if (!buttonClicked) {
                console.error('❌ Set / Reset PIN button not found. Available buttons:');
                const allButtons = await page.locator('button').all();
                for (const btn of allButtons) {
                    const text = await btn.textContent().catch(() => '');
                    console.log(`  - Button: "${text}"`);
                }
                throw new Error('Set / Reset PIN button not found after login');
            }

            // Work within the iframe
            console.log('Waiting for iframe...');
            await page.waitForTimeout(3000);
            const iframe = page.locator('iframe[title="ResetATM pin webview"]').contentFrame();

            if (!iframe) {
                throw new Error('ATM PIN iframe not found');
            }

            // Enter OTP (6 digits) — use pressSequentially so controlled inputs fire onChange and enable Verify button
            console.log('Entering OTP in iframe...');
            const otpDigits = otp.split('');
            const otpTextBoxes = iframe.getByRole('textbox');
            for (let i = 0; i < 6; i++) {
                const box = otpTextBoxes.nth(i);
                await box.waitFor({ state: 'visible', timeout: 10000 });
                await box.click();
                await box.pressSequentially(otpDigits[i], { delay: 50 });
                await page.waitForTimeout(100);
            }
            // Allow UI to run validation and enable the verify button
            await page.waitForTimeout(2000);

            // Verify OTP — try "Verify OTP" first, then "Submit" (iframe label can vary)
            console.log('Verifying OTP...');
            const iframeVerifyOtpBtn = iframe.getByRole('button', { name: 'Verify OTP' });
            const iframeSubmitBtn = iframe.getByRole('button', { name: 'Submit' });
            const verifyBtn = (await iframeVerifyOtpBtn.isVisible().catch(() => false))
                ? iframeVerifyOtpBtn
                : iframeSubmitBtn;
            await verifyBtn.waitFor({ state: 'visible', timeout: 10000 });
            // Wait for button to be enabled (up to 15s) then click
            await verifyBtn.click({ timeout: 20000 });

            // Wait for OTP verification
            await page.waitForTimeout(4000);

            // Enter ATM PIN (4 digits, entered twice for confirmation)
            console.log('Entering ATM PIN...');
            const pinDigits = atmPin.split('');

            // First entry (PIN)
            for (let i = 0; i < 4; i++) {
                await iframe.getByRole('textbox').nth(i).fill(pinDigits[i], { timeout: 10000 });
                await page.waitForTimeout(200);
            }

            // Second entry (Confirm PIN)
            for (let i = 0; i < 4; i++) {
                await iframe.getByRole('textbox').nth(i + 4).fill(pinDigits[i], { timeout: 10000 });
                await page.waitForTimeout(200);
            }

            // Submit PIN reset
            console.log('Submitting PIN reset...');
            await iframe.getByRole('button', { name: 'Reset' }).click({ timeout: 15000 });

            // Wait for success message
            console.log('Waiting for success confirmation...');
            await iframe.getByRole('heading', { name: 'PIN Set Successfully' }).waitFor({ timeout: 200000 });

            console.log(`✅ ATM PIN set successfully for ${mobile}`);

        } catch (error) {
            console.error(`❌ Failed to set ATM PIN for ${mobile}:`, error);
            throw error;
        } finally {
            // Always close browser, even on error
            if (browser) {
                console.log('Closing browser...');
                await browser.close();
                console.log('Browser closed');
            }
        }
    }
    /**
     * Sets up MPIN for a cardholder via the customer portal UI (stops after login)
     * Launches its own browser in HEADED mode for reliability
     * @param mobile - Cardholder mobile number (10 digits, without country code)
     * @param mpin - 6-digit MPIN for login
     * @param otp - 6-digit OTP for verification
     */
    async setupMpinOnly(
        mobile: string,
        mpin: string = DEFAULT_CARDHOLDER_MPIN,
        otp: string = DEFAULT_CARDHOLDER_OTP
    ): Promise<void> {
        if (!mobile) {
            throw new Error('Mobile number is required for MPIN setup');
        }

        let browser: Browser | undefined;
        let page: Page | undefined;

        try {
            console.log(`Setting up MPIN for cardholder: ${mobile}`);
            console.log('Launching browser in HEADED mode for UI automation...');

            // Launch browser in headed mode
            browser = await chromium.launch({ headless: false });
            const context = await browser.newContext();
            page = await context.newPage();

            // Navigate to customer portal
            console.log(`Navigating to ${this.baseUrl}...`);
            await page.goto(this.baseUrl, { waitUntil: 'networkidle', timeout: 30000 });

            // Enter mobile number
            const cleanMobile = (mobile.startsWith('91') && mobile.length === 12) ? mobile.substring(2) : mobile;
            console.log(`Entering mobile: ${cleanMobile}`);

            const phoneInput = page.getByRole('textbox', { name: 'Phone number' });
            await phoneInput.waitFor({ state: 'visible', timeout: 10000 });
            await phoneInput.click();
            await phoneInput.type(cleanMobile);

            // Check if we need to register
            console.log('Checking if registration is needed...');
            await page.waitForTimeout(2000);

            const verifyOtpBtn = page.getByRole('button', { name: 'Verify OTP' });

            if (await verifyOtpBtn.isVisible()) {
                console.log('New user detected. Proceeding with registration...');

                // 1. Enter OTP for Registration
                console.log('Entering Registration OTP...');
                const otpDigits = otp.split('');
                const otpInputs = page.getByRole('spinbutton');

                if (await otpInputs.count() > 0) {
                    for (let i = 0; i < 6; i++) {
                        await otpInputs.nth(i).fill(otpDigits[i]);
                        await page.waitForTimeout(100);
                    }
                } else {
                    const textInputs = page.locator('input[type="text"], input[type="tel"]');
                    for (let i = 0; i < 6; i++) {
                        await textInputs.nth(i).fill(otpDigits[i]);
                        await page.waitForTimeout(100);
                    }
                }

                await verifyOtpBtn.click();

                // 2. Set MPIN
                console.log('Setting new MPIN...');
                await page.waitForTimeout(2000);

                const mpinDigits = mpin.split('');
                const allInputs = page.locator('input:not([type="hidden"])');

                // Wait for inputs to be ready
                await page.getByRole('button', { name: 'Submit' }).waitFor();

                const inputCount = await allInputs.count();
                if (inputCount >= 12) {
                    // Fill New MPIN
                    for (let i = 0; i < 6; i++) {
                        await allInputs.nth(i).fill(mpinDigits[i]);
                        await page.waitForTimeout(50);
                    }
                    // Fill Confirm MPIN
                    for (let i = 0; i < 6; i++) {
                        await allInputs.nth(i + 6).fill(mpinDigits[i]);
                        await page.waitForTimeout(50);
                    }
                }

                await page.getByRole('button', { name: 'Submit' }).click();

                // 3. Login
                console.log('Registration complete. Proceeding to Login...');
                await page.waitForTimeout(3000);

                const phoneInputLogin = page.getByRole('textbox', { name: 'Phone number' });
                if (await phoneInputLogin.isVisible()) {
                    await phoneInputLogin.click();
                    await phoneInputLogin.fill(cleanMobile);
                }
            }

            // Login Flow
            console.log('Waiting for MPIN fields (Login)...');
            await page.waitForTimeout(2000);

            console.log('Entering MPIN for Login...');
            const mpinDigits = mpin.split('');
            let passwordInputs = await page.locator('input[type="password"]');

            if (await passwordInputs.count() < 6) {
                passwordInputs = page.locator('input:not([name="mobile"]):not([type="hidden"])');
            }

            for (let i = 0; i < 6; i++) {
                if (await passwordInputs.nth(i).isVisible()) {
                    await passwordInputs.nth(i).fill(mpinDigits[i]);
                    await page.waitForTimeout(100);
                }
            }

            console.log('Submitting login...');
            await page.getByRole('button', { name: 'Submit' }).click();

            // Wait for dashboard
            console.log('Waiting for dashboard...');
            await page.waitForLoadState('networkidle', { timeout: 30000 });
            await page.waitForTimeout(5000);

            console.log(`✅ MPIN setup and login successful for ${mobile}`);

        } catch (error) {
            console.error(`❌ Failed to set up MPIN for ${mobile}:`, error);
            throw error;
        } finally {
            if (browser) {
                console.log('Closing browser...');
                await browser.close();
            }
        }
    }
}
