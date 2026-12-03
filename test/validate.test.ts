import { describe, expect, it } from 'vitest';
import { normalizeBaseUrl } from '../src/config/profiles.js';
import { CliError } from '../src/core/errors.js';
import { assertApiKeyFormat, assertId, parseDuration } from '../src/core/validate.js';

describe('assertId', () => {
  it('accepts UUIDs and simple IDs', () => {
    expect(assertId('76fa9fbd-36fc-45cf-8496-0bc6d3090d5e', 'id')).toBe('76fa9fbd-36fc-45cf-8496-0bc6d3090d5e');
    expect(assertId(' abc_123 ', 'id')).toBe('abc_123');
  });
  it.each(['../etc', 'a/b', 'a?b=1', 'a#b', 'a b', '', 'x'.repeat(129), '%2e%2e'])('rejects %j', (v) => {
    expect(() => assertId(v, 'id')).toThrow(CliError);
  });
});

describe('parseDuration', () => {
  it.each([
    ['30s', 30_000],
    ['15m', 900_000],
    ['1h', 3_600_000],
    ['500ms', 500],
    ['10', 10_000],
    ['1.5m', 90_000],
  ])('%s → %d', (input, ms) => expect(parseDuration(input, '--t')).toBe(ms));
  it.each(['', 'abc', '-5s', '0', '5d'])('rejects %j', (v) => expect(() => parseDuration(v, '--t')).toThrow(CliError));
});

describe('normalizeBaseUrl', () => {
  it('strips trailing slash and /v1', () => {
    expect(normalizeBaseUrl('https://api.optraflow.com/v1/')).toBe('https://api.optraflow.com');
    expect(normalizeBaseUrl('https://api.optraflow.com')).toBe('https://api.optraflow.com');
    expect(normalizeBaseUrl('https://example.com/optraflow/v1')).toBe('https://example.com/optraflow');
  });
  it('allows http only for localhost', () => {
    expect(normalizeBaseUrl('http://localhost:8080')).toBe('http://localhost:8080');
    expect(normalizeBaseUrl('http://127.0.0.1:3000/v1')).toBe('http://127.0.0.1:3000');
    expect(() => normalizeBaseUrl('http://api.optraflow.com')).toThrow(/HTTPS/);
  });
  it.each(['ftp://x.com', 'https://user:pass@x.com', 'https://x.com?a=1', 'not a url'])('rejects %j', (v) => {
    expect(() => normalizeBaseUrl(v)).toThrow(CliError);
  });
});

describe('assertApiKeyFormat', () => {
  it('accepts a hex key', () => {
    expect(assertApiKeyFormat(` ${'a'.repeat(64)}\n`)).toBe('a'.repeat(64));
  });
  it.each(['short', 'has space in the middle of it', ''])('rejects %j', (v) => {
    expect(() => assertApiKeyFormat(v)).toThrow(CliError);
  });
});
