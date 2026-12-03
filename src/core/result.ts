import type { ExecutionStatus } from '../api/schemas.js';
import { ExitCode } from './exit-codes.js';

const PENDING = new Set(['queued', 'pending', 'scheduled', 'running', 'in_progress', 'in-progress', 'processing', 'started']);
const SUCCESS = new Set(['completed', 'complete', 'finished', 'success', 'succeeded']);
const ENDED_BADLY = new Set(['failed', 'error', 'errored', 'cancelled', 'canceled', 'aborted', 'timeout', 'timed_out', 'failed_to_enqueue']);

export type Outcome = 'passed' | 'failed' | 'error' | 'pending';

export interface Evaluation {
  outcome: Outcome;
  exitCode: ExitCode;
  reason: string;
}

/** True when the run will not change any more. Unknown statuses are treated as still running. */
export function isTerminal(status: string): boolean {
  const s = status.toLowerCase();
  return SUCCESS.has(s) || ENDED_BADLY.has(s);
}

export function isKnownStatus(status: string): boolean {
  const s = status.toLowerCase();
  return PENDING.has(s) || isTerminal(s);
}

/**
 * Decide pass/fail. "completed" only means the run finished — the build
 * passes only when no test failed. A run with zero tests fails unless
 * allowEmpty is set (an empty suite in CI is almost always a mistake).
 */
export function evaluate(s: ExecutionStatus, options: { allowEmpty?: boolean } = {}): Evaluation {
  const status = s.status.toLowerCase();

  if (!isTerminal(status)) {
    return { outcome: 'pending', exitCode: ExitCode.Success, reason: `Execution is ${s.status}` };
  }
  if (ENDED_BADLY.has(status)) {
    return {
      outcome: 'error',
      exitCode: ExitCode.TestsFailed,
      reason: `Execution ended with status "${s.status}"`,
    };
  }

  const failed = s.failedCount ?? 0;
  const passed = s.passedCount ?? 0;
  const total = s.totalExecuted ?? passed + failed;

  if (failed > 0) {
    return {
      outcome: 'failed',
      exitCode: ExitCode.TestsFailed,
      reason: `${failed} of ${total} test${total === 1 ? '' : 's'} failed`,
    };
  }
  if (total === 0) {
    return options.allowEmpty
      ? { outcome: 'passed', exitCode: ExitCode.Success, reason: 'No tests were executed' }
      : {
          outcome: 'failed',
          exitCode: ExitCode.TestsFailed,
          reason: 'No tests were executed (use --allow-empty to accept this)',
        };
  }
  return {
    outcome: 'passed',
    exitCode: ExitCode.Success,
    reason: `All ${total} test${total === 1 ? '' : 's'} passed`,
  };
}
