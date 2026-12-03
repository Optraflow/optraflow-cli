import type { Command } from 'commander';
import { BUILTIN_PROFILES, assertProfileName } from '../config/profiles.js';
import { configDir, readConfig, writeConfig } from '../config/store.js';
import { CliError } from '../core/errors.js';
import { ExitCode } from '../core/exit-codes.js';
import { createLogger, printResult } from '../output/logger.js';
import { type GlobalOptions, resolveBaseUrl, resolveProfile } from './context.js';

export function registerConfig(program: Command): void {
  const config = program.command('config').description('view or change CLI settings');

  config
    .command('show')
    .description('show the active profile, API host and saved profiles (never the key)')
    .action(async (_opts: unknown, cmd: Command) => {
      const g = cmd.optsWithGlobals<GlobalOptions>();
      const profile = await resolveProfile(g.profile);
      const file = await readConfig();
      const lines = [
        `Active profile:  ${profile}`,
        `API host:        ${await resolveBaseUrl(profile).catch(() => '(unknown profile)')}`,
        `Config folder:   ${configDir()}`,
        '',
        'Saved profiles:',
      ];
      const names = Object.keys(file.profiles);
      if (!names.length) lines.push('  (none — run `optraflow login`)');
      for (const name of names) {
        const p = file.profiles[name]!;
        lines.push(
          `  ${name}${name === file.defaultProfile ? ' (default)' : ''}: workspace ${p.workspaceName ?? p.workspaceId}, key …${p.keyLast4 ?? '????'}, stored in ${p.storage}`,
        );
      }
      printResult(lines.join('\n'));
    });

  config
    .command('use <profile>')
    .description(`set the default profile (built-in: ${Object.keys(BUILTIN_PROFILES).join(', ')})`)
    .action(async (name: string, _opts: unknown, cmd: Command) => {
      const g = cmd.optsWithGlobals<GlobalOptions>();
      const logger = createLogger({ quiet: g.quiet, verbose: g.verbose });
      const profile = assertProfileName(name);
      const file = await readConfig();
      if (!BUILTIN_PROFILES[profile] && !file.profiles[profile]) {
        throw new CliError(`Unknown profile "${profile}".`, ExitCode.Usage, 'Log in with --profile <name> --base-url <url> to create it first.');
      }
      file.defaultProfile = profile;
      await writeConfig(file);
      logger.success(`Default profile set to "${profile}".`);
    });
}
