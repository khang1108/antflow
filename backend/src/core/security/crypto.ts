import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Clock, PasswordHasher, PasswordHashResult, TokenGenerator } from './ports';

export class ScryptPasswordHasher implements PasswordHasher {
  private readonly keyLength = 64;

  hash(password: string): PasswordHashResult {
    const saltHex = randomBytes(16).toString('hex');
    const hashHex = scryptSync(password, saltHex, this.keyLength).toString('hex');
    return { saltHex, hashHex };
  }

  verify(password: string, saltHex: string, expectedHashHex: string): boolean {
    if (!saltHex || !expectedHashHex) {
      return false;
    }
    const candidateHex = scryptSync(password, saltHex, this.keyLength).toString('hex');
    const expectedBuf = Buffer.from(expectedHashHex, 'hex');
    const candidateBuf = Buffer.from(candidateHex, 'hex');
    if (expectedBuf.length !== candidateBuf.length) {
      return false;
    }
    return timingSafeEqual(expectedBuf, candidateBuf);
  }
}

export class CryptoTokenGenerator implements TokenGenerator {
  generateToken(): string {
    return randomBytes(32).toString('base64url');
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }

  generateId(prefix?: string): string {
    const id = randomUUID();
    return prefix ? `${prefix}_${id}` : id;
  }
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
