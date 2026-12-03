import { Option, type Command } from 'commander';
import type { ExecutionKind, OptraflowClient } from '../api/client.js';
import type { ExecutionStatus } from '../api/schemas.js';
import { CliError } from '../core/errors.js';
import { ExitCode } from '../core/exit-codes.js';
import { waitForExecution } from '../core/poller.js';
import { evaluate, isKnownStatus } from '../core/result.js';
import { sanitize } from '../core/redact.js';
import { parseDuration } from '../core/validate.js';
import { type OutputFormat, formatExecution, toResultJson } from '../output/format.js';
import { type Logger, printResult } from '../output/logger.js';

export interface WaitFlags {
  timeout: string;
  interval: string;
  allowEmpty?: boolean;
  output: OutputFormat;
}

export function addWaitOptions(cmd: Command): Command {
  return cmd
    .option('--timeout <duration>', 'maximum time to wait, e.g. 30s, 15m, 1h', '15m')
    .option('--interval <duration>', 'time between status checks', '5s')
    .option('--allow-empty', 'pass when no tests were executed')
    .addOption(new Option('-o, --output <format>', 'output format').choices(['text', 'json']).default('text'));
}

export function parseWaitFlags(flags: WaitFlags): { timeoutMs: number; intervalMs: number } {
  const timeoutMs = parseDuration(flags.timeout, '--timeout');
  const intervalMs = parseDuration(flags.interval, '--interval');
  if (intervalMs < 1000) throw new CliError('--interval must be at least 1s.', ExitCode.Usage);
  return { timeoutMs, intervalMs };
}

export function statusCommandHint(kind: ExecutionKind, executionId: string): string {
  return `Check it later with: optraflow status ${kind} ${executionId}`;
}

/** Poll until the run finishes. Ctrl+C stops waiting (the run keeps going on the server). */
export async function watchExecution(
  client: OptraflowClient,
  kind: ExecutionKind,
  executionId: string,
  timing: { timeoutMs: number; intervalMs: number },
  logger: Logger,
): Promise<ExecutionStatus> {
  const controller = new AbortController();
  const hint = statusCommandHint(kind, executionId);
  const onSignal = () =>
    controller.abort(new CliError('Stopped waiting. The run continues on OptraFlow.', ExitCode.Interrupted, hint));
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  let lastStatus: string | undefined;
  try {
    return await waitForExecution((signal) => client.getExecutionStatus(kind, executionId, signal), {
      ...timing,
      signal: controller.signal,
      hint,
      onUpdate: (s) => {
        if (s.status === lastStatus) return;
        lastStatus = s.status;
        logger.info(`  … ${sanitize(s.status)}`);
        if (!isKnownStatus(s.status)) logger.debug(`unrecognised status "${s.status}", treating it as still running`);
      },
    });
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
}

/** Print the result and return the exit code. */
export function report(status: ExecutionStatus, flags: Pick<WaitFlags, 'allowEmpty' | 'output'>): number {
  const ev = evaluate(status, { allowEmpty: flags.allowEmpty ?? false });
  printResult(flags.output === 'json' ? JSON.stringify(toResultJson(status, ev), null, 2) : formatExecution(status, ev));
  return ev.exitCode;
}
