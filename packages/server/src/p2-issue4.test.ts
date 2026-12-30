import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const tempDbPath = path.join(
  os.tmpdir(),
  `qawire-hybrid-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
);
process.env.DATABASE_PATH = tempDbPath;
process.env.NODE_ENV = 'test';

describe('Issue #4 Hybrid Scan Mode — @qawire/server', () => {
  let app: FastifyInstance;
  let dbModule: typeof import('./db/index.js');
  let schemaModule: typeof import('./db/schema.js');
  let openApiServer: http.Server;
  let openApiBaseUrl: string;
  let hybridCodeDir: string;

  beforeAll(async () => {
    hybridCodeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qawire-hybrid-src-'));
    fs.writeFileSync(
      path.join(hybridCodeDir, 'AlertsHub.cs'),
      `
      using Microsoft.AspNetCore.SignalR;
      public class AlertsHub : Hub {
        public async Task BroadcastAlert(string message) { }
      }
      `
    );
    fs.writeFileSync(
      path.join(hybridCodeDir, 'Program.cs'),
      `app.MapHub<AlertsHub>("/hubs/alerts");`
    );

    openApiServer = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          openapi: '3.0.1',
          info: { title: 'Hybrid API', version: '1.0.0' },
          paths: {
            '/api/v1/alerts': {
              get: { summary: 'List alerts', responses: { '200': { description: 'OK' } } },
            },
          },
        })
      );
    });
    await new Promise<void>((resolve) => openApiServer.listen(0, '127.0.0.1', resolve));
    const addr = openApiServer.address() as { port: number };
    openApiBaseUrl = `http://127.0.0.1:${addr.port}`;

    const initMod = await import('./db/init.js');
    dbModule = await import('./db/index.js');
    schemaModule = await import('./db/schema.js');
    const appMod = await import('./app.js');

    await initMod.initializeDatabase();
    app = await appMod.buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => openApiServer.close(() => resolve()));
    fs.rmSync(hybridCodeDir, { recursive: true, force: true });
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('scans OpenAPI URL + local codebasePath together in Hybrid mode and discovers SignalR hubs', async () => {
    const pid = 'prj_hybrid_1';
    await dbModule.db.insert(schemaModule.projects).values({
      id: pid,
      name: 'Hybrid School API',
      baseUrl: openApiBaseUrl,
      sourceType: 'openapi',
      sourceValue: `${openApiBaseUrl}/swagger/v1/swagger.json`,
      domain: 'education',
      status: 'created',
      config: {},
    } as any);

    const scanRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${pid}/scan`,
      payload: { codebasePath: hybridCodeDir },
    });
    expect(scanRes.statusCode).toBe(200);
    const body = JSON.parse(scanRes.body).data;
    expect(body.hybridMode).toBe(true);
    expect(body.endpointsFound).toBe(1);
    expect(body.protocols?.wsHubs).toBeGreaterThanOrEqual(1);
  });
});
