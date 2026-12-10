import type { Command } from 'commander';
import { deleteCredentials } from '../auth/credentials.js';
import { CICD_CONFIG_URL } from '../core/links.js';
import { createLogger } from '../output/logger.js';
import { type GlobalOptions, resolveProfile } from './context.js';

export function registerLogout(program: Command): void {
  program
    .command('logout')
    .description('remove the saved API key for a profile from this machine')
    .action(async (_opts: unknown, cmd: Command) => {
      const g = cmd.optsWithGlobals<GlobalOptions>();
      const logger = createLogger({ quiet: g.quiet, verbose: g.verbose });
      const profile = await resolveProfile(g.profile);
      const removed = await deleteCredentials(profile);
      if (removed) logger.success(`Logged out (profile: ${profile}). The key still works until you revoke it at ${CICD_CONFIG_URL}`);
      else logger.info(`No saved credentials for profile "${profile}".`);
      if (process.env.OPTRAFLOW_API_KEY) logger.warn('OPTRAFLOW_API_KEY is still set in this shell.');
    });
}
