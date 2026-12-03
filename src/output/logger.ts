import pc from 'picocolors';
import { redact } from '../core/redact.js';

/**
 * Progress and diagnostics go to stderr; results go to stdout. That keeps
 * stdout clean for `--output json | jq` and for capturing execution IDs.
 */
export interface Logger {
  info(message: string): void;
  success(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug(message: string): void;
}

export interface LoggerOptions {
  quiet?: boolean;
  verbose?: boolean;
}

function write(message: string): void {
  process.stderr.write(`${redact(message)}\n`);
}

export function createLogger(options: LoggerOptions = {}): Logger {
  return {
    info: (m) => {
      if (!options.quiet) write(m);
    },
    success: (m) => {
      if (!options.quiet) write(`${pc.green('✔')} ${m}`);
    },
    warn: (m) => write(`${pc.yellow('!')} ${m}`),
    error: (m) => write(`${pc.red('✖')} ${m}`),
    debug: (m) => {
      if (options.verbose) write(pc.dim(`[debug] ${m}`));
    },
  };
}

export const silentLogger: Logger = {
  info: () => {},
  success: () => {},
  warn: () => {},
  error: () => {},
  debug: () => {},
};

/** Write a result to stdout (secrets redacted). */
export function printResult(text: string): void {
  process.stdout.write(`${redact(text)}\n`);
}
