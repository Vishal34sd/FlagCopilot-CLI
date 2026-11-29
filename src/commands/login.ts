import { Command } from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadConfig, saveConfig, createDefaultConfig, loadStoredConfig, configExists } from '../config/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard, renderConnectionPanel } from '../ui/box.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';

export function registerLoginCommand(program: Command): void {
  program
    .command('login')
    .alias('auth')
    .description('Interactive authentication and Flagsmith connection wizard')
    .action(async () => {
      console.clear();
      console.log(renderBanner());
      console.log(renderSubHeader('FLAGS MITH AUTHENTICATION WIZARD', 'Connect CLI to Flagsmith'));

      let existingConfig: any = null;
      let isAlreadyConnected = false;

      // 1. Check existing credentials
      try {
        existingConfig = loadConfig();
        if (existingConfig.flagsmith.apiToken && existingConfig.flagsmith.apiUrl) {
          const testSpinner = createCyberSpinner('Checking existing authentication...').start();
          const testService = new FlagsmithService({
            apiUrl: existingConfig.flagsmith.apiUrl,
            apiToken: existingConfig.flagsmith.apiToken,
          });
          const testResult = await testService.verifyConnection();
          if (testResult.ok) {
            testSpinner.succeed(chalk.hex(colors.greenNeon).bold('Already authenticated & connected!'));
            isAlreadyConnected = true;
          } else {
            testSpinner.warn(chalk.hex(colors.amber)('Existing credentials invalid or expired.'));
          }
        }
      } catch {
        // No valid config yet
      }

      // If already connected, ask if user wants to reconnect
      if (isAlreadyConnected && existingConfig) {
        console.log(
          renderCard([
            `  ${chalk.hex(colors.grayLight)('Status:')}    ${chalk.hex(colors.greenNeon).bold('● ACTIVE & VERIFIED')}`,
            `  ${chalk.hex(colors.grayLight)('API URL:')}   ${chalk.hex(colors.cyan)(existingConfig.flagsmith.apiUrl)}`,
            `  ${chalk.hex(colors.grayLight)('Project:')}   ${chalk.hex(colors.purpleLight)(existingConfig.flagsmith.projectId ? `ID: ${existingConfig.flagsmith.projectId}` : 'Default')}`,
          ], { title: 'CURRENT SESSION', borderColor: colors.greenNeon })
        );
        console.log();

        const { shouldReconnect } = await inquirer.prompt([
          {
            type: 'confirm',
            name: 'shouldReconnect',
            message: 'Do you want to reconnect or switch accounts/servers?',
            default: false,
          },
        ]);

        if (!shouldReconnect) {
          console.log(`\n  ${chalk.hex(colors.greenNeon)('✔')} Keeping existing session. Ready to scan!\n`);
          return;
        }
      }

      // 2. Select Platform Type
      const { platformType } = await inquirer.prompt([
        {
          type: 'list',
          name: 'platformType',
          message: 'Which Flagsmith instance are you connecting to?',
          choices: [
            {
              name: `${chalk.hex(colors.cyan).bold('Flagsmith Cloud')}       ${chalk.hex(colors.gray)('(https://api.flagsmith.com/api/v1)')}`,
              value: 'cloud',
            },
            {
              name: `${chalk.hex(colors.purple).bold('Self-Hosted Instance')}  ${chalk.hex(colors.gray)('(Local Docker or private server)')}`,
              value: 'self_hosted',
            },
          ],
        },
      ]);

      let apiUrl = 'https://api.flagsmith.com/api/v1';

      if (platformType === 'self_hosted') {
        const { customUrl } = await inquirer.prompt([
          {
            type: 'input',
            name: 'customUrl',
            message: 'Flagsmith Server API URL:',
            default: 'http://localhost:8000/api/v1',
            validate: (input: string) => {
              try {
                new URL(input);
                return true;
              } catch {
                return 'Please enter a valid URL (e.g. http://localhost:8000/api/v1)';
              }
            },
          },
        ]);
        apiUrl = customUrl.trim().replace(/\/+$/, '');
      }

      // 3. Prompt for API Token securely
      const { apiToken } = await inquirer.prompt([
        {
          type: 'password',
          name: 'apiToken',
          mask: '●',
          message: 'Flagsmith API Token / Personal Access Token:',
          validate: (val: string) => {
            if (!val || val.trim().length === 0) {
              return 'API token cannot be empty';
            }
            return true;
          },
        },
      ]);

      // 4. Validate connection with spinner
      const spinner = createCyberSpinner('Validating credentials with Flagsmith server...').start();
      const service = new FlagsmithService({
        apiUrl,
        apiToken: apiToken.trim(),
      });

      const verification = await service.verifyConnection();

      if (!verification.ok) {
        spinner.fail(chalk.hex(colors.redBright).bold('Authentication Failed'));
        console.log();
        console.log(
          renderCard([
            `  ${chalk.hex(colors.redBright)('Error:')} ${verification.message}`,
            `  ${chalk.hex(colors.gray)('Please check your server URL and token permissions.')}`,
          ], { title: 'CONNECTION ERROR', borderColor: colors.redBright })
        );
        process.exitCode = EXIT_CODES.AUTH_ERROR;
        return;
      }

      spinner.succeed(chalk.hex(colors.greenNeon).bold('Authentication Successful!'));

      // 5. Fetch Projects & allow selection
      let selectedProjectId: number | undefined;
      let selectedProjectName = 'Default';

      const projectSpinner = createCyberSpinner('Fetching projects...').start();
      try {
        const projects = await service.listProjects();
        projectSpinner.stop();

        if (projects.length > 0) {
          const { chosenProject } = await inquirer.prompt([
            {
              type: 'list',
              name: 'chosenProject',
              message: 'Select active project:',
              choices: projects.map((p) => ({
                name: `${chalk.hex(colors.cyan).bold(p.name)} ${chalk.hex(colors.gray)(`[ID: ${p.id}]`)}`,
                value: p,
              })),
            },
          ]);
          selectedProjectId = chosenProject.id;
          selectedProjectName = chosenProject.name;
        }
      } catch {
        projectSpinner.warn(chalk.hex(colors.amber)('Could not auto-fetch projects list.'));
      }

      // 6. Fetch Environments for the selected project
      let selectedEnvId: number | undefined;
      let selectedEnvName = 'Development';

      if (selectedProjectId) {
        const envSpinner = createCyberSpinner('Fetching environments...').start();
        try {
          const envs = await service.listEnvironments(selectedProjectId);
          envSpinner.stop();

          if (envs.length > 0) {
            const { chosenEnv } = await inquirer.prompt([
              {
                type: 'list',
                name: 'chosenEnv',
                message: 'Select active environment:',
                choices: envs.map((e) => ({
                  name: `${chalk.hex(colors.purpleLight).bold(e.name)} ${chalk.hex(colors.gray)(`[ID: ${e.id}]`)}`,
                  value: e,
                })),
              },
            ]);
            selectedEnvId = chosenEnv.id;
            selectedEnvName = chosenEnv.name;
          }
        } catch {
          envSpinner.warn(chalk.hex(colors.amber)('Could not auto-fetch environments.'));
        }
      }

      // 7. Save to .env and .flagpilot/config.json
      const envPath = path.join(process.cwd(), '.env');
      const envContent = [
        `# FlagPilot CLI Configuration`,
        `FLAGSMITH_API_URL=${apiUrl}`,
        `FLAGSMITH_API_TOKEN=${apiToken.trim()}`,
        '',
      ].join('\n');
      fs.writeFileSync(envPath, envContent, 'utf-8');

      // Update config.json
      let config = configExists() ? loadStoredConfig() : createDefaultConfig();
      config.flagsmith.apiUrl = apiUrl;
      if (selectedProjectId) config.flagsmith.projectId = selectedProjectId;
      if (selectedEnvId) config.flagsmith.environmentId = selectedEnvId;
      saveConfig(config);

      // 8. Display Victory Card
      console.log();
      console.log(
        renderConnectionPanel({
          connected: true,
          apiUrl,
          project: selectedProjectName,
          projectId: selectedProjectId,
          environment: selectedEnvName,
          environmentId: selectedEnvId,
          scanTarget: config.scan.rootDir,
        })
      );

      console.log(`\n  ${chalk.hex(colors.greenNeon).bold('✔')} Setup Complete! Run ${chalk.hex(colors.cyan).bold('flagpilot scan')} or ${chalk.hex(colors.cyan).bold('flagpilot')} to launch dashboard.\n`);
    });
}
