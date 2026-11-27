import chalk from 'chalk';
import { colors, theme } from './theme.js';
import { APP_VERSION } from '../utils/constants.js';

/**
 * FlagPilot ASCII Art Banner & Window Framing
 * Styled with Glowing Electric Cyan and Cyber Gold as requested in reference image.
 */

export function renderWindowHeader(title = 'FlagPilot CLI', version = `v${APP_VERSION}`): string {
  const dots = `${chalk.red('●')} ${chalk.yellow('●')} ${chalk.green('●')}`;
  const titleFormatted = `${chalk.hex(colors.electricCyan)('🚩')} ${chalk.bold.white(title)}`;
  const verFormatted = chalk.hex(colors.cyanLight).bold(version);

  // Measure visual width (default 72 chars)
  const left = `  ${dots}   ${titleFormatted}`;
  const padding = ' '.repeat(Math.max(4, 70 - 24 - title.length - version.length));

  return `\n${left}${padding}${verFormatted}\n`;
}

/**
 * Main FlagPilot Logo with Electric Cyan glow & Cyber Gold tagline
 */
export function renderBanner(animated = false): string {
  const c = (t: string) => chalk.hex(colors.electricCyan).bold(t);
  const cGlow = (t: string) => chalk.hex(colors.cyanGlow).bold(t);

  // Stylized Flag icon + FlagPilot outline text in electric cyan
  const logoLines = [
    `     ${c('  /|')}      ${cGlow('______ _             ')}${c('_____  _ _       _   ')}`,
    `    ${c(' /_|__')}    ${cGlow('|  ____| |           ')}${c('|  __ \\(_) |     | |  ')}`,
    `   ${c(' |  / /')}   ${cGlow('| |__  | | __ _  __ _|')}${c(' |__) |_| | ___ | |_ ')}`,
    `   ${c(' | / / ')}   ${cGlow('|  __| | |/ _` |/ _` |')}${c('  ___/| | |/ _ \\| __|')}`,
    `   ${c(' |/ /  ')}   ${cGlow('| |    | | (_| | (_| |')}${c(' |    | | | (_) | |_ ')}`,
    `   ${c('  / /  ')}   ${cGlow('|_|    |_|\\__,_|\\__, |')}${c('|_|    |_|_|\\___/ \\__|')}`,
    `  ${c('  /_/   ')}   ${cGlow('                 __/ |')}${c('                      ')}`,
    `               ${cGlow('                |___/ ')}${c('                      ')}`,
  ];

  const tagline = `  ${chalk.hex(colors.cyberYellow).bold('Your Intelligent Feature Flag Maintenance Assistant.')}`;
  const separator = `  ${chalk.hex(colors.cyanDeep)('━'.repeat(66))}`;

  return [
    renderWindowHeader(),
    ...logoLines,
    '',
    tagline,
    separator,
    '',
  ].join('\n');
}

/**
 * Compact prompt line like: ➜ project: shopx ~ flagpilot scan █
 */
export function renderPromptLine(project = 'shopx', command = 'flagpilot scan'): string {
  const arrow = chalk.hex(colors.cyanGlow).bold('➜');
  const projTag = `${chalk.hex(colors.electricCyan).bold('project:')} ${chalk.hex(colors.cyberYellow).bold(project)}`;
  const tilde = chalk.hex(colors.grayDark)('~');
  const cmd = chalk.hex(colors.green).bold(command);
  const cursor = chalk.white.inverse(' ');

  return `  ${arrow}  ${projTag} ${tilde}  ${cmd}${cursor}\n`;
}

/**
 * Small inline header for subcommands
 */
export function renderSubHeader(title: string, subtitle?: string): string {
  const bar = chalk.hex(colors.electricCyan).bold('▌');
  const main = chalk.bold.white(title.toUpperCase());
  const sub = subtitle ? `  ${chalk.hex(colors.gray)(subtitle)}` : '';
  const line = chalk.hex(colors.cyanDeep)('─'.repeat(Math.max(40, title.length + 15)));

  return `\n  ${bar} ${main}${sub}\n  ${line}\n`;
}
