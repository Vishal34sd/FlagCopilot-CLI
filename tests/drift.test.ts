import { describe, it, expect } from 'vitest';
import { DriftEngine } from '../src/engines/drift.js';
import type { FlagsmithFeatureState, FlagsmithFeature } from '../src/types/index.js';

function makeFeatureState(
  name: string,
  enabled: boolean,
  value: unknown = null
): FlagsmithFeatureState {
  return {
    id: Math.floor(Math.random() * 10000),
    feature: {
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
    },
    enabled,
    feature_state_value: value as string | number | boolean | null,
    environment: 1,
  };
}

describe('DriftEngine', () => {
  const engine = new DriftEngine();

  it('should detect no drift when environments match', () => {
    const source = [makeFeatureState('flag_a', true, 'v1')];
    const target = [makeFeatureState('flag_a', true, 'v1')];

    const result = engine.detect('dev', 'prod', source, target);
    expect(result.drifts).toHaveLength(0);
  });

  it('should detect missing flags in target', () => {
    const source = [
      makeFeatureState('flag_a', true),
      makeFeatureState('flag_b', false),
    ];
    const target = [makeFeatureState('flag_a', true)];

    const result = engine.detect('dev', 'prod', source, target);

    expect(result.summary.missingInTarget).toBe(1);
    expect(result.drifts[0].flagName).toBe('flag_b');
    expect(result.drifts[0].driftType).toBe('missing_in_target');
  });

  it('should detect missing flags in source', () => {
    const source = [makeFeatureState('flag_a', true)];
    const target = [
      makeFeatureState('flag_a', true),
      makeFeatureState('flag_c', true),
    ];

    const result = engine.detect('dev', 'prod', source, target);

    expect(result.summary.missingInSource).toBe(1);
  });

  it('should detect enabled/disabled mismatches', () => {
    const source = [makeFeatureState('flag_a', true)];
    const target = [makeFeatureState('flag_a', false)];

    const result = engine.detect('dev', 'prod', source, target);

    expect(result.summary.enabledMismatches).toBe(1);
    expect(result.drifts[0].driftType).toBe('enabled_mismatch');
  });

  it('should detect value mismatches', () => {
    const source = [makeFeatureState('flag_a', true, 'value_1')];
    const target = [makeFeatureState('flag_a', true, 'value_2')];

    const result = engine.detect('dev', 'prod', source, target);

    expect(result.summary.valueMismatches).toBe(1);
    expect(result.drifts[0].driftType).toBe('value_mismatch');
  });

  it('should handle empty environments', () => {
    const result = engine.detect('dev', 'prod', [], []);
    expect(result.drifts).toHaveLength(0);
    expect(result.summary.total).toBe(0);
  });

  it('should detect multiple types of drift simultaneously', () => {
    const source = [
      makeFeatureState('flag_a', true, 'v1'),  // value mismatch
      makeFeatureState('flag_b', true),         // enabled mismatch
      makeFeatureState('flag_c', false),        // missing in target
    ];
    const target = [
      makeFeatureState('flag_a', true, 'v2'),
      makeFeatureState('flag_b', false),
      makeFeatureState('flag_d', true),         // missing in source
    ];

    const result = engine.detect('dev', 'prod', source, target);

    expect(result.summary.valueMismatches).toBe(1);
    expect(result.summary.enabledMismatches).toBe(1);
    expect(result.summary.missingInTarget).toBe(1);
    expect(result.summary.missingInSource).toBe(1);
    expect(result.summary.total).toBe(4);
  });
});
