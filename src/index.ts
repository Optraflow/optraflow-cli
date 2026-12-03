import { CommanderError } from 'commander';
import { buildProgram } from './cli.js';
import { ApiError, CliError } from './core/errors.js';
import { ExitCode } from './core/exit-codes.js';
import { redact } from './core/redact.js';
import { createLogger } from './output/logger.js';

const verbose = process.argv.includes('--verbose') || process.env.OPTRAFLOW_DEBUG === '1';
const logger = createLogger({ verbose });

function handleError(err: unknown): number {
  if (err instanceof CommanderError) {
    // Commander already printed its message (or the help/version text).
    return ['commander.helpDisplayed', 'commander.help', 'commander.version', 'commander.executeSubCommandAsync'].includes(err.code)
      ? ExitCode.Success
      : ExitCode.Usage;
  }
  if (err instanceof Error && err.name === 'ExitPromptError') {
    logger.error('Cancelled.');
    return ExitCode.Interrupted;
  }
  if (err instanceof CliError) {
    logger.error(err.message);
    if (err instanceof ApiError) {
      logger.debug(`HTTP ${err.status}${err.code ? ` (${err.code})` : ''}`);
      if (err.requestId) logger.info(`  Request ID: ${err.requestId}`);
    }
    if (err.hint) logger.info(`  ${err.hint}`);
    return err.exitCode;
  }
  logger.error(`Unexpected error: ${err instanceof Error ? err.message : String(err)}`);
  if (verbose && err instanceof Error && err.stack) logger.debug(redact(err.stack));
  else logger.info('  Run again with --verbose for details, and report it at https://github.com/optraflow/optraflow-cli/issues');
  return ExitCode.Internal;
}

async function main(): Promise<void> {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 22) {
    logger.error(`OptraFlow CLI needs Node.js 22 or newer (you have ${process.versions.node}).`);
    process.exitCode = ExitCode.Usage;
    return;
  }
  try {
    await buildProgram().parseAsync(process.argv);
  } catch (err) {
    process.exitCode = handleError(err);
  }
}

void main();
