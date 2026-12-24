import type { LoadLatencyStats } from '@qawire/shared';

/**
 * O(1) bounded-memory log-linear latency histogram covering 0..60,000ms+
 * without ever retaining per-request latency arrays in RAM.
 */
export class LatencyHistogram {
  // Segments:
  // 0..500ms:    1ms buckets   -> 500 buckets (indices 0..499)
  // 500..2000ms: 5ms buckets   -> 300 buckets (indices 500..799)
  // 2000..10000: 25ms buckets  -> 320 buckets (indices 800..1119)
  // 10000..60000:100ms buckets -> 500 buckets (indices 1120..1619)
  // 60000ms+:    overflow      -> 1 bucket    (index 1620)
  private static readonly TOTAL_BUCKETS = 1621;
  private buckets = new Uint32Array(LatencyHistogram.TOTAL_BUCKETS);
  private count = 0;
  private sumMs = 0;
  private minMs = Number.POSITIVE_INFINITY;
  private maxMs = 0;

  private static bucketIndex(ms: number): number {
    const clamped = Math.max(0, ms);
    if (clamped < 500) return Math.floor(clamped);
    if (clamped < 2000) return 500 + Math.floor((clamped - 500) / 5);
    if (clamped < 10000) return 800 + Math.floor((clamped - 2000) / 25);
    if (clamped < 60000) return 1120 + Math.floor((clamped - 10000) / 100);
    return 1620;
  }

  private static bucketUpperBoundMs(idx: number): number {
    if (idx < 500) return idx + 1;
    if (idx < 800) return 500 + (idx - 500 + 1) * 5;
    if (idx < 1120) return 2000 + (idx - 800 + 1) * 25;
    if (idx < 1620) return 10000 + (idx - 1120 + 1) * 100;
    return 60000;
  }

  record(ms: number): void {
    const safeMs = Number.isFinite(ms) && ms >= 0 ? ms : 0;
    const idx = LatencyHistogram.bucketIndex(safeMs);
    this.buckets[idx]++;
    this.count++;
    this.sumMs += safeMs;
    if (safeMs < this.minMs) this.minMs = safeMs;
    if (safeMs > this.maxMs) this.maxMs = safeMs;
  }

  getCount(): number {
    return this.count;
  }

  percentile(p: number): number {
    if (this.count === 0) return 0;
    const clampedP = Math.min(100, Math.max(0, p));
    if (clampedP === 0) return Math.round(this.minMs * 100) / 100;
    if (clampedP === 100) return Math.round(this.maxMs * 100) / 100;

    const targetRank = Math.ceil((clampedP / 100) * this.count);
    let cumulative = 0;
    for (let i = 0; i < LatencyHistogram.TOTAL_BUCKETS; i++) {
      cumulative += this.buckets[i];
      if (cumulative >= targetRank) {
        const upper = i === 1620 ? this.maxMs : Math.min(this.maxMs, LatencyHistogram.bucketUpperBoundMs(i));
        return Math.round(upper * 100) / 100;
      }
    }
    return Math.round(this.maxMs * 100) / 100;
  }

  getStats(): LoadLatencyStats {
    if (this.count === 0) {
      return { minMs: 0, avgMs: 0, p50Ms: 0, p90Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
    }
    return {
      minMs: Math.round(this.minMs * 100) / 100,
      avgMs: Math.round((this.sumMs / this.count) * 100) / 100,
      p50Ms: this.percentile(50),
      p90Ms: this.percentile(90),
      p95Ms: this.percentile(95),
      p99Ms: this.percentile(99),
      maxMs: Math.round(this.maxMs * 100) / 100,
    };
  }

  reset(): void {
    this.buckets.fill(0);
    this.count = 0;
    this.sumMs = 0;
    this.minMs = Number.POSITIVE_INFINITY;
    this.maxMs = 0;
  }
}
