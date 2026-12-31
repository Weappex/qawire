import fs from 'fs';
import chalk from 'chalk';
import { WebSocketRunner } from '@qawire/core';
import type { WebSocketStep, WebSocketTestSpec } from '@qawire/shared';
import { assertCliFeature } from '../utils/license.js';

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

export async function wsCommand(
  url: string,
  opts: {
    send?: string;
    expect?: string;
    spec?: string;
    header?: string[];
    timeout?: string;
    json?: boolean;
  }
) {
  assertCliFeature(
    'protocols_studio',
    'gRPC & WebSocket/SignalR Studio',
    'Qawire Lifetime (one-time) or Pro Monthly/Annual (All-Access)'
  );
  let spec: WebSocketTestSpec;

  if (opts.spec) {
    const raw = JSON.parse(fs.readFileSync(opts.spec, 'utf8'));
    spec = { ...raw, url: url || raw.url };
  } else {
    const steps: WebSocketStep[] = [];
    if (opts.send !== undefined) {
      let payload: any = opts.send;
      try {
        payload = JSON.parse(opts.send);
      } catch {
        // Keep plain string
      }
      steps.push({ action: 'send', name: 'CLI Send', payload });
    }
    if (opts.expect !== undefined) {
      const eqIdx = opts.expect.indexOf('=');
      if (eqIdx > 0) {
        const path = opts.expect.slice(0, eqIdx).trim();
        const expectedRaw = opts.expect.slice(eqIdx + 1).trim();
        let expected: any = expectedRaw;
        try {
          expected = JSON.parse(expectedRaw);
        } catch {
          // Keep string
        }
        steps.push({
          action: 'expect',
          name: 'CLI Expect',
          timeoutMs: opts.timeout ? Number(opts.timeout) : 5000,
          assertions: [{ path, operator: 'equals', expected }],
        });
      } else {
        steps.push({
          action: 'expect',
          name: 'CLI Expect',
          timeoutMs: opts.timeout ? Number(opts.timeout) : 5000,
          assertions: [{ path: opts.expect.trim() || '$', operator: 'exists' }],
        });
      }
    }
    if (steps.length === 0) {
      steps.push({ action: 'ping', name: 'Ping check', timeoutMs: opts.timeout ? Number(opts.timeout) : 5000 });
    }
    steps.push({ action: 'disconnect', name: 'Close socket', expectedCloseCode: 1000 });

    spec = {
      url,
      headers: parseHeaders(opts.header),
      totalTimeoutMs: opts.timeout ? Number(opts.timeout) : 30000,
      steps,
    };
  }

  const runner = new WebSocketRunner();
  const res = await runner.execute(spec);

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    const badge = res.status === 'passed' ? chalk.green('PASSED') : chalk.red(res.status.toUpperCase());
    console.log(`\n${chalk.bold('WebSocket Test')} ${badge} (${res.durationMs}ms · handshake ${res.handshakeMs}ms)`);
    console.log(`URL: ${chalk.cyan(res.url)} | Frames: ↑${res.framesSent} ↓${res.framesReceived}`);
    for (const evt of res.events) {
      const dir = evt.direction === 'out' ? chalk.cyan('OUT ↑') : evt.direction === 'in' ? chalk.green('IN  ↓') : chalk.yellow('SYS •');
      console.log(`  [${evt.elapsedMs}ms] ${dir} ${evt.action} (${evt.byteSize} B)`);
    }
    if (res.error) {
      console.log(chalk.red(`Error: ${res.error}`));
    }
  }

  if (res.status !== 'passed') {
    process.exitCode = 1;
  }
}
