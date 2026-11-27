import chalk from 'chalk';

/** Styled log helpers — consistent prefix and color coding across commands */

export const log = {
  info(msg: string): void {
    console.log(chalk.blue('ℹ'), msg);
  },
  success(msg: string): void {
    console.log(chalk.green('✔'), msg);
  },
  warn(msg: string): void {
    console.log(chalk.yellow('⚠'), msg);
  },
  error(msg: string): void {
    console.error(chalk.red('✖'), msg);
  },
  dim(msg: string): void {
    console.log(chalk.dim(msg));
  },
  heading(msg: string): void {
    console.log();
    console.log(chalk.bold.underline(msg));
    console.log();
  },
  table(rows: Array<Record<string, string | number | boolean>>): void {
    if (rows.length === 0) return;
    console.table(rows);
  },
  divider(): void {
    console.log(chalk.dim('─'.repeat(60)));
  },
  blank(): void {
    console.log();
  },
};

/** Format a risk severity with appropriate color */
export function colorSeverity(severity: string): string {
  switch (severity) {
    case 'critical':
      return chalk.bgRed.white.bold(` ${severity.toUpperCase()} `);
    case 'high':
      return chalk.red.bold(severity);
    case 'medium':
      return chalk.yellow(severity);
    case 'low':
      return chalk.green(severity);
    default:
      return severity;
  }
}

/** Format a risk score with appropriate color */
export function colorScore(score: number): string {
  if (score >= 80) return chalk.bgRed.white.bold(` ${score} `);
  if (score >= 60) return chalk.red.bold(String(score));
  if (score >= 40) return chalk.yellow(String(score));
  if (score >= 20) return chalk.blue(String(score));
  return chalk.green(String(score));
}

/** Mask a token for safe display */
export function maskToken(token: string): string {
  if (!token || token.length < 8) return '****';
  return token.slice(0, 4) + '…' + token.slice(-4);
}
