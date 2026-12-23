import { HttpResponseResult } from './http-client.js';

export interface RetryOptions {
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export interface RetryResult {
  response: HttpResponseResult;
  retryCount: number;
}

const TRANSIENT_STATUS_CODES = new Set([429, 502, 503, 504]);

/**
 * Retries transient HTTP/network failures (timeouts, 429, 502, 503, 504)
 * using exponential backoff while never masking 4xx validation or 500 server bugs.
 */
export class RetryHandler {
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;

  constructor(options: RetryOptions = {}) {
    this.maxRetries = Math.max(0, options.maxRetries ?? 0);
    this.baseDelayMs = Math.max(10, options.baseDelayMs ?? 500);
    this.maxDelayMs = Math.max(this.baseDelayMs, options.maxDelayMs ?? 10000);
  }

  isRetryable(response: HttpResponseResult): boolean {
    // Network / timeout error (statusCode === 0) or transient gateway/throttle status
    return response.statusCode === 0 || TRANSIENT_STATUS_CODES.has(response.statusCode);
  }

  async execute(
    fn: () => Promise<HttpResponseResult>,
    hooks?: {
      isCancelled?: () => boolean | Promise<boolean>;
      onRetry?: (attempt: number, delayMs: number, response: HttpResponseResult) => void;
    }
  ): Promise<RetryResult> {
    let attempt = 0;

    while (true) {
      const response = await fn();
      if (!this.isRetryable(response) || attempt >= this.maxRetries) {
        return { response, retryCount: attempt };
      }

      if (hooks?.isCancelled && (await hooks.isCancelled())) {
        return { response, retryCount: attempt };
      }

      attempt++;
      let delayMs = Math.min(this.baseDelayMs * Math.pow(2, attempt - 1), this.maxDelayMs);

      if (response.statusCode === 429 && response.headers['retry-after']) {
        const retryAfterSec = Number(response.headers['retry-after']);
        if (!Number.isNaN(retryAfterSec) && retryAfterSec >= 0) {
          delayMs = Math.min(retryAfterSec * 1000, this.maxDelayMs);
        }
      }

      hooks?.onRetry?.(attempt, delayMs, response);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

