import pc from 'picocolors';
import type { ExecutionStatus, WhoAmI } from '../api/schemas.js';
import { sanitize } from '../core/redact.js';
import type { Evaluation } from '../core/result.js';

export type OutputFormat = 'text' | 'json';

/** Stable JSON shape owned by the CLI (independent of raw API field names). */
export interface ExecutionResultJson {
  executionId: string;
  name: string | null;
  status: string;
  outcome: Evaluation['outcome'];
  reason: string;
  exitCode: number;
  environmentName: string | null;
  dateTime: string | null;
  totals: {
    executed: number | null;
    passed: number | null;
    failed: number | null;
    passedPercentage: number | null;
    failedPercentage: number | null;
  };
}

const round = (n: number | null | undefined): number | null =>
  typeof n === 'number' ? Math.round(n * 100) / 100 : null;

export function toResultJson(s: ExecutionStatus, ev: Evaluation): ExecutionResultJson {
  return {
    executionId: s.executionId,
    name: s.name ?? null,
    status: s.status,
    outcome: ev.outcome,
    reason: ev.reason,
    exitCode: ev.exitCode,
    environmentName: s.environmentName || null,
    dateTime: s.dateTime ?? null,
    totals: {
      executed: s.totalExecuted ?? null,
      passed: s.passedCount ?? null,
      failed: s.failedCount ?? null,
      passedPercentage: round(s.passedPercentage),
      failedPercentage: round(s.failedPercentage),
    },
  };
}

function row(label: string, value: string): string {
  return `  ${pc.dim(label.padEnd(12))} ${value}`;
}

export function formatExecution(s: ExecutionStatus, ev: Evaluation): string {
  const icon =
    ev.outcome === 'passed' ? pc.green('✔') : ev.outcome === 'pending' ? pc.cyan('…') : pc.red('✖');
  const title = sanitize(s.name || 'Execution');
  const lines = [`${icon} ${pc.bold(title)} — ${sanitize(s.status)}`];
  lines.push(row('Execution', s.executionId));
  if (s.environmentName) lines.push(row('Environment', sanitize(s.environmentName)));
  if (s.dateTime) lines.push(row('Started', sanitize(s.dateTime)));

  if (s.totalExecuted != null || s.passedCount != null || s.failedCount != null) {
    const failed = s.failedCount ?? 0;
    const passed = s.passedCount ?? 0;
    const total = s.totalExecuted ?? passed + failed;
    const pct = round(s.passedPercentage);
    lines.push(
      row(
        'Tests',
        `${total} run · ${pc.green(`${passed} passed`)} · ${failed > 0 ? pc.red(`${failed} failed`) : `${failed} failed`}` +
          (pct != null ? pc.dim(` (${pct}% pass rate)`) : ''),
      ),
    );
  }

  const color = ev.outcome === 'passed' ? pc.green : ev.outcome === 'pending' ? pc.cyan : pc.red;
  lines.push('', color(ev.reason));
  return lines.join('\n');
}

export function formatWhoAmI(
  me: WhoAmI,
  ctx: { profile: string; baseUrl: string; source: string },
): string {
  const ws = me.workspace;
  const key = me.apiKey;
  const lines = [
    row('Profile', `${ctx.profile} (${ctx.baseUrl})`),
    row('Workspace', `${sanitize(ws.name || ws.id)}${ws.name ? pc.dim(` (${ws.id})`) : ''}`),
    row(
      'API key',
      `${key.name ? `${sanitize(key.name)} ` : ''}…${sanitize(key.last4 ?? '????')}` +
        (key.expiresAt ? pc.dim(` · expires ${key.expiresAt.slice(0, 10)}`) : ''),
    ),
    row('Scopes', (key.scopes ?? []).map((s) => sanitize(s)).join(', ') || '—'),
  ];
  if (me.createdBy?.name) lines.push(row('Created by', sanitize(me.createdBy.name)));
  if (me.plan) lines.push(row('Plan', sanitize(me.plan)));
  lines.push(row('Credentials', ctx.source === 'env' ? 'environment variables' : ctx.source === 'keychain' ? 'OS keychain' : 'config file'));
  return lines.join('\n');
}
