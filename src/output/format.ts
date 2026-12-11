import pc from 'picocolors';
import type { ExecutionStatus, WhoAmI } from '../api/schemas.js';
import { sanitize } from '../core/redact.js';
import type { Evaluation } from '../core/result.js';

export type OutputFormat = 'text' | 'json';

/**
 * JSON output is the API response exactly as OptraFlow returned it, so the
 * CLI, curl and the CI/CD API docs all show the same fields. Pass/fail is
 * reported through the exit code.
 */
export function toResultJson(s: ExecutionStatus): ExecutionStatus {
  return s;
}

const pct = (n: number | null | undefined): string =>
  typeof n === 'number' ? ` (${Math.round(n * 100) / 100}%)` : '';

function row(label: string, value: string): string {
  return `  ${pc.dim(label.padEnd(15))} ${value}`;
}

/** Text output: every field from the status API, in the API's order. */
export function formatExecution(s: ExecutionStatus, ev: Evaluation): string {
  const icon =
    ev.outcome === 'passed' ? pc.green('✔') : ev.outcome === 'pending' ? pc.cyan('…') : pc.red('✖');
  const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : sanitize(v));
  const failed = s.failedCount ?? 0;

  const lines = [
    `${icon} ${pc.bold(sanitize(s.name || 'Execution'))}`,
    row('Name', show(s.name)),
    row('Execution ID', s.executionId),
    row('Date/time', show(s.dateTime)),
    row('Environment', show(s.environmentName)),
    row('Status', show(s.status)),
  ];
  if (s.totalExecuted != null || s.passedCount != null || s.failedCount != null) {
    lines.push(
      row('Total executed', show(s.totalExecuted)),
      row('Passed', pc.green(`${show(s.passedCount)}${pct(s.passedPercentage)}`)),
      row('Failed', (failed > 0 ? pc.red : (x: string) => x)(`${show(s.failedCount)}${pct(s.failedPercentage)}`)),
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
