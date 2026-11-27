import { Command } from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import { configExists, saveConfig, createDefaultConfig, getConfigPath } from '../config/index.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard } from '../ui/box.js';
import { colors, theme } from '../ui/theme.js';

export function registerInitCommand(program: Command): void {
  program
    .command('init')
    .description('Initialize FlagPilot configuration in the current directory')
    .option('--force', 'Overwrite existing configuration')
    .option('--non-interactive', 'Use defaults without prompts (for CI)')
    .action(async (options: { force?: boolean; nonInteractive?: boolean }) => {
      console.log(renderBanner());
      console.log(renderSubHeader('INITIALIZE PROJECT', 'Set up .flagpilot/config.json'));

      if (configExists() && !options.force) {
        console.log(
          renderCard([
            `  ${chalk.hex(colors.amber).bold('⚠ Configuration Already Exists')}`,
            `  Path: ${chalk.hex(colors.cyan)(getConfigPath())}`,
            `  Use ${chalk.hex(colors.purpleLight)('--force')} to overwrite or run ${chalk.hex(colors.cyan)('flagship login')} to update credentials.`,
          ], { borderColor: colors.amber, width: 68 })
        );
        console.log();
        return;
      }

      let config = createDefaultConfig();

      if (!options.nonInteractive) {
        const answers = await inquirer.prompt([
          {
            type: 'input',
            name: 'apiUrl',
            message: 'Flagsmith API URL:',
            default: process.env.FLAGSMITH_API_URL || 'https://api.flagsmith.com/api/v1',
            validate: (val: string) => {
              try {
                new URL(val);
                return true;
              } catch {
                return 'Please enter a valid URL';
              }
            },
          },
          {
            type: 'input',
            name: 'scanDir',
            message: 'Root directory to scan:',
            default: '.',
          },
        ]);

        config.flagsmith.apiUrl = answers.apiUrl;
        config.scan.rootDir = answers.scanDir;
      } else {
        config.flagsmith.apiUrl = process.env.FLAGSMITH_API_URL || 'https://api.flagsmith.com/api/v1';
      }

      saveConfig(config);

      console.log();
      console.log(
        renderCard([
          `  ${chalk.hex(colors.greenNeon).bold('✔ Configuration Created Successfully')}`,
          `  Config file: ${chalk.hex(colors.cyan)(getConfigPath())}`,
          `  Next step:   Run ${chalk.hex(colors.purpleLight).bold('flagship login')} to authenticate with Flagsmith`,
          `  Or run:      ${chalk.hex(colors.cyan).bold('flagship scan')} to scan local code`,
        ], { borderColor: colors.greenNeon, width: 68 })
      );
      console.log();
    });
}
