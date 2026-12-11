import type { z } from 'zod';
import { ApiError, CliError } from '../core/errors.js';
import { ExitCode } from '../core/exit-codes.js';
import { sleep } from '../core/sleep.js';
import { assertId } from '../core/validate.js';
import { type Logger, silentLogger } from '../output/logger.js';
import { VERSION } from '../version.js';
import {
  type ExecuteResponse,
  ExecuteResponseSchema,
  type ExecutionStatus,
  ExecutionStatusSchema,
  type WhoAmI,
  WhoAmISchema,
} from './schemas.js';

export type ExecutionKind = 'suite' | 'chain';

export const API_PREFIX = '/v1';

export interface ClientOptions {
  /** Host without the /v1 prefix, e.g. https://api.optraflow.com */
  baseUrl: string;
  apiKey: string;
  workspaceId: string;
  /** Per-request timeout. Default 30s. */
  timeoutMs?: number;
  /** Retries for retriable failures. Default 3. */
  maxRetries?: number;
  logger?: Logger;
  /** Injectable for tests. */
  fetchImpl?: typeof fetch;
}

interface RequestOptions {
  body?: unknown;
  /**
   * Safe to repeat? GETs are. Execute POSTs are NOT: retrying after an
   * ambiguous failure could start the same suite twice, so they are only
   * retried on 429 (the server explicitly did not process the request).
   */
  idempotent: boolean;
  signal?: AbortSignal | undefined;
}

export class OptraflowClient {
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly logger: Logger;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: ClientOptions) {
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxRetries = options.maxRetries ?? 3;
    this.logger = options.logger ?? silentLogger;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  async whoami(signal?: AbortSignal): Promise<WhoAmI> {
    return this.request('GET', '/auth/whoami', WhoAmISchema, { idempotent: true, signal });
  }

  async execute(kind: ExecutionKind, id: string, signal?: AbortSignal): Promise<ExecuteResponse> {
    const safeId = assertId(id, kind === 'suite' ? 'test suite ID' : 'request chain ID');
    const path = kind === 'suite' ? '/test-suites/execute' : '/request-chains/execute';
    const body = kind === 'suite' ? { testSuiteId: safeId } : { requestChainId: safeId };
    return this.request('POST', path, ExecuteResponseSchema, { body, idempotent: false, signal });
  }

  async getExecutionStatus(
    kind: ExecutionKind,
    executionId: string,
    signal?: AbortSignal,
  ): Promise<ExecutionStatus> {
    const safeId = encodeURIComponent(assertId(executionId, 'execution ID'));
    const segment = kind === 'suite' ? 'test-suites' : 'request-chains';
    const status = await this.request('GET', `/cicd/${segment}/${safeId}/executionstatus`, ExecutionStatusSchema, {
      idempotent: true,
      signal,
    });
    // Guard against the server answering for a different run (e.g. the
    // latest run of the suite instead of the execution we asked about).
    if (status.executionId.toLowerCase() !== executionId.trim().toLowerCase()) {
      throw new CliError(
        `The status API returned execution ${status.executionId}, but ${executionId} was requested.`,
        ExitCode.Network,
        'This is a server-side issue with the execution status endpoint. Report it with this message.',
      );
    }
    return status;
  }

  private async request<S extends z.ZodType>(
    method: 'GET' | 'POST',
    path: string,
    schema: S,
    opts: RequestOptions,
  ): Promise<z.infer<S>> {
    const url = `${this.options.baseUrl}${API_PREFIX}${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': `optraflow-cli/${VERSION} node/${process.versions.node} ${process.platform}`,
      'X-API-Key': this.options.apiKey,
      'X-Workspace-ID': this.options.workspaceId,
    };
    let payload: string | undefined;
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(opts.body);
    }

    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      const timeout = withTimeout(this.timeoutMs, opts.signal);
      let status: number;
      let text: string;
      let retryAfter: string | null;

      try {
        const res = await this.fetchImpl(url, {
          method,
          headers,
          body: payload,
          // Never follow redirects: fetch keeps custom headers like X-API-Key
          // on cross-origin redirects, which would leak the key.
          redirect: 'error',
          signal: timeout.signal,
        });
        status = res.status;
        retryAfter = res.headers.get('retry-after');
        text = await res.text();
      } catch (err) {
        if (opts.signal?.aborted) throw opts.signal.reason ?? err;
        const timedOut = timeout.signal.aborted;
        const reason = timedOut
          ? `request timed out after ${Math.round(this.timeoutMs / 1000)}s`
          : describeNetworkError(err);
        if (opts.idempotent && attempt < this.maxRetries) {
          const wait = backoff(attempt);
          this.logger.debug(`${method} ${path} failed (${reason}); retry ${attempt + 1} in ${wait}ms`);
          await sleep(wait, opts.signal);
          continue;
        }
        throw new CliError(
          `Could not reach the OptraFlow API at ${this.options.baseUrl} (${reason}).`,
          ExitCode.Network,
          method === 'POST'
            ? 'The run may or may not have started. Check the Executions page before retrying.'
            : 'Check your network connection and try again.',
        );
      } finally {
        timeout.cleanup();
      }

      this.logger.debug(`${method} ${path} → ${status} (${Date.now() - started}ms)`);

      if (status >= 200 && status < 300) {
        const parsed = schema.safeParse(parseJson(text));
        if (!parsed.success) {
          this.logger.debug(`Response validation failed: ${parsed.error.message}`);
          throw new CliError(
            'Received an unexpected response from the OptraFlow API.',
            ExitCode.Network,
            'Update the CLI (npm i -g @optraflow/cli@latest). If it persists, run with --verbose and report it.',
          );
        }
        return parsed.data;
      }

      const retriable = status === 429 || (opts.idempotent && status >= 500);
      if (retriable && attempt < this.maxRetries) {
        const wait = parseRetryAfter(retryAfter) ?? backoff(attempt);
        this.logger.debug(`${method} ${path} got ${status}; retry ${attempt + 1} in ${wait}ms`);
        await sleep(wait, opts.signal);
        continue;
      }

      throw toApiError(status, text);
    }
  }
}

function withTimeout(ms: number, outer?: AbortSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('timeout')), ms);
  const onAbort = () => controller.abort(outer?.reason);
  if (outer) {
    if (outer.aborted) controller.abort(outer.reason);
    else outer.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onAbort);
    },
  };
}

export function backoff(attempt: number): number {
  return Math.min(1000 * 2 ** attempt, 8000) + Math.floor(Math.random() * 250);
}

export function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 60_000);
  const date = Date.parse(value);
  if (Number.isNaN(date)) return undefined;
  return Math.min(Math.max(date - Date.now(), 0), 60_000);
}

function parseJson(text: string): unknown {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function describeNetworkError(err: unknown): string {
  if (err instanceof Error) {
    const cause = (err as Error & { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message) return cause.message;
    return err.message;
  }
  return String(err);
}

const STATUS_MESSAGES: Record<number, string> = {
  400: 'The request was rejected as invalid.',
  401: 'Authentication failed.',
  403: 'Access denied.',
  404: 'Not found.',
  429: 'Rate limit exceeded.',
};

export function toApiError(status: number, text: string): ApiError {
  const body = parseJson(text);
  const obj = isRecord(body) ? body : {};
  const err = isRecord(obj.error) ? obj.error : obj;
  const code = typeof err.code === 'string' ? err.code : undefined;
  const message =
    (typeof err.message === 'string' && err.message) ||
    (typeof obj.error === 'string' && obj.error) ||
    (typeof obj.message === 'string' && obj.message) ||
    STATUS_MESSAGES[status] ||
    `Request failed with HTTP ${status}.`;
  const requestId = typeof err.requestId === 'string' ? err.requestId : undefined;
  return new ApiError(status, code, message, requestId);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
