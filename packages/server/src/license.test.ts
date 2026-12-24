import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { signLicensePayload } from '@qawire/core';
import { buildApp } from './app.js';
import { db } from './db/index.js';
import { initializeDatabase } from './db/init.js';
import { projects, settings, testRuns, reports } from './db/schema.js';
import type { FastifyInstance } from 'fastify';

describe('Open-Core Licensing, Feature Gates, Executive Report & 1-Click Demo', () => {
  let app: FastifyInstance;
  let projectId: string;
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

  it('defaults to Community plan and enforces 402 on >15 VUs, Executive Audit, and JUnit XML', async () => {
    const statusRes = await app.inject({ method: 'GET', url: '/api/license' });
    expect(statusRes.statusCode).toBe(200);
    const status = JSON.parse(statusRes.body).data;
    expect(status.plan).toBe('community');
    expect(status.limits.maxVus).toBe(15);
    expect(status.trialAvailable).toBe(true);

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

  it('unlocks Pro Trial (one-time) and Signed Ed25519 Pro License and renders Executive Audit HTML', async () => {
    const trialRes = await app.inject({
      method: 'POST',
      url: '/api/license/trial',
      payload: { email: 'founder@acme.example', organization: 'Acme Corp' },
    });
    expect(trialRes.statusCode).toBe(201);
    const trial = JSON.parse(trialRes.body).data;
    expect(trial.plan).toBe('trial');
    expect(trial.trialAvailable).toBe(false);

    // Second trial attempt rejected with 409
    const trialAgain = await app.inject({
      method: 'POST',
      url: '/api/license/trial',
      payload: { email: 'other@acme.example' },
    });
    expect(trialAgain.statusCode).toBe(409);

    // Executive report now unlocked
    const execRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/executive?clientName=Acme%20Holdings&auditorName=QA%20Team`,
    });
    expect(execRes.statusCode).toBe(200);
    expect(execRes.headers['content-type']).toContain('text/html');
    expect(execRes.body).toContain('Acme Holdings');
    expect(execRes.body).toContain('QA Team');
    expect(execRes.body).toContain('96%');

    // JUnit export now unlocked
    const junitRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/reports/${reportId}/export?format=junit`,
    });
    expect(junitRes.statusCode).toBe(200);

    // Activate signed Ed25519 Pro license
    const proKey = signLicensePayload(
      {
        v: 1,
        id: 'lic_int_pro',
        plan: 'pro',
        licensedTo: 'Acme Corp',
        email: 'cto@acme.example',
        seats: 3,
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 365 * 86400000).toISOString(),
      },
      privateKey
    );
    const actRes = await app.inject({
      method: 'POST',
      url: '/api/license/activate',
      payload: { key: proKey },
    });
    expect(actRes.statusCode).toBe(200);
    expect(JSON.parse(actRes.body).data.plan).toBe('pro');
    expect(JSON.parse(actRes.body).data.source).toBe('stored_key');

    // Clear stored key
    const delRes = await app.inject({ method: 'DELETE', url: '/api/license' });
    expect(delRes.statusCode).toBe(200);
    expect(JSON.parse(delRes.body).data.source).toBe('local_trial');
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
