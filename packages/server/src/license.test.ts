import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { signLicensePayload } from '@qawire/core';
import { buildApp } from './app.js';
import { db } from './db/index.js';
import { initializeDatabase } from './db/init.js';
import { projects, settings, testRuns, reports } from './db/schema.js';
import { licenseService } from './services/license.service.js';
import type { FastifyInstance } from 'fastify';

describe('Open-Core Licensing, Tiered Feature Gates, Executive Report & 1-Click Demo', () => {
  let app: FastifyInstance;
  let projectId: string;
  let multiPersonaProjectId: string;
  let reportId: string;
  let prevPublicKey: string | undefined;
  let prevLicenseKey: string | undefined;
  const createdProjectIds: string[] = [];

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  beforeAll(async () => {
    prevPublicKey = process.env.QAWIRE_LICENSE_PUBLIC_KEY;
    prevLicenseKey = process.env.QAWIRE_LICENSE_KEY;
    process.env.QAWIRE_LICENSE_PUBLIC_KEY = publicKey;
    delete process.env.QAWIRE_LICENSE_KEY;

    await initializeDatabase();
    await db.delete(settings).where(inArray(settings.key, ['license', 'license_trial']));

    app = await buildApp();
    await app.ready();

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'License Gate Test API',
        baseUrl: 'http://127.0.0.1:4700/api/store',
        sourceType: 'url',
      },
    });
    projectId = JSON.parse(createRes.body).data.id;
    createdProjectIds.push(projectId);

    // Seed an endpoint so frontend-guide and flows have real data
    await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/endpoints`,
      payload: {
        path: '/items',
        method: 'GET',
        summary: 'List Items',
        tags: ['Items'],
      },
    });

    // Multi-persona project for RBAC/IDOR gating checks
    const mpRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Multi-Persona Gate Test',
        baseUrl: 'http://127.0.0.1:4700/api/store',
        sourceType: 'url',
        config: {
          personas: [
            { id: 'p1', key: 'customer', name: 'Customer', authConfig: { type: 'bearer', token: 'tok_c' } },
            { id: 'p2', key: 'admin', name: 'Admin', authConfig: { type: 'bearer', token: 'tok_a' } },
          ],
        },
      },
    });
    multiPersonaProjectId = JSON.parse(mpRes.body).data.id;
    createdProjectIds.push(multiPersonaProjectId);

    await app.inject({
      method: 'POST',
      url: `/api/projects/${multiPersonaProjectId}/flows`,
      payload: {
        name: 'MP Flow 1',
        steps: [{ method: 'GET', path: '/items', action: 'List', persona: 'customer' }],
      },
    });

    const runId = `run_lic_${Date.now()}`;
    reportId = `rep_lic_${Date.now()}`;
    await db.insert(testRuns).values({
      id: runId,
      projectId,
      scope: 'full',
      status: 'completed',
      config: {},
      totalScenarios: 2,
      executed: 2,
      passed: 2,
      failed: 0,
      passRate: 100,
      healthScore: 96,
    });
    await db.insert(reports).values({
      id: reportId,
      runId,
      projectId,
      healthScore: 96,
      grade: 'A+',
      summary: 'All smoke checks passed.',
      stats: { total: 2, passed: 2, failed: 0, avgResponseTime: 45 },
      coverage: {},
      findings: [],
      recommendations: ['Keep regression gate enabled.'],
    });
  });

  afterAll(async () => {
    await db.delete(settings).where(inArray(settings.key, ['license', 'license_trial']));
    for (const pid of createdProjectIds) {
      await db.delete(projects).where(eq(projects.id, pid));
    }
    if (prevPublicKey === undefined) delete process.env.QAWIRE_LICENSE_PUBLIC_KEY;
    else process.env.QAWIRE_LICENSE_PUBLIC_KEY = prevPublicKey;
    if (prevLicenseKey === undefined) delete process.env.QAWIRE_LICENSE_KEY;
    else process.env.QAWIRE_LICENSE_KEY = prevLicenseKey;
    await app.close();
  });

  it('defaults to Community plan and enforces 402 on gated features and >2 flows', async () => {
    const statusRes = await app.inject({ method: 'GET', url: '/api/license' });
    expect(statusRes.statusCode).toBe(200);
    const status = JSON.parse(statusRes.body).data;
    expect(status.plan).toBe('community');
    expect(status.billingCycle).toBe('free');
    expect(status.limits).toEqual({ maxVus: 15, maxRps: 50, maxFlows: 2, maxPersonas: 1 });
    expect(status.trialAvailable).toBe(true);

    // Load test >15 VUs -> 402
    const loadRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/load-tests/run`,
      payload: {
        config: {
          mode: 'staged_vus',
          targetProtocol: 'http',
          stages: [{ durationSec: 2, target: 25 }],
          maxVus: 25,
          targets: [{ protocol: 'http', method: 'GET', url: 'http://127.0.0.1:4700/api/health' }],
        },
      },
    });
    expect(loadRes.statusCode).toBe(402);
    expect(JSON.parse(loadRes.body).error.code).toBe('LICENSE_REQUIRED');

    // Protocols Studio -> 402
    const wsRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/protocols/ws/run`,
      payload: { spec: { url: 'ws://127.0.0.1:9999/ws', steps: [] } },
    });
    expect(wsRes.statusCode).toBe(402);
    expect(JSON.parse(wsRes.body).error.feature).toBe('protocols_studio');

    const grpcInspectRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/protocols/grpc/inspect`,
      payload: { target: '127.0.0.1:50051' },
    });
    expect(grpcInspectRes.statusCode).toBe(402);
    expect(JSON.parse(grpcInspectRes.body).error.feature).toBe('protocols_studio');

    // Frontend Guide -> 402
    const fgRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/frontend-guide`,
      payload: { targetStack: 'nextjs', useAi: false },
    });
    expect(fgRes.statusCode).toBe(402);
    expect(JSON.parse(fgRes.body).error.feature).toBe('frontend_guide');

    // Flows: 1st and 2nd succeed, 3rd returns 402
    const flow1 = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/flows`,
      payload: { name: 'Flow 1', steps: [{ method: 'GET', path: '/items', action: 'List' }] },
    });
    expect(flow1.statusCode).toBe(201);

    const flow2 = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/flows`,
      payload: { name: 'Flow 2', steps: [{ method: 'GET', path: '/items', action: 'List' }] },
    });
    expect(flow2.statusCode).toBe(201);

    const flow3 = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/flows`,
      payload: { name: 'Flow 3', steps: [{ method: 'GET', path: '/items', action: 'List' }] },
    });
    expect(flow3.statusCode).toBe(402);
    expect(JSON.parse(flow3.body).error.feature).toBe('unlimited_flows');

    // Multi-Persona execution -> 402
    const mpFlowsList = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${multiPersonaProjectId}/flows` })).body
    ).data;
    const mpRunRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${multiPersonaProjectId}/flows/${mpFlowsList[0].id}/run`,
      payload: {},
    });
    expect(mpRunRes.statusCode).toBe(402);
    expect(JSON.parse(mpRunRes.body).error.feature).toBe('multi_persona_security');

    // Executive report & JUnit -> 402
    const execRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/executive`,
    });
    expect(execRes.statusCode).toBe(402);

    const junitRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/${reportId}/export?format=junit`,
    });
    expect(junitRes.statusCode).toBe(402);
  });

  it('enforces Lifetime (perpetual core unlocked) vs Pro Monthly (all-access)', async () => {
    // Activate Lifetime key
    const lifetimeKey = signLicensePayload(
      {
        v: 1,
        id: 'lic_int_lifetime',
        plan: 'lifetime',
        billingCycle: 'perpetual',
        licensedTo: 'Lifetime Dev',
        issuedAt: new Date().toISOString(),
        expiresAt: null,
      },
      privateKey
    );
    const actLife = await app.inject({
      method: 'POST',
      url: '/api/license/activate',
      payload: { key: lifetimeKey },
    });
    expect(actLife.statusCode).toBe(200);
    const lifeStatus = JSON.parse(actLife.body).data;
    expect(lifeStatus.plan).toBe('lifetime');
    expect(lifeStatus.billingCycle).toBe('perpetual');
    expect(lifeStatus.limits).toEqual({ maxVus: 100, maxRps: 1000, maxFlows: null, maxPersonas: 1 });

    // Lifetime unlocks 3rd flow
    const flow3Life = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/flows`,
      payload: { name: 'Flow 3 Lifetime', steps: [{ method: 'GET', path: '/items', action: 'List' }] },
    });
    expect(flow3Life.statusCode).toBe(201);

    // Lifetime allows 50 VUs / 500 RPS, blocks >100 VUs
    await expect(licenseService.assertLoadLimits(50, 500)).resolves.toBeUndefined();
    await expect(licenseService.assertLoadLimits(120, 500)).rejects.toMatchObject({
      statusCode: 402,
      feature: 'load_high_concurrency',
    });

    // Lifetime still blocks All-Access features
    const fgLife = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/frontend-guide`,
      payload: { targetStack: 'nextjs', useAi: false },
    });
    expect(fgLife.statusCode).toBe(402);

    const execLife = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/executive`,
    });
    expect(execLife.statusCode).toBe(402);

    const junitLife = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/${reportId}/export?format=junit`,
    });
    expect(junitLife.statusCode).toBe(402);

    const mpFlowsList = JSON.parse(
      (await app.inject({ method: 'GET', url: `/api/projects/${multiPersonaProjectId}/flows` })).body
    ).data;
    const mpLife = await app.inject({
      method: 'POST',
      url: `/api/projects/${multiPersonaProjectId}/flows/${mpFlowsList[0].id}/run`,
      payload: {},
    });
    expect(mpLife.statusCode).toBe(402);
    expect(JSON.parse(mpLife.body).error.feature).toBe('multi_persona_security');

    // Activate signed Ed25519 Pro Monthly license -> unlocks everything
    const proKey = signLicensePayload(
      {
        v: 1,
        id: 'lic_int_pro_m',
        plan: 'pro',
        billingCycle: 'monthly',
        licensedTo: 'Acme Corp',
        email: 'cto@acme.example',
        seats: 3,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
      },
      privateKey
    );
    const actPro = await app.inject({
      method: 'POST',
      url: '/api/license/activate',
      payload: { key: proKey },
    });
    expect(actPro.statusCode).toBe(200);
    const proData = JSON.parse(actPro.body).data;
    expect(proData.plan).toBe('pro');
    expect(proData.billingCycle).toBe('monthly');
    expect(proData.source).toBe('stored_key');

    // Frontend guide unlocked
    const fgPro = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/frontend-guide`,
      payload: { targetStack: 'nextjs', useAi: false },
    });
    expect(fgPro.statusCode).toBe(201);

    // Executive report unlocked
    const execPro = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/executive?clientName=Acme%20Holdings&auditorName=QA%20Team`,
    });
    expect(execPro.statusCode).toBe(200);
    expect(execPro.headers['content-type']).toContain('text/html');
    expect(execPro.body).toContain('Acme Holdings');
    expect(execPro.body).toContain('QA Team');
    expect(execPro.body).toContain('96%');

    // JUnit export unlocked
    const junitPro = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/${reportId}/export?format=junit`,
    });
    expect(junitPro.statusCode).toBe(200);

    // Load 500 VUs allowed
    await expect(licenseService.assertLoadLimits(500, 10000)).resolves.toBeUndefined();

    // Clear stored key -> reverts to Community
    const delRes = await app.inject({ method: 'DELETE', url: '/api/license' });
    expect(delRes.statusCode).toBe(200);
    expect(JSON.parse(delRes.body).data.source).toBe('community');
  });

  it('unlocks Pro Trial (one-time) and rejects duplicate trial with 409', async () => {
    const trialRes = await app.inject({
      method: 'POST',
      url: '/api/license/trial',
      payload: { email: 'founder@acme.example', organization: 'Acme Corp' },
    });
    expect(trialRes.statusCode).toBe(201);
    const trial = JSON.parse(trialRes.body).data;
    expect(trial.plan).toBe('trial');
    expect(trial.billingCycle).toBe('trial');
    expect(trial.trialAvailable).toBe(false);

    const trialAgain = await app.inject({
      method: 'POST',
      url: '/api/license/trial',
      payload: { email: 'other@acme.example' },
    });
    expect(trialAgain.statusCode).toBe(409);
  });

  it('POST /api/projects/demo seeds and reuses the built-in Demo Store project', async () => {
    const first = await app.inject({ method: 'POST', url: '/api/projects/demo' });
    expect([200, 201]).toContain(first.statusCode);
    const data1 = JSON.parse(first.body).data;
    expect(data1.project.name).toBe('Qawire Live Demo Store');
    expect(data1.endpointsCount).toBeGreaterThan(0);
    if (!data1.reused) {
      createdProjectIds.push(data1.project.id);
    }

    const second = await app.inject({ method: 'POST', url: '/api/projects/demo' });
    expect(second.statusCode).toBe(200);
    const data2 = JSON.parse(second.body).data;
    expect(data2.reused).toBe(true);
    expect(data2.project.id).toBe(data1.project.id);
  });
});
