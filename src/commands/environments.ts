import { Command } from 'commander';
import chalk from 'chalk';
import { loadConfigAsync } from '../config/index.js';
import { requireGitHubAuth } from '../auth/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderTable } from '../ui/table.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';

export function registerEnvironmentsCommand(program: Command): void {
  program
    .command('environments')
    .description('List Flagsmith environments for a project')
    .option('--project <id>', 'Project ID (or set in config)')
    .option('--json', 'Output as JSON')
    .action(async (options: { project?: string; json?: boolean }) => {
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
        console.log(renderSubHeader('FLAGSMITH ENVIRONMENTS', `Project ID: ${projectId}`));
      }

      const spinner = options.json ? null : createCyberSpinner('Fetching environments...').start();
      const service = new FlagsmithService({
        apiUrl: config.flagsmith.apiUrl,
        apiToken: config.flagsmith.apiToken,
      });

      try {
        const envs = await service.listEnvironments(projectId);
        spinner?.succeed(`Found ${envs.length} environment(s)`);

        if (options.json) {
          console.log(JSON.stringify(envs, null, 2));
          return;
        }

        console.log('\n  ' + chalk.hex(colors.purpleLight).bold('PROJECT ENVIRONMENTS:'));
        console.log(
          renderTable(
            envs,
            [
              { header: 'Environment Name', render: (e) => chalk.hex(colors.cyan).bold(e.name) },
              { header: 'Environment ID', render: (e) => chalk.hex(colors.purpleLight).bold(String(e.id)) },
              { header: 'SDK API Key', render: (e) => chalk.hex(colors.gray)(e.api_key) },
            ]
          )
        );
      } catch (err: any) {
        spinner?.fail('Failed to fetch environments');
        console.error(chalk.hex(colors.redBright)(`✖ Error: ${err.message}`));
        process.exitCode = EXIT_CODES.AUTH_ERROR;
      }
    });
}
