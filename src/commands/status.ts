import type { Command } from 'commander';
import type { ExecutionKind } from '../api/client.js';
import { assertId } from '../core/validate.js';
import { createClient, createContext } from './context.js';
import { type WaitFlags, addWaitOptions, parseWaitFlags, report, watchExecution } from './execution.js';

interface StatusFlags extends WaitFlags {
  wait?: boolean;
}

async function statusAction(kind: ExecutionKind, executionId: string, flags: StatusFlags, cmd: Command): Promise<void> {
  const ctx = await createContext(cmd);
  const timing = parseWaitFlags(flags);
  const id = assertId(executionId, 'execution ID');
  const { client } = await createClient(ctx);

  const status = flags.wait
    ? await watchExecution(client, kind, id, timing, ctx.logger)
    : await client.getExecutionStatus(kind, id);
  process.exitCode = report(status, flags);
}

export function registerStatus(program: Command): void {
  const status = program
    .command('status')
    .description('get the status and result of an execution');

  for (const kind of ['suite', 'chain'] as const) {
    const sub = status
      .command(`${kind} <executionId>`)
      .description(`status of a ${kind === 'suite' ? 'test suite' : 'request chain'} execution`)
      .option('--wait', 'keep checking until the run finishes');
    addWaitOptions(sub).action((id: string, flags: StatusFlags, cmd: Command) => statusAction(kind, id, flags, cmd));
  }
}
