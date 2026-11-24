import { APICallError } from 'ai';

const PROVIDER_ERROR_BODY_LIMIT = 300;

/**
 * Human-readable reason for a failed LLM call. Some providers (Bedrock rejections, non-OpenAI
 * proxies returning HTML/plain text instead of JSON) surface as an APICallError with a thin or
 * empty message, so this falls back to the HTTP status and a slice of the raw response body —
 * the detail an admin needs to tell "wrong model id" from "proxy is down" apart.
 */
export function describeProviderError(error: unknown): string {
  if (APICallError.isInstance(error)) {
    const parts: string[] = [];
    if (error.message.trim()) parts.push(error.message.trim());
    if (error.statusCode !== undefined) parts.push(`HTTP ${error.statusCode}`);
    const body = error.responseBody?.trim();
    if (body && !parts.some((part) => part.includes(body))) {
      parts.push(body.length > PROVIDER_ERROR_BODY_LIMIT ? `${body.slice(0, PROVIDER_ERROR_BODY_LIMIT)}…` : body);
    }
    if (parts.length > 0) return parts.join(' · ');
  }
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  if (error instanceof Error && error.name && error.name !== 'Error') return `${error.name} (no message from provider)`;
  return 'Provider request failed without an error message.';
}
