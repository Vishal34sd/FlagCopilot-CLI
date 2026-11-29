import { Command } from 'commander';
import * as path from 'node:path';
import chalk from 'chalk';
import { loadConfigAsync } from '../config/index.js';
import { requireGitHubAuth } from '../auth/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { JsonShapeScanner } from '../scanner/json-shape.js';
import { ExposureScanner } from '../scanner/exposure.js';
import { GuardEngine } from '../engines/guard.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard, renderMetricsSummary } from '../ui/box.js';
import { renderTable } from '../ui/table.js';
import { createCyberSpinner } from '../ui/progress.js';
import { colors } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';
import type { GuardResult } from '../types/index.js';

export function registerGuardCommand(program: Command): void {
  program
    .command('guard')
    .description('Validate flag JSON shapes against code usage for an environment')
    .requiredOption('--env <name>', 'Flagsmith environment name (e.g. Development, Production)')
    .option('--project <id>', 'Flagsmith project ID')
    .option('--dir <path>', 'Directory to scan')
    .option('--json', 'Output sanitized JSON report')
    .action(async (options: { env: string; project?: string; dir?: string; json?: boolean }) => {
      const authUser = await requireGitHubAuth(Boolean(options.json));
      if (!authUser) return;

      let config;
      try {
        config = await loadConfigAsync();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (options.json) {
          console.error(JSON.stringify({ error: msg }));
        } else {
          console.error(chalk.hex(colors.redBright)(`✖ Config error: ${msg}`));
        }
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      const projectId = options.project
        ? parseInt(options.project, 10)
        : config.flagsmith.projectId;

      if (!projectId || Number.isNaN(projectId)) {
        const msg = 'No project ID specified. Use --project <id> or set it in config.';
        if (options.json) {
          console.error(JSON.stringify({ error: msg }));
        } else {
          console.error(chalk.hex(colors.redBright)(`✖ ${msg}`));
        }
        process.exitCode = EXIT_CODES.CONFIG_ERROR;
        return;
      }

      const scanDir = path.resolve(options.dir || config.scan.rootDir);

      if (!options.json) {
        console.log(renderBanner());
        console.log(renderSubHeader('FLAGPILOT GUARD', `Environment: ${options.env} | Target: ${path.basename(scanDir)}/`));
      }

      const spinner = options.json
        ? null
        : createCyberSpinner(`Running guard checks for "${options.env}"...`).start();

      try {
        const service = new FlagsmithService({
          apiUrl: config.flagsmith.apiUrl,
          apiToken: config.flagsmith.apiToken,
        });

        const environments = await service.listEnvironments(projectId);
        const targetEnv = environments.find(
          (e) => e.name.toLowerCase() === options.env.toLowerCase()
        );

        if (!targetEnv) {
          spinner?.fail(`Environment "${options.env}" not found`);
          const available = environments.map((e) => e.name).join(', ');
          if (options.json) {
            console.error(JSON.stringify({ error: `Environment "${options.env}" not found`, available }));
          } else {
            console.error(chalk.hex(colors.gray)(`  Available environments: ${available || 'none'}`));
          }
          process.exitCode = EXIT_CODES.CONFIG_ERROR;
          return;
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

        // Fetch values specifically using the environment's client-side key
        let clientStates = featureStates;
        let clientKeyAvailable = Boolean(targetEnv.api_key);
        let clientFetchError: string | undefined;

        if (targetEnv.api_key) {
          try {
            clientStates = await service.getFeatureStates(targetEnv.api_key);
          } catch (err) {
            clientFetchError = err instanceof Error ? err.message : String(err);
            clientKeyAvailable = false;
          }
        }

        const engine = new GuardEngine();
        const jsonShape = engine.evaluateJsonShape({
          environment: targetEnv.name,
          usages: shapeScan.usages,
          featureStates,
          filesScanned: shapeScan.filesScanned,
          filesSkipped: shapeScan.filesSkipped,
          scanErrors: shapeScan.errors,
        });

        const exposure = engine.evaluateClientExposure({
          environment: targetEnv.name,
          clientKeyAvailable,
          clientFeatureStates: clientStates,
          codeExposures: exposureScan.findings,
          clientFetchError,
        });

        const hasScanErrors = shapeScan.errors.length > 0 || exposureScan.errors.length > 0;
        const passed =
          jsonShape.summary.errors === 0 &&
          exposure.summary.highConfidence === 0 &&
          !hasScanErrors;

        const result: GuardResult = {
          environment: targetEnv.name,
          jsonShape,
          exposure,
          passed,
          timestamp: new Date().toISOString(),
        };

        spinner?.succeed(`Guard analysis complete for "${targetEnv.name}"`);

        if (options.json) {
          console.log(JSON.stringify(result, null, 2));
          if (!passed) {
            process.exitCode = EXIT_CODES.CI_FAILURE;
          }
          return;
        }

        console.log();
        console.log(
          renderMetricsSummary(`JSON SHAPE GUARD (${targetEnv.name.toUpperCase()})`, [
            { label: 'Files Scanned', value: jsonShape.filesScanned, color: colors.cyan },
            { label: 'JSON.parse Flag Usages', value: jsonShape.usagesChecked, color: colors.blueElectric },
            { label: 'Confirmed Errors', value: jsonShape.summary.errors, color: jsonShape.summary.errors > 0 ? colors.redBright : colors.greenNeon },
            { label: 'Warnings (Optional)', value: jsonShape.summary.warnings, color: jsonShape.summary.warnings > 0 ? colors.cyberGold : colors.gray },
            { label: 'Unknown / Unresolved', value: jsonShape.summary.unknown, color: jsonShape.summary.unknown > 0 ? colors.amber : colors.gray },
            { label: 'Valid Key Reads', value: jsonShape.summary.ok, color: colors.greenNeon },
          ])
        );

        const actionable = jsonShape.findings.filter((f) => f.status !== 'ok');
        if (actionable.length > 0) {
          console.log('\n  ' + chalk.hex(colors.cyberYellow).bold('JSON SHAPE FINDINGS:'));
          console.log(
            renderTable(
              actionable,
              [
                { header: 'Flag', render: (f) => chalk.hex(colors.electricCyan).bold(f.flagName) },
                { header: 'Key', render: (f) => f.key ? chalk.hex(colors.cyanLight)(f.key) : chalk.hex(colors.gray)('—') },
                {
                  header: 'Status',
                  render: (f) => {
                    if (f.severity === 'error') return chalk.hex(colors.redBright).bold(f.status.toUpperCase());
                    if (f.status === 'unknown') return chalk.hex(colors.amber).bold('UNKNOWN');
                    return chalk.hex(colors.cyberGold).bold(f.status.toUpperCase());
                  },
                },
                { header: 'Location', render: (f) => chalk.hex(colors.gray)(`${path.basename(f.filePath)}:${f.line}`) },
                { header: 'Details', render: (f) => chalk.hex(colors.grayLight)(f.message) },
              ],
              { maxRows: 25 }
            )
          );
        } else {
          console.log();
          console.log(
            renderCard([
              `  ${chalk.hex(colors.greenNeon).bold('✔ JSON Shape Guard Passed')}`,
              `  All statically resolved JSON flag keys match "${targetEnv.name}".`,
            ], { borderColor: colors.greenNeon, width: 70 })
          );
          console.log();
        }

        if (hasScanErrors) {
          console.log(
            chalk.hex(colors.redBright)(
              `  ✖ ${shapeScan.errors.length + exposureScan.errors.length} file(s) failed to scan.`
            )
          );
        }

        // Client Exposure Guard Output
        console.log();
        console.log(
          renderMetricsSummary(`CLIENT EXPOSURE GUARD (${targetEnv.name.toUpperCase()})`, [
            { label: 'Client-Key Readable Flags', value: exposure.checkedFlags, color: colors.cyan },
            { label: 'High-Confidence Exposures', value: exposure.summary.highConfidence, color: exposure.summary.highConfidence > 0 ? colors.redBright : colors.greenNeon },
            { label: 'Medium-Confidence Warnings', value: exposure.summary.mediumConfidence, color: exposure.summary.mediumConfidence > 0 ? colors.cyberGold : colors.gray },
            { label: 'Unknown / Unchecked', value: exposure.summary.unknown, color: exposure.summary.unknown > 0 ? colors.amber : colors.gray },
          ])
        );

        if (exposure.unknownReason) {
          console.log(chalk.hex(colors.amber)(`  ⚠ Unknown: ${exposure.unknownReason}`));
        }

        if (exposure.findings.length > 0) {
          console.log('\n  ' + chalk.hex(colors.cyberYellow).bold('POSSIBLE SECRET EXPOSURES (MASKED):'));
          console.log(
            renderTable(
              exposure.findings,
              [
                {
                  header: 'Source',
                  render: (f) =>
                    f.source === 'frontend_code'
                      ? chalk.hex(colors.purpleLight)(`${path.basename(f.filePath ?? '')}:${f.line ?? 0}`)
                      : chalk.hex(colors.electricCyan).bold(f.flagName ?? 'remote'),
                },
                {
                  header: 'Confidence',
                  render: (f) =>
                    f.confidence === 'high'
                      ? chalk.hex(colors.redBright).bold('HIGH')
                      : chalk.hex(colors.cyberGold).bold('MEDIUM'),
                },
                { header: 'Masked Match', render: (f) => chalk.hex(colors.amber)(f.maskedMatch) },
                { header: 'Details', render: (f) => chalk.hex(colors.grayLight)(f.message) },
              ],
              { maxRows: 25 }
            )
          );
        } else if (exposure.clientKeyAvailable) {
          console.log();
          console.log(
            renderCard([
              `  ${chalk.hex(colors.greenNeon).bold('✔ No Possible Exposures Detected')}`,
              `  No likely secrets found in client-readable flags or hardcoded ser.* keys in code.`,
            ], { borderColor: colors.greenNeon, width: 70 })
          );
          console.log();
        }

        if (!passed) {
          process.exitCode = EXIT_CODES.CI_FAILURE;
        }
      } catch (err) {
        spinner?.fail('Guard execution failed');
        const msg = err instanceof Error ? err.message : String(err);
        if (options.json) {
          console.error(JSON.stringify({ error: msg }));
        } else {
          console.error(chalk.hex(colors.redBright)(`✖ Error: ${msg}`));
        }
        process.exitCode = EXIT_CODES.GENERAL_ERROR;
      }
    });
}
