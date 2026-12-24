import chalk from 'chalk';
import { LoadRunner } from '@qawire/core';
import { assertCliLoadLimits } from '../utils/license.js';

function parseHeaders(items: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of items) {
    const idx = h.indexOf(':');
    if (idx > 0) {
      out[h.slice(0, idx).trim()] = h.slice(idx + 1).trim();
    }
  }
  return out;
}








export async function loadCommand(
  url: string,
  opts: {
    vus?: string;
    rps?: string;
    duration?: string;
    rampUp?: string;
    method?: string;
    body?: string;
    header?: string[];
    p95Max?: string;
    p99Max?: string;
    maxErrorRate?: string;
    minRps?: string;
    json?: boolean;
  }
) {
  const durationSec = Math.max(1, Number(opts.duration || 10));
  const rampUpSec = Math.max(0, Number(opts.rampUp || 0));
  const useRpsMode = Boolean(opts.rps);
  const targetVal = useRpsMode ? Number(opts.rps) : Number(opts.vus || 10);

  // Enforce Open-Core offline license limits before launching LoadRunner
  assertCliLoadLimits(useRpsMode ? 0 : targetVal, useRpsMode ? targetVal : 0);

  const stages =
    rampUpSec > 0
      ? [
        { durationSec: rampUpSec, target: targetVal, name: 'Ramp-up' },
        { durationSec, target: targetVal, name: 'Sustain' },
      ]
      : [{ durationSec, target: targetVal, name: 'Load' }];

  let body: any;
  if (opts.body) {
    try {
      body = JSON.parse(opts.body);
    } catch {
      body = opts.body;
    }
  }

  const thresholds: Record<string, number> = {};
  if (opts.p95Max) thresholds.maxP95Ms = Number(opts.p95Max);
  if (opts.p99Max) thresholds.maxP99Ms = Number(opts.p99Max);
  if (opts.maxErrorRate) thresholds.maxErrorRatePct = Number(opts.maxErrorRate);
  if (opts.minRps) thresholds.minRps = Number(opts.minRps);

  const runner = new LoadRunner();
  const res = await runner.run({
    config: {
      mode: useRpsMode ? 'constant_rps' : 'staged_vus',
      targetProtocol: 'http',
      stages,
      maxVus: useRpsMode ? Math.min(500, Math.max(20, targetVal)) : Math.min(500, targetVal),
      targets: [
        {
          protocol: 'http',
          method: (opts.method || 'GET').toUpperCase(),
          url,
          headers: parseHeaders(opts.header),
          ...(body !== undefined ? { body } : {}),
        },
      ],
    },
    thresholds: Object.keys(thresholds).length > 0 ? thresholds : undefined,
    onTick: (tick) => {
      if (!opts.json) {
        process.stdout.write(
          `\r[${tick.second}s] VUs=${tick.activeVus} RPS=${tick.rps} P95=${tick.p95Ms}ms Err=${tick.errorRatePct}%   `
        );
      }
    },
  });

  if (!opts.json) console.log('');

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    const badge = res.summary.passedThresholds ? chalk.green('PASSED') : chalk.red('THRESHOLD BREACHED');
    console.log(`\n${chalk.bold('Load Test')} ${badge} (${res.summary.durationMs}ms)`);
    console.log(
      `Requests: ${res.summary.totalRequests} (${res.summary.successfulRequests} ok, ${res.summary.failedRequests} err, ${res.summary.errorRatePct}%)`
    );
    console.log(
      `Throughput: avg ${res.summary.avgRps} req/s | peak ${res.summary.peakRps} req/s`
    );
    const l = res.summary.latency;
    console.log(
      `Latency (ms): min=${l.minMs} avg=${l.avgMs} p50=${l.p50Ms} p90=${l.p90Ms} p95=${l.p95Ms} p99=${l.p99Ms} max=${l.maxMs}`
    );
    for (const v of res.summary.thresholds) {
      const icon = v.passed ? chalk.green('✓') : chalk.red('✗');
      console.log(`  ${icon} ${v.metric}: ${v.actual}${v.unit} (target ${v.threshold}${v.unit})`);
    }
  }

  if (!res.summary.passedThresholds || res.status === 'failed') {
    process.exitCode = 1;
  }
}
