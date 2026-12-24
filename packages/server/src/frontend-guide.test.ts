import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import os from 'os';
import path from 'path';
import fs from 'fs';

const tempDbPath = path.join(os.tmpdir(), `qawire-fguide-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
process.env.DATABASE_PATH = tempDbPath;
process.env.NODE_ENV = 'test';

describe('Qawire Frontend Guide REST API', () => {
  let app: FastifyInstance;
  let projectId: string;

  beforeAll(async () => {
    const initMod = await import('./db/init.js');
    const appMod = await import('./app.js');
    await initMod.initializeDatabase();
    app = await appMod.buildApp();
    await app.ready();

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Guide API Test Project',
        baseUrl: 'https://api.guide-test.local',
        sourceType: 'url',
      },
    });
    projectId = JSON.parse(createRes.body).data.id;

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
  });

  afterAll(async () => {
    await app?.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('POST /api/projects/:id/frontend-guide generates, lists, exports, and deletes guides', async () => {
    const genRes = await app.inject({
      method: 'POST',
      url: `/api/projects/${projectId}/frontend-guide`,
      payload: { targetStack: 'nextjs', useAi: false, language: 'bilingual' },
    });
    expect(genRes.statusCode).toBe(201);
    const genBody = JSON.parse(genRes.body);
    expect(genBody.success).toBe(true);
    const guideId = genBody.data.id;
    expect(guideId).toMatch(/^fguide_/);
    expect(genBody.data.screens.length).toBeGreaterThan(0);

    const listRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/frontend-guide`,
    });
    expect(listRes.statusCode).toBe(200);
    expect(JSON.parse(listRes.body).data).toHaveLength(1);

    const latestRes = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/frontend-guide?latest=true`,
    });
    expect(latestRes.statusCode).toBe(200);
    expect(JSON.parse(latestRes.body).data.id).toBe(guideId);

    const exportHtml = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/frontend-guide/${guideId}/export?format=html&stack=flutter`,
    });
    expect(exportHtml.statusCode).toBe(200);
    expect(exportHtml.headers['content-type']).toContain('text/html');
    expect(exportHtml.body).toContain('flutter');
    expect(exportHtml.body).toContain('ItemsManagementRepository');

    const badFormat = await app.inject({
      method: 'GET',
      url: `/api/projects/${projectId}/frontend-guide/${guideId}/export?format=invalid`,
    });
    expect(badFormat.statusCode).toBe(400);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/projects/${projectId}/frontend-guide/${guideId}`,
    });
    expect(delRes.statusCode).toBe(200);
    expect(JSON.parse(delRes.body).data.deleted).toBe(true);
  });
});
