import { ExitCode } from './exit-codes.js';
import { CICD_CONFIG_URL } from './links.js';

/** An expected, user-facing error with a stable exit code. */
export class CliError extends Error {
  constructor(
    message: string,
    public readonly exitCode: ExitCode = ExitCode.Usage,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = 'CliError';
  }
}

/** A non-2xx response from the OptraFlow API. */
export class ApiError extends CliError {
  constructor(
    public readonly status: number,
    public readonly code: string | undefined,
    message: string,
    public readonly requestId?: string,
  ) {
    super(message, exitCodeForStatus(status), hintForStatus(status));
    this.name = 'ApiError';
  }
}

function exitCodeForStatus(status: number): ExitCode {
  if (status === 401 || status === 403) return ExitCode.Auth;
  if (status === 400 || status === 404 || status === 409 || status === 422) return ExitCode.Usage;
  return ExitCode.Network;
}

function hintForStatus(status: number): string | undefined {
  switch (status) {
    case 401:
      return `Check your API key and Workspace ID, or run \`optraflow login\` again. Get them at ${CICD_CONFIG_URL}`;
    case 403:
      return `Check that the Workspace ID is the one the API key was created in. See ${CICD_CONFIG_URL}`;
    case 404:
      return 'Check the ID. For status checks, use the executionId returned when the run was started.';
    case 429:
      return 'Too many requests. Wait a moment and try again, or increase --interval.';
    default:
      return status >= 500 ? 'OptraFlow had a server problem. Try again shortly.' : undefined;
  }
}
