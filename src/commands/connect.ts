import { Command } from 'commander';
import chalk from 'chalk';
import { loadConfigAsync } from '../config/index.js';
import { requireGitHubAuth } from '../auth/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderConnectionPanel, renderCard } from '../ui/box.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { maskToken } from '../utils/logger.js';
import { EXIT_CODES } from '../utils/constants.js';

export function registerConnectCommand(program: Command): void {
  program
    .command('connect')
    .description('Verify connection to Flagsmith')
    .action(async () => {
      console.log(renderBanner());
      console.log(renderSubHeader('FLAGSMITH CONNECTION CHECK', 'Testing API Endpoint & Authentication'));

      const authUser = await requireGitHubAuth();
      if (!authUser) return;

      let config: any;
      try {
        config = await loadConfigAsync();
      } catch (err: any) {
        console.log(
          renderCard([
            `  ${chalk.hex(colors.redBright).bold('✖ Configuration Error')}`,
            `  ${err.message}`,
            `  Set ${chalk.hex(colors.cyan).bold('FLAGSMITH_API_TOKEN')} or run ${chalk.hex(colors.cyan).bold('flagpilot')} to connect.`,
          ], { borderColor: colors.redBright, width: 68 })
        );
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      console.log(
        renderCard([
          `  ${chalk.hex(colors.grayLight)('Target API:')}  ${chalk.hex(colors.cyan).bold(config.flagsmith.apiUrl)}`,
          `  ${chalk.hex(colors.grayLight)('Token:')}       ${chalk.hex(colors.purpleLight)(maskToken(config.flagsmith.apiToken))}`,
          `  ${chalk.hex(colors.grayLight)('Project:')}     ${chalk.hex(colors.blueElectric)(config.flagsmith.projectId ? `ID: ${config.flagsmith.projectId}` : 'Default')}`,
        ], { title: 'CREDENTIALS IN USE', borderColor: colors.purple, width: 68 })
      );
      console.log();

      const spinner = createCyberSpinner('Pinging Flagsmith API server...').start();
      const service = new FlagsmithService({
        apiUrl: config.flagsmith.apiUrl,
        apiToken: config.flagsmith.apiToken,
      });

      const result = await service.verifyConnection();

      if (result.ok) {
        spinner.succeed(chalk.hex(colors.greenNeon).bold('Connected successfully!'));
        console.log();
        console.log(
          renderCard([
            `  ${chalk.hex(colors.greenNeon).bold('✔ Status:')}   Active & Verified`,
            `  ${chalk.hex(colors.grayLight)('Message:')}  ${result.message}`,
            `  ${chalk.hex(colors.grayLight)('Next:')}     Run ${chalk.hex(colors.cyan).bold('flagpilot scan')} or ${chalk.hex(colors.cyan).bold('flagpilot risk')} to analyze flags.`,
          ], { title: 'CONNECTION VERIFIED', borderColor: colors.greenNeon, width: 68 })
        );
        console.log();
      } else {
        spinner.fail(chalk.hex(colors.redBright).bold('Connection Failed'));
        console.log();
        console.log(
          renderCard([
            `  ${chalk.hex(colors.redBright).bold('✖ Error:')}    ${result.message}`,
            `  ${chalk.hex(colors.gray)('Check your FLAGSMITH_API_TOKEN and verify Flagsmith is reachable.')}`,
            `  Run ${chalk.hex(colors.cyan).bold('flagpilot')} to re-connect Flagsmith.`,
          ], { title: 'AUTHENTICATION FAILURE', borderColor: colors.redBright, width: 68 })
        );
        console.log();
        process.exitCode = EXIT_CODES.AUTH_ERROR;
      }
    });
}
