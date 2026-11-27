import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { CodeScanner } from '../src/scanner/index.js';

describe('CodeScanner', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flagpilot-scan-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function writeFile(relPath: string, content: string): void {
    const fullPath = path.join(tmpDir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf-8');
  }

  it('should detect static feature flag references', async () => {
    writeFile('app.ts', `
      import flagsmith from 'flagsmith';
      const enabled = flagsmith.hasFeature("new_checkout");
      const value = flagsmith.getValue("dark_mode");
    `);

    const scanner = new CodeScanner({
      rootDir: tmpDir,
      extensions: ['.ts'],
      ignoreDirs: ['node_modules'],
      ignorePatterns: [],
    });

    const result = await scanner.scan();

    expect(result.filesScanned).toBe(1);
    expect(result.references).toHaveLength(2);

    const names = result.references.map((r) => r.flagName);
    expect(names).toContain('new_checkout');
    expect(names).toContain('dark_mode');
  });

  it('should extract correct line numbers', async () => {
    writeFile('lines.ts', `const a = 1;
const b = 2;
const c = flagsmith.hasFeature("line_three");
const d = 3;
`);

    const scanner = new CodeScanner({
      rootDir: tmpDir,
      extensions: ['.ts'],
      ignoreDirs: [],
      ignorePatterns: [],
    });

    const result = await scanner.scan();

    expect(result.references).toHaveLength(1);
    expect(result.references[0].line).toBe(3);
    expect(result.references[0].flagName).toBe('line_three');
  });

  it('should detect dynamic references', async () => {
    writeFile('dynamic.ts', `
      const flagName = getFlagName();
      const result = flagsmith.hasFeature(flagName);
    `);

    const scanner = new CodeScanner({
      rootDir: tmpDir,
      extensions: ['.ts'],
      ignoreDirs: [],
      ignorePatterns: [],
    });

    const result = await scanner.scan();

    expect(result.references).toHaveLength(1);
    expect(result.references[0].isDynamic).toBe(true);
    expect(result.references[0].flagName).toContain('<dynamic:');
  });

  it('should ignore node_modules', async () => {
    writeFile('node_modules/lib/index.ts', `
      flagsmith.hasFeature("should_be_ignored");
    `);
    writeFile('src/app.ts', `
      flagsmith.hasFeature("should_be_found");
    `);

    const scanner = new CodeScanner({
      rootDir: tmpDir,
      extensions: ['.ts'],
      ignoreDirs: ['node_modules'],
      ignorePatterns: [],
    });

    const result = await scanner.scan();

    expect(result.references).toHaveLength(1);
    expect(result.references[0].flagName).toBe('should_be_found');
  });

  it('should handle multiple file types', async () => {
    writeFile('app.js', 'flagsmith.hasFeature("js_flag");');
    writeFile('app.jsx', 'flagsmith.getValue("jsx_flag");');
    writeFile('app.tsx', 'flagsmith.isFeatureEnabled("tsx_flag");');
    writeFile('app.mjs', 'flagsmith.hasFeature("mjs_flag");');

    const scanner = new CodeScanner({
      rootDir: tmpDir,
      extensions: ['.js', '.jsx', '.tsx', '.mjs'],
      ignoreDirs: [],
      ignorePatterns: [],
    });

    const result = await scanner.scan();

    expect(result.filesScanned).toBe(4);
    expect(result.references).toHaveLength(4);
  });

  it('should handle files with syntax errors gracefully', async () => {
    writeFile('bad.ts', `
      this is not valid TypeScript {{{
      flagsmith.hasFeature("buried_flag");
    `);
    writeFile('good.ts', 'flagsmith.hasFeature("good_flag");');

    const scanner = new CodeScanner({
      rootDir: tmpDir,
      extensions: ['.ts'],
      ignoreDirs: [],
      ignorePatterns: [],
    });

    const result = await scanner.scan();

    // TS parser is resilient — it may still find the ref in the bad file
    // The important thing is it doesn't crash
    expect(result.filesScanned + result.filesSkipped).toBeGreaterThanOrEqual(2);
    const names = result.references.map((r) => r.flagName);
    expect(names).toContain('good_flag');
  });

  it('should scan an empty directory without crashing', async () => {
    const scanner = new CodeScanner({
      rootDir: tmpDir,
      extensions: ['.ts'],
      ignoreDirs: [],
      ignorePatterns: [],
    });

    const result = await scanner.scan();
    expect(result.filesScanned).toBe(0);
    expect(result.references).toHaveLength(0);
  });

  it('should detect multiple patterns', async () => {
    writeFile('multi.ts', `
      flagsmith.hasFeature("feat1");
      flagsmith.getValue("feat2");
      flagsmith.isFeatureEnabled("feat3");
      flagsmith.getFeatureValue("feat4");
    `);

    const scanner = new CodeScanner({
      rootDir: tmpDir,
      extensions: ['.ts'],
      ignoreDirs: [],
      ignorePatterns: [],
    });

    const result = await scanner.scan();

    expect(result.references).toHaveLength(4);
    expect(result.references.map((r) => r.methodName)).toEqual(
      expect.arrayContaining(['hasFeature', 'getValue', 'isFeatureEnabled', 'getFeatureValue'])
    );
  });

  it('should track reference count per flag', async () => {
    writeFile('dup1.ts', 'flagsmith.hasFeature("shared_flag");');
    writeFile('dup2.ts', 'flagsmith.hasFeature("shared_flag");');
    writeFile('dup3.ts', 'flagsmith.getValue("shared_flag");');

    const scanner = new CodeScanner({
      rootDir: tmpDir,
      extensions: ['.ts'],
      ignoreDirs: [],
      ignorePatterns: [],
    });

    const result = await scanner.scan();

    const sharedRefs = result.references.filter((r) => r.flagName === 'shared_flag');
    expect(sharedRefs).toHaveLength(3);
  });
});
