export interface RateLimiterOptions {
  /** Max requests per second. Set <= 0 or Infinity to disable throttling. */
  requestsPerSecond?: number;
}

/**
 * Interval-based rate limiter with Retry-After backpressure support.
 */
export class RateLimiter {
  private readonly minIntervalMs: number;
  private nextAvailableAt = 0;

  constructor(options: RateLimiterOptions = {}) {
    const rps = options.requestsPerSecond ?? 0;
    this.minIntervalMs = rps > 0 && Number.isFinite(rps) ? Math.ceil(1000 / rps) : 0;
  }

  /**
   * Wait until the next request slot is available.
   */
  async acquire(isCancelled?: () => boolean | Promise<boolean>): Promise<void> {
    if (this.minIntervalMs <= 0 && this.nextAvailableAt <= Date.now()) {
      return;
    }

    const now = Date.now();
    const waitMs = Math.max(0, this.nextAvailableAt - now);
    this.nextAvailableAt = Math.max(now, this.nextAvailableAt) + this.minIntervalMs;

    if (waitMs > 0) {
      await this.sleepWithCancel(waitMs, isCancelled);
    }
  }

  /**
   * Apply server-requested cooldown (e.g. from HTTP 429 Retry-After header).
   */
  applyRetryAfter(retryAfterHeader?: string, fallbackMs = 1000): number {
    let delayMs = fallbackMs;
    if (retryAfterHeader) {
      const asSeconds = Number(retryAfterHeader);
      if (!Number.isNaN(asSeconds) && asSeconds >= 0) {
        delayMs = Math.min(asSeconds * 1000, 30000);
      } else {
        const parsedDate = Date.parse(retryAfterHeader);
        if (!Number.isNaN(parsedDate)) {
          delayMs = Math.min(Math.max(0, parsedDate - Date.now()), 30000);
        }
      }
    }

    const resumeAt = Date.now() + delayMs;
    if (resumeAt > this.nextAvailableAt) {
      this.nextAvailableAt = resumeAt;
    }
    return delayMs;
  }

  private async sleepWithCancel(
    ms: number,
    isCancelled?: () => boolean | Promise<boolean>
  ): Promise<void> {
    if (!isCancelled || ms <= 50) {
      await new Promise((r) => setTimeout(r, ms));
      return;
    }

    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if (await isCancelled()) return;
      const slice = Math.min(50, deadline - Date.now());
      if (slice > 0) {
        await new Promise((r) => setTimeout(r, slice));
      }
    }
  }
}

