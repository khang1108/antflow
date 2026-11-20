function requireEnv(raw: string | undefined, key: string): string {
  const value = raw?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function requirePositiveInt(raw: string | undefined, key: string): number {
  const parsed = Number(requireEnv(raw, key));
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid positive integer for environment variable: ${key}`);
  }
  return Math.floor(parsed);
}

export const apiConfig = {
  baseUrl: requireEnv(import.meta.env.VITE_API_BASE_URL, 'VITE_API_BASE_URL').replace(
    /\/+$/,
    '',
  ),
  timeoutMs: requirePositiveInt(
    import.meta.env.VITE_API_TIMEOUT_MS,
    'VITE_API_TIMEOUT_MS',
  ),
} as const;
