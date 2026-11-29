// ─── Flagsmith Types ───

/** A feature flag as returned by the Flagsmith API */
export interface FlagsmithFeature {
  id: number;
  name: string;
  description: string | null;
  type: string | null;
  default_enabled: boolean;
  initial_value: string | null;
  created_date: string;
  is_archived: boolean;
  owners: Array<{ id: number; email: string }>;
  tags: number[];
  project: number;
}

/** A feature state within a specific environment */
export interface FlagsmithFeatureState {
  id: number;
  feature: FlagsmithFeature;
  enabled: boolean;
  feature_state_value: string | number | boolean | null;
  environment: number;
}

/** A Flagsmith project */
export interface FlagsmithProject {
  id: number;
  name: string;
  organisation: number;
  hide_disabled_flags: boolean | null;
}

/** A Flagsmith environment */
export interface FlagsmithEnvironment {
  id: number;
  name: string;
  api_key: string;
  project: number;
  minimum_change_request_approvals: number | null;
}

/** Paginated response from Flagsmith */
export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

// ─── Scanner Types ───

/** A single reference to a feature flag in source code */
export interface FlagReference {
  flagName: string;
  filePath: string;
  line: number;
  column: number;
  methodName: string;
  isDynamic: boolean;
  snippet: string;
}

/** Summary of scan results */
export interface ScanResult {
  references: FlagReference[];
  filesScanned: number;
  filesSkipped: number;
  scanDurationMs: number;
  errors: ScanError[];
}

/** Error encountered while scanning a file */
export interface ScanError {
  filePath: string;
  message: string;
}

// ─── Comparison Types ───

export type FlagStatus =
  | 'referenced'          // flag exists in Flagsmith and in code
  | 'potentially_unreferenced'  // flag exists in Flagsmith but not found in code
  | 'missing_remote'      // flag found in code but not in Flagsmith
  | 'dynamic'             // flag reference is dynamic / unresolvable
  | 'duplicate';          // flag has multiple references

export interface ComparisonFlag {
  name: string;
  status: FlagStatus;
  remoteFlag: FlagsmithFeature | null;
  references: FlagReference[];
  referenceCount: number;
}

export interface ComparisonResult {
  flags: ComparisonFlag[];
  summary: {
    total: number;
    referenced: number;
    potentiallyUnreferenced: number;
    missingRemote: number;
    dynamic: number;
  };
  scanResult: ScanResult;
  timestamp: string;
}

// ─── Drift Types ───

export type DriftType =
  | 'missing_in_target'
  | 'missing_in_source'
  | 'enabled_mismatch'
  | 'value_mismatch';

export interface DriftItem {
  flagName: string;
  driftType: DriftType;
  sourceValue?: unknown;
  targetValue?: unknown;
  sourceEnabled?: boolean;
  targetEnabled?: boolean;
  explanation: string;
}

export interface DriftResult {
  sourceEnvironment: string;
  targetEnvironment: string;
  drifts: DriftItem[];
  summary: {
    total: number;
    missingInTarget: number;
    missingInSource: number;
    enabledMismatches: number;
    valueMismatches: number;
  };
  timestamp: string;
}

// ─── Risk Types ───

export type RiskSeverity = 'low' | 'medium' | 'high' | 'critical';

export interface RiskFactor {
  rule: string;
  points: number;
  description: string;
}

export interface FlagRisk {
  flagName: string;
  score: number;
  severity: RiskSeverity;
  factors: RiskFactor[];
}

export interface RiskResult {
  flags: FlagRisk[];
  overallScore: number;
  overallSeverity: RiskSeverity;
  summary: {
    critical: number;
    high: number;
    medium: number;
    low: number;
  };
  timestamp: string;
}

// ─── Cleanup Types ───

export interface CleanupRecommendation {
  flagName: string;
  action: 'review_for_removal' | 'add_to_flagsmith' | 'resolve_drift' | 'add_description';
  reason: string;
  riskScore: number;
  severity: RiskSeverity;
  references: FlagReference[];
  safeToClean: boolean;
}

export interface CleanupPlan {
  recommendations: CleanupRecommendation[];
  summary: {
    total: number;
    reviewForRemoval: number;
    addToFlagsmith: number;
    resolveDrift: number;
    addDescription: number;
  };
  timestamp: string;
}

// ─── Config Types ───

export interface FlagPilotConfig {
  flagsmith: {
    apiUrl: string;
    apiToken: string;
    projectId?: number;
    environmentId?: number;
  };
  scan: {
    rootDir: string;
    extensions: string[];
    ignoreDirs: string[];
    ignorePatterns: string[];
  };
  risk: {
    potentiallyUnreferenced: number;
    environmentDrift: number;
    missingRemote: number;
    missingDescription: number;
  };
  ci: {
    failOnRiskScore: number;
    failOnDrift: boolean;
    failOnMissingRemote: boolean;
  };
}

// ─── Guard Types ───

export interface JsonKeyAccess {
  key: string;
  line: number;
  column: number;
  isOptional: boolean;
  accessType: 'property' | 'destructuring' | 'element';
}

export interface JsonShapeUsage {
  flagName: string;
  isDynamic: boolean;
  filePath: string;
  line: number;
  column: number;
  keys: JsonKeyAccess[];
  hasDynamicKeyAccess: boolean;
  parseTargetUnknown: boolean;
}

export type JsonShapeStatus =
  | 'ok'
  | 'missing_flag'
  | 'invalid_json'
  | 'missing_key'
  | 'missing_key_optional'
  | 'unknown';

export type GuardSeverity = 'info' | 'warning' | 'error';

export interface JsonShapeFinding {
  flagName: string;
  environment: string;
  filePath: string;
  line: number;
  key?: string;
  status: JsonShapeStatus;
  severity: GuardSeverity;
  message: string;
}

export interface JsonShapeResult {
  environment: string;
  filesScanned: number;
  filesSkipped: number;
  scanErrors: ScanError[];
  usagesChecked: number;
  findings: JsonShapeFinding[];
  summary: {
    ok: number;
    errors: number;
    warnings: number;
    unknown: number;
  };
}

export type ExposureConfidence = 'high' | 'medium';

export type ExposureSource = 'remote_flag_value' | 'remote_flag_name' | 'frontend_code';

export interface ExposureFinding {
  source: ExposureSource;
  flagName?: string;
  environment?: string;
  filePath?: string;
  line?: number;
  rule: string;
  confidence: ExposureConfidence;
  maskedMatch: string;
  message: string;
}

export interface ExposureResult {
  environment: string;
  checkedFlags: number;
  clientKeyAvailable: boolean;
  findings: ExposureFinding[];
  summary: {
    highConfidence: number;
    mediumConfidence: number;
    unknown: number;
  };
  unknownReason?: string;
}

export interface GuardResult {
  environment: string;
  jsonShape: JsonShapeResult;
  exposure?: ExposureResult;
  passed: boolean;
  timestamp: string;
}

// ─── Report Types ───

export interface ReportData {
  version: string;
  generatedAt: string;
  config: Partial<FlagPilotConfig>;
  comparison?: ComparisonResult;
  drift?: DriftResult;
  risk?: RiskResult;
  cleanup?: CleanupPlan;
  guard?: GuardResult;
}
