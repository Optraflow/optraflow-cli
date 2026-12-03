import type { ExecutionStatus } from '../api/schemas.js';
import { ApiError, CliError } from './errors.js';
import { ExitCode } from './exit-codes.js';
import { isTerminal } from './result.js';
import { sleep } from './sleep.js';
import { formatDuration } from './validate.js';

export interface WaitOptions {
  timeoutMs: number;
  intervalMs: number;
  signal?: AbortSignal | undefined;
  onUpdate?: (status: ExecutionStatus) => void;
  /** Shown with timeout errors, e.g. the command to check status later. */
  hint?: string;
  /**
   * A just-queued execution can briefly return 404 if the status record is
   * written asynchronously. Tolerate 404s for this long after starting.
   */
  notFoundGraceMs?: number;
  now?: () => number;
}

export async function waitForExecution(
  fetchStatus: (signal?: AbortSignal) => Promise<ExecutionStatus>,
  options: WaitOptions,
): Promise<ExecutionStatus> {
  const now = options.now ?? Date.now;
  const started = now();
  const deadline = started + options.timeoutMs;
  const grace = options.notFoundGraceMs ?? 30_000;
  let last: ExecutionStatus | undefined;

  for (;;) {
    try {
      last = await fetchStatus(options.signal);
      options.onUpdate?.(last);
      if (isTerminal(last.status)) return last;
    } catch (err) {
      const inGrace = err instanceof ApiError && err.status === 404 && now() - started < grace;
      if (!inGrace) throw err;
    }

    if (now() + options.intervalMs > deadline) {
      throw new CliError(
        `Timed out after ${formatDuration(options.timeoutMs)} waiting for the run to finish` +
          (last ? ` (last status: ${last.status}).` : '.') +
          ' The run continues on OptraFlow.',
        ExitCode.Timeout,
        options.hint,
      );
    }
    await sleep(options.intervalMs, options.signal);
  }
}
