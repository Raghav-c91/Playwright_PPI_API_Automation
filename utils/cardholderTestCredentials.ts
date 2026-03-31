/**
 * Defaults for cardholder API flows (MPIN setup + login) and portal MPIN/OTP fields.
 * MPIN must not be all-identical or sequential — platform rejects e.g. 111111 / 123456.
 */
export const DEFAULT_CARDHOLDER_MPIN = '015243';

/** Mock OTP for sandbox verify during MPIN setup (unchanged unless env restricts it). */
export const DEFAULT_CARDHOLDER_OTP = '111111';
