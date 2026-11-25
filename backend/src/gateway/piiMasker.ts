/**
 * Masks values that may identify a person or carry a credential before traffic is persisted.
 * Applied to the request path only (the query string is never stored).
 */
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** Long opaque tokens: hex / base64 / base64url runs of 20+ chars. */
const OPAQUE = /[A-Za-z0-9+/_=-]{20,}/g;
/** Account, phone, card numbers: 6+ consecutive digits. */
const DIGITS = /\d{6,}/g;

export function maskPii(value: string): string {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // Keep the raw form; it is masked below just the same.
  }
  return decoded.replace(EMAIL, '<email>').replace(OPAQUE, '<token>').replace(DIGITS, '<num>').slice(0, 500);
}
