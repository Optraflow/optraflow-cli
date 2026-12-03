import { input, password } from '@inquirer/prompts';
import type { Command } from 'commander';
import { OptraflowClient } from '../api/client.js';
import { saveCredentials } from '../auth/credentials.js';
import { assertProfileName, normalizeBaseUrl } from '../config/profiles.js';
import { credentialsPath } from '../config/store.js';
import { CliError } from '../core/errors.js';
import { ExitCode } from '../core/exit-codes.js';
import { registerSecret, sanitize } from '../core/redact.js';
import { assertApiKeyFormat, assertId } from '../core/validate.js';
import { createLogger } from '../output/logger.js';
import { type GlobalOptions, resolveBaseUrl, resolveProfile, warnAboutKey } from './context.js';

interface LoginOptions {
  workspace?: string;
  withKey?: boolean;
  baseUrl?: string;
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new CliError('--with-key reads the key from stdin, but nothing was piped in.', ExitCode.Usage, 'Example: echo "$OPTRAFLOW_API_KEY" | optraflow login --with-key --workspace <id>');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buf.length;
    if (size > 4096) throw new CliError('Input on stdin is too large to be an API key.', ExitCode.Usage);
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

export function registerLogin(program: Command): void {
  program
    .command('login')
    .description('connect the CLI to an OptraFlow workspace with an API key')
    .option('-w, --workspace <id>', 'workspace ID (or set OPTRAFLOW_WORKSPACE_ID)')
    .option('--with-key', 'read the API key from stdin instead of prompting')
    .option('--base-url <url>', 'API host for a custom profile (HTTPS only)')
    .addHelpText(
      'after',
      `
The API key is never accepted as a command-line argument, because arguments
are visible in shell history and process lists.

In CI/CD you don't need to log in: set OPTRAFLOW_API_KEY and
OPTRAFLOW_WORKSPACE_ID as secret environment variables instead.

Examples:
  $ optraflow login
  $ optraflow login --profile dev
  $ echo "$KEY" | optraflow login --with-key --workspace <workspace-id>`,
    )
    .action(async (opts: LoginOptions, cmd: Command) => {
      const g = cmd.optsWithGlobals<GlobalOptions>();
      const logger = createLogger({ quiet: g.quiet, verbose: g.verbose });
      const profile = assertProfileName(await resolveProfile(g.profile));
      const baseUrl = opts.baseUrl ? normalizeBaseUrl(opts.baseUrl) : await resolveBaseUrl(profile);
      const interactive = Boolean(process.stdin.isTTY && process.stderr.isTTY);

      if (!opts.withKey && !interactive) {
        throw new CliError(
          'No terminal available to prompt for the API key.',
          ExitCode.Usage,
          'Pipe the key with --with-key, or set OPTRAFLOW_API_KEY and OPTRAFLOW_WORKSPACE_ID (no login needed).',
        );
      }

      logger.info(`Logging in to ${baseUrl} (profile: ${profile})`);
      logger.info('Create an API key in your workspace settings on https://optraflow.com.\n');

      const rawKey = opts.withKey
        ? await readStdin()
        : await password({ message: 'API key', mask: '*', validate: (v) => v.trim().length > 0 || 'Required' }, { output: process.stderr });
      const apiKey = assertApiKeyFormat(rawKey);
      registerSecret(apiKey);

      const rawWorkspace =
        opts.workspace ??
        process.env.OPTRAFLOW_WORKSPACE_ID ??
        (interactive
          ? await input({ message: 'Workspace ID', validate: (v) => v.trim().length > 0 || 'Required' }, { output: process.stderr })
          : undefined);
      if (!rawWorkspace) {
        throw new CliError('Workspace ID is required.', ExitCode.Usage, 'Pass --workspace <id> or set OPTRAFLOW_WORKSPACE_ID.');
      }
      const workspaceId = assertId(rawWorkspace, 'workspace ID');

      const client = new OptraflowClient({ baseUrl, apiKey, workspaceId, logger });
      const me = await client.whoami();

      const storage = await saveCredentials(profile, apiKey, {
        workspaceId: me.workspace.id,
        ...(me.workspace.name ? { workspaceName: me.workspace.name } : {}),
        keyLast4: me.apiKey.last4 ?? apiKey.slice(-4),
        ...(opts.baseUrl ? { baseUrl } : {}),
      });

      const keyLabel = `${me.apiKey.name ? `"${sanitize(me.apiKey.name)}" ` : ''}…${sanitize(me.apiKey.last4 ?? apiKey.slice(-4))}`;
      logger.success(`Verified: workspace "${sanitize(me.workspace.name || me.workspace.id)}" · key ${keyLabel}`);
      logger.success(
        storage === 'keychain'
          ? `Saved to the OS keychain (profile: ${profile})`
          : `Saved to ${credentialsPath()} with owner-only permissions (profile: ${profile})`,
      );
      warnAboutKey(me, logger);
    });
}
