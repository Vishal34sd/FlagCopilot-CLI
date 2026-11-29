import { Command } from 'commander';
import chalk from 'chalk';
import { loadConfigAsync } from '../config/index.js';
import { requireGitHubAuth } from '../auth/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { DriftEngine } from '../engines/drift.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard, renderMetricsSummary } from '../ui/box.js';
import { renderTable } from '../ui/table.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';

export function registerDriftCommand(program: Command): void {
  program
    .command('drift')
    .description('Detect configuration drift between two Flagsmith environments')
    .requiredOption('--from <name>', 'Source environment name')
    .requiredOption('--to <name>', 'Target environment name')
    .option('--project <id>', 'Flagsmith project ID')
    .option('--json', 'Output as JSON')
    .action(async (options: { from: string; to: string; project?: string; json?: boolean }) => {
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
        console.log(renderSubHeader('ENVIRONMENT DRIFT DETECTION', `Comparing: "${options.from}" ↔ "${options.to}"`));
      }

      const spinner = options.json ? null : createCyberSpinner(`Querying environments "${options.from}" & "${options.to}"...`).start();

      const service = new FlagsmithService({
        apiUrl: config.flagsmith.apiUrl,
        apiToken: config.flagsmith.apiToken,
      });

      try {
        const environments = await service.listEnvironments(projectId);
        const sourceEnv = environments.find((e) => e.name.toLowerCase() === options.from.toLowerCase());
        const targetEnv = environments.find((e) => e.name.toLowerCase() === options.to.toLowerCase());

        if (!sourceEnv) {
          spinner?.fail(`Environment "${options.from}" not found`);
          const available = environments.map((e) => e.name).join(', ');
          console.log(chalk.hex(colors.gray)(`  Available environments: ${available}`));
          process.exitCode = EXIT_CODES.CONFIG_ERROR;
          return;
        }

        if (!targetEnv) {
          spinner?.fail(`Environment "${options.to}" not found`);
          const available = environments.map((e) => e.name).join(', ');
          console.log(chalk.hex(colors.gray)(`  Available environments: ${available}`));
          process.exitCode = EXIT_CODES.CONFIG_ERROR;
          return;
        }

        const [sourceStates, targetStates] = await Promise.all([
          service.getFeatureStatesForEnv(sourceEnv),
          service.getFeatureStatesForEnv(targetEnv),
        ]);

        const engine = new DriftEngine();
        const result = engine.detect(options.from, options.to, sourceStates, targetStates);

        spinner?.succeed(`Drift analysis complete: ${result.drifts.length} difference(s) detected`);

        if (options.json) {
          console.log(JSON.stringify(result, null, 2));
          return;
        }

        console.log();
        console.log(
          renderMetricsSummary(`DRIFT: ${options.from.toUpperCase()} ↔ ${options.to.toUpperCase()}`, [
            { label: 'Total Drift Differences', value: result.summary.total, color: result.summary.total > 0 ? colors.amber : colors.greenNeon },
            { label: `Missing in ${options.to}`, value: result.summary.missingInTarget, color: colors.red },
            { label: `Missing in ${options.from}`, value: result.summary.missingInSource, color: colors.amber },
            { label: 'Enabled/Disabled Mismatches', value: result.summary.enabledMismatches, color: colors.orange },
            { label: 'Value & Config Mismatches', value: result.summary.valueMismatches, color: colors.blueElectric },
          ])
        );

        if (result.drifts.length === 0) {
          console.log();
          console.log(
            renderCard([
              `  ${chalk.hex(colors.greenNeon).bold('✔ Perfect Synchronization')}`,
              `  "${options.from}" and "${options.to}" have matching flag states and values.`,
              `  Zero drift detected.`,
            ], { borderColor: colors.greenNeon, width: 70 })
          );
          console.log();
          return;
        }

        console.log('\n  ' + chalk.hex(colors.amber).bold('ENVIRONMENT DRIFT DETAILS:'));
        console.log(
          renderTable(
            result.drifts,
            [
              { header: 'Flag Name', render: (d) => chalk.hex(colors.cyan).bold(d.flagName) },
              { header: 'Drift Category', render: (d) => chalk.hex(colors.amber).bold(d.driftType.replace(/_/g, ' ').toUpperCase()) },
              { header: 'Explanation', key: 'explanation', render: (d) => chalk.hex(colors.grayLight)(d.explanation) },
            ]
          )
        );

        console.log(
          renderCard([
            `  ${chalk.hex(colors.grayLight)('Note: Differences between environments may be intentional (e.g. dev-only beta features).')}`,
            `  FlagPilot documents drift without making assumptions or modifying flags.`,
          ], { borderColor: colors.purple, width: 70 })
        );
        console.log();
      } catch (err: any) {
        spinner?.fail('Drift detection failed');
        console.error(chalk.hex(colors.redBright)(`✖ Error: ${err.message}`));
        process.exitCode = EXIT_CODES.GENERAL_ERROR;
      }
    });
}
