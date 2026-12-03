const secrets = new Set<string>();

/** Register a secret so it is masked anywhere the CLI prints text. */
export function registerSecret(secret: string | undefined): void {
  if (secret && secret.length >= 8) secrets.add(secret);
}

export function mask(secret: string): string {
  return `****${secret.slice(-4)}`;
}

export function redact(text: string): string {
  let out = text;
  for (const s of secrets) out = out.split(s).join(mask(s));
  return out;
}

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

/**
 * Make a string from the API safe to print: strips terminal control and
 * escape sequences (so a crafted test name can't rewrite the terminal) and
 * caps the length.
 */
export function sanitize(value: unknown, maxLength = 500): string {
  const text = String(value ?? '').replace(CONTROL_CHARS, '');
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

/** Test helper. */
export function clearSecrets(): void {
  secrets.clear();
}
