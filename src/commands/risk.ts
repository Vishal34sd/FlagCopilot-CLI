import { Command } from 'commander';
import * as path from 'node:path';
import chalk from 'chalk';
import { loadConfigAsync } from '../config/index.js';
import { requireGitHubAuth } from '../auth/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { CodeScanner } from '../scanner/index.js';
import { ComparisonEngine } from '../engines/comparison.js';
import { RiskEngine } from '../engines/risk.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard, renderMetricsSummary } from '../ui/box.js';
import { renderTable } from '../ui/table.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';

export function registerRiskCommand(program: Command): void {
  program
    .command('risk')
    .description('Calculate explainable technical debt and risk scores for feature flags')
    .option('--project <id>', 'Flagsmith Project ID')
    .option('--dir <path>', 'Directory to scan')
    .option('--json', 'Output as JSON')
    .action(async (options: { project?: string; dir?: string; json?: boolean }) => {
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
        console.log(renderSubHeader('TECHNICAL DEBT & RISK ANALYSIS', `Project #${projectId}`));
      }

      const spinner = options.json ? null : createCyberSpinner('Calculating flag technical debt heuristics...').start();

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

        spinner?.succeed('Technical debt analysis complete');

        if (options.json) {
          console.log(JSON.stringify(riskResult, null, 2));
          return;
        }

        console.log();
        // Highlighted Technical Debt Alert Banner
        console.log(
          renderCard([
            `  ${chalk.hex(colors.amber).bold('⚠  TECHNICAL DEBT & RISK DETECTED')}`,
            `  Overall Project Health Score: ${theme.score(riskResult.overallScore)} / 100   ${theme.severity(riskResult.overallSeverity)}`,
            `  Critical: ${riskResult.summary.critical}  •  High: ${riskResult.summary.high}  •  Medium: ${riskResult.summary.medium}  •  Low: ${riskResult.summary.low}`,
            `  Analysis covers ${features.length} Flagsmith flags and ${scanResult.references.length} code references.`,
          ], { title: 'RISK ASSESSMENT', borderColor: colors.amber, width: 70 })
        );

        // Technical Debt Table
        console.log('\n  ' + chalk.hex(colors.purpleLight).bold('FLAG TECHNICAL DEBT BREAKDOWN:'));
        const sortedFlags = riskResult.flags.sort((a, b) => b.score - a.score);

        console.log(
          renderTable(
            sortedFlags,
            [
              { header: 'Flag Name', render: (f) => chalk.hex(colors.cyan).bold(f.flagName) },
              { header: 'Score', render: (f) => theme.score(f.score) },
              { header: 'Severity', render: (f) => theme.severity(f.severity) },
              {
                header: 'Reason / Issue',
                render: (f) => {
                  const factor = f.factors[0];
                  return factor ? chalk.hex(colors.grayLight)(factor.description) : chalk.hex(colors.green)('Healthy');
                },
              },
              {
                header: 'Recommended Action',
                render: (f) => {
                  if (f.factors.some((fa) => fa.rule === 'potentially_unreferenced')) {
                    return chalk.hex(colors.amber)('Review for removal');
                  }
                  if (f.factors.some((fa) => fa.rule === 'missing_remote')) {
                    return chalk.hex(colors.red)('Add to Flagsmith');
                  }
                  if (f.factors.some((fa) => fa.rule === 'missing_description')) {
                    return chalk.hex(colors.purpleLight)('Add description');
                  }
                  return chalk.hex(colors.green)('No action needed');
                },
              },
            ],
            { maxRows: 15 }
          )
        );

        console.log(
          renderCard([
            `  ${chalk.hex(colors.greenNeon).bold('✔  Safe Flag Management Promise')}`,
            `  FlagPilot is read-only. Flags are NEVER automatically deleted, archived, or mutated.`,
            `  Run ${chalk.hex(colors.cyan).bold('flagpilot clean')} to generate safe step-by-step cleanup recommendations.`,
          ], { borderColor: colors.purple, width: 70 })
        );
        console.log();
      } catch (err: any) {
        spinner?.fail('Risk analysis failed');
        console.error(chalk.hex(colors.redBright)(`✖ Error: ${err.message}`));
        process.exitCode = EXIT_CODES.GENERAL_ERROR;
      }
    });
}
