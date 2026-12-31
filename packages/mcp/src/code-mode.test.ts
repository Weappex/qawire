import { describe, it, expect } from 'vitest';
import http from 'node:http';
import { QawireApiClient, QAWIRE_SDK_DOCS_DTS } from '@qawire/sdk';
import { executeInQuickJSSandbox } from './code-mode/sandbox.js';
import { dispatchToolCall, getToolsForMode, resolveMcpMode } from './router.js';

describe('Qawire MCP Code Mode (QuickJS-WASM) & Mode Switcher', () => {
  it('supports full (47), unified (14), and code (3) modes with huge schema reduction', () => {
    expect(resolveMcpMode('full')).toBe('full');
    expect(resolveMcpMode('unified')).toBe('unified');
    expect(resolveMcpMode('code')).toBe('code');
    expect(resolveMcpMode('invalid')).toBe('full');

    const fullTools = getToolsForMode('full');
    const unifiedTools = getToolsForMode('unified');
    const codeTools = getToolsForMode('code');

    expect(fullTools).toHaveLength(47);
    expect(unifiedTools).toHaveLength(14);
    expect(codeTools).toHaveLength(3);

    const fullBytes = Buffer.byteLength(JSON.stringify(fullTools), 'utf8');
    const unifiedBytes = Buffer.byteLength(JSON.stringify(unifiedTools), 'utf8');
    const codeBytes = Buffer.byteLength(JSON.stringify(codeTools), 'utf8');
    const docsBytes = Buffer.byteLength(QAWIRE_SDK_DOCS_DTS, 'utf8');

    expect(codeBytes).toBeLessThan(fullBytes * 0.1);
    expect(unifiedBytes).toBeLessThan(fullBytes * 0.35);
    expect(docsBytes).toBeLessThan(2800);
  });

  it('enforces sandbox isolation: blocks fs/process/fetch/require, timeouts, heap limit, call budget & 64KB cap', async () => {
    const client = new QawireApiClient({ baseUrl: 'http://127.0.0.1:4700' });

    // 1. Host globals absent
    const globalsRes = await executeInQuickJSSandbox(client, {
      mode: 'readonly',
      code: `
        return {
          fs: typeof fs,
          process: typeof process,
          fetch: typeof fetch,
          require: typeof require,
          http: typeof http,
          child_process: typeof child_process,
        };
      `,
    });
    expect(globalsRes.ok).toBe(true);
    expect(globalsRes.result).toEqual({
      fs: 'undefined',
      process: 'undefined',
      fetch: 'undefined',
      require: 'undefined',
      http: 'undefined',
      child_process: 'undefined',
    });

    // 2. Synchronous infinite loop interrupted by deadline
    const loopStart = Date.now();
    const loopRes = await executeInQuickJSSandbox(client, {
      mode: 'readonly',
      timeoutMs: 250,
      code: `while (true) {}`,
    });
    expect(loopRes.ok).toBe(false);
    expect(Date.now() - loopStart).toBeLessThan(2500);

    // 3. Heap exhaustion caught cleanly inside WASM without crashing Node
    const memRes = await executeInQuickJSSandbox(client, {
      mode: 'readonly',
      timeoutMs: 2000,
      code: `
        const buf = new Uint8Array(80 * 1024 * 1024);
        return buf.byteLength;
      `,
    });
    expect(memRes.ok).toBe(false);
    expect(memRes.error || '').toMatch(/out of memory/i);

    // 4. 64 KB return cap truncates cleanly
    const bigRes = await executeInQuickJSSandbox(client, {
      mode: 'readonly',
      code: `return 'a'.repeat(100000);`,
    });
    expect(bigRes.ok).toBe(true);
    expect(bigRes.stats.truncated).toBe(true);
    expect((bigRes.result as any)?.truncated).toBe(true);
  });

  it('physically omits mutating SDK methods in qawire_execute_readonly', async () => {
    const client = new QawireApiClient({ baseUrl: 'http://127.0.0.1:4700' });
    const res = await executeInQuickJSSandbox(client, {
      mode: 'readonly',
      code: `
        return {
          create: typeof qawire.projects.create,
          del: typeof qawire.projects.delete,
          runTests: typeof qawire.runs.runTests,
          scan: typeof qawire.discovery.scan,
          http: typeof qawire.http,
          webhooks: typeof qawire.webhooks,
          list: typeof qawire.projects.list,
          getLicense: typeof qawire.platform.getLicense,
        };
      `,
    });
    expect(res.ok).toBe(true);
    expect(res.result).toEqual({
      create: 'undefined',
      del: 'undefined',
      runTests: 'undefined',
      scan: 'undefined',
      http: 'undefined',
      webhooks: 'undefined',
      list: 'function',
      getLicense: 'function',
    });
  });

  it('enforces maxCalls budget and runs full create->scan->paginate->filter->run->compare->delete in 1 call', async () => {
    const calls: string[] = [];
    let deleted = false;
    const mockServer = http.createServer(async (req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      calls.push(`${req.method} ${url.pathname}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });

      if (req.method === 'POST' && url.pathname === '/api/projects') {
        res.end(JSON.stringify({ success: true, data: { id: 'prj_cm_1', name: 'CM Test' } }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/projects/prj_cm_1/scan') {
        res.end(JSON.stringify({ success: true, data: { endpointsSaved: 2 } }));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/projects/prj_cm_1/endpoints') {
        const page = Number(url.searchParams.get('page') || '1');
        if (page === 1) {
          res.end(
            JSON.stringify({
              success: true,
              data: [{ id: 'ep_1', path: '/public', method: 'GET', authRequired: false }],
              pagination: { total: 2, totalPages: 2, hasMore: true },
            })
          );
        } else {
          res.end(
            JSON.stringify({
              success: true,
              data: [{ id: 'ep_2', path: '/admin', method: 'GET', authRequired: true }],
              pagination: { total: 2, totalPages: 2, hasMore: false },
            })
          );
        }
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/projects/prj_cm_1/test') {
        res.end(JSON.stringify({ success: true, data: { runId: 'run_1', healthScore: 95, failed: 0 } }));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/projects/prj_cm_1/runs/compare') {
        res.end(JSON.stringify({ success: true, data: { scopeOverlapPct: 100 } }));
        return;
      }
      if (req.method === 'DELETE' && url.pathname === '/api/projects/prj_cm_1') {
        deleted = true;
        res.end(JSON.stringify({ success: true, message: 'deleted' }));
        return;
      }
      res.end(JSON.stringify({ success: true, data: {} }));
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (mockServer.address() as any).port;
    const client = new QawireApiClient({ baseUrl: `http://127.0.0.1:${port}` });

    try {
      // Budget enforcement check
      const budgetRes = await executeInQuickJSSandbox(client, {
        mode: 'readonly',
        maxCalls: 2,
        code: `
          await qawire.projects.list();
          await qawire.projects.list();
          await qawire.projects.list();
        `,
      });
      expect(budgetRes.ok).toBe(false);
      expect(budgetRes.error).toMatch(/budget exceeded/i);

      // Single-turn full workflow via dispatchToolCall in code mode
      const mcpRes = await dispatchToolCall(
        'qawire_execute',
        {
          code: `
            const p = await qawire.projects.create({ name: 'CM Test', baseUrl: 'http://127.0.0.1:5073' });
            try {
              await qawire.discovery.scan(p.id, { pruneStale: true });
              const eps = await qawire.discovery.listAllEndpoints(p.id);
              const publicEps = eps.filter(e => !e.authRequired);
              const r1 = await qawire.runs.runTests(p.id, { isolatedState: true });
              const r2 = await qawire.runs.runTests(p.id, { categories: ['security'] });
              const diff = await qawire.runs.compare(p.id, r1.runId, r2.runId);
              return { total: eps.length, publicCount: publicEps.length, health: r1.healthScore, overlap: diff.scopeOverlapPct };
            } finally {
              await qawire.projects.delete(p.id);
            }
          `,
        },
        client,
        'code'
      );

      expect(mcpRes.isError).toBe(false);
      const parsed = JSON.parse(mcpRes.content[0].text);
      expect(parsed.ok).toBe(true);
      expect(parsed.result).toEqual({
        total: 2,
        publicCount: 1,
        health: 95,
        overlap: 100,
      });
      expect(deleted).toBe(true);
      expect(calls).toContain('DELETE /api/projects/prj_cm_1');
    } finally {
      mockServer.close();
    }
  });
});
