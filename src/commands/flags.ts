import { Command } from 'commander';
import chalk from 'chalk';
import { loadConfigAsync } from '../config/index.js';
import { requireGitHubAuth } from '../auth/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard } from '../ui/box.js';
import { renderTable } from '../ui/table.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';

export function registerFlagsCommand(program: Command): void {
  program
    .command('flags')
    .description('List feature flags from Flagsmith')
    .option('--project <id>', 'Project ID (or set in config)')
    .option('--environment <id>', 'Environment ID for flag states')
    .option('--json', 'Output as JSON')
    .action(async (options: { project?: string; environment?: string; json?: boolean }) => {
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
        console.log(renderSubHeader('FLAGSMITH FEATURE FLAGS', `Project ID: ${projectId}`));
      }

      const spinner = options.json ? null : createCyberSpinner('Fetching remote feature flags...').start();
      const service = new FlagsmithService({
        apiUrl: config.flagsmith.apiUrl,
        apiToken: config.flagsmith.apiToken,
      });

      try {
        const features = await service.listFeatures(projectId);
        spinner?.succeed(`Found ${features.length} feature flag(s) in Flagsmith`);

        if (options.json) {
          console.log(JSON.stringify(features, null, 2));
          return;
        }

        console.log('\n  ' + chalk.hex(colors.purpleLight).bold('REMOTE FEATURE FLAGS:'));
        console.log(
          renderTable(
            features,
            [
              { header: 'Flag Name', render: (f) => chalk.hex(colors.cyan).bold(f.name) },
              {
                header: 'Default State',
                render: (f) =>
                  f.default_enabled
                    ? chalk.hex(colors.greenNeon).bold('● ENABLED')
                    : chalk.hex(colors.gray)('○ disabled'),
              },
              { header: 'Type', render: (f) => f.type || 'STANDARD' },
              {
                header: 'Description',
                render: (f) =>
                  f.description
                    ? chalk.hex(colors.grayLight)(f.description)
                    : chalk.hex(colors.gray).italic('(no description)'),
              },
            ],
            { maxRows: 25 }
          )
        );
      } catch (err: any) {
        spinner?.fail('Failed to fetch feature flags');
        console.error(chalk.hex(colors.redBright)(`✖ Error: ${err.message}`));
        process.exitCode = EXIT_CODES.AUTH_ERROR;
      }
    });
}
