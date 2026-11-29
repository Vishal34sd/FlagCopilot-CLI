import { Command } from 'commander';
import * as path from 'node:path';
import chalk from 'chalk';
import { loadConfigAsync } from '../config/index.js';
import { requireGitHubAuth } from '../auth/index.js';
import { FlagsmithService } from '../services/flagsmith.js';
import { CodeScanner } from '../scanner/index.js';
import { ComparisonEngine } from '../engines/comparison.js';
import { RiskEngine } from '../engines/risk.js';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderMetricsSummary, renderCard } from '../ui/box.js';
import { renderTable } from '../ui/table.js';
import { StepSequencer, renderCelebration } from '../ui/progress.js';
import { colors, theme } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';

export function registerScanCommand(program: Command): void {
  program
    .command('scan')
    .description('Scan your codebase for feature flag references using AST analysis')
    .option('--dir <path>', 'Directory to scan (overrides config)')
    .option('--json', 'Output as JSON')
    .option('--project <id>', 'Flagsmith project ID for comparison')
    .action(async (options: { dir?: string; json?: boolean; project?: string }) => {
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

      const scanDir = path.resolve(options.dir || config.scan.rootDir);
      const projectId = options.project ? parseInt(options.project, 10) : config.flagsmith.projectId;

      if (!options.json) {
        console.log(renderBanner());
        console.log(renderSubHeader('AST CODE SCANNER & DRIFT DETECTOR', `Target: ${path.basename(scanDir)}/`));
      }

      // Step Sequencer as requested in specification
      const sequencer = options.json
        ? null
        : new StepSequencer([
            'Initializing scanner configuration',
            'Loading project configuration',
            'Connecting to Flagsmith API',
            'Fetching remote feature flags',
            'Scanning JavaScript and TypeScript files',
            'Extracting feature flag references',
            'Comparing remote flags and source references',
            'Calculating risk scores & generating summary',
          ]);

      try {
        // Step 1: Initializing scanner
        sequencer?.startStep(0);
        await delay(50);
        sequencer?.completeStep(0, 'AST Parser Ready');

        // Step 2: Loading project config
        sequencer?.startStep(1);
        await delay(50);
        sequencer?.completeStep(1, `Root: ${path.basename(scanDir)}/`);

        // Step 3: Connecting to Flagsmith
        sequencer?.startStep(2);
        let remoteFeatures: any[] = [];
        let flagsmithConnected = false;
        if (config.flagsmith.apiUrl && config.flagsmith.apiToken && projectId) {
          try {
            const service = new FlagsmithService({
              apiUrl: config.flagsmith.apiUrl,
              apiToken: config.flagsmith.apiToken,
            });
            const ping = await service.verifyConnection();
            if (ping.ok) {
              flagsmithConnected = true;
              sequencer?.completeStep(2, 'Connected to Flagsmith');

              // Step 4: Fetching remote flags
              sequencer?.startStep(3);
              remoteFeatures = await service.listFeatures(projectId);
              sequencer?.completeStep(3, `${remoteFeatures.length} flags fetched`);
            } else {
              sequencer?.completeStep(2, 'Offline mode (Auth failed)');
              sequencer?.startStep(3);
              sequencer?.completeStep(3, 'Skipped (offline)');
            }
          } catch {
            sequencer?.completeStep(2, 'Offline mode (Network unavailable)');
            sequencer?.startStep(3);
            sequencer?.completeStep(3, 'Skipped');
          }
        } else {
          sequencer?.completeStep(2, 'Offline mode (No project/token)');
          sequencer?.startStep(3);
          sequencer?.completeStep(3, 'Skipped (local scan only)');
        }

        // Step 5: Scanning JS/TS files
        sequencer?.startStep(4);
        const scanner = new CodeScanner({
          rootDir: scanDir,
          extensions: config.scan.extensions,
          ignoreDirs: config.scan.ignoreDirs,
          ignorePatterns: config.scan.ignorePatterns,
        });
        const scanResult = await scanner.scan();
        sequencer?.completeStep(4, `${scanResult.filesScanned} files scanned`);

        // Step 6: Extracting flag references
        sequencer?.startStep(5);
        await delay(60);
        const staticRefs = scanResult.references.filter((r) => !r.isDynamic);
        const dynamicRefs = scanResult.references.filter((r) => r.isDynamic);
        sequencer?.completeStep(5, `${scanResult.references.length} calls found`);

        // Step 7: Comparing remote flags and source references
        sequencer?.startStep(6);
        const compEngine = new ComparisonEngine();
        const comparison = compEngine.compare(remoteFeatures, scanResult);
        sequencer?.completeStep(6, `${comparison.summary.referenced} referenced, ${comparison.summary.potentiallyUnreferenced} unreferenced`);

        // Step 8: Calculating risk scores
        sequencer?.startStep(7);
        const riskEngine = new RiskEngine(config.risk);
        const riskResult = riskEngine.calculate(comparison, remoteFeatures);
        sequencer?.completeStep(7, `Risk Score: ${riskResult.overallScore}/100`);

        if (options.json) {
          console.log(
            JSON.stringify(
              {
                scan: scanResult,
                comparison,
                risk: riskResult,
              },
              null,
              2
            )
          );
          return;
        }

        console.log(renderCelebration('SCAN COMPLETED!'));

        // Scan Summary Card
        console.log(
          renderMetricsSummary('SCAN SUMMARY METRICS', [
            { label: 'Total Files Scanned', value: scanResult.filesScanned, color: colors.cyan },
            { label: 'Total Flag Calls Found', value: scanResult.references.length, color: colors.greenNeon },
            { label: 'Unique Flags Analyzed', value: comparison.summary.total, color: colors.purpleLight },
            { label: 'Referenced in Code', value: comparison.summary.referenced, color: colors.greenNeon },
            { label: 'Potentially Unreferenced (Stale)', value: comparison.summary.potentiallyUnreferenced, color: comparison.summary.potentiallyUnreferenced > 0 ? colors.amber : colors.green },
            { label: 'Missing Remote Flags', value: comparison.summary.missingRemote, color: comparison.summary.missingRemote > 0 ? colors.red : colors.green },
            { label: 'Dynamic References', value: comparison.summary.dynamic, color: comparison.summary.dynamic > 0 ? colors.amber : colors.gray },
            { label: 'Scan Duration', value: `${scanResult.scanDurationMs}ms`, color: colors.blueElectric },
          ])
        );

        // Flag References Table
        if (scanResult.references.length > 0) {
          console.log('\n  ' + chalk.hex(colors.purpleLight).bold('FEATURE FLAG REFERENCES IN CODE:'));
          console.log(
            renderTable(
              scanResult.references,
              [
                { header: 'Flag Name', render: (r) => r.isDynamic ? chalk.hex(colors.amber).bold(r.flagName) : chalk.hex(colors.cyan).bold(r.flagName) },
                { header: 'Method', render: (r) => chalk.hex(colors.purpleLight)(`${r.methodName}()`) },
                { header: 'Location', render: (r) => chalk.hex(colors.gray)(`${path.basename(r.filePath)}:${r.line}`) },
                { header: 'Type', render: (r) => r.isDynamic ? chalk.bgHex('#78350f').hex('#fde68a')(' DYNAMIC ') : chalk.bgHex('#065f46').hex('#a7f3d0')(' STATIC ') },
                { header: 'Code Snippet', render: (r) => chalk.hex(colors.grayLight)(r.snippet.slice(0, 32)) },
              ],
              { maxRows: 15 }
            )
          );
        }

        // Show debt warning if unreferenced or missing remote flags exist
        if (comparison.summary.potentiallyUnreferenced > 0 || comparison.summary.missingRemote > 0) {
          console.log(
            renderCard([
              `  ${chalk.hex(colors.amber).bold('⚠  TECHNICAL DEBT DETECTED IN THIS SCAN')}`,
              `  ${comparison.summary.potentiallyUnreferenced} flag(s) exist in Flagsmith but were not found in your code.`,
              `  ${comparison.summary.missingRemote} flag(s) are referenced in code but missing from Flagsmith.`,
              `  Run ${chalk.hex(colors.cyan).bold('flagpilot risk')} or ${chalk.hex(colors.cyan).bold('flagpilot clean')} for detailed cleanup recommendations.`,
            ], { borderColor: colors.amber, width: 68 })
          );
          console.log();
        }
      } catch (err: any) {
        sequencer?.stop();
        console.error(chalk.hex(colors.redBright)(`✖ Scan failed: ${err.message}`));
        process.exitCode = EXIT_CODES.SCAN_ERROR;
      }
    });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
