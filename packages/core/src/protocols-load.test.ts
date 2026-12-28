import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocketServer } from 'ws';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import {
  buildSignalRWebSocketSpec,
  discoverWebSocketHubsFromSource,
  GrpcRunner,
  LatencyHistogram,
  LoadRunner,
  ProtoParser,
  WebSocketRunner,
} from './index.js';

const TEST_PROTO = `
syntax = "proto3";
package qawiretest;

service EchoService {
  rpc EchoUnary (EchoRequest) returns (EchoReply);
  rpc EchoServerStream (EchoRequest) returns (stream EchoReply);
  rpc EchoClientStream (stream EchoRequest) returns (EchoSummary);
  rpc EchoBidiStream (stream EchoRequest) returns (stream EchoReply);
}

message EchoRequest {
  string message = 1;
  int32 seq = 2;
}

message EchoReply {
  string reply = 1;
  int32 seq = 2;
  string auth_seen = 3;
}

message EchoSummary {
  int32 count = 1;
  string combined = 2;
}
`;

describe('Phase 5 Protocols & Load Testing Engines (Real Loopback)', () => {
  // 1. Ephemeral WebSocket server
  let wss: WebSocketServer;
  let wsPort: number;

  // 2. Ephemeral gRPC server
  let grpcServer: grpc.Server;
  let grpcPort: number;

  // 3. Ephemeral HTTP server for LoadRunner
  let httpServer: http.Server;
  let httpPort: number;

  beforeAll(async () => {
    // Start WS loopback
    await new Promise<void>((resolve) => {
      wss = new WebSocketServer({ port: 0, host: '127.0.0.1' }, () => {
        const addr = wss.address() as any;
        wsPort = addr.port;
        resolve();
      });
      wss.on('connection', (socket, req) => {
        if (req.url === '/signalr') {
          let handshaked = false;
          socket.on('message', (raw) => {
            const text = raw.toString('utf8');
            if (!text.endsWith('\u001e')) {
              socket.close(1002, 'Missing 0x1E');
              return;
            }
            const msg = JSON.parse(text.slice(0, -1));
            if (!handshaked && msg.protocol === 'json') {
              handshaked = true;
              // Coalesce handshake ack + ping frame or send handshake ack directly,
              // then test coalesced completion frame on invoke
              socket.send('{}\u001e');
            } else if (msg.type === 1) {
              socket.send(
                `{"type":6}\u001e{"type":3,"invocationId":"${msg.invocationId}","result":"joined:${msg.arguments?.[0]}"}\u001e`
              );
            }
          });
          return;
        }
        const token = req.headers['x-ws-token'] || 'none';
        socket.send(JSON.stringify({ type: 'welcome', token }));
        socket.on('message', (raw) => {
          const text = raw.toString();
          try {
            const parsed = JSON.parse(text);
            if (parsed.action === 'calc') {
              socket.send(
                JSON.stringify({
                  type: 'calc_result',
                  id: 'msg_99',
                  subtotal: parsed.subtotal,
                  tax: parsed.tax,
                  total: parsed.subtotal + parsed.tax,
                })
              );
            } else {
              socket.send(JSON.stringify({ echo: parsed, token }));
            }
          } catch {
            socket.send(text);
          }
        });
      });
    });

    // Start gRPC loopback
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qawire-grpc-test-'));
    const protoFile = path.join(tmpDir, 'echo.proto');
    fs.writeFileSync(protoFile, TEST_PROTO, 'utf8');
    const pkgDef = protoLoader.loadSync(protoFile, {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true,
    });
    fs.rmSync(tmpDir, { recursive: true, force: true });

    const grpcObj = grpc.loadPackageDefinition(pkgDef) as any;
    grpcServer = new grpc.Server();
    grpcServer.addService(grpcObj.qawiretest.EchoService.service, {
      EchoUnary: (call: any, callback: any) => {
        const authSeen = String(call.metadata.get('authorization')[0] || '');
        if (call.request.message === 'fail') {
          callback({ code: grpc.status.INVALID_ARGUMENT, details: 'Rejected message=fail' });
          return;
        }
        callback(null, {
          reply: `pong:${call.request.message}`,
          seq: call.request.seq,
          auth_seen: authSeen,
        });
      },
      EchoServerStream: (call: any) => {
        for (let i = 1; i <= 3; i++) {
          call.write({ reply: `${call.request.message}-${i}`, seq: i, auth_seen: '' });
        }
        call.end();
      },
      EchoClientStream: (call: any, callback: any) => {
        const msgs: string[] = [];
        call.on('data', (d: any) => msgs.push(d.message));
        call.on('end', () => {
          callback(null, { count: msgs.length, combined: msgs.join('|') });
        });
      },
      EchoBidiStream: (call: any) => {
        call.on('data', (d: any) => {
          call.write({ reply: `bidi:${d.message}`, seq: d.seq, auth_seen: '' });
        });
        call.on('end', () => call.end());
      },
    });

    await new Promise<void>((resolve, reject) => {
      grpcServer.bindAsync(
        '127.0.0.1:0',
        grpc.ServerCredentials.createInsecure(),
        (err, port) => {
          if (err) return reject(err);
          grpcPort = port;
          resolve();
        }
      );
    });

    // Start HTTP loopback for LoadRunner
    await new Promise<void>((resolve) => {
      httpServer = http.createServer((req, res) => {
        if (req.url === '/fail') {
          res.writeHead(500, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: false }));
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, path: req.url }));
      });
      httpServer.listen(0, '127.0.0.1', () => {
        const addr = httpServer.address() as any;
        httpPort = addr.port;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((r) => wss.close(() => r()));
    await new Promise<void>((r) => grpcServer.tryShutdown(() => r()));
    await new Promise<void>((r) => httpServer.close(() => r()));
  });

  it('WebSocketRunner executes multi-step connect, expect, capture, send, expression, ping, and disconnect', async () => {
    const runner = new WebSocketRunner();
    const res = await runner.execute({
      url: `ws://127.0.0.1:${wsPort}`,
      headers: { 'x-ws-token': '{{TOKEN}}' },
      variables: { TOKEN: 'secret_abc' },
      steps: [
        {
          action: 'expect',
          name: 'Welcome frame',
          capture: { WELCOME_TOKEN: '$.token' },
          assertions: [
            { path: '$.type', operator: 'equals', expected: 'welcome' },
            { path: '$.token', operator: 'equals', expected: 'secret_abc' },
          ],
        },
        {
          action: 'send',
          name: 'Calc request',
          payload: { action: 'calc', subtotal: 40, tax: 10 },
        },
        {
          action: 'expect',
          name: 'Calc response',
          assertions: [
            {
              operator: 'expression',
              expression: '$.total == $.subtotal + $.tax && $.total == 50',
              description: 'Total equals subtotal + tax',
            },
          ],
        },
        { action: 'ping', name: 'Ping check' },
        { action: 'disconnect', name: 'Clean close', expectedCloseCode: 1000 },
      ],
    });

    expect(res.status).toBe('passed');
    expect(res.connected).toBe(true);
    expect(res.framesSent).toBe(1);
    expect(res.framesReceived).toBe(2);
    expect(res.capturedState.WELCOME_TOKEN).toBe('secret_abc');
    expect(res.assertionsPassed).toBeGreaterThanOrEqual(5);
    expect(res.assertionsFailed).toBe(0);
  });

  it('WebSocketRunner handles SignalR 0x1E framing and splits coalesced server frames', async () => {
    const runner = new WebSocketRunner();
    const res = await runner.execute({
      url: `ws://127.0.0.1:${wsPort}/signalr`,
      framing: 'signalr',
      steps: [
        {
          action: 'send',
          name: 'SignalR Handshake',
          payload: { protocol: 'json', version: 1 },
        },
        {
          action: 'expect',
          name: 'Handshake Ack',
          assertions: [{ path: '$', operator: 'exists' }],
        },
        {
          action: 'send',
          name: 'Invoke JoinSession',
          payload: { type: 1, invocationId: '1', target: 'JoinSession', arguments: ['s-99'] },
        },
        {
          action: 'expect',
          name: 'Server ping (type=6)',
          assertions: [{ path: '$.type', operator: 'equals', expected: 6 }],
        },
        {
          action: 'expect',
          name: 'Completion (type=3)',
          assertions: [
            { path: '$.type', operator: 'equals', expected: 3 },
            { path: '$.invocationId', operator: 'equals', expected: '1' },
            { path: '$.result', operator: 'equals', expected: 'joined:s-99' },
          ],
        },
      ],
    });

    expect(res.status).toBe('passed');
    expect(res.framesSent).toBe(2);
    expect(res.framesReceived).toBe(3);
    expect(res.assertionsFailed).toBe(0);
  });

  it('discoverWebSocketHubsFromSource parses SignalR Hub + MapHub and builds runnable SignalR specs', () => {
    const src = `
      app.MapHub<Acme.Realtime.Hubs.ChatHub>("/hubs/chat");
      public class ChatHub : Hub
      {
          public async Task JoinSession(string sessionId)
          {
              await Groups.AddToGroupAsync(Context.ConnectionId, sessionId);
          }

          public async Task LeaveSession(string sessionId)
          {
              await Groups.RemoveFromGroupAsync(Context.ConnectionId, sessionId);
          }
      }
    `;
    const hubs = discoverWebSocketHubsFromSource(src);
    expect(hubs).toHaveLength(1);
    expect(hubs[0].name).toBe('ChatHub');
    expect(hubs[0].route).toBe('/hubs/chat');
    expect(hubs[0].framing).toBe('signalr');
    expect(hubs[0].methods.map((m) => m.name)).toEqual(['JoinSession', 'LeaveSession']);

    const spec = buildSignalRWebSocketSpec(hubs[0], 'https://localhost:7265');
    expect(spec.url).toBe('wss://localhost:7265/hubs/chat');
    expect(spec.framing).toBe('signalr');
    expect(spec.insecureSkipVerify).toBe(true);
    expect(spec.steps.length).toBeGreaterThanOrEqual(4);
  });

  it('ProtoParser extracts service descriptors and rejects path traversal imports', async () => {
    const parser = new ProtoParser();
    const services = await parser.inspect({ protoContent: TEST_PROTO });
    expect(services).toHaveLength(1);
    expect(services[0].fullName).toBe('qawiretest.EchoService');
    expect(services[0].methods.map((m) => m.callType)).toEqual([
      'unary',
      'server_stream',
      'client_stream',
      'bidi_stream',
    ]);

    await expect(
      parser.loadFromContent('syntax="proto3"; import "../../etc/passwd";')
    ).rejects.toThrow(/Unsafe proto import/);
  });

  it('GrpcRunner executes unary, server_stream, client_stream, bidi_stream, and expected error codes', async () => {
    const runner = new GrpcRunner();

    const unary = await runner.execute({
      target: `127.0.0.1:${grpcPort}`,
      service: 'qawiretest.EchoService',
      method: 'EchoUnary',
      protoContent: TEST_PROTO,
      metadata: { authorization: 'Bearer {{JWT}}' },
      variables: { JWT: 'grpc_tok_1' },
      request: { message: 'hello', seq: 7 },
      assertions: [
        { path: '$.reply', operator: 'equals', expected: 'pong:hello' },
        { path: '$.auth_seen', operator: 'equals', expected: 'Bearer grpc_tok_1' },
      ],
    });
    expect(unary.status).toBe('passed');
    expect(unary.grpcCode).toBe(0);

    const expectedErr = await runner.execute({
      target: `127.0.0.1:${grpcPort}`,
      service: 'qawiretest.EchoService',
      method: 'EchoUnary',
      protoContent: TEST_PROTO,
      request: { message: 'fail', seq: 1 },
      expectedCode: grpc.status.INVALID_ARGUMENT,
    });
    expect(expectedErr.status).toBe('passed');
    expect(expectedErr.grpcCode).toBe(grpc.status.INVALID_ARGUMENT);

    const serverStream = await runner.execute({
      target: `127.0.0.1:${grpcPort}`,
      service: 'qawiretest.EchoService',
      method: 'EchoServerStream',
      protoContent: TEST_PROTO,
      request: { message: 'item', seq: 1 },
      assertions: [{ operator: 'expression', expression: 'len($) == 3' }],
    });
    expect(serverStream.status).toBe('passed');
    expect(serverStream.messageCount).toBe(3);

    const clientStream = await runner.execute({
      target: `127.0.0.1:${grpcPort}`,
      service: 'qawiretest.EchoService',
      method: 'EchoClientStream',
      protoContent: TEST_PROTO,
      requests: [
        { message: 'a', seq: 1 },
        { message: 'b', seq: 2 },
      ],
      assertions: [{ path: '$.combined', operator: 'equals', expected: 'a|b' }],
    });
    expect(clientStream.status).toBe('passed');
    expect(clientStream.messages[0].count).toBe(2);

    const bidi = await runner.execute({
      target: `127.0.0.1:${grpcPort}`,
      service: 'qawiretest.EchoService',
      method: 'EchoBidiStream',
      protoContent: TEST_PROTO,
      requests: [
        { message: 'x', seq: 10 },
        { message: 'y', seq: 20 },
      ],
    });
    expect(bidi.status).toBe('passed');
    expect(bidi.messageCount).toBe(2);
  });

  it('LatencyHistogram computes bounded-memory percentiles accurately', () => {
    const hist = new LatencyHistogram();
    for (let i = 1; i <= 1000; i++) {
      hist.record(i);
    }
    const stats = hist.getStats();
    expect(stats.minMs).toBe(1);
    expect(stats.maxMs).toBe(1000);
    expect(stats.p50Ms).toBeGreaterThanOrEqual(495);
    expect(stats.p50Ms).toBeLessThanOrEqual(510);
    expect(stats.p95Ms).toBeGreaterThanOrEqual(945);
    expect(stats.p99Ms).toBeGreaterThanOrEqual(985);
  });

  it('LoadRunner executes staged_vus and constant_rps against HTTP loopback and evaluates thresholds', async () => {
    const runner = new LoadRunner();
    const ticks: number[] = [];

    const okRes = await runner.run({
      config: {
        mode: 'staged_vus',
        targetProtocol: 'http',
        stages: [{ durationSec: 2, target: 4 }],
        maxVus: 4,
        requestTimeoutMs: 5000,
        thinkTimeMs: 0,
        targets: [{ protocol: 'http', method: 'GET', url: `http://127.0.0.1:${httpPort}/ok`, weight: 1 }],
      },
      thresholds: { maxP95Ms: 1000, maxErrorRatePct: 1, minRps: 5 },
      onTick: (t) => ticks.push(t.second),
    });

    expect(okRes.status).toBe('completed');
    expect(okRes.summary.totalRequests).toBeGreaterThan(10);
    expect(okRes.summary.errorRatePct).toBe(0);
    expect(okRes.summary.passedThresholds).toBe(true);
    expect(ticks.length).toBeGreaterThanOrEqual(1);

    // Threshold breach & constant_rps
    const failRes = await runner.run({
      config: {
        mode: 'constant_rps',
        targetProtocol: 'http',
        stages: [{ durationSec: 1, target: 20 }],
        maxVus: 10,
        requestTimeoutMs: 5000,
        thinkTimeMs: 0,
        targets: [{ protocol: 'http', method: 'GET', url: `http://127.0.0.1:${httpPort}/fail`, weight: 1 }],
      },
      thresholds: { maxErrorRatePct: 0 },
    });
    expect(failRes.summary.failedRequests).toBeGreaterThan(0);
    expect(failRes.summary.passedThresholds).toBe(false);

    // AbortController instant cancellation
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 250);
    const cancelled = await runner.run({
      config: {
        mode: 'staged_vus',
        targetProtocol: 'http',
        stages: [{ durationSec: 10, target: 2 }],
        maxVus: 2,
        targets: [{ protocol: 'http', method: 'GET', url: `http://127.0.0.1:${httpPort}/ok` }],
      },
      signal: controller.signal,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.summary.durationMs).toBeLessThan(3000);
  });
});
