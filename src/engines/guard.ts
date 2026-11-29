import type {
  ExposureFinding,
  ExposureResult,
  FlagsmithFeatureState,
  GuardSeverity,
  JsonShapeFinding,
  JsonShapeResult,
  ScanError,
  JsonShapeUsage,
} from '../types/index.js';
import { maskSecret } from '../scanner/exposure.js';

export interface EvaluateJsonShapeInput {
  environment: string;
  usages: JsonShapeUsage[];
  featureStates: FlagsmithFeatureState[];
  filesScanned: number;
  filesSkipped: number;
  scanErrors: ScanError[];
}

export interface EvaluateExposureInput {
  environment: string;
  clientKeyAvailable: boolean;
  clientFeatureStates: FlagsmithFeatureState[];
  codeExposures: ExposureFinding[];
  clientFetchError?: string;
}

const HIGH_CONFIDENCE_PATTERNS: Array<{ rule: string; regex: RegExp; label: string }> = [
  { rule: 'flagsmith_server_key', regex: /\bser\.[A-Za-z0-9_-]{12,}\b/g, label: 'Flagsmith server key' },
  { rule: 'github_token', regex: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, label: 'GitHub token' },
  { rule: 'stripe_key', regex: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, label: 'Stripe API key' },
  { rule: 'aws_access_key', regex: /\bAKIA[0-9A-Z]{16}\b/g, label: 'AWS access key ID' },
  { rule: 'slack_token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, label: 'Slack token' },
  { rule: 'google_api_key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g, label: 'Google API key' },
  { rule: 'jwt_token', regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, label: 'JWT token' },
  { rule: 'private_key', regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g, label: 'Private key block' },
];

const SENSITIVE_KEY_NAME_REGEX =
  /(secret|password|passwd|api_?key|private_?key|access_?token|auth_?token|client_secret|db_password|jwt_secret|signing_key)/i;

const PLACEHOLDER_VALUE_REGEX =
  /^(changeme|placeholder|todo|none|null|undefined|example|test|your[-_].*|<.*>|\*+)$/i;

/**
 * GuardEngine — validates Flagsmith flag JSON shapes against AST-discovered
 * code expectations (and client-side exposures in Feature 2).
 */
export class GuardEngine {
  evaluateJsonShape(input: EvaluateJsonShapeInput): JsonShapeResult {
    const stateMap = new Map<string, FlagsmithFeatureState>();
    for (const state of input.featureStates) {
      if (state.feature?.name) {
        stateMap.set(state.feature.name, state);
      }
    }

    const findings: JsonShapeFinding[] = [];

    for (const usage of input.usages) {
      if (usage.isDynamic) {
        findings.push({
          flagName: usage.flagName,
          environment: input.environment,
          filePath: usage.filePath,
          line: usage.line,
          status: 'unknown',
          severity: 'warning',
          message: `Dynamic flag name "${usage.flagName}" cannot be statically verified against "${input.environment}".`,
        });
        continue;
      }

      const remoteState = stateMap.get(usage.flagName);
      if (!remoteState) {
        findings.push({
          flagName: usage.flagName,
          environment: input.environment,
          filePath: usage.filePath,
          line: usage.line,
          status: 'missing_flag',
          severity: 'error',
          message: `Flag "${usage.flagName}" is parsed in code but missing in environment "${input.environment}".`,
        });
        continue;
      }

      const rawVal = remoteState.feature_state_value;
      if (typeof rawVal !== 'string' || rawVal.trim() === '') {
        findings.push({
          flagName: usage.flagName,
          environment: input.environment,
          filePath: usage.filePath,
          line: usage.line,
          status: 'invalid_json',
          severity: 'error',
          message: `Flag "${usage.flagName}" in "${input.environment}" has no valid JSON string value (got ${rawVal === null ? 'null' : typeof rawVal}).`,
        });
        continue;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawVal);
      } catch (err) {
        findings.push({
          flagName: usage.flagName,
          environment: input.environment,
          filePath: usage.filePath,
          line: usage.line,
          status: 'invalid_json',
          severity: 'error',
          message: `Flag "${usage.flagName}" in "${input.environment}" contains invalid JSON: ${(err as Error).message}`,
        });
        continue;
      }

      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        findings.push({
          flagName: usage.flagName,
          environment: input.environment,
          filePath: usage.filePath,
          line: usage.line,
          status: 'invalid_json',
          severity: 'error',
          message: `Flag "${usage.flagName}" in "${input.environment}" did not parse to a JSON object.`,
        });
        continue;
      }

      const obj = parsed as Record<string, unknown>;

      for (const keyAccess of usage.keys) {
        const exists = Object.prototype.hasOwnProperty.call(obj, keyAccess.key);
        if (exists) {
          findings.push({
            flagName: usage.flagName,
            environment: input.environment,
            filePath: usage.filePath,
            line: keyAccess.line,
            key: keyAccess.key,
            status: 'ok',
            severity: 'info',
            message: `Key "${keyAccess.key}" exists on "${usage.flagName}" in "${input.environment}".`,
          });
        } else if (keyAccess.isOptional) {
          findings.push({
            flagName: usage.flagName,
            environment: input.environment,
            filePath: usage.filePath,
            line: keyAccess.line,
            key: keyAccess.key,
            status: 'missing_key_optional',
            severity: 'warning',
            message: `Optional key "${keyAccess.key}" is missing on "${usage.flagName}" in "${input.environment}".`,
          });
        } else {
          findings.push({
            flagName: usage.flagName,
            environment: input.environment,
            filePath: usage.filePath,
            line: keyAccess.line,
            key: keyAccess.key,
            status: 'missing_key',
            severity: 'error',
            message: `Required key "${keyAccess.key}" is missing on "${usage.flagName}" in "${input.environment}".`,
          });
        }
      }

      if (usage.hasDynamicKeyAccess || usage.parseTargetUnknown) {
        findings.push({
          flagName: usage.flagName,
          environment: input.environment,
          filePath: usage.filePath,
          line: usage.line,
          status: 'unknown',
          severity: 'warning',
          message: `Some key reads on "${usage.flagName}" could not be statically resolved (dynamic key or passed reference).`,
        });
      }
    }

    const summary = {
      ok: findings.filter((f) => f.status === 'ok').length,
      errors: findings.filter((f) => f.severity === 'error').length,
      warnings: findings.filter((f) => f.severity === 'warning' && f.status !== 'unknown').length,
      unknown: findings.filter((f) => f.status === 'unknown').length,
    };

    return {
      environment: input.environment,
      filesScanned: input.filesScanned,
      filesSkipped: input.filesSkipped,
      scanErrors: input.scanErrors,
      usagesChecked: input.usages.length,
      findings,
      summary,
    };
  }

  /**
   * Evaluate client-readable Flagsmith values and frontend code for possible secret exposures.
   * Never prints or returns raw secrets — every match is masked.
   */
  evaluateClientExposure(input: EvaluateExposureInput): ExposureResult {
    const findings: ExposureFinding[] = [...input.codeExposures];

    if (!input.clientKeyAvailable || input.clientFetchError) {
      return {
        environment: input.environment,
        checkedFlags: 0,
        clientKeyAvailable: false,
        findings,
        summary: {
          highConfidence: findings.filter((f) => f.confidence === 'high').length,
          mediumConfidence: findings.filter((f) => f.confidence === 'medium').length,
          unknown: 1,
        },
        unknownReason:
          input.clientFetchError ||
          `Client-side key for "${input.environment}" is not available; remote client-readable values could not be checked.`,
      };
    }

    for (const state of input.clientFeatureStates) {
      const flagName = state.feature?.name ?? 'unknown_flag';
      const rawVal = state.feature_state_value;
      if (rawVal === null || rawVal === undefined) continue;

      const textVal = typeof rawVal === 'string' ? rawVal : JSON.stringify(rawVal);
      let matchedHighOnFlag = false;

      // 1. Check high-confidence known token & private key patterns
      for (const pattern of HIGH_CONFIDENCE_PATTERNS) {
        pattern.regex.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = pattern.regex.exec(textVal)) !== null) {
          matchedHighOnFlag = true;
          const masked = maskSecret(match[0]);
          findings.push({
            source: 'remote_flag_value',
            flagName,
            environment: input.environment,
            rule: pattern.rule,
            confidence: 'high',
            maskedMatch: masked,
            message: `Possible exposure: ${pattern.label} (${masked}) in flag "${flagName}" is readable via the "${input.environment}" client-side key.`,
          });
        }
      }

      // 2. Check sensitive JSON key names if value is JSON object
      if (typeof rawVal === 'string' && rawVal.trim().startsWith('{')) {
        try {
          const parsed = JSON.parse(rawVal);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            this.scanObjectForSensitiveKeys(
              parsed as Record<string, unknown>,
              flagName,
              input.environment,
              findings
            );
          }
        } catch {
          // Ignore invalid JSON here; JSON Shape Guard handles invalid JSON
        }
      }

      // 3. Check sensitive flag name when value is non-empty and not already high-confidence
      if (
        !matchedHighOnFlag &&
        SENSITIVE_KEY_NAME_REGEX.test(flagName) &&
        typeof rawVal === 'string' &&
        rawVal.trim().length > 0 &&
        !rawVal.trim().startsWith('{') &&
        !PLACEHOLDER_VALUE_REGEX.test(rawVal.trim())
      ) {
        const masked = maskSecret(rawVal);
        findings.push({
          source: 'remote_flag_name',
          flagName,
          environment: input.environment,
          rule: 'sensitive_flag_name',
          confidence: 'medium',
          maskedMatch: masked,
          message: `Possible exposure: flag "${flagName}" has a sensitive name and a non-empty value (${masked}) readable via the "${input.environment}" client-side key.`,
        });
      }
    }

    return {
      environment: input.environment,
      checkedFlags: input.clientFeatureStates.length,
      clientKeyAvailable: true,
      findings,
      summary: {
        highConfidence: findings.filter((f) => f.confidence === 'high').length,
        mediumConfidence: findings.filter((f) => f.confidence === 'medium').length,
        unknown: 0,
      },
    };
  }

  private scanObjectForSensitiveKeys(
    obj: Record<string, unknown>,
    flagName: string,
    environment: string,
    findings: ExposureFinding[]
  ): void {
    for (const [key, val] of Object.entries(obj)) {
      if (val && typeof val === 'object' && !Array.isArray(val)) {
        this.scanObjectForSensitiveKeys(
          val as Record<string, unknown>,
          flagName,
          environment,
          findings
        );
        continue;
      }

      if (
        SENSITIVE_KEY_NAME_REGEX.test(key) &&
        typeof val === 'string' &&
        val.trim().length > 0 &&
        !PLACEHOLDER_VALUE_REGEX.test(val.trim())
      ) {
        // Avoid duplicating if already caught as high-confidence pattern
        const isHighConf = HIGH_CONFIDENCE_PATTERNS.some((p) => {
          p.regex.lastIndex = 0;
          return p.regex.test(val);
        });
        if (!isHighConf) {
          const masked = maskSecret(val);
          findings.push({
            source: 'remote_flag_value',
            flagName,
            environment,
            rule: 'sensitive_json_key',
            confidence: 'medium',
            maskedMatch: masked,
            message: `Possible exposure: JSON key "${key}" in flag "${flagName}" holds a non-empty value (${masked}) readable via the "${environment}" client-side key.`,
          });
        }
      }
    }
  }
}

export function formatSeverityLabel(severity: GuardSeverity): string {
  return severity.toUpperCase();
}
