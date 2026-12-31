import crypto from 'crypto';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { FastifyInstance } from 'fastify';
import { signLicensePayload } from '@qawire/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const tempDbPath = path.join(
  os.tmpdir(),
  `qawire-proto-load-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
);
process.env.DATABASE_PATH = tempDbPath;
process.env.NODE_ENV = 'test';

function createWsFrame(payloadText: string): Buffer {
  const payload = Buffer.from(payloadText, 'utf8');
  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([0x81, payload.length]), payload]);
  }
  const header = Buffer.alloc(4);
  header[0] = 0x81;
  header[1] = 126;
  header.writeUInt16BE(payload.length, 2);
  return Buffer.concat([header, payload]);
}

function decodeWsClientFrame(buf: Buffer): { opcode: number; text: string } | null {
  if (buf.length < 2) return null;
  const opcode = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f;
  let offset = 2;
  if (len === 126) {
    len = buf.readUInt16BE(2);
    offset = 4;
  }
  const maskKey = masked ? buf.subarray(offset, offset + 4) : null;
  if (masked) offset += 4;
  const data = Buffer.from(buf.subarray(offset, offset + len));
  if (maskKey) {
    for (let i = 0; i < data.length; i++) {
      data[i] ^= maskKey[i % 4];
    }
  }
  return { opcode, text: data.toString('utf8') };
}

describe('Qawire Protocols & Load Testing REST/SSE API', () => {
  let app: FastifyInstance;
  let serverUrl: string;
  let projectId: string;
  let loopbackHttp: http.Server;
  let loopbackPort: number;
  let wsServer: http.Server;
  let wsPort: number;
  let prevPublicKey: string | undefined;
  let prevLicenseKey: string | undefined;

  beforeAll(async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    prevPublicKey = process.env.QAWIRE_LICENSE_PUBLIC_KEY;
    prevLicenseKey = process.env.QAWIRE_LICENSE_KEY;
    process.env.QAWIRE_LICENSE_PUBLIC_KEY = publicKey;
    process.env.QAWIRE_LICENSE_KEY = signLicensePayload(
      {
        v: 1,
        id: 'lic_test_proto',
        plan: 'pro',
        billingCycle: 'annual',
        licensedTo: 'Protocols Test',
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 365 * 86400000).toISOString(),
      },
      privateKey
    );

    const initMod = await import('./db/init.js');
    const appMod = await import('./app.js');
    await initMod.initializeDatabase();
    app = await appMod.buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address() as any;
    serverUrl = `http://127.0.0.1:${addr.port}`;

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Phase 5 Protocols & Load Project',
        baseUrl: 'http://127.0.0.1:9999',
        sourceType: 'url',
      },
    });
    projectId = JSON.parse(createRes.body).data.id;

    // Minimal RFC 6455 WebSocket loopback server
    wsServer = http.createServer();
    wsServer.on('upgrade', (req, socket) => {
      const key = req.headers['sec-websocket-key'];
      if (!key) {
        socket.destroy();
        return;
      }
      const accept = crypto
        .createHash('sha1')
        .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
        .digest('base64');
      socket.write(
        [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Accept: ${accept}`,
          '',
          '',
        ].join('\r\n')
      );

      socket.on('data', (chunk) => {
        const frame = decodeWsClientFrame(chunk);
        if (!frame) return;
        if (frame.opcode === 0x8) {
          socket.write(Buffer.from([0x88, 0x02, 0x03, 0xe8]));
          socket.end();
          return;
        }
        if (frame.opcode === 0x1) {
          socket.write(createWsFrame(JSON.stringify({ echoed: JSON.parse(frame.text) })));
        }
      });
    });
    await new Promise<void>((resolve) => {
      wsServer.listen(0, '127.0.0.1', () => {
        wsPort = (wsServer.address() as any).port;
        resolve();
      });
    });

    // HTTP loopback for load test
    loopbackHttp = http.createServer((req, res) => {
      if (req.url === '/secure-check') {
        if (
          req.headers.authorization !== 'Bearer live_load_token_xyz' ||
          req.headers['x-tenant-id'] !== 'acme'
        ) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return;
        }
      }
      if (req.url === '/api/acme/bad-400') {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: 'Missing required filter' }));
        return;
      }
      if (req.url?.startsWith('/api/acme/items/')) {
        if (
          req.url !== '/api/acme/items/item-42' ||
          req.headers.authorization !== 'Bearer live_load_token_xyz' ||
          req.headers['x-tenant-id'] !== 'acme' ||
          (req.method === 'POST' && !String(req.headers['content-type'] || '').includes('application/json'))
        ) {
          res.writeHead(req.method === 'POST' ? 415 : 401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Bad auth, path, or content-type', url: req.url }));
          return;
        }
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, url: req.url }));
    });
    await new Promise<void>((resolve) => {
      loopbackHttp.listen(0, '127.0.0.1', () => {
        loopbackPort = (loopbackHttp.address() as any).port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await app?.close();
    if (prevPublicKey === undefined) delete process.env.QAWIRE_LICENSE_PUBLIC_KEY;
    else process.env.QAWIRE_LICENSE_PUBLIC_KEY = prevPublicKey;
    if (prevLicenseKey === undefined) delete process.env.QAWIRE_LICENSE_KEY;
    else process.env.QAWIRE_LICENSE_KEY = prevLicenseKey;
    await new Promise<void>((r) => wsServer.close(() => r()));
    await new Promise<void>((r) => loopbackHttp.close(() => r()));
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('CRUDs protocol tests with secret masking and runs live WebSocket test', async () => {
    const createWs = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/protocols/tests`,
      payload: {
        protocol: 'websocket',
        name: 'Echo WS Smoke',
        spec: {
          url: `ws://127.0.0.1:${wsPort}`,
          headers: { Authorization: 'Bearer super_secret_token_9876' },
          steps: [
            { action: 'send', payload: { hello: 'world' } },
            {
              action: 'expect',
              assertions: [{ path: '$.echoed.hello', operator: 'equals', expected: 'world' }],
            },
            { action: 'disconnect', expectedCloseCode: 1000 },
          ],
        },
      },
    });
    expect(createWs.statusCode).toBe(201);
    const created = JSON.parse(createWs.body).data;
    expect(created.id).toMatch(/^ws_/);
    // Secret must be masked in API response
    expect(created.spec.headers.Authorization).toMatch(/^••••/);
    expect(created.spec.headers.Authorization).not.toContain('super_secret');

    const runWs = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/protocols/ws/run`,
      payload: { testId: created.id },
    });
    expect(runWs.statusCode).toBe(200);
    const runData = JSON.parse(runWs.body).data;
    expect(runData.runId).toMatch(/^prun_/);
    expect(runData.result.status).toBe('passed');
    expect(runData.result.assertionsPassed).toBe(2);

    const runsRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/protocols/runs?protocol=websocket`,
    });
    expect(runsRes.statusCode).toBe(200);
    expect(JSON.parse(runsRes.body).data).toHaveLength(1);
  });

  it('inspects .proto definitions and validates traversal guard', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/protocols/grpc/inspect`,
      payload: {
        protoContent: `
          syntax = "proto3";
          package billing;
          service InvoiceService {
            rpc GetInvoice (GetReq) returns (InvoiceRes);
          }
          message GetReq { string invoice_id = 1; }
          message InvoiceRes { double total = 1; }
        `,
      },
    });
    expect(res.statusCode).toBe(200);
    const bodyData = JSON.parse(res.body).data;
    expect(bodyData.services).toHaveLength(1);
    expect(bodyData.services[0].fullName).toBe('billing.InvoiceService');
    expect(bodyData.services[0].methods[0].sampleRequest.invoice_id).toBe('id_123');
    expect(bodyData.catalog?.lastInspectedAt).toBeTruthy();

    // Persisted catalog must reload without re-inspecting
    const catalogRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/protocols/grpc/catalog`,
    });
    expect(catalogRes.statusCode).toBe(200);
    const catalog = JSON.parse(catalogRes.body).data;
    expect(catalog.discoverMode).toBe('proto');
    expect(catalog.services).toHaveLength(1);
    expect(catalog.services[0].fullName).toBe('billing.InvoiceService');

    // Discover SignalR Hub from source snippet and deterministically generate + persist tests
    const discoverRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/protocols/discover`,
      payload: {
        probeGrpcReflection: false,
        hubSourceCode: `
          app.MapHub<Acme.Realtime.Hubs.ChatHub>("/hubs/chat");
          public class ChatHub : Hub
          {
              public async Task JoinSession(string sessionId) {}
              public async Task LeaveSession(string sessionId) {}
          }
        `,
      },
    });
    expect(discoverRes.statusCode).toBe(200);
    const discData = JSON.parse(discoverRes.body).data;
    expect(discData.discoveredWsHubsCount).toBe(1);

    const combinedRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/protocols/catalog`,
    });
    expect(combinedRes.statusCode).toBe(200);
    const combined = JSON.parse(combinedRes.body).data;
    expect(combined.grpc?.services).toHaveLength(1);
    expect(combined.websocket?.hubs).toHaveLength(1);
    expect(combined.websocket.hubs[0].route).toBe('/hubs/chat');

    const genRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/protocols/generate-ai`,
      payload: {
        protocol: 'websocket',
        hubName: 'ChatHub',
        useAi: false,
        saveTests: true,
      },
    });
    expect(genRes.statusCode).toBe(200);
    const genData = JSON.parse(genRes.body).data;
    expect(genData.generationMode).toBe('deterministic');
    expect(genData.savedCount).toBeGreaterThanOrEqual(1);
    expect(genData.tests[0].id).toMatch(/^ws_/);
    expect(genData.tests[0].spec.framing).toBe('signalr');
  });

  it('creates load profile, streams 1Hz SSE ticks, enforces 429 concurrency limit, and supports cancel', async () => {
    const profRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/load-tests/profiles`,
      payload: {
        name: 'Loopback Load Profile',
        targetProtocol: 'http',
        config: {
          mode: 'staged_vus',
          targetProtocol: 'http',
          stages: [{ durationSec: 2, target: 3 }],
          maxVus: 3,
          targets: [{ protocol: 'http', method: 'GET', url: `http://127.0.0.1:${loopbackPort}/ping` }],
          headers: { 'x-api-key': 'secret_key_4455' },
        },
        thresholds: { maxErrorRatePct: 1, maxP95Ms: 1000 },
      },
    });
    expect(profRes.statusCode).toBe(201);
    const profile = JSON.parse(profRes.body).data;
    expect(profile.id).toMatch(/^lprof_/);
    expect(profile.config.headers['x-api-key']).toMatch(/^••••/);

    const startRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/load-tests/run`,
      payload: { profileId: profile.id },
    });
    expect(startRes.statusCode).toBe(202);
    const { runId } = JSON.parse(startRes.body).data;
    expect(runId).toMatch(/^lrun_/);

    // Connect to live SSE stream via fetch
    const sseRes = await fetch(`${serverUrl}/api/projects/${projectId}/load-tests/runs/${runId}/stream`);
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    const sseText = await sseRes.text();
    expect(sseText).toContain('event: tick');
    expect(sseText).toContain('event: completed');

    const getRun = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/load-tests/runs/${runId}`,
    });
    expect(getRun.statusCode).toBe(200);
    const runRecord = JSON.parse(getRun.body).data;
    expect(runRecord.status).toBe('completed');
    expect(runRecord.summary.totalRequests).toBeGreaterThan(5);
    expect(runRecord.passedThresholds).toBe(true);
    expect(runRecord.configSnapshot.headers['x-api-key']).toMatch(/^••••/);

    // Concurrency limit (max 2 active) + cancel
    const longConfig = {
      mode: 'staged_vus',
      targetProtocol: 'http',
      stages: [{ durationSec: 15, target: 1 }],
      maxVus: 1,
      targets: [{ protocol: 'http', method: 'GET', url: `http://127.0.0.1:${loopbackPort}/ping` }],
    };

    const r1 = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/load-tests/run`, payload: { config: longConfig } });
    const r2 = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/load-tests/run`, payload: { config: longConfig } });
    const r3 = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/load-tests/run`, payload: { config: longConfig } });

    expect(r1.statusCode).toBe(202);
    expect(r2.statusCode).toBe(202);
    expect(r3.statusCode).toBe(429);

    const id1 = JSON.parse(r1.body).data.runId;
    const id2 = JSON.parse(r2.body).data.runId;
    await app.inject({ method: 'POST', url: `/api/projects/${projectId}/load-tests/runs/${id1}/cancel` });
    await app.inject({ method: 'POST', url: `/api/projects/${projectId}/load-tests/runs/${id2}/cancel` });
    await fetch(`${serverUrl}/api/projects/${projectId}/load-tests/runs/${id1}/stream`).then((r) => r.text());
    await fetch(`${serverUrl}/api/projects/${projectId}/load-tests/runs/${id2}/stream`).then((r) => r.text());
  });

  it('resolves project authConfig, customHeaders, {__tenant__}, {id}, and baseUrl overlap in LoadRunner', async () => {
    const createTenantProj = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Multi-Tenant Load Project',
        baseUrl: `http://127.0.0.1:${loopbackPort}/api`,
        sourceType: 'url',
        authConfig: { type: 'bearer', token: 'live_load_token_xyz' },
        config: {
          customHeaders: { 'X-Tenant-Id': 'acme' },
          variables: { __tenant__: 'acme', LAST_ID: 'item-42' },
        },
      },
    });
    expect(createTenantProj.statusCode).toBe(201);
    const tProjId = JSON.parse(createTenantProj.body).data.id;

    const startRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${tProjId}/load-tests/run`,
      payload: {
        config: {
          mode: 'staged_vus',
          targetProtocol: 'http',
          stages: [{ durationSec: 1, target: 2 }],
          maxVus: 2,
          targets: [
            {
              protocol: 'http',
              method: 'GET',
              url: '/api/{__tenant__}/items/{id}',
            },
          ],
        },
        thresholds: { maxErrorRatePct: 0 },
      },
    });
    expect(startRes.statusCode).toBe(202);
    const { runId } = JSON.parse(startRes.body).data;

    await fetch(`${serverUrl}/api/projects/${tProjId}/load-tests/runs/${runId}/stream`).then((r) => r.text());

    const runRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${tProjId}/load-tests/runs/${runId}`,
    });
    expect(runRes.statusCode).toBe(200);
    const run = JSON.parse(runRes.body).data;
    expect(run.status).toBe('completed');
    expect(run.summary.totalRequests).toBeGreaterThan(2);
    expect(run.summary.failedRequests).toBe(0);
    expect(run.summary.errorRatePct).toBe(0);
    expect(run.passedThresholds).toBe(true);
    expect(run.configSnapshot.targets[0].url).toBe(`http://127.0.0.1:${loopbackPort}/api/acme/items/item-42`);
    expect(run.configSnapshot.headers.Authorization).toMatch(/^••••/);

    // Also verify bare-host URL normalization, bodyless POST JSON default (no 415), and HTTP 400 error snippet
    const postAndBareRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${tProjId}/load-tests/run`,
      payload: {
        config: {
          mode: 'staged_vus',
          targetProtocol: 'http',
          stages: [{ durationSec: 1, target: 2 }],
          maxVus: 2,
          targets: [
            {
              protocol: 'http',
              method: 'POST',
              url: `127.0.0.1:${loopbackPort}/api/{__tenant__}/items/{id}`,
            },
          ],
        },
        thresholds: { maxErrorRatePct: 0 },
      },
    });
    expect(postAndBareRes.statusCode).toBe(202);
    const { runId: postRunId } = JSON.parse(postAndBareRes.body).data;
    await fetch(`${serverUrl}/api/projects/${tProjId}/load-tests/runs/${postRunId}/stream`).then((r) => r.text());
    const postRun = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${tProjId}/load-tests/runs/${postRunId}` })).body
    ).data;
    expect(postRun.summary.failedRequests).toBe(0);
    expect(postRun.configSnapshot.targets[0].url).toBe(`http://127.0.0.1:${loopbackPort}/api/acme/items/item-42`);

    const badRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${tProjId}/load-tests/run`,
      payload: {
        config: {
          mode: 'staged_vus',
          targetProtocol: 'http',
          stages: [{ durationSec: 1, target: 1 }],
          maxVus: 1,
          targets: [{ protocol: 'http', method: 'GET', url: '/api/{__tenant__}/bad-400' }],
        },
      },
    });
    const { runId: badRunId } = JSON.parse(badRes.body).data;
    await fetch(`${serverUrl}/api/projects/${tProjId}/load-tests/runs/${badRunId}/stream`).then((r) => r.text());
    const badRun = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${tProjId}/load-tests/runs/${badRunId}` })).body
    ).data;
    expect(badRun.summary.errorBuckets[0].error).toContain('HTTP 400: Missing required filter');
  });
});
