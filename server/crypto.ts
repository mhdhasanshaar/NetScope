import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const KEY_FILE = path.join(DATA_DIR, '.engine-key');

let cachedKey: Buffer | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function getEncryptionKey(): Buffer {
  if (cachedKey) return cachedKey;

  const envKey = process.env.NETSCOPE_ENCRYPTION_KEY?.trim();
  if (envKey) {
    if (/^[0-9a-fA-F]{64}$/.test(envKey)) {
      cachedKey = Buffer.from(envKey, 'hex');
    } else {
      cachedKey = crypto.createHash('sha256').update(envKey, 'utf8').digest();
    }
    return cachedKey;
  }

  ensureDataDir();
  if (fs.existsSync(KEY_FILE)) {
    const raw = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      cachedKey = Buffer.from(raw, 'hex');
      return cachedKey;
    }
  }

  const generated = crypto.randomBytes(32);
  try {
    fs.writeFileSync(KEY_FILE, generated.toString('hex'), { mode: 0o600 });
  } catch {
    // Fallback to in-memory key if disk is read-only
  }
  cachedKey = generated;
  return cachedKey;
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string): string | null {
  try {
    const parts = payload.split(':');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64');
    const authTag = Buffer.from(tagB64, 'base64');
    const encrypted = Buffer.from(dataB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function maskSecretStatus(payload: string | null | undefined): boolean {
  return Boolean(payload && payload.length > 0);
}

const TOKEN_FILE = path.join(DATA_DIR, '.engine-token');
let cachedToken: string | null = null;

export function getOrCreateEngineToken(): { token: string; source: 'env' | 'file' | 'memory' } {
  const envToken = process.env.NETSCOPE_ENGINE_TOKEN?.trim();
  if (envToken) {
    return { token: envToken, source: 'env' };
  }

  if (cachedToken) {
    return { token: cachedToken, source: fs.existsSync(TOKEN_FILE) ? 'file' : 'memory' };
  }

  ensureDataDir();
  if (fs.existsSync(TOKEN_FILE)) {
    const raw = fs.readFileSync(TOKEN_FILE, 'utf8').trim();
    if (raw.length >= 24) {
      cachedToken = raw;
      return { token: raw, source: 'file' };
    }
  }

  const generated = crypto.randomBytes(32).toString('base64url');
  try {
    fs.writeFileSync(TOKEN_FILE, generated, { mode: 0o600 });
    cachedToken = generated;
    return { token: generated, source: 'file' };
  } catch {
    cachedToken = generated;
    return { token: generated, source: 'memory' };
  }
}

export function initializeSecurityKeys(): { encryptionReady: boolean; tokenSource: 'env' | 'file' | 'memory' } {
  const key = getEncryptionKey();
  const { source } = getOrCreateEngineToken();
  return { encryptionReady: key.length === 32, tokenSource: source };
}

export function isExplicitEnvTokenSet(): boolean {
  const val = process.env.NETSCOPE_ENGINE_TOKEN?.trim() || '';
  return val.length > 0;
}

