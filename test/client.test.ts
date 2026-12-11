import { describe, expect, it, vi } from 'vitest';
import { OptraflowClient, parseRetryAfter, toApiError } from '../src/api/client.js';
import { ApiError, CliError } from '../src/core/errors.js';
import { ExitCode } from '../src/core/exit-codes.js';

const KEY = 'k'.repeat(64);

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

function client(fetchImpl: typeof fetch, maxRetries = 2) {
  return new OptraflowClient({ baseUrl: 'https://api.test', apiKey: KEY, workspaceId: 'ws-1', fetchImpl, maxRetries });
}

const statusBody = {
  name: 'Login',
  executionId: 'exec-1',
  status: 'completed',
  totalExecuted: 23,
  passedCount: 8,
  failedCount: 15,
};

describe('OptraflowClient', () => {
  it('sends auth headers, the right URL and body, and never follows redirects', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ executionId: 'exec-1', message: 'queued' }));
    const res = await client(fetchImpl).execute('suite', 'suite-1');

    expect(res.executionId).toBe('exec-1');
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('https://api.test/v1/test-suites/execute');
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('error');
    expect(JSON.parse(String(init?.body))).toEqual({ testSuiteId: 'suite-1' });
    const headers = init?.headers as Record<string, string>;
    expect(headers['X-API-Key']).toBe(KEY);
    expect(headers['X-Workspace-ID']).toBe('ws-1');
    expect(headers['User-Agent']).toMatch(/^optraflow-cli\//);
  });

  it('uses requestChainId and the request-chain paths for chains', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({ executionId: 'exec-2' }))
      .mockResolvedValueOnce(json({ ...statusBody, executionId: 'exec-2' }));
    const c = client(fetchImpl);
    await c.execute('chain', 'chain-1');
    await c.getExecutionStatus('chain', 'exec-2');
    expect(fetchImpl.mock.calls[0]![0]).toBe('https://api.test/v1/request-chains/execute');
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({ requestChainId: 'chain-1' });
    expect(fetchImpl.mock.calls[1]![0]).toBe('https://api.test/v1/cicd/request-chains/exec-2/executionstatus');
    expect(fetchImpl.mock.calls[1]![1]?.body).toBeUndefined();
  });

  it('retries GETs on 5xx', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({}, 503, { 'retry-after': '0' }))
      .mockResolvedValueOnce(json(statusBody));
    const res = await client(fetchImpl).getExecutionStatus('suite', 'exec-1');
    expect(res.failedCount).toBe(15);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('does NOT retry execute POSTs on 5xx (could start a duplicate run)', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({}, 502));
    await expect(client(fetchImpl).execute('suite', 's1')).rejects.toMatchObject({ exitCode: ExitCode.Network });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does NOT retry execute POSTs on network errors', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
    const err = await client(fetchImpl).execute('suite', 's1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CliError);
    expect((err as CliError).hint).toMatch(/may or may not have started/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries execute POSTs on 429', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json({}, 429, { 'retry-after': '0' }))
      .mockResolvedValueOnce(json({ executionId: 'e' }));
    await client(fetchImpl).execute('suite', 's1');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('maps 401 to an auth error with the server message', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(json({ error: { code: 'invalid_api_key', message: 'API key is invalid', requestId: 'req_1' } }, 401));
    const err = (await client(fetchImpl).whoami().catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.exitCode).toBe(ExitCode.Auth);
    expect(err.code).toBe('invalid_api_key');
    expect(err.message).toBe('API key is invalid');
    expect(err.requestId).toBe('req_1');
  });

  it('rejects a status for a different execution than the one requested', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ ...statusBody, executionId: 'exec-OTHER' }));
    await expect(client(fetchImpl).getExecutionStatus('suite', 'exec-1')).rejects.toThrow(
      /returned execution exec-OTHER, but exec-1 was requested/,
    );
  });

  it('rejects responses that do not match the schema', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ unexpected: true }));
    await expect(client(fetchImpl).getExecutionStatus('suite', 'exec-1')).rejects.toMatchObject({
      exitCode: ExitCode.Network,
    });
  });

  it('validates IDs before making a request', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    await expect(client(fetchImpl).getExecutionStatus('suite', '../../admin')).rejects.toBeInstanceOf(CliError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('parses the real whoami response', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      json({
        workspace: { id: '01415fe5-b282-4295-a386-267ece622c7b', name: 'default workspace' },
        apiKey: {
          id: 'e1e18c2a-bd33-4eac-8709-e682cd6079c5',
          last4: 'de27',
          scopes: ['testsuite:execute', 'requestchain:execute', 'execution:read'],
          createdAt: '2026-12-03T16:37:37.369041Z',
          expiresAt: '2027-03-03T16:37:37.369041Z',
        },
        createdBy: { id: '9f7c648e', name: 'stagetest three' },
        plan: 'pro',
      }),
    );
    const me = await client(fetchImpl).whoami();
    expect(me.workspace.name).toBe('default workspace');
    expect(me.apiKey.last4).toBe('de27');
  });
});

describe('helpers', () => {
  it('parseRetryAfter handles seconds, caps and garbage', () => {
    expect(parseRetryAfter('2')).toBe(2000);
    expect(parseRetryAfter('9999')).toBe(60_000);
    expect(parseRetryAfter(null)).toBeUndefined();
    expect(parseRetryAfter('nonsense')).toBeUndefined();
  });
  it('toApiError handles plain-text and string error bodies', () => {
    expect(toApiError(500, 'oops').message).toMatch(/HTTP 500/);
    expect(toApiError(404, JSON.stringify({ error: 'execution not found' })).message).toBe('execution not found');
  });
});
