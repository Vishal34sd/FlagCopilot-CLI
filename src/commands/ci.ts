import { Command } from 'commander';
import ora from 'ora';
import * as path from 'node:path';
import chalk from 'chalk';
import { loadConfig } from '../config/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { CodeScanner } from '../scanner/index.js';
import { ComparisonEngine } from '../engines/comparison.js';
import { RiskEngine } from '../engines/risk.js';
import { DriftEngine } from '../engines/drift.js';
import { saveReport } from '../storage/index.js';
import { log } from '../utils/logger.js';
import { APP_NAME, APP_VERSION, EXIT_CODES } from '../utils/constants.js';
import type { ReportData } from '../types/index.js';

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
    .option('--report <path>', 'Save JSON report to file')
    .action(async (options: {
      project?: string;
      dir?: string;
      failOnRisk?: string;
      failOnDrift?: boolean;
      failOnMissing?: boolean;
      from?: string;
      to?: string;
      report?: string;
    }) => {
      log.heading(`${APP_NAME} — CI Mode`);

      let config;
      try {
        config = loadConfig();
      } catch (err) {
        log.error((err as Error).message);
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      const projectId = options.project
        ? parseInt(options.project, 10)
        : config.flagsmith.projectId;

      if (!projectId) {
        log.error('No project ID specified.');
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      const riskThreshold = options.failOnRisk
        ? parseInt(options.failOnRisk, 10)
        : config.ci.failOnRiskScore;
      const failOnDrift = options.failOnDrift ?? config.ci.failOnDrift;
      const failOnMissing = options.failOnMissing ?? config.ci.failOnMissingRemote;

      const spinner = ora('Running CI analysis...').start();
      let failed = false;
      const failures: string[] = [];

      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });

        const scanDir = path.resolve(options.dir || config.scan.rootDir);

        const [features, scanResult] = await Promise.all([
          service.listFeatures(projectId),
          new CodeScanner({
            rootDir: scanDir,
            extensions: config.scan.extensions,
            ignoreDirs: config.scan.ignoreDirs,
            ignorePatterns: config.scan.ignorePatterns,
          }).scan(),
        ]);

        const comparison = new ComparisonEngine();
        const compResult = comparison.compare(features, scanResult);

        const riskEngine = new RiskEngine(config.risk);
        const riskResult = riskEngine.calculate(compResult, features);

        // Check risk threshold
        if (riskResult.overallScore > riskThreshold) {
          failed = true;
          failures.push(
            `Risk score ${riskResult.overallScore} exceeds threshold ${riskThreshold}`
          );
        }

        // Check missing remote flags
        if (failOnMissing && compResult.summary.missingRemote > 0) {
          failed = true;
          failures.push(
            `${compResult.summary.missingRemote} flag(s) referenced in code but missing from Flagsmith`
          );
        }

        // Check drift
        let driftResult = undefined;
        if (options.from && options.to) {
          const environments = await service.listEnvironments(projectId);
          const sourceEnv = environments.find(
            (e) => e.name.toLowerCase() === options.from!.toLowerCase()
          );
          const targetEnv = environments.find(
            (e) => e.name.toLowerCase() === options.to!.toLowerCase()
          );

          if (sourceEnv && targetEnv) {
            const [sourceStates, targetStates] = await Promise.all([
              service.getFeatureStatesForEnv(sourceEnv),
              service.getFeatureStatesForEnv(targetEnv),
            ]);
            const driftEngine = new DriftEngine();
            driftResult = driftEngine.detect(
              options.from!,
              options.to!,
              sourceStates,
              targetStates
            );

            if (failOnDrift && driftResult.drifts.length > 0) {
              failed = true;
              failures.push(
                `${driftResult.drifts.length} environment drift(s) detected`
              );
            }
          }
        }

        spinner.succeed('CI analysis complete');

        // Save report if requested
        if (options.report) {
          const reportData: ReportData = {
            version: APP_VERSION,
            generatedAt: new Date().toISOString(),
            config: { scan: config.scan, risk: config.risk, ci: config.ci },
            comparison: compResult,
            drift: driftResult,
            risk: riskResult,
          };
          const filePath = saveReport(options.report, reportData);
          log.info(`Report saved to ${chalk.cyan(filePath)}`);
        }

        // Output summary
        log.blank();
        log.info(`Risk: ${riskResult.overallScore}/100 (threshold: ${riskThreshold})`);
        log.info(`Missing remote: ${compResult.summary.missingRemote}`);
        if (driftResult) {
          log.info(`Drift: ${driftResult.drifts.length} difference(s)`);
        }

        if (failed) {
          log.blank();
          log.error('CI check FAILED:');
          for (const f of failures) {
            log.error(`  • ${f}`);
          }
          process.exitCode = EXIT_CODES.CI_FAILURE;
        } else {
          log.blank();
          log.success('CI check PASSED');
        }
      } catch (err) {
        spinner.fail('CI analysis failed');
        log.error((err as Error).message);
        process.exitCode = EXIT_CODES.GENERAL_ERROR;
      }
    });
}
