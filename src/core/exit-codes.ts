/**
 * Process exit codes. These are part of the public contract: CI pipelines
 * depend on them, so never change the meaning of an existing code.
 */
export const ExitCode = {
  /** Run completed and every test passed. */
  Success: 0,
  /** Run completed with failed tests, or ended as failed/cancelled. */
  TestsFailed: 1,
  /** Invalid command, option or ID. */
  Usage: 2,
  /** Missing, invalid, expired or unauthorised API key. */
  Auth: 3,
  /** Gave up waiting for the run to finish. */
  Timeout: 4,
  /** Network failure, server error or unexpected API response. */
  Network: 5,
  /** Unexpected internal error (a bug in the CLI). */
  Internal: 70,
  /** Interrupted by the user (Ctrl+C). */
  Interrupted: 130,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];
