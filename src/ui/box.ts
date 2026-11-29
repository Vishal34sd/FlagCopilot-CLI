import chalk from 'chalk';
import { colors, theme } from './theme.js';

export interface CardOptions {
  title?: string;
  borderColor?: string;
  width?: number;
  padding?: number;
}

/** Strip ANSI SGR and OSC 8 hyperlink escapes to calculate real printable string length */
export function stringWidth(str: string): number {
  return str
    .replace(/\u001b\]8;;[^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '')
    .replace(/\u001b\[[0-9;]*m/g, '').length;
}

/**
 * Wrap text in an OSC 8 terminal hyperlink so supported terminals render it clickable.
 */
export function terminalLink(url: string, label: string = url): string {
  return `\u001b]8;;${url}\u0007${label}\u001b]8;;\u0007`;
}

/**
 * Render a rounded-corner cyber card box
 *
 * ╭────────────────────────────────────────────────────────╮
 * │  Title                                                 │
 * ├────────────────────────────────────────────────────────┤
 * │  Content Line 1                                        │
 * │  Content Line 2                                        │
 * ╰────────────────────────────────────────────────────────╯
 */
export function renderCard(
  lines: string[],
  options: CardOptions = {}
): string {
  const borderColor = options.borderColor || colors.cyanDark;
  const padding = options.padding ?? 1;

  // Compute required width
  let maxContentWidth = 0;
  if (options.title) {
    maxContentWidth = Math.max(maxContentWidth, stringWidth(options.title) + 4);
  }
  for (const line of lines) {
    maxContentWidth = Math.max(maxContentWidth, stringWidth(line));
  }

  const width = Math.max(options.width || 66, maxContentWidth + padding * 2 + 2);
  const innerWidth = width - 2;

  const b = (char: string) => chalk.hex(borderColor)(char);

  const topBorder = options.title
    ? `${b('╭─ ')}${chalk.bold.hex(colors.cyanGlow)(options.title)} ${b('─'.repeat(Math.max(0, innerWidth - stringWidth(options.title) - 3)))}${b('╮')}`
    : `${b('╭')}${b('─'.repeat(innerWidth))}${b('╮')}`;

  const bottomBorder = `${b('╰')}${b('─'.repeat(innerWidth))}${b('╯')}`;

  const contentRows = lines.map((line) => {
    const rawLen = stringWidth(line);
    const padRight = Math.max(0, innerWidth - padding - rawLen);
    return `${b('│')}${' '.repeat(padding)}${line}${' '.repeat(padRight)}${b('│')}`;
  });

  return ['  ' + topBorder, ...contentRows.map((r) => '  ' + r), '  ' + bottomBorder].join('\n');
}

/**
 * Connection status panel
 */
export function renderConnectionPanel(data: {
  connected: boolean;
  apiUrl: string;
  project?: string;
  projectId?: number;
  environment?: string;
  environmentId?: number;
  scanTarget?: string;
}): string {
  const statusBadge = data.connected
    ? chalk.hex(colors.greenNeon).bold('● Connected')
    : chalk.hex(colors.redBright).bold('○ Disconnected');

  const rows = [
    `  ${chalk.hex(colors.grayLight)('Connection:')}   ${statusBadge}  ${chalk.hex(colors.gray)(`(${data.apiUrl})`)}`,
    `  ${chalk.hex(colors.grayLight)('Project:')}      ${chalk.hex(colors.cyanGlow).bold(data.project || 'Not selected')} ${data.projectId ? chalk.hex(colors.gray)(`[ID: ${data.projectId}]`) : ''}`,
    `  ${chalk.hex(colors.grayLight)('Environment:')}  ${chalk.hex(colors.cyberYellow).bold(data.environment || 'Development')} ${data.environmentId ? chalk.hex(colors.gray)(`[ID: ${data.environmentId}]`) : ''}`,
    `  ${chalk.hex(colors.grayLight)('Scan Target:')}  ${chalk.hex(colors.electricCyan)(data.scanTarget || './')}`,
  ];

  return renderCard(rows, {
    title: 'FLAGPILOT CLI DASHBOARD',
    borderColor: colors.electricCyan,
    width: 68,
  });
}

/**
 * Metric summary card with aligned numbers
 */
export function renderMetricsSummary(
  title: string,
  metrics: Array<{ label: string; value: string | number; color?: string; badge?: string }>
): string {
  const maxLabelWidth = Math.max(...metrics.map((m) => m.label.length));

  const rows = metrics.map((m) => {
    const pad = ' '.repeat(Math.max(1, maxLabelWidth - m.label.length + 3));
    const valColor = m.color || colors.cyan;
    const valStr = chalk.hex(valColor).bold(String(m.value));
    const badgeStr = m.badge ? `  ${m.badge}` : '';
    return `  ${chalk.hex(colors.grayLight)(m.label)}:${pad}${valStr}${badgeStr}`;
  });

  return renderCard(rows, {
    title,
    borderColor: colors.cyanNeon,
    width: 68,
  });
}
