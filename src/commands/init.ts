import { Command } from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import { configExists, saveConfig, createDefaultConfig, getConfigPath } from '../config/index.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard } from '../ui/box.js';
import { colors } from '../ui/theme.js';
import { DEFAULT_FLAGSMITH_API_URL } from '../utils/constants.js';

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
            `  Use ${chalk.hex(colors.purpleLight)('--force')} to overwrite or run ${chalk.hex(colors.cyan)('flagpilot login')} to sign in.`,
          ], { borderColor: colors.amber, width: 68 })
        );
        console.log();
        return;
      }

      const config = createDefaultConfig();
      config.flagsmith.apiUrl = process.env.FLAGSMITH_API_URL || DEFAULT_FLAGSMITH_API_URL;

      if (!options.nonInteractive) {
        const answers = await inquirer.prompt([
          {
            type: 'input',
            name: 'scanDir',
            message: 'Root directory to scan:',
            default: '.',
          },
        ]);
        config.scan.rootDir = answers.scanDir;
      }

      saveConfig(config);

      console.log();
      console.log(
        renderCard([
          `  ${chalk.hex(colors.greenNeon).bold('✔ Configuration Created Successfully')}`,
          `  Config file: ${chalk.hex(colors.cyan)(getConfigPath())}`,
          `  Step 1:      Run ${chalk.hex(colors.purpleLight).bold('flagpilot login')} to sign in`,
          `  Step 2:      Set ${chalk.hex(colors.cyan).bold('FLAGSMITH_API_TOKEN')} and run ${chalk.hex(colors.cyan).bold('flagpilot scan')}`,
        ], { borderColor: colors.greenNeon, width: 72 })
      );
      console.log();
    });
}
