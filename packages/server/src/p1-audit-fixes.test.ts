import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const tempDbPath = path.join(
  os.tmpdir(),
  `qawire-p1-fixes-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
);
process.env.DATABASE_PATH = tempDbPath;
process.env.NODE_ENV = 'test';

describe('P1 Audit Fixes (#1, #2, #6) — @qawire/server', () => {
  let app: FastifyInstance;
  let dbModule: typeof import('./db/index.js');
  let schemaModule: typeof import('./db/schema.js');
  let selectScenariosForRun: typeof import('./routes/test-run.js').selectScenariosForRun;
  let matchEndpointByPathTemplate: typeof import('./routes/flows.js').matchEndpointByPathTemplate;
  let targetServer: http.Server;
  let targetBaseUrl: string;

  beforeAll(async () => {
    targetServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, path: req.url }));
    });
    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
    const addr = targetServer.address() as { port: number };
    targetBaseUrl = `http://127.0.0.1:${addr.port}`;

    const initMod = await import('./db/init.js');
    dbModule = await import('./db/index.js');
    schemaModule = await import('./db/schema.js');
    ({ selectScenariosForRun } = await import('./routes/test-run.js'));
    ({ matchEndpointByPathTemplate } = await import('./routes/flows.js'));
    const appMod = await import('./app.js');

    await initMod.initializeDatabase();
    app = await appMod.buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => targetServer.close(() => resolve()));
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('Issue #1: manual/send returns descriptive SecurityGuardError message (not generic Forbidden)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/manual/send',
      payload: { method: 'GET', url: 'http://169.254.169.254/latest/meta-data/' },
    });
    expect(res.statusCode).toBe(403);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('SSRF_BLOCKED');
    expect(body.error.message).toMatch(/metadata/i);
  });

  it('Issue #1: full-pipeline succeeds on blueprint projects and blocks metadata baseUrl with 403', async () => {
    // 1. Seed a blueprint project whose sourceValue is a plain URL (the exact crash repro)
    const bpProjectId = 'prj_bp_p1';
    await dbModule.db.insert(schemaModule.projects).values({
      id: bpProjectId,
      name: 'Blueprint Pipeline Project',
      baseUrl: targetBaseUrl,
      sourceType: 'blueprint',
      sourceValue: targetBaseUrl,
      domain: 'saas',
      status: 'ready',
      config: {},
    } as any);
    await dbModule.db.insert(schemaModule.endpoints).values({
      id: 'ep_bp_items',
      projectId: bpProjectId,
      path: '/items',
      method: 'GET',
      summary: 'List items',
      tags: ['Items'],
      authRequired: false,
      discoveredBy: 'blueprint',
      fieldCount: 0,
    } as any);

    const okRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${bpProjectId}/full-pipeline`,
      payload: { useAi: false },
    });
    expect(okRes.statusCode).toBe(200);
    const okBody = JSON.parse(okRes.body);
    expect(okBody.success).toBe(true);
    expect(okBody.data.scan.endpointsFound).toBe(1);

    // 2. Metadata SSRF baseUrl is blocked with 403
    const ssrfProjectId = 'prj_ssrf_p1';
    await dbModule.db.insert(schemaModule.projects).values({
      id: ssrfProjectId,
      name: 'SSRF Project',
      baseUrl: 'http://169.254.169.254/latest/meta-data/',
      sourceType: 'blueprint',
      sourceValue: 'http://169.254.169.254/latest/meta-data/',
      domain: 'saas',
      status: 'ready',
      config: {},
    } as any);

    const blockedRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${ssrfProjectId}/full-pipeline`,
      payload: { useAi: false },
    });
    expect(blockedRes.statusCode).toBe(403);
    const blockedBody = JSON.parse(blockedRes.body);
    expect(blockedBody.error.code).toBe('SSRF_BLOCKED');
  });

  it('Issue #2: LoadTestService rejects explicit maxRps > 50 and caps staged_vus to Community maxRps 50', async () => {
    const loadProjectId = 'prj_load_cap';
    await dbModule.db.insert(schemaModule.projects).values({
      id: loadProjectId,
      name: 'Load Cap Project',
      baseUrl: targetBaseUrl,
      sourceType: 'url',
      sourceValue: targetBaseUrl,
      domain: 'saas',
      status: 'ready',
      config: {},
    } as any);

    const rejected = await app.inject({
      method: 'POST',
      url: `/api/projects/${loadProjectId}/load-tests/run`,
      payload: {
        config: {
          mode: 'staged_vus',
          targetProtocol: 'http',
          stages: [{ durationSec: 1, target: 5 }],
          maxVus: 5,
          maxRps: 200,
          targets: [{ method: 'GET', url: '/items' }],
        },
      },
    });
    expect(rejected.statusCode).toBe(402);

    const allowed = await app.inject({
      method: 'POST',
      url: `/api/projects/${loadProjectId}/load-tests/run`,
      payload: {
        config: {
          mode: 'staged_vus',
          targetProtocol: 'http',
          stages: [{ durationSec: 1, target: 5 }],
          maxVus: 5,
          targets: [{ method: 'GET', url: '/items' }],
        },
      },
    });
    expect(allowed.statusCode).toBe(202);
    const allowedBody = JSON.parse(allowed.body);
    const runId = allowedBody.data.runId;
    expect(runId).toBeTruthy();

    const runsRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${loadProjectId}/load-tests/runs`,
    });
    expect(runsRes.statusCode).toBe(200);
    const runRecord = JSON.parse(runsRes.body).data.find((r: any) => r.id === runId);
    expect(runRecord).toBeDefined();
    expect(runRecord.configSnapshot.maxRps).toBe(50);

    // Wait briefly or cancel so the 1s run finishes cleanly before targetServer closes
    await app.inject({
      method: 'POST',
      url: `/api/projects/${loadProjectId}/load-tests/runs/${runId}/cancel`,
    });
    await new Promise((r) => setTimeout(r, 150));
  });

  it('Issue #6: selectScenariosForRun supports excludeFlowSteps, scenarioIds, tags, includeDependencies, and missing dep tracking', () => {
    const all = [
      { id: 'sc_setup', name: 'setup', category: 'validation', flowId: null, flowStepId: null, tags: ['smoke'], dependsOn: [], request: { path: '/wf' } },
      { id: 'sc_mid', name: 'mid', category: 'business', flowId: null, flowStepId: null, tags: ['core'], dependsOn: ['sc_setup'], request: { path: '/wf/mid' } },
      { id: 'sc_pub', name: 'pub', category: 'happy', flowId: null, flowStepId: null, tags: ['publish'], dependsOn: ['sc_mid'], request: { path: '/wf/pub' } },
      { id: 'sc_flow', name: 'flow step', category: 'happy', flowId: 'flow_1', flowStepId: 'step_1', tags: ['publish'], dependsOn: [], request: { path: '/wf/step' } },
    ];

    const standalone = selectScenariosForRun(all, { excludeFlowSteps: true });
    expect(standalone.scenarios.map((s) => s.id)).toEqual(['sc_setup', 'sc_mid', 'sc_pub']);

    const byId = selectScenariosForRun(all, { scenarioIds: ['sc_pub'], standaloneOnly: true });
    expect(byId.scenarios.map((s) => s.id)).toEqual(['sc_pub']);
    expect(byId.missingDependenciesByScenarioId.sc_pub).toEqual(['sc_mid']);

    const withDeps = selectScenariosForRun(all, { tags: ['publish'], excludeFlowSteps: true, includeDependencies: true });
    expect(withDeps.scenarios.map((s) => s.id).sort()).toEqual(['sc_mid', 'sc_pub', 'sc_setup']);
    expect(Object.keys(withDeps.missingDependenciesByScenarioId)).toHaveLength(0);

    // Transitive missing dependency propagation when upstream setup is excluded
    const chain = selectScenariosForRun(all, { scenarioIds: ['sc_mid', 'sc_pub'], includeDependencies: false });
    expect(chain.missingDependenciesByScenarioId.sc_mid).toEqual(['sc_setup']);
    expect(chain.missingDependenciesByScenarioId.sc_pub).toEqual(['sc_mid']);
  });

  it('Issue #6: matchEndpointByPathTemplate binds concrete UUID and {{state:*}} paths and never falls back to index 0', () => {
    const eps = [
      { id: 'ep_years', method: 'GET', path: '/api/v1/academic/years' },
      { id: 'ep_dry_run', method: 'POST', path: '/api/v1/workflows/definitions/{id}/dry-run' },
      { id: 'ep_item', method: 'GET', path: '/api/v1/items/{id}' },
    ];

    const uuidMatch = matchEndpointByPathTemplate(
      eps,
      'POST',
      '/api/v1/workflows/definitions/e6d17656-2a66-47dd-a32d-79366470dc94/dry-run?foo=1'
    );
    expect(uuidMatch?.id).toBe('ep_dry_run');

    const stateMatch = matchEndpointByPathTemplate(
      eps,
      'POST',
      '/api/v1/workflows/definitions/{{state:WF_DEF_ID}}/dry-run'
    );
    expect(stateMatch?.id).toBe('ep_dry_run');

    const unmatched = matchEndpointByPathTemplate(eps, 'DELETE', '/api/v1/nonexistent/resource');
    expect(unmatched).toBeUndefined();

    // Parameterized step segment must NOT falsely match a static endpoint segment
    const staticTrap = matchEndpointByPathTemplate(
      [{ id: 'ep_summary', method: 'GET', path: '/api/v1/items/summary' }],
      'GET',
      '/api/v1/items/{{state:ITEM_ID}}'
    );
    expect(staticTrap).toBeUndefined();
  });
});
