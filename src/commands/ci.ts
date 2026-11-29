import { Command } from 'commander';
import ora from 'ora';
import * as path from 'node:path';
import chalk from 'chalk';
import { loadConfig } from '../config/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { CodeScanner } from '../scanner/index.js';
import { JsonShapeScanner } from '../scanner/json-shape.js';
import { ExposureScanner } from '../scanner/exposure.js';
import { ComparisonEngine } from '../engines/comparison.js';
import { RiskEngine } from '../engines/risk.js';
import { DriftEngine } from '../engines/drift.js';
import { GuardEngine } from '../engines/guard.js';
import { saveReport } from '../storage/index.js';
import { log } from '../utils/logger.js';
import { APP_NAME, APP_VERSION, EXIT_CODES } from '../utils/constants.js';
import type {
  FlagPilotConfig,
  GuardResult,
  ReportData,
} from '../types/index.js';

export interface CiCommandOptions {
  project?: string;
  dir?: string;
  failOnRisk?: string;
  failOnDrift?: boolean;
  failOnMissing?: boolean;
  from?: string;
  to?: string;
  report?: string;
  guard?: boolean;
  env?: string;
  json?: boolean;
}

export interface CiEvaluationOutput {
  passed: boolean;
  exitCode: number;
  failures: string[];
  report: ReportData;
}

/**
 * Core CI evaluation logic — separated from Commander action for deterministic testing.
 */
export async function evaluateCi(
  options: CiCommandOptions,
  config: FlagPilotConfig,
  service: FlagsmithService
): Promise<CiEvaluationOutput> {
  const projectId = options.project
    ? parseInt(options.project, 10)
    : config.flagsmith.projectId;

  if (!projectId || Number.isNaN(projectId)) {
    throw new Error('No project ID specified.');
  }

  if (options.guard && !options.env) {
    throw new Error('--env <name> is required when --guard is enabled.');
  }

  const riskThreshold = options.failOnRisk
    ? parseInt(options.failOnRisk, 10)
    : config.ci.failOnRiskScore;
  const failOnDrift = options.failOnDrift ?? config.ci.failOnDrift;
  const failOnMissing = options.failOnMissing ?? config.ci.failOnMissingRemote;
  const scanDir = path.resolve(options.dir || config.scan.rootDir);

  let failed = false;
  const failures: string[] = [];

  const [features, scanResult] = await Promise.all([
    service.listFeatures(projectId),
    new CodeScanner({
      rootDir: scanDir,
      extensions: config.scan.extensions,
      ignoreDirs: config.scan.ignoreDirs,
      ignorePatterns: config.scan.ignorePatterns,
    }).scan(),
  ]);

  if (scanResult.errors.length > 0) {
    failed = true;
    failures.push(`Code scan encountered ${scanResult.errors.length} file error(s).`);
  }

  const comparison = new ComparisonEngine().compare(features, scanResult);
  const riskResult = new RiskEngine(config.risk).calculate(comparison, features);

  if (riskResult.overallScore > riskThreshold) {
    failed = true;
    failures.push(
      `Risk score ${riskResult.overallScore} exceeds threshold ${riskThreshold}`
    );
  }

  if (failOnMissing && comparison.summary.missingRemote > 0) {
    failed = true;
    failures.push(
      `${comparison.summary.missingRemote} flag(s) referenced in code but missing from Flagsmith`
    );
  }

  let driftResult = undefined;
  if (options.from && options.to) {
    const environments = await service.listEnvironments(projectId);
    const sourceEnv = environments.find(
      (e) => e.name.toLowerCase() === options.from!.toLowerCase()
    );
    const targetEnv = environments.find(
      (e) => e.name.toLowerCase() === options.to!.toLowerCase()
    );

    if (!sourceEnv || !targetEnv) {
      failed = true;
      failures.push(
        `Could not resolve drift environments "${options.from}" and "${options.to}".`
      );
    } else {
      const [sourceStates, targetStates] = await Promise.all([
        service.getFeatureStatesForEnv(sourceEnv),
        service.getFeatureStatesForEnv(targetEnv),
      ]);
      driftResult = new DriftEngine().detect(
        options.from,
        options.to,
        sourceStates,
        targetStates
      );

      if (failOnDrift && driftResult.drifts.length > 0) {
        failed = true;
        failures.push(`${driftResult.drifts.length} environment drift(s) detected`);
      }
    }
  }

  let guardResult: GuardResult | undefined = undefined;
  if (options.guard && options.env) {
    const environments = await service.listEnvironments(projectId);
    const targetEnv = environments.find(
      (e) => e.name.toLowerCase() === options.env!.toLowerCase()
    );

    if (!targetEnv) {
      throw new Error(`Environment "${options.env}" not found in project ${projectId}.`);
    }

    const [featureStates, shapeScan, exposureScan] = await Promise.all([
      service.getFeatureStatesForEnv(targetEnv),
      Promise.resolve(
        new JsonShapeScanner({
          rootDir: scanDir,
          extensions: config.scan.extensions,
          ignoreDirs: config.scan.ignoreDirs,
        }).scan()
      ),
      Promise.resolve(
        new ExposureScanner({
          rootDir: scanDir,
          extensions: config.scan.extensions,
          ignoreDirs: config.scan.ignoreDirs,
        }).scan()
      ),
    ]);

    if (shapeScan.errors.length > 0 || exposureScan.errors.length > 0) {
      failed = true;
      failures.push(
        `Guard scan encountered ${shapeScan.errors.length + exposureScan.errors.length} file error(s).`
      );
    }

    let clientStates = featureStates;
    let clientKeyAvailable = Boolean(targetEnv.api_key);
    let clientFetchError: string | undefined;

    if (targetEnv.api_key) {
      try {
        clientStates = await service.getFeatureStates(targetEnv.api_key);
      } catch (err) {
        clientFetchError = err instanceof Error ? err.message : String(err);
        clientKeyAvailable = false;
      }
    }

    const guardEngine = new GuardEngine();
    const jsonShape = guardEngine.evaluateJsonShape({
      environment: targetEnv.name,
      usages: shapeScan.usages,
      featureStates,
      filesScanned: shapeScan.filesScanned,
      filesSkipped: shapeScan.filesSkipped,
      scanErrors: shapeScan.errors,
    });

    const exposure = guardEngine.evaluateClientExposure({
      environment: targetEnv.name,
      clientKeyAvailable,
      clientFeatureStates: clientStates,
      codeExposures: exposureScan.findings,
      clientFetchError,
    });

    if (jsonShape.summary.errors > 0) {
      failed = true;
      failures.push(
        `JSON Shape Guard found ${jsonShape.summary.errors} confirmed error(s) in "${targetEnv.name}"`
      );
    }

    if (exposure.summary.highConfidence > 0) {
      failed = true;
      failures.push(
        `Client Exposure Guard found ${exposure.summary.highConfidence} high-confidence possible secret exposure(s) in "${targetEnv.name}"`
      );
    }

    guardResult = {
      environment: targetEnv.name,
      jsonShape,
      exposure,
      passed:
        jsonShape.summary.errors === 0 &&
        exposure.summary.highConfidence === 0 &&
        shapeScan.errors.length === 0 &&
        exposureScan.errors.length === 0,
      timestamp: new Date().toISOString(),
    };
  }

  const report: ReportData = {
    version: APP_VERSION,
    generatedAt: new Date().toISOString(),
    config: { scan: config.scan, risk: config.risk, ci: config.ci },
    comparison,
    drift: driftResult,
    risk: riskResult,
    guard: guardResult,
  };

  return {
    passed: !failed,
    exitCode: failed ? EXIT_CODES.CI_FAILURE : EXIT_CODES.SUCCESS,
    failures,
    report,
  };
}

export function registerCiCommand(program: Command): void {
  program
    .command('ci')
    .description('Run FlagPilot in CI mode — non-interactive with exit codes')
    .option('--project <id>', 'Project ID')
    .option('--dir <path>', 'Directory to scan')
    .option('--fail-on-risk <score>', 'Fail if risk score exceeds threshold')
    .option('--fail-on-drift', 'Fail if environment drift is detected')
    .option('--fail-on-missing', 'Fail if code references missing remote flags')
    .option('--from <name>', 'Source environment for drift')
    .option('--to <name>', 'Target environment for drift')
    .option('--guard', 'Run JSON Shape and Client Exposure Guard checks')
    .option('--env <name>', 'Target environment for --guard checks')
    .option('--json', 'Output sanitized JSON to stdout')
    .option('--report <path>', 'Save JSON report to file')
    .action(async (options: CiCommandOptions) => {
      const isJson = Boolean(options.json);
      if (!isJson) {
        log.heading(`${APP_NAME} — CI Mode`);
      }

      let config: FlagPilotConfig;
      try {
        config = loadConfig();
      } catch (err) {
        const msg = (err as Error).message;
        if (isJson) {
          console.log(JSON.stringify({ passed: false, error: msg }, null, 2));
        } else {
          log.error(msg);
        }
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      if (options.guard && !options.env) {
        const msg = '--env <name> is required when using --guard in CI mode.';
        if (isJson) {
          console.log(JSON.stringify({ passed: false, error: msg }, null, 2));
        } else {
          log.error(msg);
        }
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      const spinner = isJson ? null : ora('Running CI analysis...').start();

      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });

        const result = await evaluateCi(options, config, service);
        spinner?.succeed('CI analysis complete');

        if (options.report) {
          const filePath = saveReport(options.report, result.report);
          if (!isJson) {
            log.info(`Report saved to ${chalk.cyan(filePath)}`);
          }
        }

        if (isJson) {
          console.log(
            JSON.stringify(
              {
                passed: result.passed,
                exitCode: result.exitCode,
                failures: result.failures,
                report: result.report,
              },
              null,
              2
            )
          );
          process.exitCode = result.exitCode;
          return;
        }

        log.blank();
        log.info(
          `Risk: ${result.report.risk?.overallScore ?? 0}/100`
        );
        log.info(
          `Missing remote: ${result.report.comparison?.summary.missingRemote ?? 0}`
        );
        if (result.report.drift) {
          log.info(`Drift: ${result.report.drift.drifts.length} difference(s)`);
        }
        if (result.report.guard) {
          const g = result.report.guard;
          log.info(
            `Guard (${g.environment}): ${g.jsonShape.summary.errors} shape error(s), ${g.jsonShape.summary.warnings} warning(s), ${g.jsonShape.summary.unknown} unknown(s)`
          );
          if (g.exposure) {
            log.info(
              `Exposure (${g.environment}): ${g.exposure.summary.highConfidence} high-confidence, ${g.exposure.summary.mediumConfidence} medium, ${g.exposure.summary.unknown} unknown`
            );
          }
        }

        if (!result.passed) {
          log.blank();
          log.error('CI check FAILED:');
          for (const f of result.failures) {
            log.error(`  • ${f}`);
          }
          process.exitCode = result.exitCode;
        } else {
          log.blank();
          log.success('CI check PASSED');
          process.exitCode = EXIT_CODES.SUCCESS;
        }
      } catch (err) {
        spinner?.fail('CI analysis failed');
        const msg = (err as Error).message;
        if (isJson) {
          console.log(JSON.stringify({ passed: false, error: msg }, null, 2));
        } else {
          log.error(msg);
        }
        process.exitCode = EXIT_CODES.GENERAL_ERROR;
      }
    });
}
