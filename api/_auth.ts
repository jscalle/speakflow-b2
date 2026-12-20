import crypto from 'node:crypto';

export const MIN_ACCESS_KEY_LENGTH = 32;

export type AccessCheckResult = 'ok' | 'unauthorized' | 'misconfigured';

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Compares two secrets via fixed-length SHA-256 digests so the comparison
 * time does not depend on the length of either value.
 */
function safeEqualSecret(provided: string, expected: string): boolean {
  return crypto.timingSafeEqual(sha256(provided), sha256(expected));
}

/**
 * Validates the `x-speakflow-pin` request header against APP_ACCESS_PIN.
 * Fails closed (`misconfigured`) when the server secret is missing or shorter
 * than MIN_ACCESS_KEY_LENGTH.
 */
export function checkAccessKey(req: any): AccessCheckResult {
  const expected = process.env.APP_ACCESS_PIN?.trim();
  if (!expected || expected.length < MIN_ACCESS_KEY_LENGTH) {
    return 'misconfigured';
  }

  const rawHeader = req?.headers?.['x-speakflow-pin'];
  const provided = Array.isArray(rawHeader)
    ? String(rawHeader[0] || '').trim()
    : String(rawHeader || '').trim();

  if (!provided) return 'unauthorized';
  return safeEqualSecret(provided, expected) ? 'ok' : 'unauthorized';
}

/**
 * Returns true when the request body is within `maxBytes`. Handles both raw
 * string bodies and bodies already parsed into objects by the platform.
 */
export function checkBodySize(req: any, maxBytes: number): boolean {
  const body = req?.body;
  if (typeof body === 'string') {
    return body.length <= maxBytes;
  }
  if (body && typeof body === 'object') {
    const rawLength = req?.headers?.['content-length'];
    const headerValue = Array.isArray(rawLength) ? rawLength[0] : rawLength;
    const declared = Number(headerValue);
    if (headerValue !== undefined && headerValue !== '' && Number.isFinite(declared)) {
      return declared <= maxBytes;
    }
    try {
      return JSON.stringify(body).length <= maxBytes;
    } catch {
      return false;
    }
  }
  return true;
}
