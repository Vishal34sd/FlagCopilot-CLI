import { describe, it, expect } from 'vitest';
import { ComparisonEngine } from '../src/engines/comparison.js';
import type { FlagsmithFeature, ScanResult, FlagReference } from '../src/types/index.js';

function makeFeature(name: string, overrides: Partial<FlagsmithFeature> = {}): FlagsmithFeature {
  return {
    id: Math.floor(Math.random() * 10000),
    name,
    description: null,
    type: null,
    default_enabled: false,
    initial_value: null,
    created_date: new Date().toISOString(),
    is_archived: false,
    owners: [],
    tags: [],
    project: 1,
    ...overrides,
  };
}

function makeRef(
  flagName: string,
  overrides: Partial<FlagReference> = {}
): FlagReference {
  return {
    flagName,
    filePath: 'src/app.ts',
    line: 1,
    column: 1,
    methodName: 'hasFeature',
    isDynamic: false,
    snippet: `flagsmith.hasFeature("${flagName}")`,
    ...overrides,
  };
}

function makeScanResult(references: FlagReference[]): ScanResult {
  return {
    references,
    filesScanned: 10,
    filesSkipped: 0,
    scanDurationMs: 100,
    errors: [],
  };
}

describe('ComparisonEngine', () => {
  const engine = new ComparisonEngine();

  it('should identify referenced flags', () => {
    const remote = [makeFeature('flag_a'), makeFeature('flag_b')];
    const scan = makeScanResult([makeRef('flag_a'), makeRef('flag_b')]);

    const result = engine.compare(remote, scan);

    expect(result.summary.referenced).toBe(2);
    expect(result.summary.potentiallyUnreferenced).toBe(0);
    expect(result.summary.missingRemote).toBe(0);
  });

  it('should identify potentially unreferenced flags', () => {
    const remote = [makeFeature('flag_a'), makeFeature('stale_flag')];
    const scan = makeScanResult([makeRef('flag_a')]);

    const result = engine.compare(remote, scan);

    expect(result.summary.referenced).toBe(1);
    expect(result.summary.potentiallyUnreferenced).toBe(1);

    const stale = result.flags.find((f) => f.name === 'stale_flag');
    expect(stale?.status).toBe('potentially_unreferenced');
  });

  it('should identify flags missing from remote', () => {
    const remote = [makeFeature('flag_a')];
    const scan = makeScanResult([
      makeRef('flag_a'),
      makeRef('code_only_flag'),
    ]);

    const result = engine.compare(remote, scan);

    expect(result.summary.missingRemote).toBe(1);
    const missing = result.flags.find((f) => f.name === 'code_only_flag');
    expect(missing?.status).toBe('missing_remote');
  });

  it('should identify dynamic references', () => {
    const remote = [makeFeature('flag_a')];
    const scan = makeScanResult([
      makeRef('flag_a'),
      makeRef('<dynamic:varName>', { isDynamic: true }),
    ]);

    const result = engine.compare(remote, scan);

    expect(result.summary.dynamic).toBe(1);
  });

  it('should handle empty inputs', () => {
    const result = engine.compare([], makeScanResult([]));
    expect(result.summary.total).toBe(0);
  });

  it('should handle multiple references to the same flag', () => {
    const remote = [makeFeature('flag_a')];
    const scan = makeScanResult([
      makeRef('flag_a', { filePath: 'a.ts', line: 1 }),
      makeRef('flag_a', { filePath: 'b.ts', line: 5 }),
    ]);

    const result = engine.compare(remote, scan);

    const flagA = result.flags.find((f) => f.name === 'flag_a');
    expect(flagA?.referenceCount).toBe(2);
    expect(flagA?.status).toBe('referenced');
  });
});
