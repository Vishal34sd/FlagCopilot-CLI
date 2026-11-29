#!/usr/bin/env node

import { Command } from 'commander';
import { APP_NAME, APP_VERSION, APP_DESCRIPTION } from './utils/constants.js';
import {
  registerInitCommand,
  registerConnectCommand,
  registerProjectsCommand,
  registerEnvironmentsCommand,
  registerFlagsCommand,
  registerScanCommand,
  registerDriftCommand,
  registerRiskCommand,
  registerCleanCommand,
  registerReportCommand,
  registerCiCommand,
  registerDashboardCommand,
  runInteractiveDashboard,
  registerAuthLoginCommand,
  registerAuthLogoutCommand,
  registerWhoamiCommand,
  registerGuardCommand,
} from './commands/index.js';

const program = new Command();

program
  .name('flagpilot')
  .alias('flagship')
  .version(APP_VERSION, '-v, --version', 'Show version')
  .description(APP_DESCRIPTION);

// Register all commands
registerInitCommand(program);
registerAuthLoginCommand(program);
registerAuthLogoutCommand(program);
registerWhoamiCommand(program);
registerDashboardCommand(program);
registerConnectCommand(program);
registerProjectsCommand(program);
registerEnvironmentsCommand(program);
registerFlagsCommand(program);
registerScanCommand(program);
registerDriftCommand(program);
registerRiskCommand(program);
registerCleanCommand(program);
registerReportCommand(program);
registerCiCommand(program);
registerGuardCommand(program);

// If no command is provided, launch the interactive cyber dashboard!
if (process.argv.length <= 2) {
  runInteractiveDashboard().catch((err) => {
    console.error(err);
    process.exit(1);
  });
} else {
  program.parse(process.argv);
}
