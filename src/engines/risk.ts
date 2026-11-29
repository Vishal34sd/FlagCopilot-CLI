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

const CRITICAL_PATH_REGEX = /(payment|checkout|billing|auth|security|admin|role|crypto|shipping|pay)/i;
const VALUE_METHOD_REGEX = /^(getValue|getFeatureValue|get_value|get_feature_value)$/;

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
      if (flag.status === 'dynamic') {
        flagRisks.push({
          flagName: flag.name,
          score: 45,
          severity: this.getSeverity(45),
          factors: [
            {
              rule: 'dynamic_reference',
              points: 45,
              description: 'Dynamic flag name cannot be statically verified',
            },
          ],
        });
        continue;
      }

      const factors: RiskFactor[] = [];
      let score = 0;

      // 1. Potentially unreferenced
      if (flag.status === 'potentially_unreferenced') {
        const pts = this.weights.potentiallyUnreferenced;
        factors.push({
          rule: 'potentially_unreferenced',
          points: pts,
          description: 'Flag exists in Flagsmith but was not found in scanned code',
        });
        score += pts;
      }

      // 2. Missing from remote
      if (flag.status === 'missing_remote') {
        const pts = this.weights.missingRemote;
        factors.push({
          rule: 'missing_remote',
          points: pts,
          description: 'Flag is referenced in code but does not exist in Flagsmith',
        });
        score += pts;
      }

      // 3. Critical-path naming blast radius (payments, checkout, auth, admin, etc.)
      if (CRITICAL_PATH_REGEX.test(flag.name)) {
        const pts = 20;
        factors.push({
          rule: 'critical_path_flag',
          points: pts,
          description: 'Flag gates a high-impact path (payment, checkout, auth, or admin)',
        });
        score += pts;
      }

      // 4. Value-reading call (getValue) is higher risk than a boolean toggle when missing/unverified
      const usesValueCall = flag.references.some((r) => VALUE_METHOD_REGEX.test(r.methodName));
      if (usesValueCall && flag.status === 'missing_remote') {
        const pts = 12;
        factors.push({
          rule: 'missing_value_config',
          points: pts,
          description: 'Code reads a config value via getValue() that is missing remotely',
        });
        score += pts;
      }

      // 5. Multi-reference & cross-file spread
      const distinctFiles = new Set(flag.references.map((r) => r.filePath)).size;
      if (flag.referenceCount > 1 && flag.status !== 'referenced') {
        const pts = Math.min(flag.referenceCount * 4, 16);
        factors.push({
          rule: 'high_reference_spread',
          points: pts,
          description: `Referenced ${flag.referenceCount} time(s) across ${distinctFiles} file(s)`,
        });
        score += pts;
      } else if (distinctFiles > 1) {
        const pts = Math.min((distinctFiles - 1) * 5, 15);
        factors.push({
          rule: 'cross_file_coupling',
          points: pts,
          description: `Coupled across ${distinctFiles} separate source files`,
        });
        score += pts;
      }

      // 6. Remote Flagsmith metadata heuristics
      const remote = remoteFlagMap.get(flag.name);
      if (remote) {
        if (!remote.description || remote.description.trim() === '') {
          const pts = this.weights.missingDescription;
          factors.push({
            rule: 'missing_description',
            points: pts,
            description: 'Flag has no description in Flagsmith',
          });
          score += pts;
        }

        if (flag.status === 'potentially_unreferenced' && remote.default_enabled) {
          const pts = 15;
          factors.push({
            rule: 'enabled_unreferenced',
            points: pts,
            description: 'Flag is still enabled by default despite no code references',
          });
          score += pts;
        }

        if (!remote.owners || remote.owners.length === 0) {
          const pts = 8;
          factors.push({
            rule: 'no_owner',
            points: pts,
            description: 'Flag has no assigned owner in Flagsmith',
          });
          score += pts;
        }

        if (remote.created_date) {
          const ageDays = (Date.now() - new Date(remote.created_date).getTime()) / (1000 * 60 * 60 * 24);
          if (ageDays > 90) {
            factors.push({
              rule: 'stale_age_90d',
              points: 15,
              description: `Flag is ${Math.floor(ageDays)} days old (>90 days)`,
            });
            score += 15;
          } else if (ageDays > 30) {
            factors.push({
              rule: 'stale_age_30d',
              points: 8,
              description: `Flag is ${Math.floor(ageDays)} days old (>30 days)`,
            });
            score += 8;
          }
        }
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
