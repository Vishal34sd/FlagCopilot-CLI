import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import {
  configExists,
  saveConfig,
  loadConfig,
  loadStoredConfig,
  createDefaultConfig,
  getConfigPath,
} from '../src/config/index.js';

describe('Config', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagpilot-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should detect when config does not exist', () => {
    expect(configExists(tmpDir)).toBe(false);
  });

  it('should create a default config', () => {
    const config = createDefaultConfig();
    expect(config.flagsmith.apiUrl).toBe('');
    expect(config.scan.extensions).toContain('.ts');
    expect(config.scan.ignoreDirs).toContain('node_modules');
    expect(config.risk.potentiallyUnreferenced).toBe(30);
    expect(config.ci.failOnRiskScore).toBe(70);
  });

  it('should save and detect config', () => {
    const config = createDefaultConfig();
    config.flagsmith.apiUrl = 'https://test.flagsmith.com/api/v1';
    saveConfig(config, tmpDir);

    expect(configExists(tmpDir)).toBe(true);

    // Token should NOT be persisted
    const raw = JSON.parse(fs.readFileSync(getConfigPath(tmpDir), 'utf-8'));
    expect(raw.flagsmith.apiToken).toBe('');
  });

  it('should load stored config without requiring token', () => {
    const config = createDefaultConfig();
    config.flagsmith.apiUrl = 'https://test.flagsmith.com/api/v1';
    saveConfig(config, tmpDir);

    const loaded = loadStoredConfig(tmpDir);
    expect(loaded.flagsmith.apiUrl).toBe('https://test.flagsmith.com/api/v1');
    expect(loaded.flagsmith.apiToken).toBe('');
  });

  it('should merge env vars when loading full config', () => {
    const config = createDefaultConfig();
    config.flagsmith.apiUrl = 'https://test.flagsmith.com/api/v1';
    saveConfig(config, tmpDir);

    // Set env vars
    const origToken = process.env.FLAGSMITH_API_TOKEN;
    process.env.FLAGSMITH_API_TOKEN = 'test-token-12345';

    try {
      const loaded = loadConfig(tmpDir);
      expect(loaded.flagsmith.apiToken).toBe('test-token-12345');
      expect(loaded.flagsmith.apiUrl).toBe('https://test.flagsmith.com/api/v1');
    } finally {
      if (origToken !== undefined) {
        process.env.FLAGSMITH_API_TOKEN = origToken;
      } else {
        delete process.env.FLAGSMITH_API_TOKEN;
      }
    }
  });

  it('should throw on missing config', () => {
    expect(() => loadConfig(tmpDir)).toThrow('No FlagPilot configuration found');
  });

  it('should throw on invalid config', () => {
    const configDir = path.join(tmpDir, '.flagpilot');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'config.json'),
      JSON.stringify({ flagsmith: { apiUrl: 'not-a-url' } }),
      'utf-8'
    );

    const origToken = process.env.FLAGSMITH_API_TOKEN;
    process.env.FLAGSMITH_API_TOKEN = 'some-token';
    try {
      expect(() => loadConfig(tmpDir)).toThrow('Invalid FlagPilot configuration');
    } finally {
      if (origToken !== undefined) {
        process.env.FLAGSMITH_API_TOKEN = origToken;
      } else {
        delete process.env.FLAGSMITH_API_TOKEN;
      }
    }
  });
});
