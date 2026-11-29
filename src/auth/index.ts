import chalk from 'chalk';
import { loadCredentials, type StoredCredentials } from './credentials.js';
import { colors } from '../ui/theme.js';
import { EXIT_CODES } from '../utils/constants.js';

export {
  saveCredentials,
  loadCredentials,
  deleteCredentials,
  hasCredentials,
  type StoredCredentials,
} from './credentials.js';

/**
 * Ensure the user has signed in via `flagpilot login` before using interactive CLI commands.
 * Returns stored credentials or null (with clear instructions printed and exitCode set).
 */
export async function requireGitHubAuth(jsonMode = false): Promise<StoredCredentials | null> {
  const creds = await loadCredentials();
  if (creds) {
    return creds;
  }

  if (jsonMode) {
    console.error(JSON.stringify({ error: 'Not logged in. Run "flagpilot login" first.' }));
  } else {
    console.error(
      `\n  ${chalk.hex(colors.redBright).bold('✖ You need to log in first.')}`
    );
    console.error(
      `  ${chalk.hex(colors.gray)('Run')} ${chalk.hex(colors.electricCyan).bold('flagpilot login')} ${chalk.hex(colors.gray)('to authenticate with GitHub, then connect your Flagsmith API token.')}\n`
    );
  }
  process.exitCode = EXIT_CODES.AUTH_ERROR;
  return null;
}
