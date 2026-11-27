import { describe, it, expect } from 'vitest';
import { CleanupEngine } from '../src/engines/cleanup.js';
import { ComparisonEngine } from '../src/engines/comparison.js';
import { RiskEngine } from '../src/engines/risk.js';
import type { FlagsmithFeature, FlagReference, ScanResult } from '../src/types/index.js';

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
  return { references: refs, filesScanned: 5, filesSkipped: 0, scanDurationMs: 30, errors: [] };
}

describe('CleanupEngine', () => {
  const cleanup = new CleanupEngine();
  const comp = new ComparisonEngine();
  const risk = new RiskEngine({
    potentiallyUnreferenced: 30,
    environmentDrift: 25,
    missingRemote: 35,
    missingDescription: 10,
  });

  it('should recommend review_for_removal for unreferenced flags', () => {
    const features = [makeFeature('stale', 'Stale flag')];
    const scan = makeScanResult([]);
    const compResult = comp.compare(features, scan);
    const riskResult = risk.calculate(compResult, features);

    const plan = cleanup.generatePlan(compResult, riskResult, features);

    expect(plan.summary.reviewForRemoval).toBe(1);
    expect(plan.recommendations[0].action).toBe('review_for_removal');
  });

  it('should recommend add_to_flagsmith for missing remote flags', () => {
    const features: FlagsmithFeature[] = [];
    const scan = makeScanResult([makeRef('new_flag')]);
    const compResult = comp.compare(features, scan);
    const riskResult = risk.calculate(compResult, features);

    const plan = cleanup.generatePlan(compResult, riskResult, features);

    expect(plan.summary.addToFlagsmith).toBe(1);
    expect(plan.recommendations[0].action).toBe('add_to_flagsmith');
  });

  it('should recommend add_description for flags without descriptions', () => {
    const features = [makeFeature('no_desc', null)];
    const scan = makeScanResult([makeRef('no_desc')]);
    const compResult = comp.compare(features, scan);
    const riskResult = risk.calculate(compResult, features);

    const plan = cleanup.generatePlan(compResult, riskResult, features);

    expect(plan.summary.addDescription).toBe(1);
  });

  it('should sort by risk score descending', () => {
    const features = [
      makeFeature('low', 'Has desc'),
      makeFeature('high', null),
    ];
    const scan = makeScanResult([]); // both unreferenced
    const compResult = comp.compare(features, scan);
    const riskResult = risk.calculate(compResult, features);

    const plan = cleanup.generatePlan(compResult, riskResult, features);

    // 'high' has higher risk (unreferenced + no desc) → should come first
    const removalRecs = plan.recommendations.filter(
      (r) => r.action === 'review_for_removal'
    );
    expect(removalRecs[0].flagName).toBe('high');
  });

  it('should return empty plan when everything is clean', () => {
    const features = [makeFeature('good', 'Well described')];
    const scan = makeScanResult([makeRef('good')]);
    const compResult = comp.compare(features, scan);
    const riskResult = risk.calculate(compResult, features);

    const plan = cleanup.generatePlan(compResult, riskResult, features);

    // Only add_description shouldn't appear since it has description
    expect(plan.recommendations.filter((r) => r.action !== 'add_description')).toHaveLength(0);
  });
});
