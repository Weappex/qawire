import fs from 'fs';
import chalk from 'chalk';
import { GrpcRunner, ProtoParser } from '@qawire/core';
import { assertCliFeature } from '../utils/license.js';

function parseMeta(items: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of items) {
    const idx = m.indexOf(':');
    if (idx > 0) {
      out[m.slice(0, idx).trim()] = m.slice(idx + 1).trim();
    }
  }
  return out;
}

export async function grpcCommand(
  target: string,
  serviceMethod: string | undefined,
  opts: {
    proto?: string;
    reflect?: boolean;
    data?: string;
    meta?: string[];
    tls?: boolean;
    expectCode?: string;
    list?: boolean;
    json?: boolean;
  }
) {
  assertCliFeature(
    'protocols_studio',
    'gRPC & WebSocket/SignalR Studio',
    'Qawire Lifetime (one-time) or Pro Monthly/Annual (All-Access)'
  );
  const metadata = parseMeta(opts.meta);

  if (opts.list || !serviceMethod) {
    const parser = new ProtoParser();
    const services = await parser.inspect({
      protoPath: opts.proto,
      useReflection: opts.reflect || !opts.proto,
      target,
      tls: Boolean(opts.tls),
      metadata,
    });

    if (opts.json) {
      console.log(JSON.stringify(services, null, 2));
      return;
    }

    console.log(chalk.bold(`\ngRPC Services on ${target}:`));
    for (const svc of services) {
      console.log(`  ${chalk.cyan(svc.fullName)}`);
      for (const m of svc.methods) {
        console.log(`    - ${m.name} (${chalk.yellow(m.callType)}) : ${m.requestType} -> ${m.responseType}`);
      }
    }
    return;
  }

  const slashIdx = serviceMethod.lastIndexOf('/');
  if (slashIdx <= 0) {
    throw new Error('serviceMethod must be formatted as <package.Service/Method>');
  }
  const service = serviceMethod.slice(0, slashIdx);
  const method = serviceMethod.slice(slashIdx + 1);
  const parsedData = opts.data ? JSON.parse(opts.data) : {};

  const runner = new GrpcRunner();
  const res = await runner.execute({
    target,
    service,
    method,
    protoPath: opts.proto,
    useReflection: Boolean(opts.reflect || !opts.proto),
    tls: Boolean(opts.tls),
    metadata,
    expectedCode: opts.expectCode !== undefined ? Number(opts.expectCode) : 0,
    ...(Array.isArray(parsedData) ? { requests: parsedData } : { request: parsedData }),
  });

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    const badge = res.status === 'passed' ? chalk.green('PASSED') : chalk.red(res.status.toUpperCase());
    console.log(
      `\n${chalk.bold('gRPC Call')} ${badge} — ${res.grpcCode} ${res.grpcCodeName} (${res.durationMs}ms)`
    );
    console.log(JSON.stringify(res.messages, null, 2));
    if (res.error || res.grpcDetails) {
      console.log(chalk.red(`Details: ${res.error || res.grpcDetails}`));
    }
  }

  if (res.status !== 'passed') {
    process.exitCode = 1;
  }
}
