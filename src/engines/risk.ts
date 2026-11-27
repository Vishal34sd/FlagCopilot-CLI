import type {
  FlagsmithFeature,
  ComparisonResult,
  RiskResult,
  FlagRisk,
  RiskFactor,
  RiskSeverity,
} from '../types/index.js';
import { RISK_THRESHOLDS } from '../utils/constants.js';

export interface RiskWeights {
  potentiallyUnreferenced: number;
  environmentDrift: number;
  missingRemote: number;
  missingDescription: number;
}

/**
 * Calculates explainable risk scores for feature flags.
 * Scores range from 0–100; these are FlagPilot heuristics, not official Flagsmith metrics.
 */
export class RiskEngine {
  private weights: RiskWeights;

  constructor(weights: RiskWeights) {
    this.weights = weights;
  }

  /** Calculate risk for all flags based on comparison results */
  calculate(
    comparison: ComparisonResult,
    remoteFlags: FlagsmithFeature[]
  ): RiskResult {
    const remoteFlagMap = new Map(remoteFlags.map((f) => [f.name, f]));
    const flagRisks: FlagRisk[] = [];

    for (const flag of comparison.flags) {
      if (flag.status === 'dynamic') continue; // Skip dynamic refs for risk

      const factors: RiskFactor[] = [];
      let score = 0;

      // Rule: Potentially unreferenced
      if (flag.status === 'potentially_unreferenced') {
        const pts = this.weights.potentiallyUnreferenced;
        factors.push({
          rule: 'potentially_unreferenced',
          points: pts,
          description: 'Flag exists in Flagsmith but was not found in scanned code',
        });
        score += pts;
      }

      // Rule: Missing from remote
      if (flag.status === 'missing_remote') {
        const pts = this.weights.missingRemote;
        factors.push({
          rule: 'missing_remote',
          points: pts,
          description: 'Flag is referenced in code but does not exist in Flagsmith',
        });
        score += pts;
      }

      // Rule: Missing description
      const remote = remoteFlagMap.get(flag.name);
      if (remote && (!remote.description || remote.description.trim() === '')) {
        const pts = this.weights.missingDescription;
        factors.push({
          rule: 'missing_description',
          points: pts,
          description: 'Flag has no description in Flagsmith',
        });
        score += pts;
      }

      // Cap at 100
      score = Math.min(score, 100);

      flagRisks.push({
        flagName: flag.name,
        score,
        severity: this.getSeverity(score),
        factors,
      });
    }

    // Overall score = average of all non-zero scores (or 0 if none)
    const nonZero = flagRisks.filter((r) => r.score > 0);
    const overallScore =
      nonZero.length > 0
        ? Math.round(nonZero.reduce((sum, r) => sum + r.score, 0) / nonZero.length)
        : 0;

    const summary = {
      critical: flagRisks.filter((r) => r.severity === 'critical').length,
      high: flagRisks.filter((r) => r.severity === 'high').length,
      medium: flagRisks.filter((r) => r.severity === 'medium').length,
      low: flagRisks.filter((r) => r.severity === 'low').length,
    };

    return {
      flags: flagRisks,
      overallScore,
      overallSeverity: this.getSeverity(overallScore),
      summary,
      timestamp: new Date().toISOString(),
    };
  }

  /** Map a score to a severity level */
  private getSeverity(score: number): RiskSeverity {
    if (score >= RISK_THRESHOLDS.critical) return 'critical';
    if (score >= RISK_THRESHOLDS.high) return 'high';
    if (score >= RISK_THRESHOLDS.medium) return 'medium';
    return 'low';
  }
}
