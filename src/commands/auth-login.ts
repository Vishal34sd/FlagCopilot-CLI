import { Command } from 'commander';
import chalk from 'chalk';
import axios from 'axios';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard } from '../ui/box.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';
import { loadCredentials, saveCredentials, type StoredCredentials } from '../auth/index.js';

const AUTH_SERVER_URL = process.env.FLAGPILOT_AUTH_URL || 'http://localhost:3847';
const POLL_INTERVAL_MS = 3000;
const MAX_POLL_DURATION_MS = 300_000; // 5 minutes

interface DeviceSession {
  sessionId: string;
  userCode: string;
  expiresAt: string;
  verificationUrl: string;
}

export function registerAuthLoginCommand(program: Command): void {
  program
    .command('login')
    .alias('auth')
    .description('Authenticate with GitHub via FlagPilot')
    .option('--server <url>', 'Auth server URL', AUTH_SERVER_URL)
    .action(async (opts) => {
      const serverUrl = opts.server || AUTH_SERVER_URL;

      console.clear();
      console.log(renderBanner());
      console.log(renderSubHeader('GITHUB AUTHENTICATION', 'Sign in with your GitHub account'));

      // Check if already authenticated
      const existing = await loadCredentials();
      if (existing) {
        console.log(
          renderCard([
            `  ${chalk.hex(colors.grayLight)('Status:')}     ${chalk.hex(colors.greenNeon).bold('● AUTHENTICATED')}`,
            `  ${chalk.hex(colors.grayLight)('User:')}       ${chalk.hex(colors.cyan).bold(`@${existing.username}`)}`,
            `  ${chalk.hex(colors.grayLight)('Email:')}      ${chalk.hex(colors.purpleLight)(existing.email)}`,
            `  ${chalk.hex(colors.grayLight)('Connected:')} ${chalk.hex(colors.gray)(existing.authenticatedAt)}`,
          ], { title: 'CURRENT SESSION', borderColor: colors.greenNeon })
        );
        console.log();

        const inquirer = await import('inquirer');
        const { shouldRelogin } = await inquirer.default.prompt([
          {
            type: 'confirm',
            name: 'shouldRelogin',
            message: 'You are already authenticated. Do you want to sign in with a different account?',
            default: false,
          },
        ]);

        if (!shouldRelogin) {
          console.log(`\n  ${chalk.hex(colors.greenNeon)('✔')} Keeping existing session.\n`);
          return;
        }
      }

      // Step 1: Request a device authorization session
      const initSpinner = createCyberSpinner('Initializing authentication session...').start();

      let session: DeviceSession;
      try {
        const response = await axios.post(`${serverUrl}/api/auth/device/start`, {}, {
          timeout: 15000,
        });
        session = response.data;
        initSpinner.succeed(chalk.hex(colors.greenNeon).bold('Authentication session created'));
      } catch (err: any) {
        initSpinner.fail(chalk.hex(colors.redBright).bold('Failed to start authentication'));
        const message = err.response?.data?.error || err.message || 'Unknown error';
        console.log(
          renderCard([
            `  ${chalk.hex(colors.redBright)('Error:')} ${message}`,
            `  ${chalk.hex(colors.gray)('Make sure the FlagPilot auth server is running.')}`,
            `  ${chalk.hex(colors.gray)(`Expected at: ${serverUrl}`)}`,
          ], { title: 'CONNECTION ERROR', borderColor: colors.redBright })
        );
        process.exitCode = EXIT_CODES.AUTH_ERROR;
        return;
      }

      // Step 2: Display instructions
      console.log();
      console.log(
        renderCard([
          ``,
          `  ${chalk.hex(colors.cyberYellow).bold('1.')} Open this URL in your browser:`,
          ``,
          `     ${chalk.hex(colors.electricCyan).bold.underline(session.verificationUrl)}`,
          ``,
          `  ${chalk.hex(colors.cyberYellow).bold('2.')} Sign in with GitHub, then enter this code:`,
          ``,
          `     ${chalk.bgHex('#0e7490').hex('#cffafe').bold(`  ${session.userCode}  `)}`,
          ``,
          `  ${chalk.hex(colors.gray)(`Code expires at ${new Date(session.expiresAt).toLocaleTimeString()}`)}`,
          ``,
        ], { title: 'AUTHORIZE FLAGPILOT CLI', borderColor: colors.electricCyan, width: 68 })
      );
      console.log();

      // Step 3: Poll for authorization
      const pollSpinner = createCyberSpinner('Waiting for authorization...').start();
      const startTime = Date.now();
      let authorized = false;
      let credentials: StoredCredentials | null = null;

      while (Date.now() - startTime < MAX_POLL_DURATION_MS) {
        await sleep(POLL_INTERVAL_MS);

        try {
          const pollResponse = await axios.get(
            `${serverUrl}/api/auth/device/poll/${session.sessionId}`,
            { timeout: 10000 }
          );

          const { status, user } = pollResponse.data;

          if (status === 'authorized' && user) {
            authorized = true;
            credentials = {
              accessToken: user.accessToken,
              username: user.username,
              email: user.email || '',
              avatarUrl: user.avatarUrl || '',
              profileUrl: user.profileUrl || '',
              authenticatedAt: new Date().toISOString(),
            };
            break;
          } else if (status === 'expired') {
            pollSpinner.fail(chalk.hex(colors.redBright).bold('Authorization code expired'));
            console.log(
              renderCard([
                `  ${chalk.hex(colors.redBright)('The authorization code has expired.')}`,
                `  ${chalk.hex(colors.gray)('Run')} ${chalk.hex(colors.cyan).bold('flagpilot login')} ${chalk.hex(colors.gray)('to try again.')}`,
              ], { title: 'SESSION EXPIRED', borderColor: colors.redBright })
            );
            process.exitCode = EXIT_CODES.AUTH_ERROR;
            return;
          } else if (status === 'rejected') {
            pollSpinner.fail(chalk.hex(colors.redBright).bold('Authorization was rejected'));
            process.exitCode = EXIT_CODES.AUTH_ERROR;
            return;
          }

          // Update spinner with elapsed time
          const elapsed = Math.round((Date.now() - startTime) / 1000);
          pollSpinner.text = chalk.hex(colors.cyanGlow)(
            `Waiting for authorization... (${elapsed}s elapsed)`
          );
        } catch (err: any) {
          // Network error during polling — continue retrying
          const elapsed = Math.round((Date.now() - startTime) / 1000);
          pollSpinner.text = chalk.hex(colors.amber)(
            `Polling... connection hiccup, retrying (${elapsed}s)`
          );
        }
      }

      if (!authorized || !credentials) {
        pollSpinner.fail(chalk.hex(colors.redBright).bold('Authorization timed out'));
        console.log(
          renderCard([
            `  ${chalk.hex(colors.redBright)('The authorization request timed out after 5 minutes.')}`,
            `  ${chalk.hex(colors.gray)('Run')} ${chalk.hex(colors.cyan).bold('flagpilot login')} ${chalk.hex(colors.gray)('to try again.')}`,
          ], { title: 'TIMEOUT', borderColor: colors.redBright })
        );
        process.exitCode = EXIT_CODES.AUTH_ERROR;
        return;
      }

      // Step 4: Save credentials securely
      pollSpinner.succeed(chalk.hex(colors.greenNeon).bold('Authorization successful!'));

      const saveSpinner = createCyberSpinner('Saving credentials securely...').start();
      try {
        await saveCredentials(credentials);
        saveSpinner.succeed(chalk.hex(colors.greenNeon).bold('Credentials saved securely'));
      } catch (err: any) {
        saveSpinner.fail(chalk.hex(colors.redBright).bold('Failed to save credentials'));
        console.error(err.message);
        process.exitCode = EXIT_CODES.AUTH_ERROR;
        return;
      }

      // Step 5: Display success
      console.log();
      console.log(
        renderCard([
          `  ${chalk.hex(colors.greenNeon).bold('✔')} ${chalk.white.bold('Successfully authenticated!')}`,
          ``,
          `  ${chalk.hex(colors.grayLight)('Username:')}  ${chalk.hex(colors.cyan).bold(`@${credentials.username}`)}`,
          `  ${chalk.hex(colors.grayLight)('Email:')}     ${chalk.hex(colors.purpleLight)(credentials.email || 'Not public')}`,
          `  ${chalk.hex(colors.grayLight)('Profile:')}   ${chalk.hex(colors.blueElectric).underline(credentials.profileUrl)}`,
          ``,
          `  ${chalk.hex(colors.gray)('Run')} ${chalk.hex(colors.cyan).bold('flagpilot whoami')} ${chalk.hex(colors.gray)('to see your profile.')}`,
          `  ${chalk.hex(colors.gray)('Run')} ${chalk.hex(colors.cyan).bold('flagpilot logout')} ${chalk.hex(colors.gray)('to sign out.')}`,
        ], { title: 'AUTHENTICATION COMPLETE', borderColor: colors.greenNeon, width: 68 })
      );
      console.log();
    });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
