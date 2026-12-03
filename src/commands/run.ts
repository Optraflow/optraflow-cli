import type { Command } from 'commander';
import type { ExecutionKind } from '../api/client.js';
import { sanitize } from '../core/redact.js';
import { assertId } from '../core/validate.js';
import { printResult } from '../output/logger.js';
import { createClient, createContext, kindLabel } from './context.js';
import {
  type WaitFlags,
  addWaitOptions,
  parseWaitFlags,
  report,
  statusCommandHint,
  watchExecution,
} from './execution.js';

interface RunFlags extends WaitFlags {
  wait: boolean;
}

async function runAction(kind: ExecutionKind, id: string, flags: RunFlags, cmd: Command): Promise<void> {
  const ctx = await createContext(cmd);
  const timing = parseWaitFlags(flags);
  const targetId = assertId(id, `${kindLabel(kind)} ID`);
  const { client } = await createClient(ctx);

  ctx.logger.info(`Starting ${kindLabel(kind)} ${targetId} on ${ctx.baseUrl}`);
  const queued = await client.execute(kind, targetId);
  ctx.logger.success(`Queued · execution ${sanitize(queued.executionId)}`);

  if (!flags.wait) {
    if (flags.output === 'json') {
      printResult(
        JSON.stringify(
          { executionId: queued.executionId, status: queued.status ?? 'queued', message: queued.message ?? null },
          null,
          2,
        ),
      );
    } else {
      // Bare ID on stdout so scripts can capture it: ID=$(optraflow run suite X --no-wait)
      printResult(queued.executionId);
      ctx.logger.info(statusCommandHint(kind, queued.executionId));
    }
    return;
  }

  const final = await watchExecution(client, kind, queued.executionId, timing, ctx.logger);
  process.exitCode = report(final, flags);
}

export function registerRun(program: Command): void {
  const run = program
    .command('run')
    .description('run a test suite or request chain and wait for the result');

  for (const kind of ['suite', 'chain'] as const) {
    const sub = run
      .command(`${kind} <id>`)
      .description(`run a ${kindLabel(kind)} (exits 0 only if every test passes)`)
      .option('--no-wait', 'queue the run, print the execution ID and exit');
    addWaitOptions(sub).action((id: string, flags: RunFlags, cmd: Command) => runAction(kind, id, flags, cmd));
  }
}
