import { CliError } from '../core/errors.js';
import { ExitCode } from '../core/exit-codes.js';
import { CICD_CONFIG_URL } from '../core/links.js';
import { registerSecret } from '../core/redact.js';
import {
  type ProfileConfig,
  readConfig,
  readCredentialsFile,
  writeConfig,
  writeCredentialsFile,
} from '../config/store.js';
import { keychainDelete, keychainGet, keychainSet } from './keychain.js';

export type CredentialSource = 'env' | 'keychain' | 'file';

export interface ResolvedCredentials {
  apiKey: string;
  workspaceId: string;
  source: CredentialSource;
}

/**
 * Resolution order:
 *  1. OPTRAFLOW_API_KEY (+ OPTRAFLOW_WORKSPACE_ID) — for CI/CD
 *  2. Credentials saved by `optraflow login` for the profile
 */
export async function resolveCredentials(profile: string): Promise<ResolvedCredentials> {
  const envKey = process.env.OPTRAFLOW_API_KEY?.trim();
  const envWorkspace = process.env.OPTRAFLOW_WORKSPACE_ID?.trim();
  const config = await readConfig();
  const saved = config.profiles[profile];

  if (envKey) {
    registerSecret(envKey);
    const workspaceId = envWorkspace || saved?.workspaceId;
    if (!workspaceId) {
      throw new CliError(
        'OPTRAFLOW_API_KEY is set but OPTRAFLOW_WORKSPACE_ID is not.',
        ExitCode.Auth,
        'Set OPTRAFLOW_WORKSPACE_ID to your workspace ID.',
      );
    }
    return { apiKey: envKey, workspaceId, source: 'env' };
  }

  if (!saved) {
    throw new CliError(
      `Not logged in${profile === 'prod' ? '' : ` for profile "${profile}"`}.`,
      ExitCode.Auth,
      `Run \`optraflow login\`, or set OPTRAFLOW_API_KEY and OPTRAFLOW_WORKSPACE_ID. Get both at ${CICD_CONFIG_URL}`,
    );
  }

  const apiKey =
    saved.storage === 'keychain'
      ? await keychainGet(profile)
      : ((await readCredentialsFile()).keys[profile] ?? null);

  if (!apiKey) {
    throw new CliError(
      `The saved API key for profile "${profile}" could not be read.`,
      ExitCode.Auth,
      'Run `optraflow login` again.',
    );
  }
  registerSecret(apiKey);
  return { apiKey, workspaceId: envWorkspace || saved.workspaceId, source: saved.storage };
}

export async function saveCredentials(
  profile: string,
  apiKey: string,
  meta: Omit<ProfileConfig, 'storage' | 'savedAt'>,
): Promise<'keychain' | 'file'> {
  const creds = await readCredentialsFile();
  let storage: 'keychain' | 'file';

  if (await keychainSet(profile, apiKey)) {
    storage = 'keychain';
    if (profile in creds.keys) {
      delete creds.keys[profile];
      await writeCredentialsFile(creds);
    }
  } else {
    storage = 'file';
    creds.keys[profile] = apiKey;
    await writeCredentialsFile(creds);
  }

  const config = await readConfig();
  config.profiles[profile] = { ...meta, storage, savedAt: new Date().toISOString() };
  await writeConfig(config);
  return storage;
}

/** Remove saved credentials for a profile. Returns false if none were saved. */
export async function deleteCredentials(profile: string): Promise<boolean> {
  const config = await readConfig();
  const creds = await readCredentialsFile();
  const existed = profile in config.profiles || profile in creds.keys;

  await keychainDelete(profile);
  if (profile in creds.keys) {
    delete creds.keys[profile];
    await writeCredentialsFile(creds);
  }
  if (profile in config.profiles) {
    delete config.profiles[profile];
    if (config.defaultProfile === profile) delete config.defaultProfile;
    await writeConfig(config);
  }
  return existed;
}
