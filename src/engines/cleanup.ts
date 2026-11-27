import type {
  FlagsmithFeature,
  ComparisonResult,
  RiskResult,
  CleanupPlan,
  CleanupRecommendation,
  RiskSeverity,
} from '../types/index.js';

/**
 * Generates safe cleanup recommendations.
 * Never modifies Flagsmith — recommendations are for manual review only.
 */
export class CleanupEngine {
  /**
   * Generate a cleanup plan based on comparison and risk results.
   */
  generatePlan(
    comparison: ComparisonResult,
    risk: RiskResult,
    remoteFlags: FlagsmithFeature[]
  ): CleanupPlan {
    const recommendations: CleanupRecommendation[] = [];
    const riskMap = new Map(risk.flags.map((r) => [r.flagName, r]));
    const remoteFlagMap = new Map(remoteFlags.map((f) => [f.name, f]));

    for (const flag of comparison.flags) {
      if (flag.status === 'dynamic') continue;

      const flagRisk = riskMap.get(flag.name);
      const riskScore = flagRisk?.score ?? 0;
      const severity: RiskSeverity = flagRisk?.severity ?? 'low';

      if (flag.status === 'potentially_unreferenced') {
        const remote = remoteFlagMap.get(flag.name);
        recommendations.push({
          flagName: flag.name,
          action: 'review_for_removal',
          reason: `Flag "${flag.name}" exists in Flagsmith but was not found in scanned code. It may be safe to archive after manual verification.`,
          riskScore,
          severity,
          references: flag.references,
          safeToClean: riskScore < 50 && !remote?.default_enabled,
        });
      }

      if (flag.status === 'missing_remote') {
        recommendations.push({
          flagName: flag.name,
          action: 'add_to_flagsmith',
          reason: `Flag "${flag.name}" is referenced in code but does not exist in Flagsmith. Consider adding it or removing the code reference.`,
          riskScore,
          severity,
          references: flag.references,
          safeToClean: false,
        });
      }

      // Missing description on remote flag
      const remote = remoteFlagMap.get(flag.name);
      if (
        remote &&
        (!remote.description || remote.description.trim() === '') &&
        flag.status !== 'missing_remote'
      ) {
        recommendations.push({
          flagName: flag.name,
          action: 'add_description',
          reason: `Flag "${flag.name}" has no description in Flagsmith. Adding a description improves team understanding.`,
          riskScore: Math.min(riskScore, 10),
          severity: 'low',
          references: flag.references,
          safeToClean: true,
        });
      }
    }

    // Sort by risk score descending
    recommendations.sort((a, b) => b.riskScore - a.riskScore);

    const summary = {
      total: recommendations.length,
      reviewForRemoval: recommendations.filter((r) => r.action === 'review_for_removal').length,
      addToFlagsmith: recommendations.filter((r) => r.action === 'add_to_flagsmith').length,
      resolveDrift: recommendations.filter((r) => r.action === 'resolve_drift').length,
      addDescription: recommendations.filter((r) => r.action === 'add_description').length,
    };

    return {
      recommendations,
      summary,
      timestamp: new Date().toISOString(),
    };
  }
}
