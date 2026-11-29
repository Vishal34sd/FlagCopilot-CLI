/** Application-wide constants */

export const APP_NAME = 'FlagPilot CLI';
export const APP_VERSION = '1.0.9';
export const DEFAULT_FLAGSMITH_API_URL = 'https://api.flagsmith.com/api/v1';
export const APP_DESCRIPTION =
  'Analyze feature flags across your codebase and Flagsmith — find stale flags, detect drift, score risk, and plan safe cleanup.';

/** Default file extensions to scan */
export const DEFAULT_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs'];

/** Default directories to ignore during scanning */
export const DEFAULT_IGNORE_DIRS = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  '__pycache__',
  '.flagpilot',
  '.flagpilot-reports',
];

/** Flagsmith API method patterns to look for in source code */
export const FLAG_METHOD_PATTERNS = [
  'hasFeature',
  'getValue',
  'getFlags',
  'getTrait',
  'setTrait',
  'identify',
  'isFeatureEnabled',
  'getFeatureValue',
  'has_feature',
  'get_value',
  'get_flags',
  'is_feature_enabled',
  'get_feature_value',
];

/** Risk thresholds */
export const RISK_THRESHOLDS = {
  low: 20,
  medium: 40,
  high: 60,
  critical: 80,
} as const;

/** Exit codes */
export const EXIT_CODES = {
  SUCCESS: 0,
  GENERAL_ERROR: 1,
  CONFIG_ERROR: 2,
  AUTH_ERROR: 3,
  SCAN_ERROR: 4,
  CI_FAILURE: 5,
  DRIFT_DETECTED: 6,
} as const;
