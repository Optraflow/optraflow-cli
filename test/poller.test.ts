import { describe, expect, it, vi } from 'vitest';
import type { ExecutionStatus } from '../src/api/schemas.js';
import { ApiError, CliError } from '../src/core/errors.js';
import { ExitCode } from '../src/core/exit-codes.js';
import { waitForExecution } from '../src/core/poller.js';

const s = (status: string): ExecutionStatus => ({ executionId: 'e1', status });

describe('waitForExecution', () => {
  it('polls until a terminal status', async () => {
    const fetchStatus = vi
      .fn()
      .mockResolvedValueOnce(s('queued'))
      .mockResolvedValueOnce(s('running'))
      .mockResolvedValueOnce(s('completed'));
    const updates: string[] = [];
    const final = await waitForExecution(fetchStatus, {
      timeoutMs: 5000,
      intervalMs: 1,
      onUpdate: (x) => updates.push(x.status),
    });
    expect(final.status).toBe('completed');
    expect(updates).toEqual(['queued', 'running', 'completed']);
  });

  it('times out with exit code 4 and a hint', async () => {
    const fetchStatus = vi.fn().mockResolvedValue(s('running'));
    const err = (await waitForExecution(fetchStatus, { timeoutMs: 20, intervalMs: 5, hint: 'check later' }).catch(
      (e: unknown) => e,
    )) as CliError;
    expect(err.exitCode).toBe(ExitCode.Timeout);
    expect(err.message).toMatch(/last status: running/);
    expect(err.hint).toBe('check later');
  });

  it('tolerates a 404 right after queueing', async () => {
    const fetchStatus = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(404, undefined, 'not found'))
      .mockResolvedValueOnce(s('completed'));
    await expect(waitForExecution(fetchStatus, { timeoutMs: 5000, intervalMs: 1 })).resolves.toMatchObject({
      status: 'completed',
    });
  });

  it('fails on 404 after the grace period', async () => {
    const fetchStatus = vi.fn().mockRejectedValue(new ApiError(404, undefined, 'not found'));
    await expect(
      waitForExecution(fetchStatus, { timeoutMs: 5000, intervalMs: 1, notFoundGraceMs: 0 }),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    const fetchStatus = vi.fn().mockResolvedValue(s('running'));
    const reason = new CliError('stopped', ExitCode.Interrupted);
    setTimeout(() => controller.abort(reason), 10);
    await expect(
      waitForExecution(fetchStatus, { timeoutMs: 5000, intervalMs: 1000, signal: controller.signal }),
    ).rejects.toBe(reason);
  });
});
