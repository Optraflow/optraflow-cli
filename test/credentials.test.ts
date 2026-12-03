import { mkdtemp, rm, stat, readFile, chmod } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteCredentials, resolveCredentials, saveCredentials } from '../src/auth/credentials.js';
import { credentialsPath } from '../src/config/store.js';
import { ExitCode } from '../src/core/exit-codes.js';

const KEY = 'secret-key-0123456789abcdef';
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'optraflow-test-'));
  vi.stubEnv('OPTRAFLOW_CONFIG_DIR', dir);
  vi.stubEnv('OPTRAFLOW_NO_KEYCHAIN', '1');
  vi.stubEnv('OPTRAFLOW_API_KEY', '');
  vi.stubEnv('OPTRAFLOW_WORKSPACE_ID', '');
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('credentials', () => {
  it('saves to an owner-only file when no keychain is available, and reads it back', async () => {
    const storage = await saveCredentials('prod', KEY, { workspaceId: 'ws-1', keyLast4: 'cdef' });
    expect(storage).toBe('file');
    if (process.platform !== 'win32') {
      expect((await stat(credentialsPath())).mode & 0o777).toBe(0o600);
      expect((await stat(dir)).mode & 0o077).toBe(0);
    }
    // The key must never be written to config.json.
    expect(await readFile(path.join(dir, 'config.json'), 'utf8')).not.toContain(KEY);
    await expect(resolveCredentials('prod')).resolves.toEqual({ apiKey: KEY, workspaceId: 'ws-1', source: 'file' });
  });

  it('prefers environment variables', async () => {
    vi.stubEnv('OPTRAFLOW_API_KEY', 'env-key-0123456789');
    vi.stubEnv('OPTRAFLOW_WORKSPACE_ID', 'ws-env');
    await expect(resolveCredentials('prod')).resolves.toEqual({
      apiKey: 'env-key-0123456789',
      workspaceId: 'ws-env',
      source: 'env',
    });
  });

  it('requires a workspace ID with an env key', async () => {
    vi.stubEnv('OPTRAFLOW_API_KEY', 'env-key-0123456789');
    await expect(resolveCredentials('prod')).rejects.toMatchObject({ exitCode: ExitCode.Auth });
  });

  it('errors clearly when not logged in', async () => {
    await expect(resolveCredentials('dev')).rejects.toMatchObject({ exitCode: ExitCode.Auth });
  });

  it.skipIf(process.platform === 'win32')('refuses a credentials file readable by others', async () => {
    await saveCredentials('prod', KEY, { workspaceId: 'ws-1' });
    await chmod(credentialsPath(), 0o644);
    await expect(resolveCredentials('prod')).rejects.toMatchObject({ exitCode: ExitCode.Auth });
  });

  it('logout removes the key', async () => {
    await saveCredentials('prod', KEY, { workspaceId: 'ws-1' });
    expect(await deleteCredentials('prod')).toBe(true);
    await expect(resolveCredentials('prod')).rejects.toMatchObject({ exitCode: ExitCode.Auth });
    expect(await deleteCredentials('prod')).toBe(false);
  });
});
