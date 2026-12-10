import type { Command } from 'commander';
import { type ExecutionKind, OptraflowClient } from '../api/client.js';
import type { WhoAmI } from '../api/schemas.js';
import { REQUIRED_SCOPES } from '../api/schemas.js';
import { type ResolvedCredentials, resolveCredentials } from '../auth/credentials.js';
import {
  BUILTIN_PROFILES,
  DEFAULT_PROFILE,
  assertProfileName,
  normalizeBaseUrl,
} from '../config/profiles.js';
import { readConfig } from '../config/store.js';
import { CliError } from '../core/errors.js';
import { ExitCode } from '../core/exit-codes.js';
import { CICD_CONFIG_URL } from '../core/links.js';
import { type Logger, createLogger } from '../output/logger.js';

export interface GlobalOptions {
  profile?: string;
  verbose?: boolean;
  quiet?: boolean;
}

export interface Context {
  profile: string;
  baseUrl: string;
  logger: Logger;
}

export async function resolveProfile(flag?: string): Promise<string> {
  const name = flag ?? process.env.OPTRAFLOW_PROFILE ?? (await readConfig()).defaultProfile;
  return assertProfileName(name ?? DEFAULT_PROFILE);
}

/** OPTRAFLOW_BASE_URL > saved custom URL for the profile > built-in host. */
export async function resolveBaseUrl(profile: string): Promise<string> {
  const env = process.env.OPTRAFLOW_BASE_URL;
  if (env) return normalizeBaseUrl(env);
  const saved = (await readConfig()).profiles[profile]?.baseUrl;
  if (saved) return normalizeBaseUrl(saved);
  const builtin = BUILTIN_PROFILES[profile];
  if (builtin) return builtin;
  throw new CliError(
    `Unknown profile "${profile}".`,
    ExitCode.Usage,
    `Use one of: ${Object.keys(BUILTIN_PROFILES).join(', ')}, or log in with --base-url to create a custom profile.`,
  );
}

export async function createContext(cmd: Command): Promise<Context> {
  const g = cmd.optsWithGlobals<GlobalOptions>();
  const logger = createLogger({ quiet: g.quiet, verbose: g.verbose });
  const profile = await resolveProfile(g.profile);
  const baseUrl = await resolveBaseUrl(profile);
  logger.debug(`profile=${profile} baseUrl=${baseUrl}`);
  return { profile, baseUrl, logger };
}

export async function createClient(
  ctx: Context,
): Promise<{ client: OptraflowClient; credentials: ResolvedCredentials }> {
  const credentials = await resolveCredentials(ctx.profile);
  ctx.logger.debug(`credentials from ${credentials.source}`);
  const client = new OptraflowClient({
    baseUrl: ctx.baseUrl,
    apiKey: credentials.apiKey,
    workspaceId: credentials.workspaceId,
    logger: ctx.logger,
  });
  return { client, credentials };
}

/** Human-friendly name for where the CLI is connecting. */
export function environmentLabel(profile: string, baseUrl: string): string {
  if (profile === 'prod' && baseUrl === BUILTIN_PROFILES.prod) return 'OptraFlow';
  if (profile === 'dev' && baseUrl === BUILTIN_PROFILES.dev) return 'OptraFlow (dev environment)';
  return `OptraFlow (profile "${profile}", ${new URL(baseUrl).host})`;
}

export function kindLabel(kind: ExecutionKind): string {
  return kind === 'suite' ? 'test suite' : 'request chain';
}

/** Warn about keys that are about to expire or lack scopes the CLI needs. */
export function warnAboutKey(me: WhoAmI, logger: Logger, warnDays = 14): void {
  const expires = me.apiKey.expiresAt ? Date.parse(me.apiKey.expiresAt) : NaN;
  if (!Number.isNaN(expires)) {
    const days = Math.ceil((expires - Date.now()) / 86_400_000);
    if (days <= 0) logger.warn(`This API key has expired. Create a new one at ${CICD_CONFIG_URL}`);
    else if (days <= warnDays)
      logger.warn(`This API key expires in ${days} day${days === 1 ? '' : 's'}. Create a new one soon at ${CICD_CONFIG_URL}`);
  }
  if (me.apiKey.scopes) {
    const missing = REQUIRED_SCOPES.filter((s) => !me.apiKey.scopes?.includes(s));
    if (missing.length) logger.warn(`This API key is missing scopes: ${missing.join(', ')}.`);
  }
}
