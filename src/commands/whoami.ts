import { Option, type Command } from 'commander';
import { type OutputFormat, formatWhoAmI } from '../output/format.js';
import { printResult } from '../output/logger.js';
import { createClient, createContext, warnAboutKey } from './context.js';

export function registerWhoami(program: Command): void {
  program
    .command('whoami')
    .description('show the workspace and API key the CLI is using')
    .addOption(new Option('-o, --output <format>', 'output format').choices(['text', 'json']).default('text'))
    .action(async (opts: { output: OutputFormat }, cmd: Command) => {
      const ctx = await createContext(cmd);
      const { client, credentials } = await createClient(ctx);
      const me = await client.whoami();
      if (opts.output === 'json') {
        printResult(
          JSON.stringify({ profile: ctx.profile, baseUrl: ctx.baseUrl, credentialsSource: credentials.source, ...me }, null, 2),
        );
      } else {
        printResult(formatWhoAmI(me, { profile: ctx.profile, baseUrl: ctx.baseUrl, source: credentials.source }));
      }
      warnAboutKey(me, ctx.logger);
    });
}
