import * as fs from 'node:fs';
import * as path from 'node:path';
import { StoredConfigSchema, ConfigSchema, type ValidatedConfig, type StoredConfig } from './schema.js';

const CONFIG_DIR = '.flagpilot';
const CONFIG_FILE = 'config.json';
const REPORTS_DIR = '.flagpilot-reports';

/** Get the config directory path relative to cwd */
export function getConfigDir(cwd: string = process.cwd()): string {
  return path.join(cwd, CONFIG_DIR);
}

/** Get the config file path */
export function getConfigPath(cwd: string = process.cwd()): string {
  return path.join(getConfigDir(cwd), CONFIG_FILE);
}

/** Get the reports directory path */
export function getReportsDir(cwd: string = process.cwd()): string {
  return path.join(cwd, REPORTS_DIR);
}

/** Check if a config file exists */
export function configExists(cwd: string = process.cwd()): boolean {
  return fs.existsSync(getConfigPath(cwd));
}

/** Create the default configuration */
export function createDefaultConfig(): StoredConfig {
  return {
    flagsmith: {
      apiUrl: '',
      apiToken: '',
    },
    scan: {
      rootDir: '.',
      extensions: ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'],
      ignoreDirs: ['node_modules', '.git', 'dist', 'build', 'coverage', '.next', '.nuxt', '__pycache__'],
      ignorePatterns: [],
    },
    risk: {
      potentiallyUnreferenced: 30,
      environmentDrift: 25,
      missingRemote: 35,
      missingDescription: 10,
    },
    ci: {
      failOnRiskScore: 70,
      failOnDrift: false,
      failOnMissingRemote: false,
    },
  };
}

/** Save config to disk (never saves the actual token — it comes from env) */
export function saveConfig(config: StoredConfig, cwd: string = process.cwd()): void {
  const configDir = getConfigDir(cwd);
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true });
  }

  // Strip real token before writing — only save placeholder
  const toStore = {
    ...config,
    flagsmith: {
      ...config.flagsmith,
      apiToken: '', // Never persist the token
    },
  };

  fs.writeFileSync(getConfigPath(cwd), JSON.stringify(toStore, null, 2), 'utf-8');
}

/** Parse a specific .env file if it exists */
function parseEnvFilePath(envPath: string): Record<string, string> {
  if (!fs.existsSync(envPath)) return {};
  try {
    const content = fs.readFileSync(envPath, 'utf-8');
    const env: Record<string, string> = {};
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx !== -1) {
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
        env[key] = val;
      }
    }
    return env;
  } catch {
    return {};
  }
}

/** Parse .env file in a directory (checking server/.env and .env) */
function parseEnvFile(cwd: string = process.cwd()): Record<string, string> {
  const serverEnv = parseEnvFilePath(path.join(cwd, 'server', '.env'));
  const rootEnv = parseEnvFilePath(path.join(cwd, '.env'));
  return { ...serverEnv, ...rootEnv };
}

/** Walk up parent directories to find the nearest .flagpilot/config.json */
function findConfigRoot(startDir: string): string | null {
  let current = path.resolve(startDir);
  while (true) {
    try {
      if (fs.existsSync(getConfigPath(current))) {
        return current;
      }
    } catch {
      // Ignore permission errors when walking up
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

/** Load and validate config from disk, merging env vars for secrets */
export function loadConfig(cwd: string = process.cwd()): ValidatedConfig {
  const configRoot = findConfigRoot(cwd);

  if (!configRoot) {
    throw new Error(
      `No FlagPilot configuration found. Run "flagpilot init" to create one.`
    );
  }

  const configPath = getConfigPath(configRoot);
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const rootEnv = parseEnvFile(configRoot);
  const localEnv = configRoot !== path.resolve(cwd) ? parseEnvFile(cwd) : {};
  const dotEnv = { ...rootEnv, ...localEnv };

  // Merge environment variables (secrets never stored on disk)
  const apiToken =
    process.env.FLAGSMITH_API_TOKEN ||
    dotEnv.FLAGSMITH_API_TOKEN ||
    raw.flagsmith?.apiToken ||
    '';
  const apiUrl =
    process.env.FLAGSMITH_API_URL ||
    dotEnv.FLAGSMITH_API_URL ||
    raw.flagsmith?.apiUrl ||
    '';

  const merged = {
    ...raw,
    flagsmith: {
      ...raw.flagsmith,
      apiUrl: apiUrl || raw.flagsmith?.apiUrl,
      apiToken,
    },
  };

  const result = ConfigSchema.safeParse(merged);
  if (!result.success) {
    const issues = result.error.issues.map(
      (i) => `  - ${i.path.join('.')}: ${i.message}`
    ).join('\n');
    throw new Error(`Invalid FlagPilot configuration:\n${issues}`);
  }

  return result.data;
}

/** Load stored config without requiring valid token (for display/editing) */
export function loadStoredConfig(cwd: string = process.cwd()): StoredConfig {
  const configPath = getConfigPath(cwd);

  if (!fs.existsSync(configPath)) {
    throw new Error(
      `No FlagPilot configuration found. Run "flagpilot init" to create one.`
    );
  }

  const raw = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
  const result = StoredConfigSchema.safeParse(raw);

  if (!result.success) {
    throw new Error(`Invalid config file at ${configPath}`);
  }

  return result.data;
}

/** Ensure reports directory exists */
export function ensureReportsDir(cwd: string = process.cwd()): string {
  const dir = getReportsDir(cwd);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}
