import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';

const SERVICE_NAME = 'flagpilot-cli';
const ACCOUNT_NAME = 'flagsmith-api-token';
const FALLBACK_DIR = path.join(os.homedir(), '.flagpilot');
const FALLBACK_FILE = path.join(FALLBACK_DIR, 'flagsmith-token.enc');

function deriveKey(): Buffer {
  const seed = `${os.hostname()}-${os.userInfo().username}-${SERVICE_NAME}-flagsmith`;
  return crypto.createHash('sha256').update(seed).digest();
}

function encrypt(plaintext: string): string {
  const key = deriveKey();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  let encrypted = cipher.update(plaintext, 'utf-8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${tag}:${encrypted}`;
}

function decrypt(ciphertext: string): string {
  const key = deriveKey();
  const parts = ciphertext.split(':');
  if (parts.length !== 3) throw new Error('Invalid encrypted token format');
  const iv = Buffer.from(parts[0], 'hex');
  const tag = Buffer.from(parts[1], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(parts[2], 'hex', 'utf-8');
  decrypted += decipher.final('utf-8');
  return decrypted;
}

async function getKeytar() {
  const mod = await import('keytar');
  return mod.default ?? mod;
}

/**
 * Store the Flagsmith API token securely in the OS Credential Manager
 * (Windows Credential Manager, macOS Keychain, Linux Secret Service via keytar),
 * falling back to AES-256-GCM encrypted file only if keytar is unavailable.
 */
export async function saveFlagsmithToken(token: string): Promise<'keytar' | 'encrypted_file'> {
  const clean = token.trim();
  try {
    const keytar = await getKeytar();
    await keytar.setPassword(SERVICE_NAME, ACCOUNT_NAME, clean);
    // Remove any legacy plaintext ~/.flagpilot/.env if present
    const legacyEnv = path.join(FALLBACK_DIR, '.env');
    if (fs.existsSync(legacyEnv)) {
      fs.unlinkSync(legacyEnv);
    }
    return 'keytar';
  } catch {
    if (!fs.existsSync(FALLBACK_DIR)) {
      fs.mkdirSync(FALLBACK_DIR, { recursive: true, mode: 0o700 });
    }
    fs.writeFileSync(FALLBACK_FILE, encrypt(clean), { encoding: 'utf-8', mode: 0o600 });
    return 'encrypted_file';
  }
}

/**
 * Retrieve the Flagsmith API token from OS Credential Manager (keytar)
 * or the encrypted fallback file.
 */
export async function getFlagsmithToken(): Promise<string | null> {
  try {
    const keytar = await getKeytar();
    const token = await keytar.getPassword(SERVICE_NAME, ACCOUNT_NAME);
    if (token && token.trim().length > 0) {
      return token.trim();
    }
  } catch {
    // Fall back to encrypted file
  }

  try {
    if (fs.existsSync(FALLBACK_FILE)) {
      const raw = fs.readFileSync(FALLBACK_FILE, 'utf-8');
      const token = decrypt(raw);
      return token && token.trim().length > 0 ? token.trim() : null;
    }
  } catch {
    // Ignore corrupt fallback
  }

  return null;
}

/**
 * Remove the stored Flagsmith API token from OS Credential Manager and fallback storage.
 */
export async function deleteFlagsmithToken(): Promise<void> {
  try {
    const keytar = await getKeytar();
    await keytar.deletePassword(SERVICE_NAME, ACCOUNT_NAME);
  } catch {
    // Ignore
  }

  if (fs.existsSync(FALLBACK_FILE)) {
    fs.unlinkSync(FALLBACK_FILE);
  }
}
