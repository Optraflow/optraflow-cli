import { input, password } from '@inquirer/prompts';
import type { Command } from 'commander';
import { OptraflowClient } from '../api/client.js';
import type { WhoAmI } from '../api/schemas.js';
import { saveCredentials } from '../auth/credentials.js';
import { assertProfileName, normalizeBaseUrl } from '../config/profiles.js';
import { credentialsPath } from '../config/store.js';
import { ApiError, CliError } from '../core/errors.js';
import { CICD_CONFIG_URL } from '../core/links.js';
import { ExitCode } from '../core/exit-codes.js';
import { registerSecret, sanitize } from '../core/redact.js';
import { assertApiKeyFormat, assertWorkspaceId } from '../core/validate.js';
import { createLogger } from '../output/logger.js';
import { type GlobalOptions, environmentLabel, resolveBaseUrl, resolveProfile, warnAboutKey } from './context.js';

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

/**
 * Turn a failed key check into a message that says what is wrong and how to
 * fix it, instead of a raw HTTP status.
 */
export function explainLoginError(
  err: unknown,
  ctx: { workspaceId: string; where: string; baseUrl: string },
): unknown {
  const getKey = `Get your API key and Workspace ID at ${CICD_CONFIG_URL}`;

  if (err instanceof ApiError) {
    const ref = err.requestId ? `\n  Request ID (for support): ${err.requestId}` : '';
    const code = err.code?.toLowerCase();

    if (code === 'api_key_expired') {
      return new CliError('Login failed: this API key has expired.', ExitCode.Auth, `Create a new API key at ${CICD_CONFIG_URL}${ref}`);
    }
    if (code === 'workspace_mismatch' || err.status === 403) {
      return new CliError(
        `Login failed: this API key does not belong to workspace ${ctx.workspaceId}.`,
        ExitCode.Auth,
        `Use the Workspace ID of the workspace the key was created in. ${getKey}${ref}`,
      );
    }
    if (code === 'invalid_api_key' || code === 'missing_api_key') {
      return new CliError(
        'Login failed: the API key is not valid. It may be mistyped, incomplete or revoked.',
        ExitCode.Auth,
        `Copy the full key again, or create a new one at ${CICD_CONFIG_URL}${ref}`,
      );
    }
    if (err.status === 401) {
      return new CliError(
        'Login failed: the API key or Workspace ID is not valid.',
        ExitCode.Auth,
        [
          'Check that:',
          '  • you copied the whole API key (create a new one if you no longer have it)',
          '  • the key has not been revoked or expired',
          '  • the Workspace ID is the one the key was created in',
          `  ${getKey}${ref}`,
        ].join('\n'),
      );
    }
    if (err.status === 404) {
      return new CliError(`Login failed: workspace ${ctx.workspaceId} was not found.`, ExitCode.Auth, `Check the Workspace ID. ${getKey}${ref}`);
    }
    if (err.status === 429) {
      return new CliError('Login failed: too many attempts.', ExitCode.Network, `Wait a minute and try again.${ref}`);
    }
    if (err.status >= 500) {
      return new CliError(
        `Login failed: ${ctx.where} could not check your key right now.`,
        ExitCode.Network,
        `This is a problem on our side, not with your key. Try again in a few minutes.${ref}`,
      );
    }
    return err;
  }

  if (err instanceof CliError && err.exitCode === ExitCode.Network) {
    return new CliError(
      `Login failed: could not connect to ${ctx.where} (${new URL(ctx.baseUrl).host}).`,
      ExitCode.Network,
      'Check your internet connection, VPN or proxy settings, then try again. Run with --verbose for details.',
    );
  }
  return err;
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

      const where = environmentLabel(profile, baseUrl);
      logger.info(`Connect the CLI to your ${where} workspace.`);
      logger.info(`You need an API key and your Workspace ID. Get both at ${CICD_CONFIG_URL}\n`);

      const rawKey = opts.withKey
        ? await readStdin()
        : await password({ message: 'API key', mask: '*', validate: (v) => v.trim().length > 0 || 'Paste your API key' }, { output: process.stderr });
      const apiKey = assertApiKeyFormat(rawKey);
      registerSecret(apiKey);

      const rawWorkspace =
        opts.workspace ??
        process.env.OPTRAFLOW_WORKSPACE_ID ??
        (interactive
          ? await input({ message: 'Workspace ID', validate: (v) => v.trim().length > 0 || 'Paste your Workspace ID' }, { output: process.stderr })
          : undefined);
      if (!rawWorkspace) {
        throw new CliError('Workspace ID is required.', ExitCode.Usage, `Pass --workspace <id> or set OPTRAFLOW_WORKSPACE_ID. Find it at ${CICD_CONFIG_URL}`);
      }
      const workspaceId = assertWorkspaceId(rawWorkspace);

      logger.info('Checking your API key…');
      // One quick retry only: someone is waiting at the prompt.
      const client = new OptraflowClient({ baseUrl, apiKey, workspaceId, logger, maxRetries: 1, timeoutMs: 15_000 });
      let me: WhoAmI;
      try {
        me = await client.whoami();
      } catch (err) {
        logger.debug(`key check failed: ${err instanceof Error ? err.message : String(err)}`);
        throw explainLoginError(err, { workspaceId, where, baseUrl });
      }

      const storage = await saveCredentials(profile, apiKey, {
        workspaceId: me.workspace.id,
        ...(me.workspace.name ? { workspaceName: me.workspace.name } : {}),
        keyLast4: me.apiKey.last4 ?? apiKey.slice(-4),
        ...(opts.baseUrl ? { baseUrl } : {}),
      });

      const keyLabel = `${me.apiKey.name ? `"${sanitize(me.apiKey.name)}" ` : ''}…${sanitize(me.apiKey.last4 ?? apiKey.slice(-4))}`;
      logger.success(`Logged in to workspace "${sanitize(me.workspace.name || me.workspace.id)}" with API key ${keyLabel}`);
      logger.success(
        storage === 'keychain'
          ? 'Your key is saved securely in the system keychain.'
          : `Your key is saved in ${credentialsPath()} (readable only by you).`,
      );
      if (profile !== 'prod') logger.info(`  Use --profile ${profile} with other commands to use this login.`);
      warnAboutKey(me, logger);
    });
}
