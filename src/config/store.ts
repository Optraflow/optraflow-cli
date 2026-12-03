import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { CliError } from '../core/errors.js';
import { ExitCode } from '../core/exit-codes.js';

const ProfileConfigSchema = z.object({
  workspaceId: z.string(),
  workspaceName: z.string().optional(),
  keyLast4: z.string().optional(),
  storage: z.enum(['keychain', 'file']),
  baseUrl: z.string().optional(),
  savedAt: z.string().optional(),
});
export type ProfileConfig = z.infer<typeof ProfileConfigSchema>;

const ConfigFileSchema = z.object({
  version: z.literal(1),
  defaultProfile: z.string().optional(),
  profiles: z.record(z.string(), ProfileConfigSchema),
});
export type ConfigFile = z.infer<typeof ConfigFileSchema>;

const CredentialsFileSchema = z.object({
  version: z.literal(1),
  keys: z.record(z.string(), z.string()),
});
type CredentialsFile = z.infer<typeof CredentialsFileSchema>;

export function configDir(): string {
  if (process.env.OPTRAFLOW_CONFIG_DIR) return path.resolve(process.env.OPTRAFLOW_CONFIG_DIR);
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'optraflow');
  }
  const base = process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config');
  return path.join(base, 'optraflow');
}

export const configPath = (): string => path.join(configDir(), 'config.json');
export const credentialsPath = (): string => path.join(configDir(), 'credentials.json');

async function readJson<T>(file: string, schema: z.ZodType<T>): Promise<T | undefined> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw err;
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    data = undefined;
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new CliError(
      `The file ${file} is corrupted.`,
      ExitCode.Usage,
      'Delete it and run `optraflow login` again.',
    );
  }
  return parsed.data;
}

/** Atomic write with owner-only permissions (0700 dir, 0600 file). */
async function writeJsonSecure(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  await fs.rename(tmp, file);
  if (process.platform !== 'win32') await fs.chmod(file, 0o600);
}

export async function readConfig(): Promise<ConfigFile> {
  return (await readJson(configPath(), ConfigFileSchema)) ?? { version: 1, profiles: {} };
}

export async function writeConfig(config: ConfigFile): Promise<void> {
  await writeJsonSecure(configPath(), config);
}

export async function readCredentialsFile(): Promise<CredentialsFile> {
  const file = credentialsPath();
  const creds = await readJson(file, CredentialsFileSchema);
  if (creds && process.platform !== 'win32') {
    const { mode } = await fs.stat(file);
    if (mode & 0o077) {
      throw new CliError(
        `${file} can be read by other users (permissions ${(mode & 0o777).toString(8)}).`,
        ExitCode.Auth,
        `Fix it with: chmod 600 "${file}"`,
      );
    }
  }
  return creds ?? { version: 1, keys: {} };
}

export async function writeCredentialsFile(creds: CredentialsFile): Promise<void> {
  if (Object.keys(creds.keys).length === 0) {
    await fs.rm(credentialsPath(), { force: true });
    return;
  }
  await writeJsonSecure(credentialsPath(), creds);
}
