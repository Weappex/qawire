import { Pool } from 'undici';
import type {
  LoadHttpTarget,
  LoadProfileConfig,
  LoadRunSummary,
  LoadTarget,
  LoadTelemetryTick,
  LoadThresholds,
  LoadThresholdVerdict,
} from '@qawire/shared';
import { LatencyHistogram } from './latency-histogram.js';
import { interpolateProtocolValue } from './protocol-assertions.js';
import { WebSocketRunner } from './websocket-runner.js';
import { GrpcRunner } from './grpc-runner.js';

const MAX_TIMESERIES_TICKS = 600;
const MAX_ERROR_BUCKETS = 30;

export interface LoadRunOptions {
  config: LoadProfileConfig;
  thresholds?: LoadThresholds;
  signal?: AbortSignal;
  onTick?: (tick: LoadTelemetryTick) => void;
}

export interface LoadRunExecutionResult {
  status: 'completed' | 'cancelled' | 'failed';
  summary: LoadRunSummary;
  timeseries: LoadTelemetryTick[];
}

interface WeightedTargetEntry {
  target: LoadTarget;
  cumulativeWeight: number;
}

function buildWeightedPicker(targets: LoadTarget[]): () => LoadTarget {
  const entries: WeightedTargetEntry[] = [];
  let sum = 0;
  for (const t of targets) {
    sum += t.weight && t.weight > 0 ? t.weight : 1;
    entries.push({ target: t, cumulativeWeight: sum });
  }
  return () => {
    if (entries.length === 1) return entries[0].target;
    const r = Math.random() * sum;
    for (const e of entries) {
      if (r <= e.cumulativeWeight) return e.target;
    }
    return entries[entries.length - 1].target;
  };
}

function computeTargetAtSecond(config: LoadProfileConfig, elapsedSec: number): number {
  let acc = 0;
  let prevTarget = config.stages[0]?.target ?? 1;
  for (let i = 0; i < config.stages.length; i++) {
    const stage = config.stages[i];
    const startSec = acc;
    const endSec = acc + stage.durationSec;
    if (elapsedSec < endSec) {
      if (i === 0) {
        // First stage: if target > 1 and duration > 1, ramp smoothly from max(1, floor(target/4)) or hold
        return stage.target;
      }
      const progress = Math.min(1, Math.max(0, (elapsedSec - startSec) / Math.max(1, stage.durationSec)));
      return Math.round(prevTarget + (stage.target - prevTarget) * progress);
    }
    acc = endSec;
    prevTarget = stage.target;
  }
  return prevTarget;
}

function extractHttpErrorSnippet(rawBuf: ArrayBuffer): string {
  if (!rawBuf || rawBuf.byteLength === 0) return '';
  try {
    const text = Buffer.from(rawBuf).toString('utf8').trim();
    if (!text) return '';
    if (text.startsWith('{') || text.startsWith('[')) {
      const parsed = JSON.parse(text);
      const candidate =
        parsed?.message ||
        parsed?.error?.message ||
        (typeof parsed?.error === 'string' ? parsed.error : undefined) ||
        parsed?.title ||
        parsed?.detail ||
        (Array.isArray(parsed?.errors) ? parsed.errors[0] : undefined);
      if (candidate) {
        return String(candidate).replace(/\s+/g, ' ').trim().slice(0, 90);
      }
    }
    return text.replace(/\s+/g, ' ').slice(0, 90);
  } catch {
    return '';
  }
}

export function evaluateLoadThresholds(
  summary: Omit<LoadRunSummary, 'thresholds' | 'passedThresholds'>,
  thresholds?: LoadThresholds
): { thresholds: LoadThresholdVerdict[]; passedThresholds: boolean } {
  const verdicts: LoadThresholdVerdict[] = [];

  if (thresholds?.maxP95Ms !== undefined) {
    verdicts.push({
      metric: 'P95 Latency',
      threshold: thresholds.maxP95Ms,
      actual: summary.latency.p95Ms,
      passed: summary.latency.p95Ms <= thresholds.maxP95Ms,
      unit: 'ms',
    });
  }
  if (thresholds?.maxP99Ms !== undefined) {
    verdicts.push({
      metric: 'P99 Latency',
      threshold: thresholds.maxP99Ms,
      actual: summary.latency.p99Ms,
      passed: summary.latency.p99Ms <= thresholds.maxP99Ms,
      unit: 'ms',
    });
  }
  if (thresholds?.maxErrorRatePct !== undefined) {
    verdicts.push({
      metric: 'Error Rate',
      threshold: thresholds.maxErrorRatePct,
      actual: summary.errorRatePct,
      passed: summary.errorRatePct <= thresholds.maxErrorRatePct,
      unit: '%',
    });
  }
  if (thresholds?.minRps !== undefined) {
    verdicts.push({
      metric: 'Average RPS',
      threshold: thresholds.minRps,
      actual: summary.avgRps,
      passed: summary.avgRps >= thresholds.minRps,
      unit: 'req/s',
    });
  }

  // Never silently pass green when 100% of HTTP requests returned non-2xx failures
  const hasZero2xxWarning = Array.isArray(summary.warnings) && summary.warnings.some((w) => w.includes('0% 2xx'));
  if (
    hasZero2xxWarning &&
    summary.totalRequests > 0 &&
    summary.failedRequests === summary.totalRequests &&
    thresholds?.maxErrorRatePct === undefined
  ) {
    verdicts.push({
      metric: '2xx Success Rate',
      threshold: 1,
      actual: 0,
      passed: false,
      unit: '%',
    });
  }

  return {
    thresholds: verdicts,
    passedThresholds: verdicts.every((v) => v.passed),
  };
}

export class LoadRunner {
  async run(options: LoadRunOptions): Promise<LoadRunExecutionResult> {
    const { config, thresholds, signal, onTick } = options;
    const startMs = Date.now();
    const totalDurationSec = config.stages.reduce((acc, s) => acc + s.durationSec, 0);
    const maxVus = Math.min(500, Math.max(1, config.maxVus ?? 50));
    const requestTimeoutMs = Math.min(60000, Math.max(100, config.requestTimeoutMs ?? 10000));
    const thinkTimeMs = Math.max(0, config.thinkTimeMs ?? 0);

    const pickTarget = buildWeightedPicker(config.targets);
    const pools = new Map<string, Pool>();
    const wsRunner = new WebSocketRunner();
    const grpcRunner = new GrpcRunner();

    const totalHist = new LatencyHistogram();
    const windowHist = new LatencyHistogram();
    const statusCodes: Record<string, number> = {};
    const errorCounts = new Map<string, number>();

    let totalRequests = 0;
    let successfulRequests = 0;
    let failedRequests = 0;
    let httpRequestCount = 0;
    let http2xxCount = 0;
    let totalBytes = 0;
    let windowRequests = 0;
    let windowBytes = 0;
    let peakRps = 0;
    let peakVus = 0;
    let activeVus = 0;

    const timeseries: LoadTelemetryTick[] = [];
    const runController = new AbortController();
    const onExternalAbort = () => runController.abort();
    if (signal) {
      if (signal.aborted) runController.abort();
      else signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    const getPool = (origin: string): Pool => {
      let pool = pools.get(origin);
      if (!pool) {
        pool = new Pool(origin, {
          connections: Math.min(maxVus, 256),
          pipelining: 1,
          keepAliveTimeout: 30000,
          headersTimeout: requestTimeoutMs,
          bodyTimeout: requestTimeoutMs,
          connect: {
            timeout: requestTimeoutMs,
            autoSelectFamily: true,
            autoSelectFamilyAttemptTimeout: Math.min(
              5000,
              Math.max(2500, Math.floor(requestTimeoutMs / 2))
            ),
          },
        });
        pools.set(origin, pool);
      }
      return pool;
    };

    const recordError = (label: string) => {
      const normalized = label.slice(0, 140);
      if (errorCounts.has(normalized)) {
        errorCounts.set(normalized, errorCounts.get(normalized)! + 1);
      } else if (errorCounts.size < MAX_ERROR_BUCKETS) {
        errorCounts.set(normalized, 1);
      } else {
        errorCounts.set('Other errors', (errorCounts.get('Other errors') || 0) + 1);
      }
    };

    const executeSingleIteration = async (): Promise<void> => {
      if (runController.signal.aborted) return;
      const target = pickTarget();
      const iterStart = performance.now();

      try {
        if (target.protocol === 'websocket') {
          const res = await wsRunner.execute(target.spec, runController.signal);
          const dur = performance.now() - iterStart;
          totalRequests++;
          windowRequests++;
          totalHist.record(dur);
          windowHist.record(dur);
          const bytes = res.events.reduce((s, e) => s + (e.byteSize || 0), 0);
          totalBytes += bytes;
          windowBytes += bytes;
          const codeKey = res.status === 'passed' ? 'WS_OK' : 'WS_FAIL';
          statusCodes[codeKey] = (statusCodes[codeKey] || 0) + 1;
          if (res.status === 'passed') {
            successfulRequests++;
          } else {
            failedRequests++;
            recordError(res.error || 'WebSocket assertion failed');
          }
          return;
        }

        if (target.protocol === 'grpc') {
          const res = await grpcRunner.execute(target.spec);
          const dur = performance.now() - iterStart;
          totalRequests++;
          windowRequests++;
          totalHist.record(dur);
          windowHist.record(dur);
          const bytes = Buffer.byteLength(JSON.stringify(res.messages || []));
          totalBytes += bytes;
          windowBytes += bytes;
          const codeKey = `gRPC_${res.grpcCode}`;
          statusCodes[codeKey] = (statusCodes[codeKey] || 0) + 1;
          if (res.status === 'passed') {
            successfulRequests++;
          } else {
            failedRequests++;
            recordError(res.error || res.grpcDetails || `gRPC ${res.grpcCodeName}`);
          }
          return;
        }

        // HTTP target via undici keep-alive Pool
        const httpTarget = target as LoadHttpTarget;
        const vars = config.variables || {};
        const resolvedUrl = String(interpolateProtocolValue(httpTarget.url, vars, vars));
        const parsed = new URL(resolvedUrl);
        const pool = getPool(parsed.origin);

        const mergedHeaders: Record<string, string> = {
          ...(interpolateProtocolValue(config.headers || {}, vars, vars) || {}),
          ...(interpolateProtocolValue(httpTarget.headers || {}, vars, vars) || {}),
        };

        let bodyStr: string | undefined;
        if (!['GET', 'HEAD', 'OPTIONS'].includes(httpTarget.method.toUpperCase())) {
          if (httpTarget.body !== undefined && httpTarget.body !== null) {
            const interpolatedBody = interpolateProtocolValue(httpTarget.body, vars, vars);
            bodyStr = typeof interpolatedBody === 'string' ? interpolatedBody : JSON.stringify(interpolatedBody);
          } else if (['POST', 'PUT', 'PATCH'].includes(httpTarget.method.toUpperCase())) {
            bodyStr = '{}';
          }
          if (bodyStr !== undefined && !Object.keys(mergedHeaders).some((k) => k.toLowerCase() === 'content-type')) {
            mergedHeaders['content-type'] = 'application/json';
          }
        }

        const res = await pool.request({
          path: `${parsed.pathname}${parsed.search}`,
          method: httpTarget.method as any,
          headers: mergedHeaders,
          body: bodyStr,
          signal: runController.signal,
        });

        const rawBuf = await res.body.arrayBuffer();
        const dur = performance.now() - iterStart;
        const bytes = rawBuf.byteLength;

        totalRequests++;
        windowRequests++;
        totalHist.record(dur);
        windowHist.record(dur);
        totalBytes += bytes;
        windowBytes += bytes;

        const codeKey = String(res.statusCode);
        statusCodes[codeKey] = (statusCodes[codeKey] || 0) + 1;
        httpRequestCount++;
        if (res.statusCode >= 200 && res.statusCode < 300) {
          http2xxCount++;
        }

        const expectedList =
          Array.isArray(httpTarget.expectedStatuses) && httpTarget.expectedStatuses.length > 0
            ? httpTarget.expectedStatuses
            : Array.isArray(httpTarget.expectedStatus)
              ? httpTarget.expectedStatus
              : httpTarget.expectedStatus !== undefined
                ? [httpTarget.expectedStatus]
                : null;
        const isOk = expectedList
          ? expectedList.includes(res.statusCode)
          : res.statusCode >= 200 && res.statusCode < 400;

        if (isOk) {
          successfulRequests++;
        } else {
          failedRequests++;
          const snippet = extractHttpErrorSnippet(rawBuf);
          recordError(snippet ? `HTTP ${res.statusCode}: ${snippet}` : `HTTP ${res.statusCode}`);
        }
      } catch (err: any) {
        if (runController.signal.aborted && err?.name === 'AbortError') {
          return;
        }
        const dur = performance.now() - iterStart;
        totalRequests++;
        windowRequests++;
        failedRequests++;
        totalHist.record(dur);
        windowHist.record(dur);
        statusCodes['NET_ERR'] = (statusCodes['NET_ERR'] || 0) + 1;
        recordError(err?.cause?.code || err?.code || err?.message || 'Request failed');
      }
    };

    const emitTick = (second: number) => {
      const wStats = windowHist.getStats();
      const rps = windowRequests;
      if (rps > peakRps) peakRps = rps;
      if (activeVus > peakVus) peakVus = activeVus;

      const tick: LoadTelemetryTick = {
        second,
        timestamp: new Date().toISOString(),
        activeVus,
        rps,
        totalRequests,
        totalErrors: failedRequests,
        errorRatePct: totalRequests > 0 ? Math.round((failedRequests / totalRequests) * 10000) / 100 : 0,
        avgMs: wStats.avgMs,
        p50Ms: wStats.p50Ms,
        p95Ms: wStats.p95Ms,
        p99Ms: wStats.p99Ms,
        bytesPerSec: windowBytes,
      };

      windowRequests = 0;
      windowBytes = 0;
      windowHist.reset();

      if (timeseries.length < MAX_TIMESERIES_TICKS) {
        timeseries.push(tick);
      }
      onTick?.(tick);
    };

    let currentSecond = 0;
    const ticker = setInterval(() => {
      currentSecond++;
      emitTick(currentSecond);
    }, 1000);

    try {
      const deadlineMs = startMs + totalDurationSec * 1000;
      const maxRpsCap = config.maxRps && config.maxRps > 0 ? config.maxRps : 0;
      let nextTokenTimeMs = performance.now();

      const acquireRpsSlot = async (): Promise<boolean> => {
        if (maxRpsCap <= 0) return !runController.signal.aborted && Date.now() < deadlineMs;
        const intervalMs = 1000 / maxRpsCap;
        const now = performance.now();
        const scheduled = Math.max(now, nextTokenTimeMs);
        nextTokenTimeMs = scheduled + intervalMs;
        const waitMs = scheduled - now;
        if (waitMs > 0) {
          if (Date.now() + waitMs >= deadlineMs) return false;
          await new Promise<void>((resolve) => {
            if (runController.signal.aborted) {
              resolve();
              return;
            }
            const t = setTimeout(() => {
              runController.signal.removeEventListener('abort', onAbort);
              resolve();
            }, waitMs);
            const onAbort = () => {
              clearTimeout(t);
              resolve();
            };
            runController.signal.addEventListener('abort', onAbort, { once: true });
          });
        }
        return !runController.signal.aborted && Date.now() < deadlineMs;
      };

      if (config.mode === 'staged_vus') {
        let desiredVus = 0;
        const workerPromises = new Set<Promise<void>>();
        let runningVus = 0;

        const spawnVu = () => {
          runningVus++;
          activeVus = runningVus;
          if (activeVus > peakVus) peakVus = activeVus;
          const p = (async () => {
            while (!runController.signal.aborted && Date.now() < deadlineMs && runningVus <= desiredVus) {
              if (!(await acquireRpsSlot())) break;
              await executeSingleIteration();
              if (thinkTimeMs > 0 && !runController.signal.aborted && Date.now() < deadlineMs) {
                await new Promise((r) => setTimeout(r, thinkTimeMs));
              }
            }
          })().finally(() => {
            runningVus--;
            activeVus = runningVus;
            workerPromises.delete(p);
          });
          workerPromises.add(p);
        };

        while (!runController.signal.aborted && Date.now() < deadlineMs) {
          const elapsedSec = (Date.now() - startMs) / 1000;
          desiredVus = Math.min(maxVus, Math.max(0, computeTargetAtSecond(config, elapsedSec)));
          while (runningVus < desiredVus && !runController.signal.aborted) {
            spawnVu();
          }
          await new Promise((r) => setTimeout(r, 100));
        }

        desiredVus = 0;
        await Promise.allSettled(Array.from(workerPromises));
      } else {
        // Constant Arrival Rate (RPS) mode
        const inFlight = new Set<Promise<void>>();
        let nextDispatchAt = performance.now();

        while (!runController.signal.aborted && Date.now() < deadlineMs) {
          const elapsedSec = (Date.now() - startMs) / 1000;
          const rawTargetRps = Math.max(1, computeTargetAtSecond(config, elapsedSec));
          const targetRps = maxRpsCap > 0 ? Math.min(rawTargetRps, maxRpsCap) : rawTargetRps;
          const intervalMs = 1000 / targetRps;
          const now = performance.now();

          if (now >= nextDispatchAt) {
            // Catch up bounded to avoid burst explosion
            nextDispatchAt = Math.max(now, nextDispatchAt + intervalMs);
            if (inFlight.size < maxVus) {
              activeVus = inFlight.size + 1;
              if (activeVus > peakVus) peakVus = activeVus;
              const p = executeSingleIteration().finally(() => {
                inFlight.delete(p);
                activeVus = inFlight.size;
              });
              inFlight.add(p);
            }
          } else {
            const sleepMs = Math.min(10, Math.max(1, nextDispatchAt - now));
            await new Promise((r) => setTimeout(r, sleepMs));
          }
        }

        await Promise.allSettled(Array.from(inFlight));
      }

      // Emit final flush tick if partial requests accumulated
      if (windowRequests > 0 || timeseries.length === 0) {
        emitTick(currentSecond + 1);
      }

      const durationMs = Math.max(1, Date.now() - startMs);
      const avgRps = Math.round((totalRequests / (durationMs / 1000)) * 100) / 100;
      const errorRatePct =
        totalRequests > 0 ? Math.round((failedRequests / totalRequests) * 10000) / 100 : 0;

      const warnings: string[] = [];
      const twoXxRatePct =
        httpRequestCount > 0 ? Math.round((http2xxCount / httpRequestCount) * 10000) / 100 : undefined;
      if (httpRequestCount > 0 && http2xxCount === 0 && thresholds?.warnOnZero2xx !== false) {
        warnings.push(
          '0% 2xx HTTP responses received (all requests returned non-2xx status codes). Verify authentication, base URL, or target expectedStatuses.'
        );
      }

      const baseSummary = {
        totalRequests,
        successfulRequests,
        failedRequests,
        errorRatePct,
        avgRps,
        peakRps: Math.max(peakRps, Math.round(avgRps)),
        totalBytes,
        bytesPerSec: Math.round(totalBytes / (durationMs / 1000)),
        peakVus,
        durationMs,
        latency: totalHist.getStats(),
        statusCodes,
        errorBuckets: Array.from(errorCounts.entries())
          .map(([error, count]) => ({ error, count }))
          .sort((a, b) => b.count - a.count),
        ...(twoXxRatePct !== undefined ? { twoXxRatePct } : {}),
        ...(warnings.length > 0 ? { warnings } : {}),
      };

      const { thresholds: verdicts, passedThresholds } = evaluateLoadThresholds(baseSummary, thresholds);
      const summary: LoadRunSummary = {
        ...baseSummary,
        thresholds: verdicts,
        passedThresholds,
      };

      return {
        status: runController.signal.aborted ? 'cancelled' : 'completed',
        summary,
        timeseries,
      };
    } catch (err: any) {
      recordError(err?.message || 'Load run failed');
      const durationMs = Math.max(1, Date.now() - startMs);
      const avgRps = Math.round((totalRequests / (durationMs / 1000)) * 100) / 100;
      const errorRatePct =
        totalRequests > 0 ? Math.round((failedRequests / totalRequests) * 10000) / 100 : 0;

      const baseSummary = {
        totalRequests,
        successfulRequests,
        failedRequests,
        errorRatePct,
        avgRps,
        peakRps,
        totalBytes,
        bytesPerSec: Math.round(totalBytes / (durationMs / 1000)),
        peakVus,
        durationMs,
        latency: totalHist.getStats(),
        statusCodes,
        errorBuckets: Array.from(errorCounts.entries()).map(([error, count]) => ({ error, count })),
      };
      const { thresholds: verdicts } = evaluateLoadThresholds(baseSummary, thresholds);

      return {
        status: runController.signal.aborted ? 'cancelled' : 'failed',
        summary: { ...baseSummary, thresholds: verdicts, passedThresholds: false },
        timeseries,
      };
    } finally {
      clearInterval(ticker);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
      await Promise.allSettled(Array.from(pools.values()).map((p) => p.close()));
    }
  }
}
