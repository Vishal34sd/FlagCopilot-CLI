import type {
  FlagsmithFeatureState,
  DriftResult,
  DriftItem,
} from '../types/index.js';

/**
 * Detects configuration drift between two Flagsmith environments.
 */
export class DriftEngine {
  /**
   * Compare feature states between two environments.
   */
  detect(
    sourceName: string,
    targetName: string,
    sourceStates: FlagsmithFeatureState[],
    targetStates: FlagsmithFeatureState[]
  ): DriftResult {
    const drifts: DriftItem[] = [];

    // Index by feature name
    const sourceMap = new Map<string, FlagsmithFeatureState>();
    const targetMap = new Map<string, FlagsmithFeatureState>();

    for (const s of sourceStates) {
      sourceMap.set(s.feature.name, s);
    }
    for (const t of targetStates) {
      targetMap.set(t.feature.name, t);
    }

    // Check all source flags
    for (const [name, sourceState] of sourceMap) {
      const targetState = targetMap.get(name);

      if (!targetState) {
        drifts.push({
          flagName: name,
          driftType: 'missing_in_target',
          sourceEnabled: sourceState.enabled,
          explanation: `Flag "${name}" exists in ${sourceName} but is missing from ${targetName}.`,
        });
        continue;
      }

      // Enabled mismatch
      if (sourceState.enabled !== targetState.enabled) {
        drifts.push({
          flagName: name,
          driftType: 'enabled_mismatch',
          sourceEnabled: sourceState.enabled,
          targetEnabled: targetState.enabled,
          explanation: `Flag "${name}" is ${sourceState.enabled ? 'enabled' : 'disabled'} in ${sourceName} but ${targetState.enabled ? 'enabled' : 'disabled'} in ${targetName}.`,
        });
      }

      // Value mismatch
      const sourceVal = JSON.stringify(sourceState.feature_state_value);
      const targetVal = JSON.stringify(targetState.feature_state_value);
      if (sourceVal !== targetVal) {
        drifts.push({
          flagName: name,
          driftType: 'value_mismatch',
          sourceValue: sourceState.feature_state_value,
          targetValue: targetState.feature_state_value,
          explanation: `Flag "${name}" has value ${sourceVal} in ${sourceName} but ${targetVal} in ${targetName}.`,
        });
      }
    }

    // Check flags only in target
    for (const [name, targetState] of targetMap) {
      if (!sourceMap.has(name)) {
        drifts.push({
          flagName: name,
          driftType: 'missing_in_source',
          targetEnabled: targetState.enabled,
          explanation: `Flag "${name}" exists in ${targetName} but is missing from ${sourceName}.`,
        });
      }
    }

    // Build summary
    const summary = {
      total: drifts.length,
      missingInTarget: drifts.filter((d) => d.driftType === 'missing_in_target').length,
      missingInSource: drifts.filter((d) => d.driftType === 'missing_in_source').length,
      enabledMismatches: drifts.filter((d) => d.driftType === 'enabled_mismatch').length,
      valueMismatches: drifts.filter((d) => d.driftType === 'value_mismatch').length,
    };

    return {
      sourceEnvironment: sourceName,
      targetEnvironment: targetName,
      drifts,
      summary,
      timestamp: new Date().toISOString(),
    };
  }
}
