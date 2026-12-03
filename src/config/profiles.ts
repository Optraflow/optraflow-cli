import { CliError } from '../core/errors.js';
import { ExitCode } from '../core/exit-codes.js';

/** Built-in API hosts. The /v1 prefix is added by the client. */
export const BUILTIN_PROFILES: Readonly<Record<string, string>> = {
  prod: 'https://api.optraflow.com',
  dev: 'https://apibackenddev.onrender.com',
};

export const DEFAULT_PROFILE = 'prod';

const PROFILE_NAME = /^[a-z0-9][a-z0-9_-]{0,31}$/;

export function assertProfileName(name: string): string {
  if (!PROFILE_NAME.test(name)) {
    throw new CliError(
      `Invalid profile name "${name}". Use lowercase letters, numbers, "-" or "_" (max 32).`,
      ExitCode.Usage,
    );
  }
  return name;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Validate and normalise an API host. HTTPS is required, except for local
 * development servers. Strips trailing slashes and a trailing /v1.
 */
export function normalizeBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new CliError(`Invalid API URL: "${raw}".`, ExitCode.Usage);
  }
  if (url.username || url.password) {
    throw new CliError('The API URL must not contain credentials.', ExitCode.Usage);
  }
  if (url.search || url.hash) {
    throw new CliError('The API URL must not contain a query string or fragment.', ExitCode.Usage);
  }
  const isLocal = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) {
    throw new CliError(
      `Refusing to use "${url.protocol}//${url.host}": the API URL must use HTTPS.`,
      ExitCode.Usage,
      'Plain HTTP is only allowed for localhost.',
    );
  }
  const path = url.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
  return `${url.protocol}//${url.host}${path}`;
}
