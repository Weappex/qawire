import crypto from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { signLicensePayload } from '@qawire/core';
import os from 'os';
import path from 'path';
import fs from 'fs';
import http from 'http';

const tempDbPath = path.join(os.tmpdir(), `qawire-server-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
process.env.DATABASE_PATH = tempDbPath;
process.env.NODE_ENV = 'test';

describe('Qawire Server API & Regression Suite', () => {
  let app: FastifyInstance;
  let dbModule: typeof import('./db/index.js');
  let schemaModule: typeof import('./db/schema.js');

  beforeAll(async () => {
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
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) {
        fs.unlinkSync(f);
      }
    }
  });

  it('GET /api/health returns healthy status with connected database', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.status).toBe('healthy');
    expect(body.database).toBe('connected');
  });

  it('POST /api/projects and GET /api/projects create and list projects', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Test E-Commerce Store',
        description: 'Integration test project',
        baseUrl: 'https://api.teststore.com/v1',
        sourceType: 'url',
        domain: 'ecommerce',
        config: {
          executionProfile: 'safe_validation',
          dataSignaturePrefix: 'qawire_test_',
        },
      },
    });

    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(true);
    expect(body.data.id).toMatch(/^prj_/);

    const listRes = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(listRes.statusCode).toBe(200);
    const listBody = JSON.parse(listRes.body);
    expect(listBody.success).toBe(true);
    expect(listBody.data.length).toBeGreaterThan(0);
  });

  it('POST /api/projects/:id/analyze preserves historical test runs, results, and manual scenarios', async () => {
    // 1. Create project
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'History Preservation API',
        baseUrl: 'http://127.0.0.1:4700',
        sourceType: 'openapi',
        domain: 'ecommerce',
      },
    });
    const projectId = JSON.parse(createRes.body).data.id;

    // 2. Add endpoint
    const epRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/endpoints`,
      payload: {
        path: '/api/items',
        method: 'GET',
        summary: 'List items',
        discoveredBy: 'manual',
      },
    });
    expect(epRes.statusCode).toBe(201);

    // 3. First analysis
    const firstAnalyze = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/analyze`,
      payload: { probeLive: false },
    });
    expect(firstAnalyze.statusCode).toBe(200);

    // 4. Add a manual scenario
    const manualScRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/scenarios`,
      payload: {
        name: 'Custom Manual Smoke Check',
        category: 'happy',
        request: { method: 'GET', path: '/api/items' },
        expected: { statusCode: 200 },
      },
    });
    expect(manualScRes.statusCode).toBe(201);
    const manualScenarioId = JSON.parse(manualScRes.body).data.id;

    // 5. Record a historical run & result referencing one of the auto-generated scenarios
    const scList = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${projectId}/scenarios` })).body
    ).data;
    const autoScenario = scList.find((s: any) => s.generatedBy !== 'manual');
    expect(autoScenario).toBeDefined();

    await dbModule.db.insert(schemaModule.testRuns).values({
      id: 'run_hist_1',
      projectId,
      scope: 'full',
      status: 'completed',
      totalScenarios: 1,
      executed: 1,
      passed: 1,
      failed: 0,
      config: {},
    });

    await dbModule.db.insert(schemaModule.testResults).values({
      id: 'res_hist_1',
      runId: 'run_hist_1',
      scenarioId: autoScenario.id,
      endpointId: autoScenario.endpointId,
      status: 'passed',
      requestData: { method: 'GET', url: 'http://127.0.0.1:4700/api/items' },
      responseData: { statusCode: 200 },
      duration: 25,
    });

    // 6. Re-analyze the project
    const secondAnalyze = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/analyze`,
      payload: { probeLive: false },
    });
    expect(secondAnalyze.statusCode).toBe(200);

    // 7. Verify historical run and result are STILL preserved!
    const runDetailRes = await app.inject({ method: 'GET', url: '/api/runs/run_hist_1' });
    expect(runDetailRes.statusCode).toBe(200);
    const runDetail = JSON.parse(runDetailRes.body).data;
    expect(runDetail.run.id).toBe('run_hist_1');
    expect(runDetail.results).toHaveLength(1);

    // 8. Verify manual scenario is still active while archived scenario is hidden by default
    const activeScenarios = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${projectId}/scenarios` })).body
    ).data;
    expect(activeScenarios.some((s: any) => s.id === manualScenarioId)).toBe(true);
    expect(activeScenarios.some((s: any) => s.id === autoScenario.id)).toBe(false);
  });

  it('POST /api/settings/llm/test rejects unsupported providers instead of faking connected:true', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/settings/llm/test',
      payload: {
        provider: 'unknown_provider_xyz',
        apiKey: 'dummy_key',
      },
    });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(false);
    expect(body.data.connected).toBe(false);
  });

  it('03-QAWIRE-API: supports endpoint filters, fields, validations, single scenario detail, flows detail, filtered run results, and persisted reports', async () => {
    // 1. Create project + 2 endpoints
    const pRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'API Spec Parity Project',
        baseUrl: 'http://127.0.0.1:4700',
        sourceType: 'openapi',
        domain: 'ecommerce',
      },
    });
    const projectId = JSON.parse(pRes.body).data.id;

    const ep1 = JSON.parse(
      (
        await app.inject({
          method: 'POST',
          url: `/api/projects/${projectId}/endpoints`,
          payload: {
            path: '/api/products',
            method: 'GET',
            summary: 'List store products',
            tags: ['catalog'],
            authRequired: false,
          },
        })
      ).body
    ).data;

    const ep2 = JSON.parse(
      (
        await app.inject({
          method: 'POST',
          url: `/api/projects/${projectId}/endpoints`,
          payload: {
            path: '/api/orders',
            method: 'POST',
            summary: 'Create order',
            tags: ['orders'],
            authRequired: true,
          },
        })
      ).body
    ).data;

    // 2. Filter endpoints by method & authRequired
    const postOnly = JSON.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/projects/${projectId}/endpoints?method=POST&authRequired=true`,
        })
      ).body
    ).data;
    expect(postOnly).toHaveLength(1);
    expect(postOnly[0].id).toBe(ep2.id);

    // 3. Endpoint fields & validations endpoints
    const fieldsRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/endpoints/${ep1.id}/fields`,
    });
    expect(fieldsRes.statusCode).toBe(200);
    expect(Array.isArray(JSON.parse(fieldsRes.body).data)).toBe(true);

    const valsRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/endpoints/${ep1.id}/validations`,
    });
    expect(valsRes.statusCode).toBe(200);
    expect(Array.isArray(JSON.parse(valsRes.body).data)).toBe(true);

    // 4. Analyze to generate flows & scenarios
    const analyzeRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/analyze`,
      payload: { probeLive: false },
    });
    expect(analyzeRes.statusCode).toBe(200);

    // 5. Scenario query filtering & single scenario detail
    const happyScenarios = JSON.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/projects/${projectId}/scenarios?category=happy`,
        })
      ).body
    ).data;
    expect(happyScenarios.length).toBeGreaterThan(0);

    const singleScRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/scenarios/${happyScenarios[0].id}`,
    });
    expect(singleScRes.statusCode).toBe(200);
    expect(JSON.parse(singleScRes.body).data.id).toBe(happyScenarios[0].id);

    // 6. Flow detail endpoint
    const flowsList = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${projectId}/flows` })).body
    ).data;
    if (flowsList.length > 0) {
      const flowDetailRes = await app.inject({
        method: 'GET',
        url: `/api/projects/${projectId}/flows/${flowsList[0].id}`,
      });
      expect(flowDetailRes.statusCode).toBe(200);
      expect(JSON.parse(flowDetailRes.body).data.id).toBe(flowsList[0].id);
    }

    // 7. Persist a run + results, then verify filtered run results & Reports API
    const runId = 'run_spec_parity_1';
    await dbModule.db.insert(schemaModule.testRuns).values({
      id: runId,
      projectId,
      scope: 'full',
      status: 'completed',
      totalScenarios: 1,
      executed: 1,
      passed: 1,
      failed: 0,
      config: {},
    });

    await dbModule.db.insert(schemaModule.testResults).values({
      id: 'res_spec_parity_1',
      runId,
      scenarioId: happyScenarios[0].id,
      endpointId: happyScenarios[0].endpointId,
      status: 'passed',
      requestData: { method: 'GET', url: 'http://127.0.0.1:4700/api/products' },
      responseData: { statusCode: 200 },
      duration: 42,
      assertionsData: [{ type: 'status_code', passed: true, expected: 200, actual: 200 }],
      assertionsPassed: 1,
      assertionsFailed: 0,
    });

    // Project-scoped run detail & filtered results
    const runRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/runs/${runId}`,
    });
    expect(runRes.statusCode).toBe(200);

    const passedOnly = JSON.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/api/projects/${projectId}/runs/${runId}/results?status=passed&category=happy`,
        })
      ).body
    ).data;
    expect(passedOnly).toHaveLength(1);

    // Persisted Reports API (auto-generates & persists on first lookup by runId)
    const reportRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/${runId}`,
    });
    expect(reportRes.statusCode).toBe(200);
    const report = JSON.parse(reportRes.body).data;
    expect(report.id).toMatch(/^rpt_/);
    expect(report.grade).toBeDefined();
    expect(report.coverage.matrix.length).toBe(2);

    const reportsList = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${projectId}/reports` })).body
    ).data;
    expect(reportsList.some((r: any) => r.id === report.id)).toBe(true);

    const exportJsonRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/${report.id}/export?format=json`,
    });
    expect(exportJsonRes.statusCode).toBe(200);
    expect(JSON.parse(exportJsonRes.body).id).toBe(report.id);
  });

  it('Phase 1 regressions: masks secrets on GET/preserves on PUT, fixes list status filter, passes auth/headers on single scenario run, prevents field duplication, and cascades deletes', async () => {
    // 1. Settings secret masking + sentinel preservation
    const putSettings = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: {
        llm: {
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          apiKey: 'AIzaSySecretKey987654',
        },
      },
    });
    expect(putSettings.statusCode).toBe(200);
    expect(JSON.parse(putSettings.body).data.llm.apiKey).toBe('••••7654');

    const getSettings = await app.inject({ method: 'GET', url: '/api/settings' });
    expect(JSON.parse(getSettings.body).data.llm.apiKey).toBe('••••7654');

    // Echoing back the masked key must NOT overwrite the real stored key
    await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { llm: { provider: 'gemini', model: 'gemini-2.5-pro', apiKey: '••••7654' } },
    });
    const rawSetting = await dbModule.db.query.settings.findFirst();
    expect((rawSetting?.value as any).llm.apiKey).toBe('AIzaSySecretKey987654');

    // 2. Spin up a tiny local HTTP echo server to verify single-scenario auth + headers & full-pipeline non-duplication
    const http = await import('node:http');
    let lastHeaders: Record<string, any> = {};
    const echoServer = http.createServer((req, res) => {
      lastHeaders = req.headers;
      if (req.url === '/openapi.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          openapi: '3.0.0',
          info: { title: 'Echo', version: '1.0.0' },
          paths: {
            '/api/widgets': {
              get: {
                summary: 'List widgets',
                parameters: [{ name: 'q', in: 'query', schema: { type: 'string' } }],
                responses: { '200': { description: 'OK' } },
              },
            },
          },
        }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => echoServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (echoServer.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const pRes = await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: {
          name: 'Phase1 Auth & Pipeline Test',
          baseUrl,
          sourceType: 'openapi',
          sourceValue: `${baseUrl}/openapi.json`,
          authConfig: { type: 'bearer', token: 'super_secret_jwt_1234' },
          config: { customHeaders: { 'X-Tenant-Id': 'tenant-alpha' } },
        },
      });
      expect(pRes.statusCode).toBe(201);
      const pBody = JSON.parse(pRes.body).data;
      expect(pBody.authConfig.token).toBe('••••1234');
      const projectId = pBody.id;

      // Project list filtering by status & search count accuracy
      const listCreated = JSON.parse(
        (await app.inject({ method: 'GET', url: '/api/projects?status=created&search=Phase1' })).body
      );
      expect(listCreated.pagination.total).toBe(1);
      expect(listCreated.data).toHaveLength(1);

      const listNonExistent = JSON.parse(
        (await app.inject({ method: 'GET', url: '/api/projects?status=nonexistent_status' })).body
      );
      expect(listNonExistent.pagination.total).toBe(0);
      expect(listNonExistent.data).toHaveLength(0);

      // Run full-pipeline TWICE -> fields must NOT duplicate, and scenario/endpoint status must be backfilled
      const fp1 = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/full-pipeline`, payload: { useAi: false } });
      expect(fp1.statusCode).toBe(200);
      const fp2 = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/full-pipeline`, payload: { useAi: false } });
      expect(fp2.statusCode).toBe(200);

      const eps = JSON.parse((await app.inject({ method: 'GET', url: `/api/projects/${projectId}/endpoints` })).body).data;
      expect(eps).toHaveLength(1);
      expect(eps[0].lastTestStatus).toBeDefined();

      const fieldsRes = JSON.parse(
        (await app.inject({ method: 'GET', url: `/api/projects/${projectId}/endpoints/${eps[0].id}/fields` })).body
      ).data;
      expect(fieldsRes).toHaveLength(1);

      // Single scenario execution MUST send Authorization + X-Tenant-Id
      const scs = JSON.parse((await app.inject({ method: 'GET', url: `/api/projects/${projectId}/scenarios` })).body).data;
      const happySc = scs.find((s: any) => s.category === 'happy');
      expect(happySc).toBeDefined();
      expect(happySc.lastStatus).toBeDefined();

      const singleRun = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/scenarios/${happySc.id}/run`,
      });
      expect(singleRun.statusCode).toBe(200);
      expect(lastHeaders['authorization']).toBe('Bearer super_secret_jwt_1234');
      expect(lastHeaders['x-tenant-id']).toBe('tenant-alpha');

      // Delete project -> verify cascades cleanly without orphans
      const delRes = await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
      expect(delRes.statusCode).toBe(200);
      const orphanEps = await app.inject({ method: 'GET', url: `/api/projects/${projectId}/endpoints` });
      expect(JSON.parse(orphanEps.body).data).toHaveLength(0);
    } finally {
      echoServer.close();
    }
  });

  it('7. Phase 4: Multi-environment activation, masked secondaryAuthConfig, OpenAPI Spec Drift & Webhook alert dispatch', async () => {
    let specVersion = 1;
    let webhookPayloads: any[] = [];
    let lastTargetHit = '';

    const mockApiServer = http.createServer(async (req, res) => {
      if (req.url === '/webhook') {
        let body = '';
        for await (const chunk of req) body += chunk;
        webhookPayloads.push(JSON.parse(body || '{}'));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ received: true }));
        return;
      }

      if (req.url === '/openapi.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (specVersion === 1) {
          res.end(
            JSON.stringify({
              openapi: '3.0.0',
              info: { title: 'Drift API', version: '1.0.0' },
              paths: {
                '/items': {
                  get: { responses: { '200': { description: 'OK' } } },
                },
                '/legacy': {
                  get: { responses: { '200': { description: 'Legacy' } } },
                },
              },
            })
          );
        } else {
          res.end(
            JSON.stringify({
              openapi: '3.0.0',
              info: { title: 'Drift API', version: '2.0.0' },
              paths: {
                '/items': {
                  post: {
                    requestBody: {
                      required: true,
                      content: {
                        'application/json': {
                          schema: {
                            type: 'object',
                            required: ['sku'],
                            properties: { sku: { type: 'string' } },
                          },
                        },
                      },
                    },
                    responses: { '201': { description: 'Created' } },
                  },
                },
              },
            })
          );
        }
        return;
      }

      lastTargetHit = `${req.headers['x-env'] || 'default'}:${req.url}`;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => mockApiServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (mockApiServer.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: {
          name: 'Phase 4 Enterprise API',
          baseUrl,
          sourceType: 'openapi',
          sourceValue: `${baseUrl}/openapi.json`,
          authConfig: { type: 'bearer', token: 'userA_secret_1111' },
          config: {
            secondaryAuthConfig: { type: 'bearer', token: 'userB_secret_2222' },
            environments: [
              {
                id: 'env_stg',
                name: 'staging',
                baseUrl,
                authConfig: { type: 'bearer', token: 'staging_secret_3333' },
                customHeaders: { 'X-Env': 'staging' },
              },
            ],
            slo: { defaultMaxDurationMs: 2000, p95MaxDurationMs: 1500, validateResponseSchema: true },
            webhooks: [
              {
                id: 'wh_1',
                name: 'CI Hook',
                provider: 'generic',
                url: `${baseUrl}/webhook`,
                events: ['drift_detected', 'run_completed'],
                enabled: true,
              },
            ],
          },
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = JSON.parse(createRes.body).data;
      expect(created.config.secondaryAuthConfig.token).toBe('••••2222');
      expect(created.config.environments[0].authConfig.token).toBe('••••3333');
      const projectId = created.id;

      // Activate staging environment via quick-switch endpoint
      const actRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/environment/activate`,
        payload: { environment: 'staging' },
      });
      expect(actRes.statusCode).toBe(200);
      expect(JSON.parse(actRes.body).data.config.activeEnvironment).toBe('staging');

      // Scan v1, then switch to v2 & scan again -> must detect breaking Spec Drift & fire drift_detected webhook
      const scan1 = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/scan` });
      expect(scan1.statusCode).toBe(200);
      expect(JSON.parse(scan1.body).data.drift).toBeNull();

      specVersion = 2;
      const scan2 = await app.inject({ method: 'POST', url: `/api/projects/${projectId}/scan` });
      expect(scan2.statusCode).toBe(200);
      const scan2Data = JSON.parse(scan2.body).data;
      expect(scan2Data.drift.hasBreakingChanges).toBe(true);
      expect(scan2Data.drift.summary.endpointsRemoved).toBe(2); // GET /items and GET /legacy removed

      // Inspect /drift endpoint
      const driftRes = await app.inject({ method: 'GET', url: `/api/projects/${projectId}/drift` });
      expect(driftRes.statusCode).toBe(200);
      const driftPayload = JSON.parse(driftRes.body).data;
      expect(driftPayload.snapshots.length).toBeGreaterThanOrEqual(2);
      expect(driftPayload.latestDrift.hasBreakingChanges).toBe(true);

      // Test live webhook endpoint
      const whTestRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/webhooks/test`,
        payload: { webhookId: 'wh_1' },
      });
      expect(whTestRes.statusCode).toBe(200);
      expect(JSON.parse(whTestRes.body).data.deliveries[0].ok).toBe(true);
      expect(webhookPayloads.some((p) => p.projectId === projectId)).toBe(true);

      await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
    } finally {
      mockApiServer.close();
    }
  });

  it('8. Dynamic Personas masking, Flows CRUD (manual, AI compose, console import) & Deep Assertions execution', async () => {
    const mockServer = http.createServer(async (req, res) => {
      if (req.method === 'POST' && req.url === '/orders') {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: '550e8400-e29b-41d4-a716-446655440000',
            subtotal: 80,
            tax: 20,
            total: 100,
            status: 'pending',
          })
        );
        return;
      }
      if (req.method === 'PATCH' && req.url === '/orders/550e8400-e29b-41d4-a716-446655440000/approve') {
        if (req.headers['authorization'] !== 'Bearer mgr_secret_9999') {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Forbidden' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: '550e8400-e29b-41d4-a716-446655440000', status: 'approved' }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (mockServer.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const prevPublicKey = process.env.QAWIRE_LICENSE_PUBLIC_KEY;
    const prevLicenseKey = process.env.QAWIRE_LICENSE_KEY;
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    process.env.QAWIRE_LICENSE_PUBLIC_KEY = publicKey;
    process.env.QAWIRE_LICENSE_KEY = signLicensePayload(
      {
        v: 1,
        id: 'lic_test_server_mp',
        plan: 'pro',
        billingCycle: 'annual',
        licensedTo: 'Multi-Persona Test',
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 365 * 86400000).toISOString(),
      },
      privateKey
    );

    try {
      const pRes = await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: {
          name: 'Multi-Persona & Flows Test',
          baseUrl,
          config: {
            personas: [
              { id: 'p_c', key: 'customer', name: 'Customer', authConfig: { type: 'bearer', token: 'cust_secret_1111' } },
              { id: 'p_m', key: 'manager', name: 'Manager', authConfig: { type: 'bearer', token: 'mgr_secret_9999' } },
            ],
          },
        },
      });
      expect(pRes.statusCode).toBe(201);
      const proj = JSON.parse(pRes.body).data;
      expect(proj.config.personas[0].authConfig.token).toBe('••••1111');
      expect(proj.config.personas[1].authConfig.token).toBe('••••9999');
      const projectId = proj.id;

      // Create two endpoints
      const ep1 = JSON.parse(
        (await app.inject({ method: 'POST', url: `/api/projects/${projectId}/endpoints`, payload: { method: 'POST', path: '/orders', summary: 'Create Order' } })).body
      ).data;
      const ep2 = JSON.parse(
        (await app.inject({ method: 'POST', url: `/api/projects/${projectId}/endpoints`, payload: { method: 'PATCH', path: '/orders/{id}/approve', summary: 'Approve Order' } })).body
      ).data;

      // 1. Create Manual Multi-Persona Flow with Math + Type assertions & multi-status codes
      const createFlowRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/flows`,
        payload: {
          name: 'Order Create -> Manager Approve',
          steps: [
            {
              endpointId: ep1.id,
              method: 'POST',
              path: '/orders',
              action: 'Customer places order',
              persona: 'customer',
              outputCapture: { ORDER_ID: '$.id' },
              expectedStatus: 201,
              expected: {
                statusCode: 200,
                statusCodes: [200, 201],
                fieldTypes: [{ path: '$.id', expectedType: 'uuid' }],
                expressions: [{ expression: '$.total == $.subtotal + $.tax' }],
              },
            },
            {
              endpointId: ep2.id,
              method: 'PATCH',
              path: '/orders/{{state:ORDER_ID}}/approve',
              action: 'Manager approves order',
              persona: 'manager',
              expectedStatus: 200,
              expected: {
                statusCode: 200,
                expressions: [{ expression: "$.status == 'approved'" }],
              },
            },
          ],
        },
      });
      expect(createFlowRes.statusCode).toBe(201);
      const flow = JSON.parse(createFlowRes.body).data;
      expect(flow.steps).toHaveLength(2);

      // Run the flow -> both customer and manager steps + math/uuid assertions MUST pass
      const runFlowRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/flows/${flow.id}/run`,
        payload: {},
      });
      expect(runFlowRes.statusCode).toBe(200);
      const runData = JSON.parse(runFlowRes.body).data;
      expect(runData.passed).toBe(2);
      expect(runData.failed).toBe(0);

      // 2. Test AI Flow Composer endpoint
      const aiRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/flows/compose-ai`,
        payload: { prompt: 'العميل ينشئ طلب ثم المدير يوافق على الطلب' },
      });
      expect(aiRes.statusCode).toBe(200);
      expect(JSON.parse(aiRes.body).data.steps.length).toBeGreaterThanOrEqual(1);

      // 3. Test Record/Import from History endpoint
      const histRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/flows/from-history`,
        payload: {
          name: 'Imported Flow',
          requests: [
            { method: 'POST', url: `${baseUrl}/orders`, responseStatus: 201, responseBody: { id: 'ord_abc' } },
            { method: 'PATCH', url: `${baseUrl}/orders/ord_abc/approve`, responseStatus: 200 },
          ],
        },
      });
      expect(histRes.statusCode).toBe(200);
      const histDraft = JSON.parse(histRes.body).data;
      expect(histDraft.steps[1].path).toBe('/orders/{{state:STEP_1_ID}}/approve');

      // 3b. Test Auto-Discovered Response Fields & AI Assertion Composer endpoints
      const rfRes = await app.inject({
        method: 'GET',
        url: `/api/projects/${projectId}/endpoints/${ep1.id}/response-fields`,
      });
      expect(rfRes.statusCode).toBe(200);
      const rfData = JSON.parse(rfRes.body).data;
      expect(rfData.source).toBe('observed');
      expect(rfData.responseFields.some((f: any) => f.path === '$.total' && (f.expectedType === 'number' || f.expectedType === 'integer'))).toBe(true);
      expect(rfData.responseFields.some((f: any) => f.path === '$.id' && f.expectedType === 'uuid')).toBe(true);

      const compAssertRes = await app.inject({
        method: 'POST',
        url: `/api/projects/${projectId}/scenarios/compose-assertions`,
        payload: {
          endpointId: ep1.id,
          method: 'POST',
          path: '/orders',
          prompt: 'تأكد إن الـ id نوعه uuid والـ status تساوي pending وحالة 200, 201',
        },
      });
      expect(compAssertRes.statusCode).toBe(200);
      const compAssertData = JSON.parse(compAssertRes.body).data;
      expect(compAssertData.discoveredFieldsSource).toBe('observed');
      expect((compAssertData.fieldTypes?.length || 0) + (compAssertData.expressions?.length || 0)).toBeGreaterThan(0);

      // 4. Delete Flow & Project cleanly
      const delFlowRes = await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}/flows/${flow.id}` });
      expect(delFlowRes.statusCode).toBe(200);
      await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
    } finally {
      if (prevPublicKey === undefined) delete process.env.QAWIRE_LICENSE_PUBLIC_KEY;
      else process.env.QAWIRE_LICENSE_PUBLIC_KEY = prevPublicKey;
      if (prevLicenseKey === undefined) delete process.env.QAWIRE_LICENSE_KEY;
      else process.env.QAWIRE_LICENSE_KEY = prevLicenseKey;
      mockServer.close();
    }
  }, 15000);

  it('9. Zero-LLM deterministic analyze scoping, batch scenario upsert, and auto-refine unresolved failure clustering', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Zero-LLM & Batch Test',
        baseUrl: 'http://127.0.0.1:4700',
        sourceType: 'openapi',
        domain: 'ecommerce',
        config: {
          customHeaders: { 'X-Workspace': 'qawire-mcp' },
        },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const projectId = JSON.parse(createRes.body).data.id;

    const ep1 = JSON.parse(
      (
        await app.inject({
          method: 'POST',
          url: `/api/projects/${projectId}/endpoints`,
          payload: { path: '/api/items', method: 'GET', summary: 'List items', tags: ['Items'] },
        })
      ).body
    ).data;
    const ep2 = JSON.parse(
      (
        await app.inject({
          method: 'POST',
          url: `/api/projects/${projectId}/endpoints`,
          payload: { path: '/api/orders', method: 'POST', summary: 'Create order', tags: ['Orders'] },
        })
      ).body
    ).data;

    // 1. Scoped deterministic analyze (useAi: false, endpointFilter: '/items')
    const analyzeRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/analyze`,
      payload: { probeLive: false, useAi: false, endpointFilter: '/items' },
    });
    expect(analyzeRes.statusCode).toBe(200);
    const analyzeData = JSON.parse(analyzeRes.body).data;
    expect(analyzeData.analysisMode).toBe('deterministic');
    expect(analyzeData.endpointsAnalyzed).toBe(1);

    // 2. Batch scenario upsert: create 2 scenarios first
    const batchCreate = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/scenarios/batch`,
      payload: {
        scenarios: [
          {
            endpointId: ep1.id,
            name: 'Batch Happy Items',
            category: 'happy',
            request: { method: 'GET', path: '/api/items' },
            expected: { statusCode: 200 },
          },
          {
            endpointId: ep2.id,
            name: 'Batch Create Order',
            category: 'business',
            request: { method: 'POST', path: '/api/orders', body: { amount: 100 } },
            expected: { statusCode: 201 },
          },
        ],
      },
    });
    expect(batchCreate.statusCode).toBe(200);
    const batchCreateData = JSON.parse(batchCreate.body).data;
    expect(batchCreateData.created).toBe(2);
    expect(batchCreateData.updated).toBe(0);
    const createdOrderScId = batchCreateData.items[1].id;

    // Update one + create one in the same batch call
    const batchMixed = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/scenarios/batch`,
      payload: {
        scenarios: [
          {
            scenarioId: createdOrderScId,
            expected: { statusCodes: [200, 201] },
          },
          {
            endpointPath: '/api/items',
            method: 'GET',
            name: 'Batch Extra Check',
            category: 'edge',
          },
        ],
      },
    });
    expect(batchMixed.statusCode).toBe(200);
    const batchMixedData = JSON.parse(batchMixed.body).data;
    expect(batchMixedData.created).toBe(1);
    expect(batchMixedData.updated).toBe(1);

    // 3. Auto-refine returns unresolvedCount, unresolvedClusters & unresolvedFailures for domain failures
    const runId = 'run_unresolved_1';
    await dbModule.db.insert(schemaModule.testRuns).values({
      id: runId,
      projectId,
      scope: 'full',
      status: 'completed',
      totalScenarios: 1,
      executed: 1,
      passed: 0,
      failed: 1,
      config: {},
    });
    await dbModule.db.insert(schemaModule.testResults).values({
      id: 'res_unresolved_1',
      runId,
      scenarioId: createdOrderScId,
      endpointId: ep2.id,
      status: 'failed',
      requestData: { method: 'POST', url: 'http://127.0.0.1:4700/api/orders', body: { amount: 100 } },
      responseData: { statusCode: 422, body: { error: { message: 'Order credit limit exceeded' } } },
      duration: 18,
      assertionsData: [{ type: 'status_code', passed: false, message: 'Expected 201, got 422' }],
      assertionsPassed: 0,
      assertionsFailed: 1,
    });

    const refineRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/auto-refine`,
      payload: { runId },
    });
    expect(refineRes.statusCode).toBe(200);
    const refineData = JSON.parse(refineRes.body).data;
    expect(refineData.unresolvedCount).toBe(1);
    expect(refineData.unresolvedClusters).toHaveLength(1);
    expect(refineData.unresolvedClusters[0].statusCode).toBe(422);
    expect(refineData.unresolvedClusters[0].scenarioIds).toContain(createdOrderScId);
    expect(refineData.unresolvedFailures[0].responseBodySnippet).toContain('Order credit limit exceeded');

    await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
  });

  it('10. /api/manual/send resolves login_endpoint auth and ignores masked Authorization headers', async () => {
    const http = await import('node:http');
    const srv = http.createServer((req, res) => {
      if (req.url === '/auth/login' && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ token: 'real_live_jwt_999' }));
        return;
      }
      if (req.url === '/orders' && req.method === 'GET') {
        if (req.headers['authorization'] === 'Bearer real_live_jwt_999') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } else {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
        }
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as any).port;

    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/projects',
        payload: {
          name: 'Manual Auth Test',
          baseUrl: `http://127.0.0.1:${port}`,
          sourceType: 'url',
          authConfig: {
            type: 'login_endpoint',
            loginEndpoint: {
              path: '/auth/login',
              method: 'POST',
              tokenPath: '$.data.accessToken',
              body: { email: 'ahmed@test.com', password: 'secret' },
            },
          },
        },
      });
      expect(createRes.statusCode).toBe(201);
      const projectId = JSON.parse(createRes.body).data.id;

      const sendRes = await app.inject({
        method: 'POST',
        url: '/api/manual/send',
        payload: {
          projectId,
          method: 'GET',
          url: '/orders',
          headers: { Authorization: 'Bearer ••••_999' },
        },
      });
      expect(sendRes.statusCode).toBe(200);
      const sendBody = JSON.parse(sendRes.body);
      expect(sendBody.success).toBe(true);
      expect(sendBody.data.statusCode).toBe(200);
      expect(sendBody.data.body).toEqual({ ok: true });

      await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
    } finally {
      srv.close();
    }
  });

  it('11. POST /api/projects/:id/analyze preserves custom flows and existing scenarios when preserveExisting=true', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Preserve Flows & Scenarios API',
        baseUrl: 'http://127.0.0.1:4700',
        sourceType: 'url',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const projectId = JSON.parse(createRes.body).data.id;

    const epRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/endpoints`,
      payload: { path: '/api/orders', method: 'GET', summary: 'List orders', discoveredBy: 'manual' },
    });
    const endpointId = JSON.parse(epRes.body).data.id;

    // Create a manual flow + step
    const flowRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/flows`,
      payload: {
        name: 'My Custom Order Flow',
        description: 'Custom flow',
        steps: [{ endpointId, action: 'List orders', order: 1 }],
      },
    });
    expect(flowRes.statusCode).toBe(201);
    const customFlowId = JSON.parse(flowRes.body).data.id;

    // Run first analyze with preserveExisting: true
    const firstRun = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/analyze`,
      payload: { probeLive: false, useAi: false, preserveExisting: true },
    });
    expect(firstRun.statusCode).toBe(200);

    // Custom flow must still exist
    const flowsRes = await app.inject({ method: 'GET', url: `/api/projects/${projectId}/flows` });
    const flowsList = JSON.parse(flowsRes.body).data;
    expect(flowsList.some((f: any) => f.id === customFlowId)).toBe(true);

    const scBefore = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${projectId}/scenarios` })).body
    ).data;
    expect(scBefore.length).toBeGreaterThan(0);

    // Run second analyze with preserveExisting: true — existing scenarios must remain active & not duplicated
    const secondRun = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/analyze`,
      payload: { probeLive: false, useAi: false, preserveExisting: true },
    });
    expect(secondRun.statusCode).toBe(200);

    const scAfter = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${projectId}/scenarios` })).body
    ).data;
    expect(scAfter.length).toBe(scBefore.length);

    // Even a default analyze (preserveExisting=false) must NEVER delete manual flows
    const thirdRun = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/analyze`,
      payload: { probeLive: false, useAi: false },
    });
    expect(thirdRun.statusCode).toBe(200);
    const flowsAfterDefault = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${projectId}/flows` })).body
    ).data;
    expect(flowsAfterDefault.some((f: any) => f.id === customFlowId)).toBe(true);

    await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
  });

  it('12. POST /api/projects/:id/scan deduplicates duplicate (method, path) entries in Postman collections', async () => {
    const duplicatePostman = JSON.stringify({
      info: { name: 'Dup Test API', schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' },
      item: [
        {
          name: 'Create Order (Empty)',
          request: {
            method: 'POST',
            url: { raw: '{{baseUrl}}/api/v1/orders', host: ['{{baseUrl}}'], path: ['api', 'v1', 'orders'] },
          },
        },
        {
          name: 'Create Order (With Body)',
          request: {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            body: { mode: 'raw', raw: JSON.stringify({ itemName: 'Widget', qty: 2 }) },
            url: { raw: '{{baseUrl}}/api/v1/orders', host: ['{{baseUrl}}'], path: ['api', 'v1', 'orders'] },
          },
        },
      ],
    });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Dedup Postman Scan Test',
        baseUrl: 'http://127.0.0.1:4700',
        sourceType: 'postman',
        sourceValue: duplicatePostman,
      },
    });
    expect(createRes.statusCode).toBe(201);
    const projectId = JSON.parse(createRes.body).data.id;

    const scanRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/scan`,
    });
    expect(scanRes.statusCode).toBe(200);
    const scanBody = JSON.parse(scanRes.body);
    expect(scanBody.success).toBe(true);
    expect(scanBody.data.endpointsSaved).toBe(1);

    await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
  });
});
