import { describe, it, expect } from 'vitest';
import { RiskEngine } from '../src/engines/risk.js';
import { ComparisonEngine } from '../src/engines/comparison.js';
import type { FlagsmithFeature, ScanResult, FlagReference } from '../src/types/index.js';

const defaultWeights = {
  potentiallyUnreferenced: 30,
  environmentDrift: 25,
  missingRemote: 35,
  missingDescription: 10,
};

function makeFeature(name: string, description: string | null = null): FlagsmithFeature {
  return {
    id: Math.floor(Math.random() * 10000),
    name,
    description,
    type: null,
    default_enabled: false,
    initial_value: null,
    created_date: new Date().toISOString(),
    is_archived: false,
    owners: [],
    tags: [],
    project: 1,
  };
}

function makeRef(flagName: string): FlagReference {
  return {
    flagName,
    filePath: 'src/app.ts',
    line: 1,
    column: 1,
    methodName: 'hasFeature',
    isDynamic: false,
    snippet: `flagsmith.hasFeature("${flagName}")`,
  };
}

function makeScanResult(refs: FlagReference[]): ScanResult {
  return { references: refs, filesScanned: 10, filesSkipped: 0, scanDurationMs: 50, errors: [] };
}

describe('RiskEngine', () => {
  const riskEngine = new RiskEngine(defaultWeights);
  const compEngine = new ComparisonEngine();

  it('should give 0 risk for referenced flags with descriptions', () => {
    const features = [makeFeature('flag_a', 'A well-documented flag')];
    const scan = makeScanResult([makeRef('flag_a')]);
    const comp = compEngine.compare(features, scan);

    const result = riskEngine.calculate(comp, features);

    const flagA = result.flags.find((f) => f.flagName === 'flag_a');
    expect(flagA?.score).toBe(0);
  });

  it('should add risk for potentially unreferenced flags', () => {
    const features = [makeFeature('stale_flag', 'Has description')];
    const scan = makeScanResult([]);
    const comp = compEngine.compare(features, scan);

    const result = riskEngine.calculate(comp, features);

    const stale = result.flags.find((f) => f.flagName === 'stale_flag');
    expect(stale?.score).toBe(30);
    expect(stale?.factors.some((f) => f.rule === 'potentially_unreferenced')).toBe(true);
  });

  it('should add risk for missing remote flags', () => {
    const features: FlagsmithFeature[] = [];
    const scan = makeScanResult([makeRef('code_only_flag')]);
    const comp = compEngine.compare(features, scan);

    const result = riskEngine.calculate(comp, features);

    const missing = result.flags.find((f) => f.flagName === 'code_only_flag');
    expect(missing?.score).toBe(35);
  });

  it('should add risk for missing description', () => {
    const features = [makeFeature('flag_a', null)]; // no description
    const scan = makeScanResult([makeRef('flag_a')]);
    const comp = compEngine.compare(features, scan);

    const result = riskEngine.calculate(comp, features);

    const flagA = result.flags.find((f) => f.flagName === 'flag_a');
    expect(flagA?.score).toBe(10);
    expect(flagA?.factors.some((f) => f.rule === 'missing_description')).toBe(true);
  });

  it('should combine multiple risk factors', () => {
    const features = [makeFeature('stale_no_desc', null)]; // unreferenced + no description
    const scan = makeScanResult([]);
    const comp = compEngine.compare(features, scan);

    const result = riskEngine.calculate(comp, features);

    const flag = result.flags.find((f) => f.flagName === 'stale_no_desc');
    expect(flag?.score).toBe(40); // 30 + 10
    expect(flag?.factors).toHaveLength(2);
  });

  it('should cap score at 100', () => {
    const bigWeights = {
      potentiallyUnreferenced: 70,
      environmentDrift: 50,
      missingRemote: 60,
      missingDescription: 50,
    };
    const engine = new RiskEngine(bigWeights);

    const features = [makeFeature('mega_risk', null)];
    const scan = makeScanResult([]);
    const comp = compEngine.compare(features, scan);

    const result = engine.calculate(comp, features);

    const flag = result.flags.find((f) => f.flagName === 'mega_risk');
    expect(flag?.score).toBeLessThanOrEqual(100);
  });

  it('should classify severity correctly', () => {
    const features = [
      makeFeature('low_risk', 'described'),
      makeFeature('med_risk', null),
      makeFeature('high_risk', null),
    ];
    const scan = makeScanResult([makeRef('low_risk')]);
    const comp = compEngine.compare(features, scan);

    const result = riskEngine.calculate(comp, features);

    // low_risk: 0 → low
    expect(result.flags.find((f) => f.flagName === 'low_risk')?.severity).toBe('low');

    // med_risk: unreferenced(30) + no desc(10) = 40 → medium
    expect(result.flags.find((f) => f.flagName === 'med_risk')?.severity).toBe('medium');

    // high_risk: unreferenced(30) + no desc(10) = 40 → medium (same as med)
    expect(result.flags.find((f) => f.flagName === 'high_risk')?.severity).toBe('medium');
  });

  it('should calculate overall risk as average of non-zero scores', () => {
    const features = [
      makeFeature('a', 'desc'),  // referenced → 0
      makeFeature('b', 'desc'),  // unreferenced → 30
    ];
    const scan = makeScanResult([makeRef('a')]);
    const comp = compEngine.compare(features, scan);

    const result = riskEngine.calculate(comp, features);

    expect(result.overallScore).toBe(30); // only 'b' has non-zero score
  });
});
