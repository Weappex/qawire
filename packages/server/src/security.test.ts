import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

const tempDbPath = path.join(
  os.tmpdir(),
  `qawire-security-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`
);
process.env.DATABASE_PATH = tempDbPath;
process.env.NODE_ENV = 'test';

describe('Qawire P0 Security Controls', () => {
  let app: FastifyInstance;
  let dbModule: typeof import('./db/index.js');
  let schemaModule: typeof import('./db/schema.js');
  let projectServiceModule: typeof import('./services/project.service.js');

  const savedEnv: Record<string, string | undefined> = {};
  const trackedVars = [
    'QAWIRE_API_KEY',
    'QAWIRE_SECRET_KEY',
    'QAWIRE_BLOCK_PRIVATE_NETWORKS',
    'QAWIRE_WORKSPACE_ROOTS',
    'CORS_ORIGINS',
    'NODE_ENV',
    'QAWIRE_ALLOW_UNAUTHENTICATED',
  ];

  beforeAll(async () => {
    for (const k of trackedVars) savedEnv[k] = process.env[k];
    const initMod = await import('./db/init.js');
    dbModule = await import('./db/index.js');
    schemaModule = await import('./db/schema.js');
    projectServiceModule = await import('./services/project.service.js');
    const appMod = await import('./app.js');

    await initMod.initializeDatabase();
    app = await appMod.buildApp();
    await app.ready();
  });

  afterEach(() => {
    for (const k of trackedVars) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
  });

  afterAll(async () => {
    await app?.close();
    for (const suffix of ['', '-wal', '-shm']) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it('enforces QAWIRE_API_KEY on protected routes while keeping /api/health public', async () => {
    process.env.QAWIRE_API_KEY = 'super-secret-qawire-key';

    const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
    expect(healthRes.statusCode).toBe(200);

    const unauthRes = await app.inject({ method: 'GET', url: '/api/projects' });
    expect(unauthRes.statusCode).toBe(401);

    const wrongRes = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { 'x-api-key': 'wrong-key' },
    });
    expect(wrongRes.statusCode).toBe(401);

    const okHeaderRes = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { 'x-api-key': 'super-secret-qawire-key' },
    });
    expect(okHeaderRes.statusCode).toBe(200);

    const okBearerRes = await app.inject({
      method: 'GET',
      url: '/api/projects',
      headers: { authorization: 'Bearer super-secret-qawire-key' },
    });
    expect(okBearerRes.statusCode).toBe(200);
  });

  it('fails fast on startup in production when QAWIRE_API_KEY is missing', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.QAWIRE_API_KEY;
    delete process.env.QAWIRE_ALLOW_UNAUTHENTICATED;

    const { assertProductionAuthConfig } = await import('./services/auth.js');
    expect(() => assertProductionAuthConfig()).toThrow(/QAWIRE_API_KEY/);
  });

  it('restricts CORS to configured allowlist origins', async () => {
    const allowedRes = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'http://localhost:3005' },
    });
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:3005');

    const evilRes = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://evil.example' },
    });
    expect(evilRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('blocks SSRF metadata and private networks when policy enabled', async () => {
    const metaRes = await app.inject({
      method: 'POST',
      url: '/api/manual/send',
      payload: { method: 'GET', url: 'http://169.254.169.254/latest/meta-data/' },
    });
    expect(metaRes.statusCode).toBe(403);

    for (const bypassUrl of [
      'http://[::ffff:169.254.169.254]/latest/meta-data/',
      'http://[0:0:0:0:0:ffff:169.254.169.254]/latest/meta-data/',
      'http://[::ffff:a9fe:a9fe]/latest/meta-data/',
      'http://[::ffff:100.100.100.200]/latest/meta-data/',
      'http://[::a9fe:a9fe]/latest/meta-data/',
      'http://[64:ff9b::169.254.169.254]/latest/meta-data/',
      'http://[fe80::1]/',
      'http://[febf::1]/',
      'http://100.100.100.200/latest/meta-data/',
    ]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/manual/send',
        payload: { method: 'GET', url: bypassUrl },
      });
      expect(res.statusCode, `expected 403 for ${bypassUrl}`).toBe(403);
      expect(JSON.parse(res.body).error?.code).toBe('SSRF_BLOCKED');
    }

    process.env.QAWIRE_BLOCK_PRIVATE_NETWORKS = 'true';
    for (const privUrl of [
      'http://127.0.0.1:8008/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:10.0.0.1]/',
      'http://[::ffff:192.168.1.1]/',
      'http://[0:0:0:0:0:ffff:172.16.0.1]/',
      'http://[::1]/',
      'http://[fd00::1]/',
    ]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/manual/send',
        payload: { method: 'GET', url: privUrl },
      });
      expect(res.statusCode, `expected 403 for ${privUrl}`).toBe(403);
      expect(JSON.parse(res.body).error?.code).toBe('SSRF_BLOCKED');
    }
  });

  it('blocks sensitive system directories even when QAWIRE_WORKSPACE_ROOTS is unset', async () => {
    delete process.env.QAWIRE_WORKSPACE_ROOTS;
    process.env.NODE_ENV = 'test';

    const { assertSafeWorkspacePath } = await import('./services/security-guards.js');

    for (const dir of ['/etc', '/proc', '/sys', '/root', '/boot', '/dev', '/var/run', '/run', '/']) {
      expect(() => assertSafeWorkspacePath(dir), `expected block for ${dir}`).toThrow(
        /sensitive system directory/i
      );
    }

    // Valid temp directory remains allowed in local mode
    const okDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qawire-safe-ws-'));
    try {
      expect(() => assertSafeWorkspacePath(okDir)).not.toThrow();

      // Symlink pointing to /etc must be resolved and blocked
      const linkPath = path.join(okDir, 'etc-link');
      try {
        fs.symlinkSync('/etc', linkPath);
        expect(() => assertSafeWorkspacePath(linkPath)).toThrow(/sensitive system directory/i);
        expect(() => assertSafeWorkspacePath(path.join(linkPath, 'nonexistent-sub'))).toThrow(
          /sensitive system directory/i
        );
      } catch (err: any) {
        if (err?.code !== 'EPERM' && err?.code !== 'ENOSYS') throw err;
      }
    } finally {
      fs.rmSync(okDir, { recursive: true, force: true });
    }
  });

  it('enforces QAWIRE_WORKSPACE_ROOTS and blocks sensitive codebasePath on project create/update', async () => {
    process.env.QAWIRE_WORKSPACE_ROOTS = os.tmpdir();

    const blockedRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Blocked Path Test',
        baseUrl: 'https://example.com',
        sourceType: 'code',
        sourceValue: '/etc',
      },
    });
    expect(blockedRes.statusCode).toBe(403);

    delete process.env.QAWIRE_WORKSPACE_ROOTS;
    const blockedCodebaseRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Blocked CodebasePath Test',
        baseUrl: 'https://example.com',
        sourceType: 'openapi',
        config: { codebasePath: '/etc' },
      },
    });
    expect(blockedCodebaseRes.statusCode).toBe(403);
    expect(JSON.parse(blockedCodebaseRes.body).error?.code).toBe('WORKSPACE_PATH_BLOCKED');

    const okProjectRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Safe Project',
        baseUrl: 'https://example.com',
        sourceType: 'openapi',
      },
    });
    expect(okProjectRes.statusCode).toBe(201);
    const pid = JSON.parse(okProjectRes.body).data.id;

    const blockedUpdateRes = await app.inject({
      method: 'PUT',
      url: `/api/projects/${pid}`,
      payload: {
        config: { codebasePath: '/proc' },
      },
    });
    expect(blockedUpdateRes.statusCode).toBe(403);

    await app.inject({ method: 'DELETE', url: `/api/projects/${pid}` });
  });

  it('encrypts secrets at rest with AES-256-GCM when QAWIRE_SECRET_KEY is set', async () => {
    process.env.QAWIRE_SECRET_KEY = 'test-master-encryption-key-32bytes';

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: {
        name: 'Encrypted Secrets Project',
        baseUrl: 'https://api.example.com',
        authConfig: { type: 'bearer', token: 'raw_secret_token_9876' },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = JSON.parse(createRes.body).data;
    expect(created.authConfig.token).toBe('••••9876');

    const { eq } = await import('drizzle-orm');
    const rawRow = await dbModule.db.query.projects.findFirst({
      where: eq(schemaModule.projects.id, created.id),
    });
    expect((rawRow?.authConfig as any)?.token).toMatch(/^enc:v1:/);

    const decrypted = await projectServiceModule.projectService.getById(created.id);
    expect((decrypted?.authConfig as any)?.token).toBe('raw_secret_token_9876');

    await app.inject({ method: 'DELETE', url: `/api/projects/${created.id}` });
  });

  it('sets Helmet security headers, tracks schema_migrations, and prunes stale runs', async () => {
    const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');

    const migRes = await dbModule.sqliteClient.execute('SELECT id FROM schema_migrations');
    const migIds = migRes.rows.map((r: any) => String(r.id));
    expect(migIds).toContain('001_flow_steps_persona');
    expect(migIds).toContain('002_flow_steps_path_override');
    expect(migIds).toContain('003_flow_steps_expected_config');

    const pRes = await app.inject({
      method: 'POST',
      url: '/api/projects',
      payload: { name: 'Retention Test', baseUrl: 'https://example.com' },
    });
    const projectId = JSON.parse(pRes.body).data.id;

    for (let i = 0; i < 3; i++) {
      await dbModule.sqliteClient.execute({
        sql: `INSERT INTO test_runs (id, project_id, status, config, started_at) VALUES (?, ?, 'completed', '{}', ?)`,
        args: [`run_ret_${i}`, projectId, new Date(Date.now() - i * 1000).toISOString()],
      });
    }

    const pruneRes = await app.inject({
      method: 'POST',
      url: '/api/settings/maintenance/prune',
      payload: { maxAgeDays: 0, maxRunsPerProject: 1 },
    });
    expect(pruneRes.statusCode).toBe(200);
    const pruneData = JSON.parse(pruneRes.body).data;
    expect(pruneData.deletedRuns).toBe(2);

    await app.inject({ method: 'DELETE', url: `/api/projects/${projectId}` });
  });
});
