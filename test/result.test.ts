import { describe, expect, it } from 'vitest';
import type { ExecutionStatus } from '../src/api/schemas.js';
import { ExitCode } from '../src/core/exit-codes.js';
import { evaluate, isTerminal } from '../src/core/result.js';

const base: ExecutionStatus = { executionId: 'e1', status: 'completed' };

describe('evaluate', () => {
  it('fails when any test failed even though status is completed', () => {
    const ev = evaluate({ ...base, totalExecuted: 23, passedCount: 8, failedCount: 15 });
    expect(ev).toMatchObject({ outcome: 'failed', exitCode: ExitCode.TestsFailed, reason: '15 of 23 tests failed' });
  });
  it('passes when nothing failed', () => {
    expect(evaluate({ ...base, totalExecuted: 5, passedCount: 5, failedCount: 0 })).toMatchObject({
      outcome: 'passed',
      exitCode: ExitCode.Success,
    });
  });
  it('fails empty runs unless allowEmpty', () => {
    const empty = { ...base, totalExecuted: 0, passedCount: 0, failedCount: 0 };
    expect(evaluate(empty).exitCode).toBe(ExitCode.TestsFailed);
    expect(evaluate(empty, { allowEmpty: true }).exitCode).toBe(ExitCode.Success);
  });
  it.each(['failed', 'cancelled', 'error'])('treats %s as an error', (status) => {
    expect(evaluate({ ...base, status })).toMatchObject({ outcome: 'error', exitCode: ExitCode.TestsFailed });
  });
  it.each(['queued', 'running', 'something_new'])('treats %s as pending', (status) => {
    expect(isTerminal(status)).toBe(false);
    expect(evaluate({ ...base, status }).outcome).toBe('pending');
  });
  it('is case-insensitive', () => expect(isTerminal('COMPLETED')).toBe(true));
});
