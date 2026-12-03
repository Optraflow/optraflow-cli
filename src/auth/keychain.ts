/**
 * OS keychain access (macOS Keychain, Windows Credential Manager, Linux
 * Secret Service). The native module is an optional dependency: if it is
 * missing or there is no keychain (e.g. headless Linux, containers), every
 * function returns false/null and the caller falls back to a 0600 file.
 */

const SERVICE = 'optraflow-cli';

interface KeyringEntry {
  setPassword(password: string): void;
  getPassword(): string | null | undefined;
  deletePassword(): boolean | void;
}

async function entry(profile: string): Promise<KeyringEntry | null> {
  if (process.env.OPTRAFLOW_NO_KEYCHAIN === '1') return null;
  try {
    const mod = (await import('@napi-rs/keyring')) as {
      Entry: new (service: string, account: string) => KeyringEntry;
    };
    return new mod.Entry(SERVICE, `profile:${profile}`);
  } catch {
    return null;
  }
}

export async function keychainSet(profile: string, secret: string): Promise<boolean> {
  const e = await entry(profile);
  if (!e) return false;
  try {
    e.setPassword(secret);
    return e.getPassword() === secret;
  } catch {
    return false;
  }
}

export async function keychainGet(profile: string): Promise<string | null> {
  const e = await entry(profile);
  if (!e) return null;
  try {
    return e.getPassword() ?? null;
  } catch {
    return null;
  }
}

export async function keychainDelete(profile: string): Promise<void> {
  const e = await entry(profile);
  if (!e) return;
  try {
    e.deletePassword();
  } catch {
    // Not present or keychain unavailable: nothing to delete.
  }
}
