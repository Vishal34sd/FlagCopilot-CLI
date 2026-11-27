import chalk from 'chalk';

/**
 * Cyber Aqua / Electric Cyan Palette for FlagPilot CLI
 * Inspired by the glowing electric cyan and cyber gold terminal reference.
 */
export const colors = {
  // Electric Cyan (Primary Logo & Brand Color from reference)
  electricCyan: '#00d8ff',
  cyanGlow: '#00e5ff',
  cyanLight: '#67e8f9',
  cyan: '#22d3ee',
  cyanNeon: '#06b6d4',
  cyanDark: '#0284c7',
  cyanDeep: '#0369a1',

  // Cyber Gold / Neon Yellow (Sub-branding & accents from reference)
  cyberGold: '#facc15',
  cyberYellow: '#fde047',
  amber: '#fbbf24',
  orange: '#fb923c',

  // Electric Blues
  blueLight: '#93c5fd',
  blue: '#60a5fa',
  blueElectric: '#38bdf8',
  blueDeep: '#2563eb',

  // Purples
  purpleLight: '#d8b4fe',
  purple: '#c084fc',
  purpleDark: '#9333ea',
  purpleDeep: '#7e22ce',

  // Neon Greens
  greenLight: '#86efac',
  green: '#4ade80',
  greenNeon: '#10b981',

  // Pinks & Magentas
  pink: '#f472b6',
  magenta: '#e879f9',

  // Reds & Alerts
  red: '#f87171',
  redBright: '#ef4444',

  // Neutrals
  grayLight: '#e2e8f0',
  gray: '#94a3b8',
  grayDark: '#475569',
  bgDark: '#0f172a',
};

export const theme = {
  // Brand - Glowing Electric Cyan as seen in reference image
  brand: (text: string) => chalk.hex(colors.electricCyan).bold(text),
  brandGlow: (text: string) => chalk.hex(colors.cyanGlow).bold(text),
  brandLight: (text: string) => chalk.hex(colors.cyanLight)(text),
  accent: (text: string) => chalk.hex(colors.electricCyan).bold(text),
  electric: (text: string) => chalk.hex(colors.blueElectric).bold(text),
  gold: (text: string) => chalk.hex(colors.cyberYellow).bold(text),
  highlight: (text: string) => chalk.hex(colors.cyanGlow).bold(text),

  // Semantic
  success: (text: string) => chalk.hex(colors.greenNeon).bold(text),
  successSubtle: (text: string) => chalk.hex(colors.green)(text),
  warn: (text: string) => chalk.hex(colors.cyberGold).bold(text),
  error: (text: string) => chalk.hex(colors.redBright).bold(text),
  info: (text: string) => chalk.hex(colors.electricCyan)(text),
  dim: (text: string) => chalk.hex(colors.gray)(text),
  subtle: (text: string) => chalk.hex(colors.grayDark)(text),
  white: (text: string) => chalk.white.bold(text),

  // Badges & Pills
  badgeSuccess: (text: string) =>
    chalk.bgHex('#065f46').hex('#a7f3d0').bold(` ${text} `),
  badgeWarn: (text: string) =>
    chalk.bgHex('#78350f').hex('#fde68a').bold(` ${text} `),
  badgeError: (text: string) =>
    chalk.bgHex('#7f1d1d').hex('#fecaca').bold(` ${text} `),
  badgeInfo: (text: string) =>
    chalk.bgHex('#083344').hex('#67e8f9').bold(` ${text} `),
  badgeCyan: (text: string) =>
    chalk.bgHex('#0e7490').hex('#cffafe').bold(` ${text} `),
  badgePurple: (text: string) =>
    chalk.bgHex('#581c87').hex('#e9d5ff').bold(` ${text} `),

  // Severity
  severity: (severity: string): string => {
    switch (severity.toLowerCase()) {
      case 'critical':
        return chalk.bgHex('#991b1b').white.bold(` CRITICAL `);
      case 'high':
        return chalk.hex(colors.red).bold('HIGH');
      case 'medium':
        return chalk.hex(colors.cyberGold).bold('MEDIUM');
      case 'low':
        return chalk.hex(colors.green).bold('LOW');
      default:
        return severity;
    }
  },

  // Score
  score: (score: number): string => {
    if (score >= 80) return chalk.bgHex('#991b1b').white.bold(` ${score} `);
    if (score >= 60) return chalk.hex(colors.red).bold(String(score));
    if (score >= 40) return chalk.hex(colors.cyberGold).bold(String(score));
    if (score >= 20) return chalk.hex(colors.electricCyan).bold(String(score));
    return chalk.hex(colors.green).bold(String(score));
  },
};
