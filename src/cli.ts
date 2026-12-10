import { Command } from 'commander';
import { registerConfig } from './commands/config.js';
import { registerLogin } from './commands/login.js';
import { registerLogout } from './commands/logout.js';
import { registerRun } from './commands/run.js';
import { registerStatus } from './commands/status.js';
import { registerWhoami } from './commands/whoami.js';
import { CICD_CONFIG_URL } from './core/links.js';
import { VERSION } from './version.js';

export function buildProgram(): Command {
  const program = new Command();
  program
    .name('optraflow')
    .description('Run OptraFlow test suites and request chains from your terminal and CI/CD.')
    .version(VERSION, '-v, --version', 'print the CLI version')
    .option('-p, --profile <name>', 'profile to use: prod (default), dev or a custom profile')
    .option('-q, --quiet', 'only print results and errors')
    .option('--verbose', 'print debug details (secrets are always redacted)')
    .helpOption('-h, --help', 'show help')
    .showHelpAfterError('(run with --help for usage)')
    .exitOverride()
    .configureHelp({ sortSubcommands: false });

  registerLogin(program);
  registerLogout(program);
  registerWhoami(program);
  registerRun(program);
  registerStatus(program);
  registerConfig(program);

  program.addHelpText(
    'after',
    `
Examples:
  $ optraflow login
  $ optraflow run suite <testSuiteId>
  $ optraflow run chain <requestChainId> --timeout 30m
  $ optraflow status suite <executionId>

CI/CD: set OPTRAFLOW_API_KEY and OPTRAFLOW_WORKSPACE_ID, then run
  $ npx @optraflow/cli run suite <testSuiteId>

Exit codes: 0 passed · 1 tests failed · 2 usage error · 3 auth error
            4 timed out · 5 network/server error · 130 interrupted
Get your API key and Workspace ID: ${CICD_CONFIG_URL}`,
  );
  return program;
}
