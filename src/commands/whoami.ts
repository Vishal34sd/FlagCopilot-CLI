import { Command } from 'commander';
import chalk from 'chalk';
import { renderBanner, renderSubHeader } from '../ui/banner.js';
import { renderCard } from '../ui/box.js';
import { colors } from '../ui/theme.js';
import { loadCredentials } from '../auth/index.js';

export function registerWhoamiCommand(program: Command): void {
  program
    .command('whoami')
    .description('Display the currently authenticated user')
    .action(async () => {
      console.log(renderBanner());
      console.log(renderSubHeader('CURRENT USER', 'GitHub authentication status'));

      const creds = await loadCredentials();

      if (!creds) {
        console.log(
          renderCard([
            `  ${chalk.hex(colors.amber).bold('○')} ${chalk.hex(colors.amber)('Not authenticated')}`,
            ``,
            `  ${chalk.hex(colors.gray)('Run')} ${chalk.hex(colors.cyan).bold('flagpilot login')} ${chalk.hex(colors.gray)('to sign in with GitHub.')}`,
          ], { title: 'NO ACTIVE SESSION', borderColor: colors.amber, width: 60 })
        );
        console.log();
        return;
      }

      const timeSince = getRelativeTime(creds.authenticatedAt);

      console.log(
        renderCard([
          `  ${chalk.hex(colors.greenNeon).bold('●')} ${chalk.hex(colors.greenNeon).bold('Authenticated')}`,
          ``,
          `  ${chalk.hex(colors.grayLight)('Username:')}     ${chalk.hex(colors.cyan).bold(`@${creds.username}`)}`,
          `  ${chalk.hex(colors.grayLight)('Email:')}        ${chalk.hex(colors.purpleLight)(creds.email || 'Not public')}`,
          `  ${chalk.hex(colors.grayLight)('Profile:')}      ${chalk.hex(colors.blueElectric).underline(creds.profileUrl)}`,
          `  ${chalk.hex(colors.grayLight)('Avatar:')}       ${chalk.hex(colors.gray)(creds.avatarUrl ? '✔ Loaded' : '—')}`,
          `  ${chalk.hex(colors.grayLight)('Signed in:')}    ${chalk.hex(colors.gray)(timeSince)}`,
          ``,
          `  ${chalk.hex(colors.gray)('Run')} ${chalk.hex(colors.cyan).bold('flagpilot logout')} ${chalk.hex(colors.gray)('to sign out.')}`,
        ], { title: 'GITHUB IDENTITY', borderColor: colors.electricCyan, width: 64 })
      );
      console.log();
    });
}

function getRelativeTime(isoDate: string): string {
  const now = Date.now();
  const then = new Date(isoDate).getTime();
  const diffMs = now - then;

  if (isNaN(then)) return 'Unknown';

  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return new Date(isoDate).toLocaleDateString();
}
