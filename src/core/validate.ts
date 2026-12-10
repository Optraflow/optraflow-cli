import { CliError } from './errors.js';
import { ExitCode } from './exit-codes.js';
import { CICD_CONFIG_URL } from './links.js';

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

/**
 * IDs are interpolated into URL paths, so only allow a safe character set.
 * This blocks path traversal (`../`), query injection (`?`, `#`) and
 * whitespace before anything reaches the network.
 */
export function assertId(value: string | undefined, label: string): string {
  const v = (value ?? '').trim();
  if (!ID_PATTERN.test(v)) {
    throw new CliError(
      `Invalid ${label}: "${v.slice(0, 64)}". IDs may contain only letters, numbers, "-" and "_".`,
      ExitCode.Usage,
    );
  }
  return v;
}

const DURATION_PATTERN = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/;
const UNIT_MS = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 } as const;

/** Parse "500ms", "30s", "15m", "1h" or a bare number of seconds. */
export function parseDuration(input: string, optionName: string): number {
  const match = DURATION_PATTERN.exec(input.trim());
  if (!match) {
    throw new CliError(
      `Invalid value for ${optionName}: "${input}". Use a duration like 30s, 15m or 1h.`,
      ExitCode.Usage,
    );
  }
  const unit = (match[2] ?? 's') as keyof typeof UNIT_MS;
  const ms = Math.round(Number(match[1]) * UNIT_MS[unit]);
  if (ms <= 0) throw new CliError(`${optionName} must be greater than zero.`, ExitCode.Usage);
  return ms;
}

const API_KEY_PATTERN = /^[\x21-\x7e]{16,512}$/;

export function assertApiKeyFormat(key: string): string {
  const k = key.trim();
  if (!API_KEY_PATTERN.test(k)) {
    throw new CliError(
      'That does not look like an OptraFlow API key. It may be incomplete or contain spaces.',
      ExitCode.Usage,
      `Copy the full key again, or create a new one at ${CICD_CONFIG_URL}`,
    );
  }
  return k;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertWorkspaceId(value: string | undefined): string {
  const v = (value ?? '').trim();
  if (!UUID_PATTERN.test(v)) {
    throw new CliError(
      `"${v.slice(0, 64)}" is not a valid Workspace ID.`,
      ExitCode.Usage,
      `A Workspace ID looks like 01415fe5-b282-4295-a386-267ece622c7b. Copy it from ${CICD_CONFIG_URL}`,
    );
  }
  return v.toLowerCase();
}

export function formatDuration(ms: number): string {
  if (ms % 3_600_000 === 0) return `${ms / 3_600_000}h`;
  if (ms % 60_000 === 0) return `${ms / 60_000}m`;
  if (ms % 1000 === 0) return `${ms / 1000}s`;
  return `${ms}ms`;
}
