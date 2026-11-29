import { Command } from 'commander';
import * as path from 'node:path';
import chalk from 'chalk';
import { loadConfigAsync } from '../config/index.js';
import { requireGitHubAuth } from '../auth/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { CodeScanner } from '../scanner/index.js';
import { ComparisonEngine } from '../engines/comparison.js';
import { RiskEngine } from '../engines/risk.js';
import { CleanupEngine } from '../engines/cleanup.js';
import { DriftEngine } from '../engines/drift.js';
import { saveReport } from '../storage/index.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard, renderMetricsSummary } from '../ui/box.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { APP_VERSION, EXIT_CODES } from '../utils/constants.js';
import type { ReportData } from '../types/index.js';

export function registerReportCommand(program: Command): void {
  program
    .command('report')
    .description('Generate an audit report (Terminal and JSON)')
    .option('--project <id>', 'Flagsmith Project ID')
    .option('--dir <path>', 'Directory to scan')
    .option('--format <type>', 'Report format: json or terminal', 'terminal')
    .option('--output <path>', 'Custom output file path')
    .option('--from <name>', 'Source environment for drift')
    .option('--to <name>', 'Target environment for drift')
    .action(async (options: {
      project?: string;
      dir?: string;
      format: string;
      output?: string;
      from?: string;
      to?: string;
    }) => {
      const isJson = options.format === 'json';
      const authUser = await requireGitHubAuth(isJson);
      if (!authUser) return;

      let config: any;
      try {
        config = await loadConfigAsync();
      } catch (err: any) {
        if (isJson) {
          console.error(JSON.stringify({ error: err.message }));
        } else {
          console.error(chalk.hex(colors.redBright)(`✖ Config error: ${err.message}`));
        }
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      const projectId = options.project ? parseInt(options.project, 10) : config.flagsmith.projectId;

      if (!projectId) {
        if (isJson) {
          console.error(JSON.stringify({ error: 'No project ID specified' }));
        } else {
          console.error(chalk.hex(colors.redBright)('✖ No project ID specified. Use --project <id> or run "flagpilot" to select a project.'));
        }
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      if (!isJson) {
        console.log(renderBanner());
        console.log(renderSubHeader('COMPREHENSIVE AUDIT REPORT', `Project #${projectId}`));
      }

      const spinner = isJson ? null : createCyberSpinner('Compiling full feature flag audit...').start();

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

        const compResult = new ComparisonEngine().compare(features, scanResult);
        const riskResult = new RiskEngine(config.risk).calculate(compResult, features);
        const cleanupPlan = new CleanupEngine().generatePlan(compResult, riskResult, features);

        let driftResult: any = undefined;
        if (options.from && options.to) {
          const environments = await service.listEnvironments(projectId);
          const sourceEnv = environments.find((e) => e.name.toLowerCase() === options.from!.toLowerCase());
          const targetEnv = environments.find((e) => e.name.toLowerCase() === options.to!.toLowerCase());

          if (sourceEnv && targetEnv) {
            const [sourceStates, targetStates] = await Promise.all([
              service.getFeatureStatesForEnv(sourceEnv),
              service.getFeatureStatesForEnv(targetEnv),
            ]);
            driftResult = new DriftEngine().detect(options.from!, options.to!, sourceStates, targetStates);
          }
        }

        const reportData: ReportData = {
          version: APP_VERSION,
          generatedAt: new Date().toISOString(),
          config: {
            scan: config.scan,
            risk: config.risk,
            ci: config.ci,
          },
          comparison: compResult,
          drift: driftResult,
          risk: riskResult,
          cleanup: cleanupPlan,
        };

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const filename = options.output || `flagpilot-report-${timestamp}.json`;
        const filePath = saveReport(filename, reportData);

        spinner?.succeed('Audit compiled successfully');

        if (isJson) {
          console.log(JSON.stringify(reportData, null, 2));
          return;
        }

        console.log();
        console.log(
          renderMetricsSummary('AUDIT SUMMARY', [
            { label: 'Files Scanned', value: compResult.scanResult.filesScanned, color: colors.cyan },
            { label: 'Code Flag References', value: compResult.scanResult.references.length, color: colors.greenNeon },
            { label: 'Total Flags Analyzed', value: compResult.summary.total, color: colors.purpleLight },
            { label: 'Active Flags in Code', value: compResult.summary.referenced, color: colors.greenNeon },
            { label: 'Potentially Unreferenced', value: compResult.summary.potentiallyUnreferenced, color: colors.amber },
            { label: 'Missing Remote Flags', value: compResult.summary.missingRemote, color: colors.red },
            { label: 'Overall Risk Score', value: `${riskResult.overallScore} / 100 (${riskResult.overallSeverity.toUpperCase()})`, color: colors.blueElectric },
            { label: 'Cleanup Recommendations', value: cleanupPlan.recommendations.length, color: colors.magenta },
          ])
        );

        console.log();
        console.log(
          renderCard([
            `  ${chalk.hex(colors.greenNeon).bold('✔ JSON Audit Report Saved')}`,
            `  Path:      ${chalk.hex(colors.cyan)(filePath)}`,
            `  Security:  ${chalk.hex(colors.green)('Credentials stripped and safe for CI/CD')}`,
          ], { borderColor: colors.greenNeon, width: 70 })
        );
        console.log();
      } catch (err: any) {
        spinner?.fail('Report generation failed');
        console.error(chalk.hex(colors.redBright)(`✖ Error: ${err.message}`));
        process.exitCode = EXIT_CODES.GENERAL_ERROR;
      }
    });
}
