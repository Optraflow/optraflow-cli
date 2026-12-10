import { describe, expect, it } from 'vitest';
import { explainLoginError } from '../src/commands/login.js';
import { ApiError, CliError } from '../src/core/errors.js';
import { ExitCode } from '../src/core/exit-codes.js';

const ctx = { workspaceId: 'ws-1', where: 'OptraFlow', baseUrl: 'https://api.optraflow.com' };
const explain = (err: unknown) => explainLoginError(err, ctx) as CliError;

describe('explainLoginError', () => {
  it.each([
    [new ApiError(401, 'invalid_api_key', 'x'), 'the API key is not valid', ExitCode.Auth],
    [new ApiError(401, 'api_key_expired', 'x'), 'has expired', ExitCode.Auth],
    [new ApiError(403, 'workspace_mismatch', 'x'), 'does not belong to workspace ws-1', ExitCode.Auth],
    [new ApiError(401, undefined, 'Unauthorized'), 'API key or Workspace ID is not valid', ExitCode.Auth],
    [new ApiError(404, undefined, 'x'), 'workspace ws-1 was not found', ExitCode.Auth],
    [new ApiError(503, undefined, 'x'), 'could not check your key right now', ExitCode.Network],
    [new CliError('fetch failed', ExitCode.Network), 'could not connect to OptraFlow (api.optraflow.com)', ExitCode.Network],
  ])('%s', (err, message, exitCode) => {
    const out = explain(err);
    expect(out.message).toContain(message);
    expect(out.exitCode).toBe(exitCode);
  });

  it('points to the CI/CD configuration page and keeps the request ID', () => {
    const out = explain(new ApiError(401, undefined, 'x', 'req_42'));
    expect(out.hint).toContain('https://optraflow.com/cicd-configuration');
    expect(out.hint).toContain('req_42');
  });
});
