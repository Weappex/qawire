import { describe, it, expect } from 'vitest';
import http from 'http';
import net from 'net';
import { QAWIRE_TOOLS } from './tools.js';
import { QawireApiClient } from './client.js';

describe('@qawire/mcp Zero-LLM Refactor & Client Diagnostics', () => {
  it('exposes exactly 37 Agent-Native Zero-LLM tools without compose_* or useAi/inferAi', () => {
    expect(QAWIRE_TOOLS).toHaveLength(37);

    const names = QAWIRE_TOOLS.map((t) => t.name);
    expect(names).not.toContain('qawire_compose_assertions');
    expect(names).not.toContain('qawire_compose_flow');
    expect(names).toContain('qawire_batch_upsert_scenarios');
    expect(names).toContain('qawire_discover_protocols');
    expect(names).toContain('qawire_get_protocol_catalog');
    expect(names).toContain('qawire_list_protocol_tests');
    expect(names).toContain('qawire_save_protocol_test');
    expect(names).toContain('qawire_list_protocol_runs');
    expect(names).toContain('qawire_run_websocket_test');
    expect(names).toContain('qawire_inspect_grpc_services');
    expect(names).toContain('qawire_run_grpc_test');
    expect(names).toContain('qawire_run_load_test');
    expect(names).toContain('qawire_get_load_run');

    const getRespTool = QAWIRE_TOOLS.find((t) => t.name === 'qawire_get_response_fields')!;
    expect((getRespTool.inputSchema as any).properties.inferAi).toBeUndefined();

    const guideTool = QAWIRE_TOOLS.find((t) => t.name === 'qawire_generate_frontend_guide')!;
    expect((guideTool.inputSchema as any).properties.useAi).toBeUndefined();

    const analyzeTool = QAWIRE_TOOLS.find((t) => t.name === 'qawire_analyze_api')!;
    expect((analyzeTool.inputSchema as any).properties.controllerFilter).toBeDefined();
    expect((analyzeTool.inputSchema as any).properties.endpointFilter).toBeDefined();
  });

  it('persists headers inside config.customHeaders, normalizes personas, and sends useAi: false', async () => {
    const captured: Array<{ method: string; url: string; body: any }> = [];
    const mockServer = http.createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const parsed = raw ? JSON.parse(raw) : null;
      captured.push({ method: req.method || 'GET', url: req.url || '/', body: parsed });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (req.url === '/api/projects/prj_1' && req.method === 'GET') {
        res.end(
          JSON.stringify({
            success: true,
            data: {
              id: 'prj_1',
              name: 'Test',
              config: {
                customHeaders: { 'X-Existing': 'yes' },
                variables: { __tenant__: 't1' },
              },
            },
          })
        );
        return;
      }
      res.end(JSON.stringify({ success: true, data: { id: 'prj_1', name: 'Test' } }));
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (mockServer.address() as any).port;
    const client = new QawireApiClient({ baseUrl: `http://127.0.0.1:${port}` });

    try {
      await client.createProject({
        name: 'Store API',
        baseUrl: 'http://127.0.0.1:5000',
        headers: { 'X-Tenant-Id': 'tenant-1' },
        variables: { __tenant__: 'tenant-1' },
        personas: [
          {
            key: 'buyer',
            name: 'Buyer',
            authConfig: { type: 'bearer', token: 'tok' },
            headers: { 'X-Role': 'buyer' },
          },
        ],
      });

      const createReq = captured.find((c) => c.url === '/api/projects' && c.method === 'POST')!;
      expect(createReq.body.headers).toBeUndefined();
      expect(createReq.body.config.customHeaders).toEqual({ 'X-Tenant-Id': 'tenant-1' });
      expect(createReq.body.config.variables).toEqual({ __tenant__: 'tenant-1' });
      expect(createReq.body.config.personas[0].id).toBe('persona_buyer');
      expect(createReq.body.config.personas[0].customHeaders).toEqual({ 'X-Role': 'buyer' });
      expect(createReq.body.config.personas[0].headers).toBeUndefined();

      await client.updateProject('prj_1', {
        headers: { 'X-New': '123' },
      });
      const updateReq = captured.find((c) => c.url === '/api/projects/prj_1' && c.method === 'PUT')!;
      expect(updateReq.body.headers).toBeUndefined();
      expect(updateReq.body.config.customHeaders).toEqual({
        'X-Existing': 'yes',
        'X-New': '123',
      });

      await client.analyzeApi('prj_1', { endpointFilter: '/items', controllerFilter: ['Items'] });
      const analyzeReq = captured.find((c) => c.url === '/api/projects/prj_1/analyze')!;
      expect(analyzeReq.body.useAi).toBe(false);
      expect(analyzeReq.body.endpointFilter).toBe('/items');
      expect(analyzeReq.body.controllerFilter).toEqual(['Items']);

      await client.generateFrontendGuide('prj_1', { targetStack: 'nextjs' });
      const guideReq = captured.find((c) => c.url === '/api/projects/prj_1/frontend-guide')!;
      expect(guideReq.body.useAi).toBe(false);

      await client.batchUpsertScenarios('prj_1', [{ name: 'Bulk 1' }]);
      const batchReq = captured.find((c) => c.url === '/api/projects/prj_1/scenarios/batch')!;
      expect(batchReq.body.scenarios).toEqual([{ name: 'Bulk 1' }]);
    } finally {
      mockServer.close();
    }
  });

  it('throws a clear diagnostic error when Qawire Server is unreachable', async () => {
    // Allocate and immediately close an ephemeral port to ensure ECONNREFUSED
    const unusedPort = await new Promise<number>((resolve) => {
      const srv = net.createServer();
      srv.listen(0, '127.0.0.1', () => {
        const p = (srv.address() as net.AddressInfo).port;
        srv.close(() => resolve(p));
      });
    });

    const client = new QawireApiClient({ baseUrl: `http://127.0.0.1:${unusedPort}` });
    await expect(client.listProjects()).rejects.toThrow(/Qawire Server is unreachable at http:\/\/127\.0\.0\.1:/);
  });
});
