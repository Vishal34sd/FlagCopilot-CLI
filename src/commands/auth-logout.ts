import { Command } from 'commander';
import chalk from 'chalk';
import axios from 'axios';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard } from '../ui/box.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';
import { loadCredentials, deleteCredentials } from '../auth/index.js';

const AUTH_SERVER_URL = process.env.FLAGPILOT_AUTH_URL || 'https://flagcopilot-cli.onrender.com';

export function registerAuthLogoutCommand(program: Command): void {
  program
    .command('logout')
    .description('Sign out and revoke GitHub authentication')
    .option('--server <url>', 'Auth server URL', AUTH_SERVER_URL)
    .action(async (opts) => {
      const serverUrl = opts.server || AUTH_SERVER_URL;

      console.log(renderBanner());
      console.log(renderSubHeader('SIGN OUT', 'Revoke GitHub authentication'));

      const creds = await loadCredentials();

      if (!creds) {
        console.log(
          renderCard([
            `  ${chalk.hex(colors.amber)('You are not currently signed in.')}`,
            `  ${chalk.hex(colors.gray)('Run')} ${chalk.hex(colors.cyan).bold('flagpilot login')} ${chalk.hex(colors.gray)('to authenticate.')}`,
          ], { title: 'NOT AUTHENTICATED', borderColor: colors.amber })
        );
        return;
      }

      console.log(
        renderCard([
          `  ${chalk.hex(colors.grayLight)('User:')}  ${chalk.hex(colors.cyan).bold(`@${creds.username}`)}`,
          `  ${chalk.hex(colors.grayLight)('Email:')} ${chalk.hex(colors.purpleLight)(creds.email || 'Not public')}`,
        ], { title: 'CURRENT SESSION', borderColor: colors.electricCyan })
      );
      console.log();

      const inquirer = await import('inquirer');
      const { confirmLogout } = await inquirer.default.prompt([
        {
          type: 'confirm',
          name: 'confirmLogout',
          message: `Sign out as @${creds.username}?`,
          default: true,
        },
      ]);

      if (!confirmLogout) {
        console.log(`\n  ${chalk.hex(colors.gray)('Logout cancelled.')}\n`);
        return;
      }

      // Try to revoke the token on the server
      const revokeSpinner = createCyberSpinner('Revoking session...').start();
      try {
        await axios.post(`${serverUrl}/api/auth/logout`, {
          accessToken: creds.accessToken,
        }, { timeout: 10000 });
        revokeSpinner.succeed(chalk.hex(colors.greenNeon).bold('Server session revoked'));
      } catch {
        revokeSpinner.warn(chalk.hex(colors.amber)('Could not reach server — clearing local credentials only'));
      }

      // Clear local credentials
      const clearSpinner = createCyberSpinner('Clearing local credentials...').start();
      try {
        await deleteCredentials();
        clearSpinner.succeed(chalk.hex(colors.greenNeon).bold('Local credentials cleared'));
      } catch (err: any) {
        clearSpinner.fail(chalk.hex(colors.redBright).bold('Failed to clear credentials'));
        console.error(err.message);
        process.exitCode = EXIT_CODES.AUTH_ERROR;
        return;
      }

      console.log();
      console.log(
        renderCard([
          `  ${chalk.hex(colors.greenNeon).bold('✔')} ${chalk.white.bold('Successfully signed out!')}`,
          ``,
          `  ${chalk.hex(colors.gray)('Your GitHub authentication has been revoked.')}`,
          `  ${chalk.hex(colors.gray)('Run')} ${chalk.hex(colors.cyan).bold('flagpilot login')} ${chalk.hex(colors.gray)('to sign in again.')}`,
        ], { title: 'SIGNED OUT', borderColor: colors.greenNeon, width: 60 })
      );
      console.log();
    });
}
