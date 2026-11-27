import chalk from 'chalk';
import { colors, theme } from './theme.js';
import { stringWidth } from './box.js';

export interface Column<T = any> {
  header: string;
  key?: keyof T | string;
  width?: number;
  align?: 'left' | 'right' | 'center';
  render?: (row: T) => string;
}

/**
 * Render a polished, cyber-styled terminal table
 * with proper column borders, truncation, and alignment.
 */
export function renderTable<T extends Record<string, any>>(
  rows: T[],
  columns: Column<T>[],
  options: { title?: string; maxRows?: number } = {}
): string {
  if (rows.length === 0) {
    return chalk.hex(colors.gray)('  (No records found)\n');
  }

  const displayRows = options.maxRows ? rows.slice(0, options.maxRows) : rows;

  // Calculate dynamic column widths
  const colWidths = columns.map((col) => {
    let max = stringWidth(col.header);
    for (const row of displayRows) {
      const val = col.render ? col.render(row) : String(row[col.key as keyof T] ?? '');
      max = Math.max(max, stringWidth(val));
    }
    return Math.min(col.width || max, 45); // Cap column width to 45
  });

  const b = (c: string) => chalk.hex(colors.cyanDeep)(c);

  // Borders
  const topBorder =
    '  ' +
    b('┌─') +
    colWidths.map((w) => b('─'.repeat(w))).join(b('─┬─')) +
    b('─┐');

  const headerSep =
    '  ' +
    b('├─') +
    colWidths.map((w) => b('─'.repeat(w))).join(b('─┼─')) +
    b('─┤');

  const bottomBorder =
    '  ' +
    b('└─') +
    colWidths.map((w) => b('─'.repeat(w))).join(b('─┴─')) +
    b('─┘');

  // Format cell
  const formatCell = (val: string, width: number, align: 'left' | 'right' | 'center' = 'left') => {
    const rawLen = stringWidth(val);
    if (rawLen > width) {
      // Truncate with ellipsis
      const visible = val.slice(0, Math.max(0, width - 1)) + '…';
      return visible + ' '.repeat(Math.max(0, width - stringWidth(visible)));
    }
    const pad = width - rawLen;
    if (align === 'right') return ' '.repeat(pad) + val;
    if (align === 'center') {
      const left = Math.floor(pad / 2);
      const right = pad - left;
      return ' '.repeat(left) + val + ' '.repeat(right);
    }
    return val + ' '.repeat(pad);
  };

  // Header row
  const headerRow =
    '  ' +
    b('│ ') +
    columns
      .map((col, i) =>
        formatCell(chalk.hex(colors.cyanGlow).bold(col.header), colWidths[i], col.align)
      )
      .join(b(' │ ')) +
    b(' │');

  // Body rows
  const bodyRows = displayRows.map((row) => {
    const cells = columns.map((col, i) => {
      const formatted = col.render ? col.render(row) : String(row[col.key as keyof T] ?? '');
      return formatCell(formatted, colWidths[i], col.align);
    });
    return '  ' + b('│ ') + cells.join(b(' │ ')) + b(' │');
  });

  const output = [topBorder, headerRow, headerSep, ...bodyRows, bottomBorder];

  if (options.maxRows && rows.length > options.maxRows) {
    output.push(
      chalk.hex(colors.gray)(`  ... and ${rows.length - options.maxRows} more items`)
    );
  }

  return output.join('\n') + '\n';
}
