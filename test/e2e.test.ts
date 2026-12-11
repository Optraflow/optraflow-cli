/**
 * End-to-end: runs the built CLI (dist/index.js) against a local mock of the
 * OptraFlow API. `npm test` builds first (see the pretest script).
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const CLI = path.resolve('dist/index.js');
const KEY = 'e2e-test-key-0123456789abcdef';
const WS = '01415fe5-b282-4295-a386-267ece622c7b';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let handler: Handler;
let server: Server;
let baseUrl: string;
let configDir: string;
const seen: { method: string; url: string; key?: string; ws?: string }[] = [];

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

beforeAll(async () => {
  server = createServer((req, res) => {
    seen.push({
      method: req.method ?? '',
      url: req.url ?? '',
      key: req.headers['x-api-key'] as string | undefined,
      ws: req.headers['x-workspace-id'] as string | undefined,
    });
    if (req.headers['x-api-key'] !== KEY) return send(res, 401, { error: { code: 'invalid_api_key', message: 'API key is invalid' } });
    handler(req, res);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  configDir = await mkdtemp(path.join(os.tmpdir(), 'optraflow-e2e-'));
});
afterAll(async () => {
  server.close();
  await rm(configDir, { recursive: true, force: true });
});
beforeEach(() => {
  seen.length = 0;
});

function cli(args: string[], env: Record<string, string> = {}, stdin?: string) {
  return new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: {
        PATH: process.env.PATH,
        HOME: configDir,
        OPTRAFLOW_CONFIG_DIR: configDir,
        OPTRAFLOW_NO_KEYCHAIN: '1',
        OPTRAFLOW_BASE_URL: baseUrl,
        NO_COLOR: '1',
        ...env,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(stdin ?? '');
  });
}

const ciEnv = { OPTRAFLOW_API_KEY: KEY, OPTRAFLOW_WORKSPACE_ID: WS };

describe('optraflow CLI (e2e)', () => {
  it('runs a suite, polls by executionId, and exits 1 when tests fail', async () => {
    let polls = 0;
    handler = (req, res) => {
      if (req.method === 'POST' && req.url === '/v1/test-suites/execute')
        return send(res, 200, { executionId: 'exec-1', message: 'queued' });
      if (req.url === '/v1/cicd/test-suites/exec-1/executionstatus') {
        polls++;
        return send(res, 200, polls < 2
          ? { executionId: 'exec-1', name: 'Login', status: 'running' }
          : { executionId: 'exec-1', name: 'Login', status: 'completed', totalExecuted: 23, passedCount: 8, failedCount: 15, passedPercentage: 34.78260869565217 });
      }
      send(res, 404, {});
    };
    const r = await cli(['run', 'suite', 'suite-1', '--interval', '1s'], ciEnv);
    expect(r.code).toBe(1);
    expect(r.stdout).toContain('15 of 23 tests failed');
    expect(r.stdout).toContain('Passed');
    expect(r.stdout).toContain('8 (34.78%)');
    expect(r.stdout).toContain('Execution ID');
    expect(seen.every((s) => s.key === KEY && s.ws === WS)).toBe(true);
    expect(r.stderr + r.stdout).not.toContain(KEY);
  });

  it('exits 0 with JSON output when all tests pass', async () => {
    handler = (req, res) => {
      if (req.method === 'POST') return send(res, 200, { executionId: 'exec-2' });
      send(res, 200, { executionId: 'exec-2', name: 'Chain', status: 'completed', totalExecuted: 3, passedCount: 3, failedCount: 0 });
    };
    const r = await cli(['run', 'chain', 'chain-1', '-o', 'json'], ciEnv);
    expect(r.code).toBe(0);
    const out = JSON.parse(r.stdout);
    // Same JSON the status API returned.
    expect(out).toEqual({ executionId: 'exec-2', name: 'Chain', status: 'completed', totalExecuted: 3, passedCount: 3, failedCount: 0 });
    expect(seen[0]!.url).toBe('/v1/request-chains/execute');
  });

  it('--no-wait -o json prints the execute API response unchanged', async () => {
    const body = { executionId: 'f32adde8-4d35-496e-984f-158f61af475e', message: 'Test suite execution has been queued.' };
    handler = (_req, res) => send(res, 200, body);
    const r = await cli(['run', 'suite', 's1', '--no-wait', '-o', 'json'], ciEnv);
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout)).toEqual(body);
  });

  it('status -o json prints the status API response unchanged (suite and chain)', async () => {
    const body = {
      name: 'getBooking',
      executionId: 'f32adde8-4d35-496e-984f-158f61af475e',
      dateTime: '2026-12-11T12:27:35.876096Z',
      environmentName: '',
      status: 'completed',
      totalExecuted: 5,
      passedCount: 5,
      failedCount: 0,
      passedPercentage: 100,
      failedPercentage: 0,
    };
    handler = (_req, res) => send(res, 200, body);
    for (const kind of ['suite', 'chain']) {
      const r = await cli(['status', kind, body.executionId, '-o', 'json'], ciEnv);
      expect(r.code).toBe(0);
      expect(JSON.parse(r.stdout)).toEqual(body);
    }
    expect(seen.map((s) => s.url)).toEqual([
      `/v1/cicd/test-suites/${body.executionId}/executionstatus`,
      `/v1/cicd/request-chains/${body.executionId}/executionstatus`,
    ]);
  });

  it('--no-wait prints only the execution ID on stdout', async () => {
    handler = (_req, res) => send(res, 200, { executionId: 'exec-3' });
    const r = await cli(['run', 'suite', 's1', '--no-wait'], ciEnv);
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe('exec-3');
  });

  it('exits 3 on a bad key without leaking it', async () => {
    const r = await cli(['run', 'suite', 's1'], { OPTRAFLOW_API_KEY: 'wrong-key-0123456789', OPTRAFLOW_WORKSPACE_ID: WS });
    expect(r.code).toBe(3);
    expect(r.stderr).toContain('API key is invalid');
    expect(r.stderr).not.toContain('wrong-key-0123456789');
  });

  it('exits 4 on timeout', async () => {
    handler = (req, res) =>
      req.method === 'POST' ? send(res, 200, { executionId: 'exec-4' }) : send(res, 200, { executionId: 'exec-4', status: 'running' });
    const r = await cli(['run', 'suite', 's1', '--interval', '1s', '--timeout', '2s'], ciEnv);
    expect(r.code).toBe(4);
    expect(r.stderr).toContain('optraflow status suite exec-4');
  });

  it('login --with-key verifies with whoami, then whoami/logout work', async () => {
    handler = (req, res) => {
      if (req.url === '/v1/auth/whoami')
        return send(res, 200, {
          workspace: { id: WS, name: 'default workspace' },
          apiKey: { id: 'k1', last4: 'cdef', scopes: ['testsuite:execute', 'requestchain:execute', 'execution:read'], expiresAt: '2099-01-01T00:00:00Z' },
          plan: 'pro',
        });
      send(res, 404, {});
    };
    const login = await cli(['login', '--with-key', '--workspace', WS], {}, `${KEY}\n`);
    expect(login.code).toBe(0);
    expect(login.stderr).toContain('Logged in to workspace "default workspace"');

    const who = await cli(['whoami']);
    expect(who.code).toBe(0);
    expect(who.stdout).toContain('default workspace');
    expect(who.stdout).toContain('…cdef');
    expect(who.stdout).not.toContain(KEY);

    const out = await cli(['logout']);
    expect(out.code).toBe(0);
    expect((await cli(['whoami'])).code).toBe(3);
  });

  it('does not save anything when login fails', async () => {
    const r = await cli(['login', '--with-key', '--workspace', WS, '--profile', 'other', '--base-url', baseUrl], {}, 'bad-key-0123456789abc');
    expect(r.code).toBe(3);
    expect(r.stderr).toContain('Login failed: the API key is not valid');
    expect(r.stderr).toContain('https://optraflow.com/cicd-configuration');
    expect((await cli(['whoami', '--profile', 'other'])).code).toBe(3);
  });

  it('explains a wrong Workspace ID and an unreachable server', async () => {
    handler = (_req, res) => send(res, 403, { error: { code: 'workspace_mismatch', message: 'workspace mismatch' } });
    const wrongWs = await cli(['login', '--with-key', '--workspace', WS], {}, KEY);
    expect(wrongWs.code).toBe(3);
    expect(wrongWs.stderr).toContain(`this API key does not belong to workspace ${WS}`);

    const badFormat = await cli(['login', '--with-key', '--workspace', 'not-a-workspace'], {}, KEY);
    expect(badFormat.code).toBe(2);
    expect(badFormat.stderr).toContain('is not a valid Workspace ID');

    const offline = await cli(['login', '--with-key', '--workspace', WS], { OPTRAFLOW_BASE_URL: 'http://127.0.0.1:1' }, KEY);
    expect(offline.code).toBe(5);
    expect(offline.stderr).toContain('Login failed: could not connect to');
  }, 20_000);

  it('exits 2 on a malicious ID without calling the API', async () => {
    const r = await cli(['status', 'suite', '../../admin'], ciEnv);
    expect(r.code).toBe(2);
    expect(seen).toHaveLength(0);
  });
});
