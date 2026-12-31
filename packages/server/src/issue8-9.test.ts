import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const tempDbPath = path.join(
  os.tmpdir(),
  `qawire-issue89-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
);
process.env.DATABASE_PATH = tempDbPath;
process.env.NODE_ENV = 'test';

describe('Issues #8 & #9 Server Regressions', () => {
  let app: FastifyInstance;
  let safeCodeDir: string;

  beforeAll(async () => {
    safeCodeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qawire-cb-'));
    const initMod = await import('./db/init.js');
    const appMod = await import('./app.js');
    await initMod.initializeDatabase();
    app = await appMod.buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app?.close();
    fs.rmSync(safeCodeDir, { recursive: true, force: true });
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('persists and returns codebasePath on POST /api/projects (top-level or config.codebasePath)', async () => {
    const res1 = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Hybrid TopLevel',
        baseUrl: 'http://127.0.0.1:5073',
        sourceType: 'openapi',
        codebasePath: safeCodeDir,
      },
    });
    expect(res1.statusCode).toBe(201);
    const p1 = JSON.parse(res1.body).data;
    expect(p1.config?.codebasePath).toBe(safeCodeDir);

    const getRes = await app.inject({ method: 'GET', url: `/api/projects/${p1.id}` });
    expect(JSON.parse(getRes.body).data.config?.codebasePath).toBe(safeCodeDir);

    const res2 = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Hybrid Config',
        baseUrl: 'http://127.0.0.1:5073',
        sourceType: 'openapi',
        config: { codebasePath: safeCodeDir },
      },
    });
    expect(res2.statusCode).toBe(201);
    const p2 = JSON.parse(res2.body).data;
    expect(p2.config?.codebasePath).toBe(safeCodeDir);

    await app.inject({ method: 'DELETE', url: `/api/projects/${p1.id}` });
    await app.inject({ method: 'DELETE', url: `/api/projects/${p2.id}` });
  });

  it('returns accurate error when scenarioIds matches 0 scenarios and computes live endpoint scenarioCount', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Counter & Filter Test',
        baseUrl: 'http://127.0.0.1:5073',
        sourceType: 'openapi',
      },
    });
    const projectId = JSON.parse(createRes.body).data.id;

    // Create an endpoint
    const epRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/endpoints`,
      payload: { method: 'GET', path: '/api/v1/items', summary: 'List items' },
    });
    expect(epRes.statusCode).toBe(201);
    const epId = JSON.parse(epRes.body).data.id;

    // Add a scenario via batch-upsert or direct scenarios route
    const scRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/scenarios`,
      payload: {
        endpointId: epId,
        name: 'Happy List',
        category: 'happy',
        request: { method: 'GET', path: '/api/v1/items' },
        expected: { statusCode: 200 },
      },
    });
    expect(scRes.statusCode).toBe(201);

    // Check live endpoint scenarioCount via list and detail endpoints
    const listEpRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/endpoints`,
    });
    expect(listEpRes.statusCode).toBe(200);
    const listedEp = JSON.parse(listEpRes.body).data.find((e: any) => e.id === epId);
    expect(listedEp.scenarioCount).toBe(1);

    const detailEpRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/endpoints/${epId}`,
    });
    expect(detailEpRes.statusCode).toBe(200);
    expect(JSON.parse(detailEpRes.body).data.scenarioCount).toBe(1);

    // Calling POST /test with non-matching scenarioIds should give an accurate message
    const runRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/test`,
      payload: { scenarioIds: ['sc_does_not_exist'] },
    });
    expect(runRes.statusCode).toBe(400);
    expect(JSON.parse(runRes.body).error).toBe(
      'No matching scenarios found for the provided scenarioIds.'
    );

    await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
  });

  it('derives flow step expectedStatus from expected.statusCodes and scopes analyze controllerFilter exactly', async () => {
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Flow & Analyze Filter Regression',
        baseUrl: 'http://127.0.0.1:5073',
        sourceType: 'openapi',
      },
    });
    const projectId = JSON.parse(createRes.body).data.id;

    // Seed two endpoints: one tagged Audit, one tagged Compliance whose path/summary contains "audit"
    await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/endpoints`,
      payload: { method: 'GET', path: '/api/v1/audit/logs', summary: 'List audit logs', tags: ['Audit'] },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/endpoints`,
      payload: { method: 'GET', path: '/api/v1/compliance/audit-trail', summary: 'Compliance audit trail', tags: ['Compliance'] },
    });
    await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/endpoints`,
      payload: { method: 'POST', path: '/api/v1/auth/register', summary: 'Register user', tags: ['Auth'] },
    });

    // Flow step with expected.statusCodes: [403] and no expectedStatus must NOT default to 201
    const flowRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/flows`,
      payload: {
        name: 'RBAC Guard Flow',
        steps: [
          {
            method: 'POST',
            path: '/api/v1/auth/register',
            action: 'Student denied register',
            expected: { statusCodes: [403] },
          },
        ],
      },
    });
    expect(flowRes.statusCode).toBe(201);
    const step = JSON.parse(flowRes.body).data.steps[0];
    expect(step.expectedStatus).toBe(403);
    expect(step.expectedConfig.statusCode).toBe(403);

    // Analyze with controllerFilter: ["Audit"] must include ONLY Audit, NOT Compliance
    const analyzeRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/analyze`,
      payload: {
        useAi: false,
        controllerFilter: ['Audit'],
      },
    });
    expect(analyzeRes.statusCode).toBe(200);
    const analyzeData = JSON.parse(analyzeRes.body).data;
    expect(analyzeData.endpointsAnalyzed).toBe(1);
    expect(analyzeData.resourceGroups.map((g: any) => g.name)).toEqual(['Audit']);

    await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
  });
});
