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

export function registerProjectsCommand(program: Command): void {
  program
    .command('projects')
    .description('List Flagsmith projects accessible by current credentials')
    .option('--json', 'Output as JSON')
    .action(async (options: { json?: boolean }) => {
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

      if (!options.json) {
        console.log(renderBanner());
        console.log(renderSubHeader('FLAGSMITH PROJECTS', 'Organizations & Workspaces'));
      }

      const spinner = options.json ? null : createCyberSpinner('Fetching projects from Flagsmith...').start();
      const service = new FlagsmithService({
        apiUrl: config.flagsmith.apiUrl,
        apiToken: config.flagsmith.apiToken,
      });

      try {
        const projects = await service.listProjects();
        spinner?.succeed(`Found ${projects.length} project(s)`);

        if (options.json) {
          console.log(JSON.stringify(projects, null, 2));
          return;
        }

        console.log('\n  ' + chalk.hex(colors.purpleLight).bold('ACCESSIBLE PROJECTS:'));
        console.log(
          renderTable(
            projects,
            [
              { header: 'Project Name', render: (p) => chalk.hex(colors.cyan).bold(p.name) },
              { header: 'Project ID', render: (p) => chalk.hex(colors.purpleLight).bold(String(p.id)) },
              { header: 'Organisation ID', render: (p) => chalk.hex(colors.gray)(String(p.organisation)) },
            ]
          )
        );
        console.log(chalk.hex(colors.gray)(`  Use project ID in your config or with --project <id>.\n`));
      } catch (err: any) {
        spinner?.fail('Failed to fetch projects');
        console.error(chalk.hex(colors.redBright)(`✖ Error: ${err.message}`));
        process.exitCode = EXIT_CODES.AUTH_ERROR;
      }
    });
}
