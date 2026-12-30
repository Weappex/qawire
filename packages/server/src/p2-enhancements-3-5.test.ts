import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { eq } from 'drizzle-orm';

const tempDbPath = path.join(
  os.tmpdir(),
  `qawire-p2-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
);
process.env.DATABASE_PATH = tempDbPath;
process.env.NODE_ENV = 'test';

describe('P2 Enhancements (#3, #5) — @qawire/server', () => {
  let app: FastifyInstance;
  let dbModule: typeof import('./db/index.js');
  let schemaModule: typeof import('./db/schema.js');
  let analysisService: typeof import('./services/analysis.service.js');

  beforeAll(async () => {
    const initMod = await import('./db/init.js');
    dbModule = await import('./db/index.js');
    schemaModule = await import('./db/schema.js');
    analysisService = await import('./services/analysis.service.js');
    const appMod = await import('./app.js');

    await initMod.initializeDatabase();
    app = await appMod.buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('Issue #3: rejects literal "undefined" projectId with 400 VALIDATION_ERROR', async () => {
    const res1 = await app.inject({ method: 'GET', url: '/api/projects/undefined' });
    expect(res1.statusCode).toBe(400);
    expect(JSON.parse(res1.body).error.code).toBe('VALIDATION_ERROR');

    const res2 = await app.inject({ method: 'GET', url: '/api/projects/undefined/endpoints' });
    expect(res2.statusCode).toBe(400);
    expect(JSON.parse(res2.body).error.code).toBe('VALIDATION_ERROR');
  });

  it('Issue #3: supports Context Shield pagination, controllerFilter, and summaryOnly on endpoints/scenarios/flows', async () => {
    const pid = 'prj_ctx_shield';
    await dbModule.db.insert(schemaModule.projects).values({
      id: pid,
      name: 'Context Shield Project',
      baseUrl: 'http://127.0.0.1:9999',
      sourceType: 'openapi',
      domain: 'education',
      status: 'scanned',
      config: {},
    } as any);

    const epRows: any[] = [];
    for (let i = 0; i < 30; i++) {
      epRows.push({
        id: `ep_cs_${i}`,
        projectId: pid,
        path: `/api/v1/academic/items-${i}`,
        method: i % 2 === 0 ? 'GET' : 'POST',
        summary: `Academic endpoint ${i}`,
        description: 'x'.repeat(800),
        tags: [i < 25 ? 'Academic' : 'Finance'],
        authRequired: true,
        responseSchema: { type: 'object', properties: { data: { type: 'string', description: 'y'.repeat(1000) } } },
        discoveredBy: 'openapi',
        fieldCount: 1,
      });
    }
    await dbModule.db.insert(schemaModule.endpoints).values(epRows);

    const res = await app.inject({
      method: 'GET',
      url: `/api/projects/${pid}/endpoints?tag=Academic&page=1&pageSize=20&summaryOnly=true`,
    });
    expect(res.statusCode).toBe(200);
    expect(Buffer.byteLength(res.body, 'utf8')).toBeLessThan(15 * 1024);
    const parsed = JSON.parse(res.body);
    expect(parsed.data).toHaveLength(20);
    expect(parsed.pagination).toEqual({
      page: 1,
      pageSize: 20,
      total: 25,
      totalPages: 2,
      hasMore: true,
    });
    expect(parsed.data[0].responseSchema).toBeUndefined();
    expect(parsed.data[0].description).toBeUndefined();

    await dbModule.db.insert(schemaModule.businessFlows).values({
      id: 'flow_x',
      projectId: pid,
      name: 'Academic Flow X',
      description: 'desc',
      domain: 'education',
      priority: 1,
      status: 'confirmed',
      discoveredBy: 'manual',
    } as any);
    await dbModule.db.insert(schemaModule.flowSteps).values({
      id: 'step_x',
      flowId: 'flow_x',
      endpointId: 'ep_cs_1',
      stepOrder: 1,
      action: 'Create Item 1',
      bodyOverrides: { huge: 'w'.repeat(1000) },
      expectedStatus: 201,
    } as any);

    // Scenarios pagination & summaryOnly
    await dbModule.db.insert(schemaModule.testScenarios).values([
      {
        id: 'sc_cs_1',
        projectId: pid,
        endpointId: 'ep_cs_0',
        category: 'happy',
        priority: 'high',
        tags: ['academic'],
        name: 'List Items 0',
        description: 'desc',
        request: { method: 'GET', path: '/api/v1/academic/items-0', body: { big: 'z'.repeat(500) } },
        expected: { statusCode: 200 },
        dependsOn: [],
        requiresState: {},
        producesState: {},
        generatedBy: 'manual',
        enabled: true,
      },
      {
        id: 'sc_cs_2',
        projectId: pid,
        endpointId: 'ep_cs_1',
        category: 'business',
        flowId: 'flow_x',
        flowStepId: 'step_x',
        priority: 'medium',
        tags: ['finance'],
        name: 'Create Item 1',
        description: 'desc',
        request: { method: 'POST', path: '/api/v1/academic/items-1', body: {} },
        expected: { statusCode: 201 },
        dependsOn: [],
        requiresState: {},
        producesState: {},
        generatedBy: 'manual',
        enabled: true,
      },
    ] as any);

    const scRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${pid}/scenarios?excludeFlowSteps=true&page=1&pageSize=10&summaryOnly=true`,
    });
    expect(scRes.statusCode).toBe(200);
    const scBody = JSON.parse(scRes.body);
    expect(scBody.data).toHaveLength(1);
    expect(scBody.data[0].id).toBe('sc_cs_1');
    expect(scBody.data[0].request).toBeUndefined();

    const flRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${pid}/flows?domain=education&page=1&pageSize=10&summaryOnly=true`,
    });
    expect(flRes.statusCode).toBe(200);
    const flBody = JSON.parse(flRes.body);
    expect(flBody.data).toHaveLength(1);
    expect(flBody.data[0].stepCount).toBe(1);
    expect(flBody.data[0].steps[0].bodyOverrides).toBeUndefined();
    expect(flBody.pagination.total).toBe(1);
  });

  it('Issue #3: import_blueprint persists scenarios using request.path/method fallback and reports skippedScenarios', async () => {
    const pid = 'prj_bp_imp';
    await dbModule.db.insert(schemaModule.projects).values({
      id: pid,
      name: 'BP Import Project',
      baseUrl: 'http://127.0.0.1:9999',
      sourceType: 'blueprint',
      domain: 'saas',
      status: 'ready',
      config: {},
    } as any);

    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${pid}/blueprint`,
      payload: {
        blueprint: {
          endpoints: [
            { path: '/api/v1/items/{id}', method: 'POST', summary: 'Update item', fields: [] },
          ],
          scenarios: [
            {
              name: 'Matched via request template',
              request: { method: 'POST', path: '/api/v1/items/12345678-1234-1234-1234-1234567890ab' },
              expected: { statusCode: 200 },
            },
            {
              name: 'Unmatched orphan',
              request: { method: 'DELETE', path: '/api/v1/does-not-exist' },
              expected: { statusCode: 200 },
            },
          ],
        },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body).data;
    expect(body.insertedEndpoints).toBe(1);
    expect(body.insertedScenarios).toBe(1);
    expect(body.skippedCount).toBe(1);
    expect(body.skippedScenarios[0].name).toBe('Unmatched orphan');
  });

  it('Issue #3: POST /flows warns when step references an unconfigured persona', async () => {
    const pid = 'prj_flow_persona';
    await dbModule.db.insert(schemaModule.projects).values({
      id: pid,
      name: 'Persona Check Project',
      baseUrl: 'http://127.0.0.1:9999',
      sourceType: 'openapi',
      domain: 'saas',
      status: 'ready',
      config: { personas: [{ key: 'admin', name: 'Admin' }] },
    } as any);

    const res = await app.inject({
      method: 'POST',
      url: `/api/projects/${pid}/flows`,
      payload: {
        name: 'Ghost Persona Flow',
        steps: [
          { method: 'GET', path: '/api/items', action: 'List', persona: 'ghost_role' },
        ],
      },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.body).data;
    expect(Array.isArray(body.warnings)).toBe(true);
    expect(body.warnings[0]).toContain('ghost_role');
  });

  it('Issue #3 & #5: upsertScannedBlueprint supports pruneStale and detects payloadDrift warnings', async () => {
    const pid = 'prj_prune_drift';
    await dbModule.db.insert(schemaModule.projects).values({
      id: pid,
      name: 'Prune & Drift Project',
      baseUrl: 'http://127.0.0.1:9999',
      sourceType: 'openapi',
      domain: 'saas',
      status: 'scanned',
      config: {},
    } as any);
    await dbModule.db.insert(schemaModule.endpoints).values([
      {
        id: 'ep_stale',
        projectId: pid,
        path: '/api/v1/old-route',
        method: 'GET',
        discoveredBy: 'openapi',
        fieldCount: 0,
      },
      {
        id: 'ep_manual',
        projectId: pid,
        path: '/api/v1/manual-route',
        method: 'GET',
        discoveredBy: 'manual',
        fieldCount: 0,
      },
      {
        id: 'ep_wf',
        projectId: pid,
        path: '/api/v1/workflows/dry-run',
        method: 'POST',
        discoveredBy: 'openapi',
        fieldCount: 0,
      },
    ] as any);
    await dbModule.db.insert(schemaModule.testScenarios).values({
      id: 'sc_wf_drift',
      projectId: pid,
      endpointId: 'ep_wf',
      category: 'business',
      priority: 'high',
      name: 'Workflow Dry Run',
      description: 'desc',
      request: {
        method: 'POST',
        path: '/api/v1/workflows/dry-run',
        body: { steps: [{ actorRole: 'Admin' }] },
      },
      expected: { statusCode: 200 },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      generatedBy: 'manual',
      enabled: true,
    } as any);

    const stats = await analysisService.upsertScannedBlueprint(
      pid,
      {
        version: '1.0.0',
        metadata: {
          title: 'Test',
          version: '1.0.0',
          baseUrl: 'http://127.0.0.1:9999',
          source: 'openapi',
          extractedAt: new Date().toISOString(),
        },
        endpoints: [
          {
            path: '/api/v1/workflows/dry-run',
            method: 'POST',
            summary: 'Dry run',
            tags: ['Workflows'],
            isPublic: false,
            expectedResponses: [],
            fields: [
              { name: 'steps', path: 'steps', type: 'array', location: 'body', required: true },
              { name: 'simulatedRole', path: 'steps[].simulatedRole', type: 'string', location: 'body', required: true },
            ],
          },
        ],
      } as any,
      { pruneStale: true }
    );

    expect(stats.prunedEndpoints).toBe(1);
    const remainingEps = await dbModule.db.query.endpoints.findMany({
      where: eq(schemaModule.endpoints.projectId, pid),
    });
    const remainingPaths = remainingEps.map((e) => e.path).sort();
    expect(remainingPaths).toEqual(['/api/v1/manual-route', '/api/v1/workflows/dry-run']);
    expect(stats.payloadDrift.length).toBeGreaterThanOrEqual(1);
    expect(stats.payloadDrift[0].unknownFields).toContain('steps[].actorRole');
    expect(stats.payloadDrift[0].missingRequiredFields).toContain('steps[].simulatedRole');
  });

  it('Issue #5: filterPersistentVariables & isolatedState prevent ephemeral entity IDs from leaking into project.config.variables', () => {
    const filtered = analysisService.filterPersistentVariables(
      {
        AUTH_TOKEN: 'jwt_123',
        __tenant__: 'tenant-a',
        AUDIT_WF_DEF_V2_ID: 'uuid-stale',
        ENTITY_STUDENT_ID: 'uuid-student',
        LAST_ID: 'uuid-last',
        CUSTOM_FLAG: 'keep-me',
      },
      { CUSTOM_FLAG: 'old-val' }
    );
    expect(filtered).toEqual({
      AUTH_TOKEN: 'jwt_123',
      __tenant__: 'tenant-a',
      CUSTOM_FLAG: 'keep-me',
    });
    expect(analysisService.isEphemeralEntityVariable('AUDIT_WF_DEF_V2_ID')).toBe(true);
    expect(analysisService.isEphemeralEntityVariable('AUTH_TOKEN')).toBe(false);
    expect(analysisService.isEphemeralEntityVariable('__tenant__')).toBe(false);
  });
});
