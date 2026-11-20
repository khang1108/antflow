export interface PasswordHashResult {
  saltHex: string;
  hashHex: string;
}

export interface PasswordHasher {
  hash(password: string): PasswordHashResult;
  verify(password: string, saltHex: string, expectedHashHex: string): boolean;
}

export interface TokenGenerator {
  generateToken(): string;
  hashToken(token: string): string;
  generateId(prefix?: string): string;
}

export interface Clock {
  now(): Date;
}
