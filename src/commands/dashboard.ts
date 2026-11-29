import { Command } from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { configExists, createDefaultConfig, loadConfigAsync, loadStoredConfig, saveConfig, saveFlagsmithToken } from '../config/index.js';
import { requireGitHubAuth } from '../auth/index.js';
import { DEFAULT_FLAGSMITH_API_URL } from '../utils/constants.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { CodeScanner } from '../scanner/index.js';
import { JsonShapeScanner } from '../scanner/json-shape.js';
import { ExposureScanner } from '../scanner/exposure.js';
import { ComparisonEngine } from '../engines/comparison.js';
import { RiskEngine } from '../engines/risk.js';
import { DriftEngine } from '../engines/drift.js';
import { CleanupEngine } from '../engines/cleanup.js';
import { GuardEngine } from '../engines/guard.js';
import { evaluateCi } from './ci.js';
import { renderBanner, renderPromptLine, renderSubHeader } from '../ui/banner.js';
import { renderConnectionPanel, renderMetricsSummary, renderCard } from '../ui/box.js';
import { renderTable } from '../ui/table.js';
import { StepSequencer, renderCelebration, createCyberSpinner } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { APP_VERSION } from '../utils/constants.js';

export async function runInteractiveDashboard(options?: { loginMessage?: string }): Promise<void> {
  // Gate 1: Must be logged in with GitHub first
  const authUser = await requireGitHubAuth();
  if (!authUser) {
    return;
  }

  let running = true;
  let pendingLoginMsg = options?.loginMessage;

  while (running) {
    console.clear();
    console.log(renderBanner());

    if (pendingLoginMsg) {
      console.log(`  ${chalk.hex(colors.greenNeon).bold('✔')} ${chalk.white.bold(pendingLoginMsg)}\n`);
      pendingLoginMsg = undefined;
    }

    // 1. Try to load config & verify live Flagsmith connection
    let config: any = null;
    let isConnected = false;
    let connectionError = 'Flagsmith API URL and token are not configured.';
    let projectName = 'ShopX';
    let envName = 'Development';

    try {
      config = await loadConfigAsync();
    } catch (err: any) {
      if (process.env.FLAGSMITH_API_URL && process.env.FLAGSMITH_API_TOKEN) {
        const def = createDefaultConfig();
        config = {
          ...def,
          flagsmith: {
            ...def.flagsmith,
            apiUrl: process.env.FLAGSMITH_API_URL,
            apiToken: process.env.FLAGSMITH_API_TOKEN,
          },
        };
      } else {
        connectionError = err?.message || connectionError;
      }
    }

    if (config?.flagsmith?.apiUrl && config?.flagsmith?.apiToken) {
      const checkSpinner = createCyberSpinner('Verifying Flagsmith connection...').start();
      const service = new FlagsmithService({
        apiUrl: config.flagsmith.apiUrl,
        apiToken: config.flagsmith.apiToken,
      });
      const check = await service.verifyConnection();
      if (check.ok) {
        checkSpinner.stop();
        isConnected = true;
      } else {
        checkSpinner.fail(chalk.hex(colors.redBright)(`Flagsmith connection failed: ${check.message}`));
        connectionError = check.message;
      }
    }

    if (!isConnected) {
      console.log(
        renderCard([
          `  ${chalk.hex(colors.amber).bold('⚠  Flagsmith Not Connected')}`,
          `  ${chalk.hex(colors.grayLight)('Logged in as')} ${chalk.hex(colors.cyan).bold(`@${authUser.username}`)}${chalk.hex(colors.grayLight)('. Now set your Flagsmith API token to start.')}`,
          ``,
          `  ${chalk.hex(colors.gray)(`Details: ${connectionError}`)}`,
          `  ${chalk.hex(colors.gray)('Or set in terminal:')} ${chalk.hex(colors.cyan)('FLAGSMITH_API_TOKEN=<your-token>')}`,
        ], { title: 'CONNECT FLAGSMITH', borderColor: colors.amber, width: 78 })
      );
      console.log();

      const { setupChoice } = await inquirer.prompt([
        {
          type: 'list',
          name: 'setupChoice',
          message: chalk.hex(colors.electricCyan).bold('Choose an option:'),
          choices: [
            { name: '1. Connect to Flagsmith now (enter Flagsmith API token)', value: 'connect_now' },
            { name: '2. Exit', value: 'exit' },
          ],
        },
      ]);

      if (setupChoice === 'exit') {
        console.log(`\n  ${chalk.hex(colors.gray)('Set')} ${chalk.hex(colors.cyan)('FLAGSMITH_API_TOKEN')} ${chalk.hex(colors.gray)('and run')} ${chalk.hex(colors.cyan)('flagpilot')} ${chalk.hex(colors.gray)('again.')}\n`);
        return;
      }

      const { apiToken } = await inquirer.prompt([
        {
          type: 'password',
          name: 'apiToken',
          mask: '*',
          message: 'Flagsmith API Token:',
          validate: (val: string) => (val && val.trim().length > 0 ? true : 'API token is required'),
        },
      ]);

      const cleanUrl = config?.flagsmith?.apiUrl || process.env.FLAGSMITH_API_URL || DEFAULT_FLAGSMITH_API_URL;
      const cleanToken = apiToken.trim();
      const verifySpinner = createCyberSpinner('Connecting to Flagsmith...').start();
      const service = new FlagsmithService({ apiUrl: cleanUrl, apiToken: cleanToken });
      const check = await service.verifyConnection();

      if (!check.ok) {
        verifySpinner.fail(chalk.hex(colors.redBright)(`Connection failed: ${check.message}`));
        return;
      }
      verifySpinner.succeed(chalk.hex(colors.greenNeon).bold('Connected to Flagsmith!'));

      let selectedProjectId: number | undefined = config?.flagsmith?.projectId;
      try {
        const projects = await service.listProjects();
        if (projects.length === 1) {
          selectedProjectId = projects[0].id;
        } else if (projects.length > 1) {
          const { chosen } = await inquirer.prompt([
            {
              type: 'list',
              name: 'chosen',
              message: 'Select Flagsmith project:',
              choices: projects.map((p) => ({ name: `${p.name} (ID: ${p.id})`, value: p.id })),
            },
          ]);
          selectedProjectId = chosen;
        }
      } catch {
        // Optional project auto-select
      }

      process.env.FLAGSMITH_API_URL = cleanUrl;
      process.env.FLAGSMITH_API_TOKEN = cleanToken;

      // Save securely in Windows Credential Manager / Linux Secret Service via keytar
      const storeType = await saveFlagsmithToken(cleanToken);
      if (storeType === 'keytar') {
        console.log(`  ${chalk.hex(colors.greenNeon)('✔')} ${chalk.hex(colors.gray)('Flagsmith token stored securely in OS Credential Manager.')}`);
      } else {
        console.log(`  ${chalk.hex(colors.greenNeon)('✔')} ${chalk.hex(colors.gray)('Flagsmith token stored securely in encrypted local storage.')}`);
      }

      const stored = configExists() ? loadStoredConfig() : createDefaultConfig();
      stored.flagsmith.apiUrl = cleanUrl;
      if (selectedProjectId) stored.flagsmith.projectId = selectedProjectId;
      saveConfig(stored);
      continue;
    }

    // Display Connection Dashboard
    console.log(
      renderConnectionPanel({
        connected: isConnected,
        apiUrl: config?.flagsmith?.apiUrl || 'Not configured',
        project: config?.flagsmith?.projectId ? `Project #${config.flagsmith.projectId}` : projectName,
        projectId: config?.flagsmith?.projectId,
        environment: envName,
        scanTarget: config?.scan?.rootDir || './sample-project',
      })
    );

    console.log();
    console.log(renderPromptLine(config?.flagsmith?.projectId ? `project-${config.flagsmith.projectId}` : 'shopx', 'flagpilot interactive'));

    // 2. Interactive Menu
    const { action } = await inquirer.prompt([
      {
        type: 'list',
        name: 'action',
        message: chalk.hex(colors.purpleLight).bold('Select an action (use arrow keys & Enter):'),
        pageSize: 10,
        choices: [
          {
            name: `${chalk.hex(colors.cyan).bold('1. Scan Source Code')}             ${chalk.hex(colors.gray)('AST scan + flag reference extraction')}`,
            value: 'scan',
          },
          {
            name: `${chalk.hex(colors.blueElectric).bold('2. View Feature Flags')}           ${chalk.hex(colors.gray)('Browse remote flags in Flagsmith')}`,
            value: 'flags',
          },
          {
            name: `${chalk.hex(colors.amber).bold('3. Detect Environment Drift')}     ${chalk.hex(colors.gray)('Compare Development vs Production')}`,
            value: 'drift',
          },
          {
            name: `${chalk.hex(colors.redBright).bold('4. Analyze Technical Debt')}       ${chalk.hex(colors.gray)('0–100 Risk scores & debt heuristics')}`,
            value: 'risk',
          },
          {
            name: `${chalk.hex(colors.greenNeon).bold('5. Cleanup Recommendations')}      ${chalk.hex(colors.gray)('Safe removal plans for manual review')}`,
            value: 'clean',
          },
          {
            name: `${chalk.hex(colors.electricCyan).bold('6. JSON Shape & Exposure Guard')}  ${chalk.hex(colors.gray)('Validate JSON keys & client secret exposures')}`,
            value: 'guard',
          },
          {
            name: `${chalk.hex(colors.cyberYellow).bold('7. CI Gate Check')}                ${chalk.hex(colors.gray)('Run automated pass/fail gate with Guard')}`,
            value: 'ci',
          },
          {
            name: `${chalk.hex(colors.gray).bold('8. Exit')}`,
            value: 'exit',
          },
        ],
      },
    ]);

    if (action === 'exit') {
      console.log(`\n  ${chalk.hex(colors.cyan)('Goodbye from FlagPilot! Safe flag hunting.')}\n`);
      running = false;
      break;
    }

    // Execute the selected menu option
    await executeDashboardAction(action, config);
    await promptReturnToMenu();
  }
}

async function promptReturnToMenu(): Promise<boolean> {
  console.log();
  const { returnToMenu } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'returnToMenu',
      message: chalk.hex(colors.purpleLight)('Return to Main Dashboard?'),
      default: true,
    },
  ]);
  return returnToMenu;
}

async function executeDashboardAction(action: string, config: any): Promise<void> {
  console.log();

  if (!config) {
    try {
      config = await loadConfigAsync();
    } catch {
      console.log(chalk.hex(colors.amber)('  ⚠ Flagsmith is not connected. Set FLAGSMITH_API_URL and FLAGSMITH_API_TOKEN, or run "flagpilot init".'));
      return;
    }
  }

  const scanDir = path.resolve(config.scan.rootDir || './sample-project');
  const projectId = config.flagsmith.projectId || 55590;

  switch (action) {
    case 'scan': {
      console.log(renderSubHeader('SOURCE CODE SCANNER', 'AST Abstract Syntax Tree Analysis'));
      const sequencer = new StepSequencer([
        'Initializing scanner configuration',
        'Loading project directory & ignore rules',
        'Parsing JavaScript & TypeScript ASTs',
        'Extracting Flagsmith method calls',
        'Filtering comments & resolving literals',
        'Aggregating unique flag references',
      ]);

      sequencer.startStep(0);
      await delay(100);
      sequencer.completeStep(0);

      sequencer.startStep(1, scanDir);
      await delay(100);
      sequencer.completeStep(1, `${path.basename(scanDir)}/`);

      sequencer.startStep(2);
      const scanner = new CodeScanner({
        rootDir: scanDir,
        extensions: config.scan.extensions,
        ignoreDirs: config.scan.ignoreDirs,
        ignorePatterns: config.scan.ignorePatterns,
      });
      const scanResult = await scanner.scan();
      sequencer.completeStep(2, `${scanResult.filesScanned} files scanned`);

      sequencer.startStep(3);
      await delay(80);
      sequencer.completeStep(3, `${scanResult.references.length} calls found`);

      sequencer.startStep(4);
      await delay(60);
      const staticRefs = scanResult.references.filter((r) => !r.isDynamic);
      const dynamicRefs = scanResult.references.filter((r) => r.isDynamic);
      sequencer.completeStep(4, `${staticRefs.length} static, ${dynamicRefs.length} dynamic`);

      sequencer.startStep(5);
      const uniqueNames = new Set(scanResult.references.map((r) => r.flagName));
      sequencer.completeStep(5, `${uniqueNames.size} unique flags`);

      console.log(renderCelebration('SCAN COMPLETED!'));

      // Summary Card
      console.log(
        renderMetricsSummary('AST SCAN METRICS', [
          { label: 'Files Scanned', value: scanResult.filesScanned, color: colors.cyan },
          { label: 'Files Skipped', value: scanResult.filesSkipped, color: colors.gray },
          { label: 'Total References Found', value: scanResult.references.length, color: colors.greenNeon },
          { label: 'Unique Flags in Code', value: uniqueNames.size, color: colors.purpleLight },
          { label: 'Dynamic References', value: dynamicRefs.length, color: dynamicRefs.length > 0 ? colors.amber : colors.green },
          { label: 'Scan Duration', value: `${scanResult.scanDurationMs}ms`, color: colors.blueElectric },
        ])
      );

      // Render table of references
      console.log('\n  ' + chalk.hex(colors.purpleLight).bold('FLAG REFERENCES FOUND IN CODE:'));
      console.log(
        renderTable(
          scanResult.references,
          [
            { header: 'Flag Name', key: 'flagName', render: (r) => r.isDynamic ? chalk.hex(colors.amber).bold(r.flagName) : chalk.hex(colors.cyan).bold(r.flagName) },
            { header: 'Method', key: 'methodName', render: (r) => chalk.hex(colors.purpleLight)(`${r.methodName}()`) },
            { header: 'Location', render: (r) => chalk.hex(colors.gray)(`${path.basename(r.filePath)}:${r.line}`) },
            { header: 'Type', render: (r) => r.isDynamic ? chalk.bgHex('#78350f').hex('#fde68a')(' DYNAMIC ') : chalk.bgHex('#065f46').hex('#a7f3d0')(' STATIC ') },
          ],
          { maxRows: 12 }
        )
      );
      break;
    }

    case 'flags': {
      console.log(renderSubHeader('FLAGSMITH REMOTE FLAGS', `Project ID: ${projectId}`));
      const spinner = createCyberSpinner('Fetching feature flags from Flagsmith...').start();
      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });
        const features = await service.listFeatures(projectId);
        spinner.succeed(`Fetched ${features.length} feature flag(s)`);

        console.log(
          renderTable(
            features,
            [
              { header: 'Flag Name', key: 'name', render: (f) => chalk.hex(colors.cyan).bold(f.name) },
              { header: 'Default State', render: (f) => f.default_enabled ? chalk.hex(colors.greenNeon).bold('● ENABLED') : chalk.hex(colors.gray)('○ disabled') },
              { header: 'Type', render: (f) => f.type || 'FLAG' },
              { header: 'Description', render: (f) => f.description ? chalk.hex(colors.grayLight)(f.description) : chalk.hex(colors.gray).italic('(no description)') },
            ],
            { maxRows: 15 }
          )
        );
      } catch (err: any) {
        spinner.fail(chalk.hex(colors.redBright)(`Failed to fetch flags: ${err.message}`));
      }
      break;
    }

    case 'drift': {
      console.log(renderSubHeader('ENVIRONMENT DRIFT ANALYSIS', 'Comparing Development vs Production'));
      const spinner = createCyberSpinner('Checking environment states...').start();
      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });

        const envs = await service.listEnvironments(projectId);
        const sourceEnv = envs.find((e) => e.name.toLowerCase() === 'development') || envs[0];
        const targetEnv = envs.find((e) => e.name.toLowerCase() === 'production') || envs[1] || envs[0];

        if (!sourceEnv || !targetEnv) {
          spinner.fail('Need at least 2 environments to compare drift.');
          return;
        }

        const [sourceStates, targetStates] = await Promise.all([
          service.getFeatureStatesForEnv(sourceEnv),
          service.getFeatureStatesForEnv(targetEnv),
        ]);

        const driftEngine = new DriftEngine();
        const result = driftEngine.detect(sourceEnv.name, targetEnv.name, sourceStates, targetStates);
        spinner.succeed(`Comparison complete: ${result.drifts.length} difference(s)`);

        console.log(
          renderMetricsSummary(`DRIFT: ${sourceEnv.name.toUpperCase()} ↔ ${targetEnv.name.toUpperCase()}`, [
            { label: 'Total Drift Differences', value: result.summary.total, color: result.summary.total > 0 ? colors.amber : colors.greenNeon },
            { label: `Missing in ${targetEnv.name}`, value: result.summary.missingInTarget, color: colors.red },
            { label: `Missing in ${sourceEnv.name}`, value: result.summary.missingInSource, color: colors.amber },
            { label: 'Enabled/Disabled Mismatches', value: result.summary.enabledMismatches, color: colors.orange },
            { label: 'Value / Config Differences', value: result.summary.valueMismatches, color: colors.blueElectric },
          ])
        );

        if (result.drifts.length > 0) {
          console.log('\n  ' + chalk.hex(colors.amber).bold('DRIFT FINDINGS:'));
          console.log(
            renderTable(
              result.drifts,
              [
                { header: 'Flag', key: 'flagName', render: (d) => chalk.hex(colors.cyan).bold(d.flagName) },
                { header: 'Drift Type', render: (d) => chalk.hex(colors.amber).bold(d.driftType.replace(/_/g, ' ').toUpperCase()) },
                { header: 'Explanation', key: 'explanation', render: (d) => chalk.hex(colors.grayLight)(d.explanation) },
              ]
            )
          );
        } else {
          console.log(`\n  ${chalk.hex(colors.greenNeon).bold('✔')} Both environments are in sync. Zero drift detected!\n`);
        }
      } catch (err: any) {
        spinner.fail(chalk.hex(colors.redBright)(`Drift check failed: ${err.message}`));
      }
      break;
    }

    case 'risk': {
      console.log(renderSubHeader('TECHNICAL DEBT & RISK ANALYSIS', 'Heuristic 0–100 Flag Risk Scoring'));
      const spinner = createCyberSpinner('Running risk analysis...').start();
      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });

        const [features, scanResult] = await Promise.all([
          service.listFeatures(projectId),
          new CodeScanner({
            rootDir: scanDir,
            extensions: config.scan.extensions,
            ignoreDirs: config.scan.ignoreDirs,
            ignorePatterns: config.scan.ignorePatterns,
          }).scan(),
        ]);

        const compResult = new ComparisonEngine().compare(features, scanResult);
        const riskResult = new RiskEngine(config.risk).calculate(compResult, features);
        spinner.succeed('Risk scoring complete');

        // Risk Alert Banner
        console.log(
          renderCard([
            `  ${chalk.hex(colors.amber).bold('⚠  TECHNICAL DEBT DETECTED')}`,
            `  Overall Project Risk Score: ${theme.score(riskResult.overallScore)} / 100  (${theme.severity(riskResult.overallSeverity)})`,
            `  Critical: ${riskResult.summary.critical}  •  High: ${riskResult.summary.high}  •  Medium: ${riskResult.summary.medium}  •  Low: ${riskResult.summary.low}`,
          ], { borderColor: colors.amber, width: 68 })
        );

        // Technical Debt Table
        console.log('\n  ' + chalk.hex(colors.purpleLight).bold('TECHNICAL DEBT FINDINGS:'));
        const sortedFlags = riskResult.flags.sort((a, b) => b.score - a.score);

        console.log(
          renderTable(
            sortedFlags,
            [
              { header: 'Flag Name', key: 'flagName', render: (f) => chalk.hex(colors.cyan).bold(f.flagName) },
              { header: 'Score', render: (f) => theme.score(f.score) },
              { header: 'Severity', render: (f) => theme.severity(f.severity) },
              {
                header: 'Primary Issue',
                render: (f) => {
                  const factor = f.factors[0];
                  return factor ? chalk.hex(colors.grayLight)(factor.description) : chalk.hex(colors.green)('Healthy');
                },
              },
            ],
            { maxRows: 15 }
          )
        );

        console.log(`  ${chalk.hex(colors.gray)('ℹ Heuristic scores generated by FlagPilot. Never modifies remote flags.')}\n`);
      } catch (err: any) {
        spinner.fail(chalk.hex(colors.redBright)(`Risk analysis failed: ${err.message}`));
      }
      break;
    }

    case 'clean': {
      console.log(renderSubHeader('CLEANUP RECOMMENDATIONS', 'Safe Manual Review Plan'));
      const spinner = createCyberSpinner('Generating cleanup plan...').start();
      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });

        const [features, scanResult] = await Promise.all([
          service.listFeatures(projectId),
          new CodeScanner({
            rootDir: scanDir,
            extensions: config.scan.extensions,
            ignoreDirs: config.scan.ignoreDirs,
            ignorePatterns: config.scan.ignorePatterns,
          }).scan(),
        ]);

        const compResult = new ComparisonEngine().compare(features, scanResult);
        const riskResult = new RiskEngine(config.risk).calculate(compResult, features);
        const plan = new CleanupEngine().generatePlan(compResult, riskResult, features);
        spinner.succeed(`Generated ${plan.recommendations.length} recommendation(s)`);

        console.log(
          renderMetricsSummary('CLEANUP SUMMARY', [
            { label: 'Total Recommendations', value: plan.summary.total, color: colors.cyan },
            { label: 'Review for Removal (Stale)', value: plan.summary.reviewForRemoval, color: colors.amber },
            { label: 'Add to Flagsmith (Missing Remote)', value: plan.summary.addToFlagsmith, color: colors.red },
            { label: 'Add Description to Flagsmith', value: plan.summary.addDescription, color: colors.purpleLight },
            { label: 'Resolve Drift', value: plan.summary.resolveDrift, color: colors.blueElectric },
          ])
        );

        console.log('\n  ' + chalk.hex(colors.purpleLight).bold('RECOMMENDED ACTIONS FOR MANUAL REVIEW:'));
        console.log(
          renderTable(
            plan.recommendations,
            [
              { header: 'Flag Name', key: 'flagName', render: (r) => chalk.hex(colors.cyan).bold(r.flagName) },
              { header: 'Action', render: (r) => chalk.hex(colors.purpleLight).bold(r.action.replace(/_/g, ' ').toUpperCase()) },
              { header: 'Severity', render: (r) => theme.severity(r.severity) },
              { header: 'Reason', render: (r) => chalk.hex(colors.grayLight)(r.reason) },
            ],
            { maxRows: 10 }
          )
        );

        console.log(`  ${chalk.hex(colors.greenNeon).bold('✔')} Read-only mode: FlagPilot will NEVER delete flags automatically.\n`);
      } catch (err: any) {
        spinner.fail(chalk.hex(colors.redBright)(`Cleanup plan failed: ${err.message}`));
      }
      break;
    }

    case 'guard': {
      console.log(renderSubHeader('JSON SHAPE & CLIENT EXPOSURE GUARD', `Target: ${path.basename(scanDir)}/`));
      const { envName } = await inquirer.prompt([
        {
          type: 'input',
          name: 'envName',
          message: chalk.hex(colors.electricCyan)('Target Flagsmith environment:'),
          default: 'Development',
        },
      ]);

      const spinner = createCyberSpinner(`Running guard checks for "${envName}"...`).start();
      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });

        const environments = await service.listEnvironments(projectId);
        const targetEnv = environments.find(
          (e) => e.name.toLowerCase() === envName.toLowerCase()
        );

        if (!targetEnv) {
          spinner.fail(`Environment "${envName}" not found`);
          break;
        }

        const [featureStates, shapeScan, exposureScan] = await Promise.all([
          service.getFeatureStatesForEnv(targetEnv),
          Promise.resolve(
            new JsonShapeScanner({
              rootDir: scanDir,
              extensions: config.scan.extensions,
              ignoreDirs: config.scan.ignoreDirs,
            }).scan()
          ),
          Promise.resolve(
            new ExposureScanner({
              rootDir: scanDir,
              extensions: config.scan.extensions,
              ignoreDirs: config.scan.ignoreDirs,
            }).scan()
          ),
        ]);

        let clientStates = featureStates;
        let clientKeyAvailable = Boolean(targetEnv.api_key);
        let clientFetchError: string | undefined;
        if (targetEnv.api_key) {
          try {
            clientStates = await service.getFeatureStates(targetEnv.api_key);
          } catch (err: any) {
            clientFetchError = err.message;
            clientKeyAvailable = false;
          }
        }

        const guardEngine = new GuardEngine();
        const jsonShape = guardEngine.evaluateJsonShape({
          environment: targetEnv.name,
          usages: shapeScan.usages,
          featureStates,
          filesScanned: shapeScan.filesScanned,
          filesSkipped: shapeScan.filesSkipped,
          scanErrors: shapeScan.errors,
        });

        const exposure = guardEngine.evaluateClientExposure({
          environment: targetEnv.name,
          clientKeyAvailable,
          clientFeatureStates: clientStates,
          codeExposures: exposureScan.findings,
          clientFetchError,
        });

        spinner.succeed(`Guard checks complete for "${targetEnv.name}"`);

        console.log(
          renderMetricsSummary(`JSON SHAPE GUARD (${targetEnv.name.toUpperCase()})`, [
            { label: 'JSON.parse Flag Usages', value: jsonShape.usagesChecked, color: colors.cyan },
            { label: 'Confirmed Errors', value: jsonShape.summary.errors, color: jsonShape.summary.errors > 0 ? colors.redBright : colors.greenNeon },
            { label: 'Warnings (Optional)', value: jsonShape.summary.warnings, color: jsonShape.summary.warnings > 0 ? colors.cyberYellow : colors.gray },
            { label: 'Unknown / Unresolved', value: jsonShape.summary.unknown, color: jsonShape.summary.unknown > 0 ? colors.amber : colors.gray },
          ])
        );

        const shapeIssues = jsonShape.findings.filter((f) => f.status !== 'ok');
        if (shapeIssues.length > 0) {
          console.log(
            renderTable(
              shapeIssues,
              [
                { header: 'Flag', render: (f) => chalk.hex(colors.electricCyan).bold(f.flagName) },
                { header: 'Key', render: (f) => f.key || '—' },
                { header: 'Status', render: (f) => f.severity === 'error' ? chalk.hex(colors.redBright).bold(f.status.toUpperCase()) : chalk.hex(colors.cyberYellow).bold(f.status.toUpperCase()) },
                { header: 'Location', render: (f) => `${path.basename(f.filePath)}:${f.line}` },
              ],
              { maxRows: 12 }
            )
          );
        }

        console.log(
          renderMetricsSummary(`CLIENT EXPOSURE GUARD (${targetEnv.name.toUpperCase()})`, [
            { label: 'Client-Key Readable Flags', value: exposure.checkedFlags, color: colors.cyan },
            { label: 'High-Confidence Exposures', value: exposure.summary.highConfidence, color: exposure.summary.highConfidence > 0 ? colors.redBright : colors.greenNeon },
            { label: 'Medium-Confidence Warnings', value: exposure.summary.mediumConfidence, color: exposure.summary.mediumConfidence > 0 ? colors.cyberYellow : colors.gray },
            { label: 'Unknown / Unchecked', value: exposure.summary.unknown, color: exposure.summary.unknown > 0 ? colors.amber : colors.gray },
          ])
        );

        if (exposure.findings.length > 0) {
          console.log(
            renderTable(
              exposure.findings,
              [
                { header: 'Source', render: (f) => f.source === 'frontend_code' ? `${path.basename(f.filePath ?? '')}:${f.line ?? 0}` : (f.flagName ?? 'remote') },
                { header: 'Confidence', render: (f) => f.confidence === 'high' ? chalk.hex(colors.redBright).bold('HIGH') : chalk.hex(colors.cyberYellow).bold('MEDIUM') },
                { header: 'Masked Match', render: (f) => chalk.hex(colors.amber)(f.maskedMatch) },
                { header: 'Details', render: (f) => chalk.hex(colors.grayLight)(f.message) },
              ],
              { maxRows: 12 }
            )
          );
        }
      } catch (err: any) {
        spinner.fail(chalk.hex(colors.redBright)(`Guard failed: ${err.message}`));
      }
      break;
    }

    case 'ci': {
      console.log(renderSubHeader('CI GATE CHECK', 'Automated Pipeline Verification'));
      const { envName } = await inquirer.prompt([
        {
          type: 'input',
          name: 'envName',
          message: chalk.hex(colors.electricCyan)('Target Flagsmith environment for CI Guard:'),
          default: 'Development',
        },
      ]);

      const spinner = createCyberSpinner(`Running CI Gate (--guard --env ${envName})...`).start();
      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });

        const ciResult = await evaluateCi(
          { guard: true, env: envName, dir: scanDir, project: String(projectId) },
          config,
          service
        );
        spinner.succeed('CI Gate evaluation complete');

        console.log(
          renderCard([
            `  ${ciResult.passed ? chalk.hex(colors.greenNeon).bold('✔ CI GATE PASSED') : chalk.hex(colors.redBright).bold('✖ CI GATE FAILED')}`,
            `  Exit Code:   ${ciResult.exitCode}`,
            `  Risk Score:  ${ciResult.report.risk?.overallScore ?? 0}/100`,
            `  Shape Errors: ${ciResult.report.guard?.jsonShape.summary.errors ?? 0}  •  High Exposures: ${ciResult.report.guard?.exposure?.summary.highConfidence ?? 0}`,
            ...ciResult.failures.map((f) => `  ${chalk.hex(colors.redBright)('•')} ${f}`),
          ], {
            title: 'CI GATE RESULT',
            borderColor: ciResult.passed ? colors.greenNeon : colors.redBright,
            width: 70,
          })
        );
      } catch (err: any) {
        spinner.fail(chalk.hex(colors.redBright)(`CI Gate failed: ${err.message}`));
      }
      break;
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function registerDashboardCommand(program: Command): void {
  program
    .command('dashboard')
    .alias('menu')
    .description('Open the interactive FlagPilot terminal dashboard')
    .action(async () => {
      await runInteractiveDashboard();
    });
}
