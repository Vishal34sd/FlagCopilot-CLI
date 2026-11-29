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
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard, renderMetricsSummary } from '../ui/box.js';
import { renderTable } from '../ui/table.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';

export function registerCleanCommand(program: Command): void {
  program
    .command('clean')
    .description('Generate safe, step-by-step cleanup recommendations for manual review')
    .option('--project <id>', 'Flagsmith project ID')
    .option('--dir <path>', 'Directory to scan')
    .option('--json', 'Output as JSON')
    .option('--dry-run', 'Preview recommendations without saving')
    .action(async (options: { project?: string; dir?: string; json?: boolean; dryRun?: boolean }) => {
      const authUser = await requireGitHubAuth(Boolean(options.json));
      if (!authUser) return;

      let config: any;
      try {
        config = await loadConfigAsync();
      } catch (err: any) {
        if (options.json) {
          console.error(JSON.stringify({ error: err.message }));
        } else {
          console.error(chalk.hex(colors.redBright)(`✖ Config error: ${err.message}`));
        }
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      const projectId = options.project ? parseInt(options.project, 10) : config.flagsmith.projectId;
      const scanDir = path.resolve(options.dir || config.scan.rootDir);

      if (!projectId) {
        if (options.json) {
          console.error(JSON.stringify({ error: 'No project ID specified' }));
        } else {
          console.error(chalk.hex(colors.redBright)('✖ No project ID specified. Use --project <id> or run "flagpilot" to select a project.'));
        }
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      if (!options.json) {
        console.log(renderBanner());
        console.log(renderSubHeader('SAFE CLEANUP PLANNER', 'Manual Review Recommendations'));
      }

      const spinner = options.json ? null : createCyberSpinner('Synthesizing safe cleanup recommendations...').start();

      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });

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
        const plan = new CleanupEngine().generatePlan(compResult, riskResult, features);

        spinner?.succeed(`Generated ${plan.recommendations.length} actionable recommendation(s)`);

        if (options.json) {
          console.log(JSON.stringify(plan, null, 2));
          return;
        }

        console.log();
        console.log(
          renderMetricsSummary('CLEANUP METRICS & PRIORITIES', [
            { label: 'Total Recommendations', value: plan.summary.total, color: colors.cyan },
            { label: 'Review for Removal (Stale in Code)', value: plan.summary.reviewForRemoval, color: colors.amber },
            { label: 'Add to Flagsmith (Missing Remote)', value: plan.summary.addToFlagsmith, color: colors.red },
            { label: 'Add Flag Description to Flagsmith', value: plan.summary.addDescription, color: colors.purpleLight },
            { label: 'Resolve Environment Drift', value: plan.summary.resolveDrift, color: colors.blueElectric },
          ])
        );

        if (plan.recommendations.length === 0) {
          console.log();
          console.log(
            renderCard([
              `  ${chalk.hex(colors.greenNeon).bold('✔ Clean Bill of Health')}`,
              `  No stale, missing, or undocumented feature flags found.`,
            ], { borderColor: colors.greenNeon, width: 70 })
          );
          console.log();
          return;
        }

        console.log('\n  ' + chalk.hex(colors.purpleLight).bold('RECOMMENDED CLEANUP ACTIONS FOR DEVELOPER REVIEW:'));
        console.log(
          renderTable(
            plan.recommendations,
            [
              { header: 'Flag Name', render: (r) => chalk.hex(colors.cyan).bold(r.flagName) },
              { header: 'Action', render: (r) => chalk.hex(colors.purpleLight).bold(r.action.replace(/_/g, ' ').toUpperCase()) },
              { header: 'Risk', render: (r) => theme.score(r.riskScore) },
              { header: 'Severity', render: (r) => theme.severity(r.severity) },
              { header: 'Developer Guidance', render: (r) => chalk.hex(colors.grayLight)(r.reason) },
            ],
            { maxRows: 15 }
          )
        );

        console.log(
          renderCard([
            `  ${chalk.hex(colors.greenNeon).bold('🛡️  Safety First Policy')}`,
            `  FlagPilot is 100% read-only. We recommend actions for your engineering team to verify.`,
            `  Flags are never automatically deleted or removed from production.`,
          ], { borderColor: colors.greenNeon, width: 70 })
        );
        console.log();
      } catch (err: any) {
        spinner?.fail('Cleanup plan generation failed');
        console.error(chalk.hex(colors.redBright)(`✖ Error: ${err.message}`));
        process.exitCode = EXIT_CODES.GENERAL_ERROR;
      }
    });
}
