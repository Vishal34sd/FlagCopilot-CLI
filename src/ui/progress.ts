import ora, { Ora } from 'ora';
import chalk from 'chalk';
import { colors, theme } from './theme.js';

export interface StepItem {
  id: string;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  detail?: string;
}

/** Check if current terminal supports interactive animations */
export function isInteractiveTerminal(): boolean {
  return Boolean(process.stdout.isTTY) && !process.env.CI;
}

/**
 * Cyberpunk styled spinner
 */
export function createCyberSpinner(text: string): Ora {
  return ora({
    text: chalk.hex(colors.cyanGlow)(text),
    spinner: {
      interval: 80,
      frames: ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'].map((frame) =>
        chalk.hex(colors.electricCyan)(frame)
      ),
    },
    discardStdin: false,
  });
}

/**
 * Step Sequencer that runs through steps with checkmarks
 */
export class StepSequencer {
  private steps: StepItem[];
  private currentStepIndex = 0;
  private spinner: Ora | null = null;

  constructor(stepLabels: string[]) {
    this.steps = stepLabels.map((label, i) => ({
      id: `step_${i + 1}`,
      label,
      status: 'pending',
    }));
  }

  startStep(index: number, detail?: string): void {
    this.currentStepIndex = index;
    const step = this.steps[index];
    if (!step) return;

    step.status = 'running';
    step.detail = detail;

    const prefix = chalk.hex(colors.purpleLight)(`[${index + 1}/${this.steps.length}]`);
    const label = chalk.hex(colors.cyan)(step.label);
    const text = ` ${prefix} ${label}${detail ? chalk.hex(colors.gray)(` (${detail})`) : ''}`;

    if (isInteractiveTerminal()) {
      if (this.spinner) {
        this.spinner.text = text;
      } else {
        this.spinner = createCyberSpinner(text).start();
      }
    } else {
      console.log(`  ${chalk.hex(colors.blueElectric)('○')} ${prefix} ${step.label}...`);
    }
  }

  completeStep(index: number, detail?: string): void {
    const step = this.steps[index];
    if (!step) return;

    step.status = 'completed';
    step.detail = detail;

    const prefix = chalk.hex(colors.gray)(`[${index + 1}/${this.steps.length}]`);
    const check = chalk.hex(colors.greenNeon).bold('✔');
    const label = chalk.white(step.label);
    const det = detail ? ` ${chalk.hex(colors.green)(`— ${detail}`)}` : '';

    if (this.spinner) {
      this.spinner.stop();
      this.spinner = null;
    }

    console.log(`  ${check} ${prefix} ${label}${det}`);
  }

  failStep(index: number, errorMsg: string): void {
    const step = this.steps[index];
    if (!step) return;

    step.status = 'failed';
    const prefix = chalk.hex(colors.redBright)(`[${index + 1}/${this.steps.length}]`);
    const cross = chalk.hex(colors.redBright).bold('✖');
    const label = chalk.hex(colors.red)(step.label);

    if (this.spinner) {
      this.spinner.stop();
      this.spinner = null;
    }

    console.log(`  ${cross} ${prefix} ${label}: ${chalk.hex(colors.redBright)(errorMsg)}`);
  }

  stop(): void {
    if (this.spinner) {
      this.spinner.stop();
      this.spinner = null;
    }
  }
}

/**
 * Celebratory completion badge
 */
export function renderCelebration(title = 'SCAN COMPLETED'): string {
  const icon = chalk.hex(colors.purpleLight)('✨ 🚀');
  const text = chalk.hex(colors.greenNeon).bold(title);
  const stars = chalk.hex(colors.purpleLight)('🚀 ✨');
  return `\n  ${icon}  ${text}  ${stars}\n`;
}
