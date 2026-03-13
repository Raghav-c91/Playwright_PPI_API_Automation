import crypto from 'crypto';

/**
 * Generate an HMAC-SHA256 hex signature for a raw payload string.
 */
export function generateHmacSignature(payload: string, secret: string): string {
    return crypto
        .createHmac('sha256', Buffer.from(secret))
        .update(Buffer.from(payload))
        .digest('hex');
}

/**
 * Validate a received HMAC-SHA256 signature against the expected value.
 * Uses timing-safe comparison to prevent timing attacks.
 */
export function validateHmacSignature(
    payload: string,
    secret: string,
    receivedSignature: string
): boolean {
    const expected = generateHmacSignature(payload, secret);
    if (expected.length !== receivedSignature.length) return false;
    return crypto.timingSafeEqual(
        Buffer.from(expected, 'hex'),
        Buffer.from(receivedSignature, 'hex')
    );
}
