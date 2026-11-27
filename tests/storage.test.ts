import { describe, it, expect } from 'vitest';
import { saveReport, loadCache, saveCache, clearCache } from '../src/storage/index.js';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

describe('Storage', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagpilot-storage-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('should save and load cache', () => {
    saveCache({ projects: [{ id: 1, name: 'test' }] }, tmpDir);
    const cache = loadCache(tmpDir);
    expect(cache.projects).toHaveLength(1);
  });

  it('should return empty cache when none exists', () => {
    const cache = loadCache(tmpDir);
    expect(cache).toEqual({});
  });

  it('should clear cache', () => {
    saveCache({ projects: [] }, tmpDir);
    clearCache(tmpDir);
    const cache = loadCache(tmpDir);
    expect(cache).toEqual({});
  });

  it('should save report to file', () => {
    const data = { score: 42, flags: [] };
    const filePath = saveReport('test-report.json', data, tmpDir);
    expect(fs.existsSync(filePath)).toBe(true);

    const loaded = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    expect(loaded.score).toBe(42);
  });
});
