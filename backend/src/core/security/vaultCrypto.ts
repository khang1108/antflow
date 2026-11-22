import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { ValidationError } from '../errors';

const KEY_LENGTH_BYTES = 32;
const IV_LENGTH_BYTES = 12;
const CIPHER_PREFIX = 'v1';

export interface VaultCryptoOptions {
  masterKey?: Buffer;
  keyFilePath?: string;
  inMemory?: boolean;
}

export interface VaultCrypto {
  encrypt(plaintext: string): string;
  decrypt(ciphertext: string): string;
}

function decodeKeyFromEnv(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === KEY_LENGTH_BYTES) {
    return b64;
  }
  throw new ValidationError(
    'ANTFLOW_VAULT_KEY must be a 64-char hex string or 32-byte base64 key.',
  );
}

function loadOrCreateKeyFile(filePath: string): Buffer {
  if (existsSync(filePath)) {
    const raw = readFileSync(filePath, 'utf-8').trim();
    const key = decodeKeyFromEnv(raw);
    try {
      chmodSync(filePath, 0o600);
    } catch {
      // Best-effort on filesystems that don't support POSIX modes
    }
    return key;
  }

  const key = randomBytes(KEY_LENGTH_BYTES);
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 });
  writeFileSync(filePath, `${key.toString('hex')}\n`, { encoding: 'utf-8', mode: 0o600 });
  try {
    chmodSync(filePath, 0o600);
  } catch {
    // Best-effort
  }
  return key;
}

function resolveMasterKey(options: VaultCryptoOptions): Buffer {
  if (options.masterKey) {
    if (options.masterKey.length !== KEY_LENGTH_BYTES) {
      throw new ValidationError(`Vault masterKey must be ${KEY_LENGTH_BYTES} bytes.`);
    }
    return options.masterKey;
  }

  const envKey = process.env.ANTFLOW_VAULT_KEY;
  if (envKey && envKey.trim().length > 0) {
    return decodeKeyFromEnv(envKey);
  }

  if (options.inMemory) {
    return randomBytes(KEY_LENGTH_BYTES);
  }

  const defaultPath = options.keyFilePath ?? join(homedir(), '.config', 'antflow', 'vault.key');
  return loadOrCreateKeyFile(defaultPath);
}

export function createVaultCrypto(options: VaultCryptoOptions = {}): VaultCrypto {
  const masterKey = resolveMasterKey(options);

  return {
    encrypt(plaintext) {
      const iv = randomBytes(IV_LENGTH_BYTES);
      const cipher = createCipheriv('aes-256-gcm', masterKey, iv);
      const encrypted = Buffer.concat([cipher.update(plaintext, 'utf-8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `${CIPHER_PREFIX}:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
    },

    decrypt(ciphertext) {
      const parts = ciphertext.split(':');
      if (parts.length !== 4 || parts[0] !== CIPHER_PREFIX) {
        throw new ValidationError('Invalid vault ciphertext format.');
      }
      const [, ivB64, tagB64, dataB64] = parts as [string, string, string, string];
      try {
        const iv = Buffer.from(ivB64, 'base64');
        const tag = Buffer.from(tagB64, 'base64');
        const data = Buffer.from(dataB64, 'base64');
        const decipher = createDecipheriv('aes-256-gcm', masterKey, iv);
        decipher.setAuthTag(tag);
        const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
        return decrypted.toString('utf-8');
      } catch {
        throw new ValidationError('Vault decryption failed (key mismatch or tampered ciphertext).');
      }
    },
  };
}

export function maskSecretHint(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length >= 12) {
    return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
  }
  return '****';
}
