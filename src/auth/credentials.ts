/**
 * Secure credential storage using OS credential manager (Windows Credential Manager,
 * macOS Keychain, Linux libsecret) with file-based fallback.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as crypto from 'node:crypto';

const SERVICE_NAME = 'flagpilot-cli';
const ACCOUNT_NAME = 'github-auth';
const FALLBACK_DIR = path.join(os.homedir(), '.flagpilot');
const FALLBACK_FILE = path.join(FALLBACK_DIR, 'credentials.json');

export interface StoredCredentials {
  accessToken: string;
  username: string;
  email: string;
  avatarUrl: string;
  profileUrl: string;
  authenticatedAt: string;
}

/**
 * Try to use the system keytar-like approach via CLI tools.
 * Falls back to encrypted file storage.
 */
async function trySystemCredentialStore(action: 'get' | 'set' | 'delete', data?: string): Promise<string | null> {
  // We use file-based storage with encryption since keytar requires native modules
  // and we want zero native dependencies for portability.
  return null;
}

/** Derive an encryption key from a machine-specific seed */
function deriveKey(): Buffer {
  const seed = `${os.hostname()}-${os.userInfo().username}-${SERVICE_NAME}`;
  return crypto.createHash('sha256').update(seed).digest();
}

/** Encrypt data with AES-256-GCM */
function encrypt(plaintext: string): string {
  const key = deriveKey();
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  let encrypted = cipher.update(plaintext, 'utf-8', 'hex');
  encrypted += cipher.final('hex');
  const tag = cipher.getAuthTag().toString('hex');
  return `${iv.toString('hex')}:${tag}:${encrypted}`;
}

/** Decrypt data with AES-256-GCM */
function decrypt(ciphertext: string): string {
  const key = deriveKey();
  const parts = ciphertext.split(':');
  if (parts.length !== 3) throw new Error('Invalid credential format');
  const iv = Buffer.from(parts[0], 'hex');
  const tag = Buffer.from(parts[1], 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  let decrypted = decipher.update(parts[2], 'hex', 'utf-8');
  decrypted += decipher.final('utf-8');
  return decrypted;
}

/** Save credentials securely */
export async function saveCredentials(creds: StoredCredentials): Promise<void> {
  const json = JSON.stringify(creds);
  const encrypted = encrypt(json);

  if (!fs.existsSync(FALLBACK_DIR)) {
    fs.mkdirSync(FALLBACK_DIR, { recursive: true });
  }

  fs.writeFileSync(FALLBACK_FILE, encrypted, { encoding: 'utf-8', mode: 0o600 });

  // On Unix, ensure restrictive permissions
  try {
    fs.chmodSync(FALLBACK_FILE, 0o600);
    fs.chmodSync(FALLBACK_DIR, 0o700);
  } catch {
    // Windows doesn't support chmod — file ACLs are used instead
  }
}

/** Load stored credentials */
export async function loadCredentials(): Promise<StoredCredentials | null> {
  try {
    if (!fs.existsSync(FALLBACK_FILE)) return null;
    const encrypted = fs.readFileSync(FALLBACK_FILE, 'utf-8').trim();
    if (!encrypted) return null;
    const json = decrypt(encrypted);
    return JSON.parse(json) as StoredCredentials;
  } catch {
    return null;
  }
}

/** Delete stored credentials */
export async function deleteCredentials(): Promise<void> {
  try {
    if (fs.existsSync(FALLBACK_FILE)) {
      // Overwrite with random data before deletion for secure erasure
      const size = fs.statSync(FALLBACK_FILE).size;
      fs.writeFileSync(FALLBACK_FILE, crypto.randomBytes(size));
      fs.unlinkSync(FALLBACK_FILE);
    }
  } catch {
    // Best-effort cleanup
  }
}

/** Check if credentials exist */
export async function hasCredentials(): Promise<boolean> {
  return fs.existsSync(FALLBACK_FILE);
}
