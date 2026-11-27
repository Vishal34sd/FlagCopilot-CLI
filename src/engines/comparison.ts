import type {
  FlagsmithFeature,
  ScanResult,
  ComparisonResult,
  ComparisonFlag,
  FlagReference,
} from '../types/index.js';

/**
 * Compares Flagsmith feature flags against code-scanned references.
 */
export class ComparisonEngine {
  /**
   * Compare remote flags with local scan results.
   *
   * Classification:
   * - referenced — flag exists in Flagsmith AND found in code
   * - potentially_unreferenced — flag exists in Flagsmith but NOT found in code
   * - missing_remote — flag found in code but NOT in Flagsmith
   * - dynamic — flag reference is dynamic (unresolvable at static analysis time)
   */
  compare(remoteFlags: FlagsmithFeature[], scanResult: ScanResult): ComparisonResult {
    const flags: ComparisonFlag[] = [];
    const remoteNames = new Set(remoteFlags.map((f) => f.name));

    // Group references by flag name (excluding dynamic)
    const refsByName = new Map<string, FlagReference[]>();
    const dynamicRefs: FlagReference[] = [];

    for (const ref of scanResult.references) {
      if (ref.isDynamic) {
        dynamicRefs.push(ref);
        continue;
      }
      const existing = refsByName.get(ref.flagName) ?? [];
      existing.push(ref);
      refsByName.set(ref.flagName, existing);
    }

    // Process remote flags
    for (const remoteFlag of remoteFlags) {
      const refs = refsByName.get(remoteFlag.name) ?? [];
      const status = refs.length > 0 ? 'referenced' : 'potentially_unreferenced';

      flags.push({
        name: remoteFlag.name,
        status,
        remoteFlag,
        references: refs,
        referenceCount: refs.length,
      });

      // Remove from local map so we can find code-only flags
      refsByName.delete(remoteFlag.name);
    }

    // Remaining in refsByName are code-only (missing remote)
    for (const [name, refs] of refsByName) {
      flags.push({
        name,
        status: 'missing_remote',
        remoteFlag: null,
        references: refs,
        referenceCount: refs.length,
      });
    }

    // Add dynamic references
    for (const ref of dynamicRefs) {
      flags.push({
        name: ref.flagName,
        status: 'dynamic',
        remoteFlag: null,
        references: [ref],
        referenceCount: 1,
      });
    }

    // Build summary
    const summary = {
      total: flags.length,
      referenced: flags.filter((f) => f.status === 'referenced').length,
      potentiallyUnreferenced: flags.filter((f) => f.status === 'potentially_unreferenced').length,
      missingRemote: flags.filter((f) => f.status === 'missing_remote').length,
      dynamic: flags.filter((f) => f.status === 'dynamic').length,
    };

    return {
      flags,
      summary,
      scanResult,
      timestamp: new Date().toISOString(),
    };
  }
}
