import { describe, it, expect } from 'vitest';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {
  discoverProtocolsFromDirectory,
  WebSocketRunner,
  AspNetAnalyzer,
  FrontendGuideBuilder,
  FrontendGuideWriter,
  StackCodeGenerator,
  retargetGuideStack,
} from './index.js';

describe('Issue #4 Enhancements — @qawire/core', () => {
  it('discovers SignalR hubs across custom base-class inheritance chains & multi-line generic declarations', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qawire-signalr-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'BaseTenantHub.cs'),
        `
        using Microsoft.AspNetCore.SignalR;
        public abstract class BaseTenantHub<TClient> : Hub<TClient> where TClient : class {
          public async Task JoinTenantGroup(string tenantId) { }
        }
        `
      );
      fs.writeFileSync(
        path.join(tmpDir, 'DismissalSignalRHub.cs'),
        `
        public class DismissalSignalRHub
          : BaseTenantHub<IDismissalClient>
        {
          public async Task NotifyPickup(string studentId) { }
        }
        `
      );
      fs.writeFileSync(
        path.join(tmpDir, 'CacheSyncHub.cs'),
        `
        public sealed class CacheSyncHub :
          BaseTenantHub<ICacheClient>
        {
          public async Task InvalidateKey(string cacheKey) { }
        }
        `
      );
      fs.writeFileSync(
        path.join(tmpDir, 'Program.cs'),
        `
        app.MapHub<DismissalSignalRHub>("/hubs/dismissal");
        app.MapHub<CacheSyncHub>("/hubs/cache-sync");
        `
      );

      const disc = await discoverProtocolsFromDirectory(tmpDir);
      const dismissal = disc.hubs.find((h) => h.name === 'DismissalSignalRHub')!;
      const cacheSync = disc.hubs.find((h) => h.name === 'CacheSyncHub')!;
      const abstractBase = disc.hubs.find((h) => h.name === 'BaseTenantHub');

      expect(abstractBase).toBeUndefined();
      expect(dismissal).toBeDefined();
      expect(dismissal.sourceFile).toContain('DismissalSignalRHub.cs');
      expect(dismissal.route).toBe('/hubs/dismissal');
      expect(dismissal.methods.map((m) => m.name).sort()).toEqual(['JoinTenantGroup', 'NotifyPickup']);

      expect(cacheSync).toBeDefined();
      expect(cacheSync.sourceFile).toContain('CacheSyncHub.cs');
      expect(cacheSync.route).toBe('/hubs/cache-sync');
      expect(cacheSync.methods.map((m) => m.name).sort()).toEqual(['InvalidateKey', 'JoinTenantGroup']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('WebSocketRunner supports expectedHttpStatus 401 rejection, SignalR negotiate, and access_token query param', async () => {
    let seenNegotiateAuth = '';
    let seenNegotiateUrl = '';
    const server = http.createServer((req, res) => {
      if (req.url?.includes('/negotiate')) {
        seenNegotiateUrl = req.url;
        seenNegotiateAuth = String(req.headers.authorization || '');
        if (!seenNegotiateAuth.includes('valid-tok')) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Unauthorized' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ connectionToken: 'conn_abc123' }));
        return;
      }
      res.writeHead(401);
      res.end('Unauthorized');
    });
    server.on('upgrade', (_req, socket) => {
      socket.write('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    const wsUrl = `ws://127.0.0.1:${addr.port}/hubs/chat`;

    try {
      const runner = new WebSocketRunner();

      // 1. Direct WS 401 rejection passes when expectedHttpStatus: 401
      const directRes = await runner.execute({
        url: wsUrl,
        framing: 'signalr',
        expectedHttpStatus: 401,
        steps: [],
      });
      expect(directRes.status).toBe('passed');
      expect(directRes.httpStatusCode).toBe(401);
      expect(directRes.connected).toBe(false);

      // 2. SignalR negotiate rejection passes cleanly with expectedHttpStatus: [401]
      const negFailRes = await runner.execute({
        url: wsUrl,
        framing: 'signalr',
        signalrNegotiate: true,
        accessToken: 'bad-tok',
        expectedHttpStatus: [401],
        steps: [],
      });
      expect(negFailRes.status).toBe('passed');
      expect(negFailRes.httpStatusCode).toBe(401);
      expect(seenNegotiateUrl).toContain('/negotiate');
      expect(seenNegotiateUrl).toContain('access_token=bad-tok');
      expect(seenNegotiateAuth).toBe('Bearer bad-tok');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('AspNetAnalyzer extracts inherited DTOs, records, DataAnnotations, ProducesResponseType, and Minimal API body DTOs', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qawire-aspnet-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'Dtos.cs'),
        `
        public class BaseEntityDto {
          public Guid TenantId { get; set; }
        }
        public class CreateStudentDto : BaseEntityDto {
          [Required]
          [MaxLength(100)]
          public string FullName { get; set; }
          public string? Nickname { get; set; }
        }
        public record StudentResponse(Guid Id, string FullName, int Grade);
        public record StudentFilterQuery(string? Search = null, int Page = 1);
        `
      );
      fs.writeFileSync(
        path.join(tmpDir, 'StudentsController.cs'),
        `
        [ApiController]
        [Route("api/v1/students")]
        public class StudentsController : ControllerBase {
          [HttpPost]
          [ProducesResponseType<StudentResponse>(201)]
          public async Task<ActionResult<StudentResponse>> Create(CreateStudentDto dto, CancellationToken ct) => Ok();

          [HttpGet]
          public async Task<IActionResult> List([FromQuery] StudentFilterQuery filter) => Ok();
        }
        `
      );
      fs.writeFileSync(
        path.join(tmpDir, 'Program.cs'),
        `
        app.MapPost("/api/v1/quick-students", (CreateStudentDto req) => Results.Ok());
        `
      );

      const analyzer = new AspNetAnalyzer();
      const bp = await analyzer.analyze(tmpDir, 'http://localhost:5000');

      const postEp = bp.endpoints.find((e) => e.method === 'POST' && e.path === '/api/v1/students')!;
      expect(postEp).toBeDefined();
      const postFieldNames = postEp.fields.map((f) => f.name).sort();
      expect(postFieldNames).toEqual(['fullName', 'nickname', 'tenantId']);
      expect(postEp.fields.find((f) => f.name === 'fullName')?.maxLength).toBe(100);
      expect(postEp.responseSchema?.properties?.fullName).toBeDefined();

      const getEp = bp.endpoints.find((e) => e.method === 'GET' && e.path === '/api/v1/students')!;
      expect(getEp.fields.filter((f) => f.location === 'query').map((f) => f.name).sort()).toEqual([
        'page',
        'search',
      ]);

      const minEp = bp.endpoints.find((e) => e.method === 'POST' && e.path === '/api/v1/quick-students')!;
      expect(minEp.fields.map((f) => f.name).sort()).toEqual(['fullName', 'nickname', 'tenantId']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('Frontend Guide separates auth_verified from verified, retargets aiCodingPrompt, fixes headings, omits unused zod, and polishes Arabic', () => {
    const builder = new FrontendGuideBuilder();
    const guide = builder.build({
      project: { id: 'prj_fg', name: 'School App', baseUrl: 'http://localhost:5000', lastHealthScore: 90 },
      run: { id: 'run_1', healthScore: 90 },
      endpoints: [
        {
          id: 'ep_settings',
          projectId: 'prj_fg',
          path: '/api/v1/settings',
          method: 'GET',
          summary: 'Get settings',
          tags: ['Settings'],
          authRequired: true,
        } as any,
      ],
      fieldsByEndpoint: new Map(),
      validationsByEndpoint: new Map(),
      scenarios: [
        {
          id: 'sc_auth',
          endpointId: 'ep_settings',
          category: 'security',
          name: 'Missing Auth',
          request: { method: 'GET', path: '/api/v1/settings' },
          expected: { statusCode: 401 },
        } as any,
      ],
      results: [
        {
          id: 'res_auth',
          runId: 'run_1',
          scenarioId: 'sc_auth',
          endpointId: 'ep_settings',
          status: 'passed',
          duration: 12,
          request: { method: 'GET', url: 'http://localhost:5000/api/v1/settings', headers: {}, body: null, sentAt: '' },
          response: { statusCode: 401, statusText: 'Unauthorized', headers: {}, body: '', rawBody: '', bodySize: 0, receivedAt: '' },
          assertions: [],
          assertionsPassed: 1,
          assertionsFailed: 0,
          error: null,
          retryCount: 0,
          createdAt: '',
        },
      ],
      flows: [],
      options: {
        targetStack: 'nextjs',
        language: 'bilingual',
      },
    });

    expect(guide.summary.verifiedEndpoints).toBe(0);
    expect(guide.summary.authVerifiedEndpoints).toBe(1);
    expect(guide.screens[0].readiness).toBe('auth_verified');
    expect(guide.screens[0].titleAr).toBe('إدارة الإعدادات');
    expect(JSON.stringify(guide.screens[0].buildSteps)).not.toContain('واربط 0 حقل مؤكد');

    // Unused zod import omitted when no model/form emitted
    const snippet = StackCodeGenerator.generateScreenSnippet(
      { ...guide.screens[0], forms: [] },
      [],
      'nextjs',
      guide.baseUrl
    );
    expect(snippet.code).not.toContain("import { z } from 'zod'");

    // Retarget stack regenerates Section 6 aiCodingPrompt
    const flutterGuide = retargetGuideStack(guide, 'flutter');
    expect(flutterGuide.targetStack).toBe('flutter');
    expect(flutterGuide.aiCodingPrompt).toContain('Target Stack: flutter');
    expect(flutterGuide.authArchitecture.tokenStorageHint).toContain('flutter_secure_storage');

    // Markdown headings are sequential with zero blockers (## 1 -> ## 2 -> ## 3 -> ## 4)
    const md = FrontendGuideWriter.renderMarkdown(flutterGuide);
    const headings = md.match(/^## \d+\./gm);
    expect(headings).toEqual(['## 1.', '## 2.', '## 3.', '## 4.']);
  });
});
