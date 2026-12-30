import { describe, it, expect } from 'vitest';
import http from 'http';
import net from 'net';
import { QAWIRE_TOOLS } from './tools.js';
import { QawireApiClient } from './client.js';

describe('@qawire/mcp Zero-LLM Refactor & Client Diagnostics', () => {
  it('exposes 47 MCP tools (37 core + 10 Issue #3 parity tools) without compose_flow or useAi/inferAi', () => {
    expect(QAWIRE_TOOLS).toHaveLength(47);

    const names = QAWIRE_TOOLS.map((t) => t.name);
    expect(names).not.toContain('qawire_compose_flow');
    expect(names).toContain('qawire_compose_assertions');
    expect(names).toContain('qawire_delete_project');
    expect(names).toContain('qawire_delete_flow');
    expect(names).toContain('qawire_delete_protocol_test');
    expect(names).toContain('qawire_get_drift');
    expect(names).toContain('qawire_activate_environment');
    expect(names).toContain('qawire_test_webhook');
    expect(names).toContain('qawire_get_executive_report');
    expect(names).toContain('qawire_get_settings');
    expect(names).toContain('qawire_get_license');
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

  it('defines explicit boolean MCP ToolAnnotations (all 4 hints) on all 37 tools', () => {
    const readOnlyLocal = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
    const destructiveLocal = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
    const mutateIdempotentLocal = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
    const createLocal = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
    const discoverOpen = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };
    const execOpen = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

    const expectedAnnotations: Record<string, typeof readOnlyLocal> = {
      qawire_list_projects: readOnlyLocal,
      qawire_get_project: readOnlyLocal,
      qawire_list_endpoints: readOnlyLocal,
      qawire_get_results: readOnlyLocal,
      qawire_get_report: readOnlyLocal,
      qawire_compare_runs: readOnlyLocal,
      qawire_list_scenarios: readOnlyLocal,
      qawire_get_response_fields: readOnlyLocal,
      qawire_list_flows: readOnlyLocal,
      qawire_get_frontend_guide: readOnlyLocal,
      qawire_get_protocol_catalog: readOnlyLocal,
      qawire_list_protocol_tests: readOnlyLocal,
      qawire_list_protocol_runs: readOnlyLocal,
      qawire_get_load_run: readOnlyLocal,

      qawire_delete_scenario: destructiveLocal,

      qawire_update_project: mutateIdempotentLocal,
      qawire_analyze_api: mutateIdempotentLocal,
      qawire_auto_refine: mutateIdempotentLocal,
      qawire_import_blueprint: mutateIdempotentLocal,
      qawire_update_scenario: mutateIdempotentLocal,
      qawire_batch_upsert_scenarios: mutateIdempotentLocal,
      qawire_generate_frontend_guide: mutateIdempotentLocal,
      qawire_save_protocol_test: mutateIdempotentLocal,

      qawire_create_project: createLocal,
      qawire_add_scenario: createLocal,
      qawire_create_flow: createLocal,

      qawire_scan_api: discoverOpen,
      qawire_discover_protocols: discoverOpen,
      qawire_inspect_grpc_services: discoverOpen,

      qawire_run_tests: execOpen,
      qawire_full_pipeline: execOpen,
      qawire_send_request: execOpen,
      qawire_run_scenario: execOpen,
      qawire_run_flow: execOpen,
      qawire_run_websocket_test: execOpen,
      qawire_run_grpc_test: execOpen,
      qawire_run_load_test: execOpen,

      qawire_delete_project: destructiveLocal,
      qawire_delete_flow: destructiveLocal,
      qawire_delete_protocol_test: destructiveLocal,
      qawire_get_drift: readOnlyLocal,
      qawire_activate_environment: mutateIdempotentLocal,
      qawire_test_webhook: execOpen,
      qawire_compose_assertions: readOnlyLocal,
      qawire_get_executive_report: readOnlyLocal,
      qawire_get_settings: readOnlyLocal,
      qawire_get_license: readOnlyLocal,
    };

    expect(Object.keys(expectedAnnotations).sort()).toEqual(QAWIRE_TOOLS.map((t) => t.name).sort());

    for (const tool of QAWIRE_TOOLS) {
      const ann = (tool as any).annotations;
      expect(ann, `Missing annotations on ${tool.name}`).toBeDefined();
      expect(typeof ann.readOnlyHint).toBe('boolean');
      expect(typeof ann.destructiveHint).toBe('boolean');
      expect(typeof ann.idempotentHint).toBe('boolean');
      expect(typeof ann.openWorldHint).toBe('boolean');
      expect(ann).toEqual(expectedAnnotations[tool.name]);
    }
  });

  it('exercises QawireApiClient dispatch routes for all 37 MCP tools against a loopback mock server', async () => {
    const hits = new Set<string>();
    const mockServer = http.createServer(async (req, res) => {
      for await (const _chunk of req) {
        // drain body
      }
      const method = (req.method || 'GET').toUpperCase();
      const urlPath = (req.url || '/').split('?')[0];
      hits.add(`${method} ${urlPath}`);

      if (urlPath === '/api/runs/run_1/report' || urlPath.endsWith('/export')) {
        res.writeHead(200, { 'Content-Type': 'text/markdown' });
        res.end('# Report');
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (urlPath === '/api/projects/prj_1/load-tests/run') {
        res.end(JSON.stringify({ success: true, data: { runId: 'lrun_1', status: 'running' } }));
        return;
      }
      if (urlPath === '/api/projects/prj_1/load-tests/runs/lrun_1') {
        res.end(JSON.stringify({ success: true, data: { id: 'lrun_1', status: 'completed' } }));
        return;
      }
      if (urlPath === '/api/runs/run_1') {
        res.end(JSON.stringify({ success: true, data: { id: 'run_1', status: 'completed', results: [] } }));
        return;
      }
      res.end(JSON.stringify({ success: true, data: { id: 'item_1', status: 'ok', services: [] } }));
    });

    await new Promise<void>((resolve) => mockServer.listen(0, '127.0.0.1', () => resolve()));
    const port = (mockServer.address() as net.AddressInfo).port;
    const client = new QawireApiClient({ baseUrl: `http://127.0.0.1:${port}` });

    const invocations: Record<string, () => Promise<any>> = {
      qawire_create_project: () => client.createProject({ name: 'P', baseUrl: 'http://127.0.0.1:5000' }),
      qawire_list_projects: () => client.listProjects(),
      qawire_get_project: () => client.getProject('prj_1'),
      qawire_update_project: () => client.updateProject('prj_1', { name: 'P2' }),
      qawire_scan_api: () => client.scanApi('prj_1'),
      qawire_list_endpoints: () => client.getEndpoints('prj_1'),
      qawire_analyze_api: () => client.analyzeApi('prj_1'),
      qawire_run_tests: () => client.runTests('prj_1', {}),
      qawire_auto_refine: () => client.autoRefine('prj_1', 'run_1'),
      qawire_full_pipeline: () => client.fullPipeline('prj_1', {}),
      qawire_get_results: () => client.waitForRunCompletion('run_1', 1000),
      qawire_get_report: () => client.getReport('run_1', 'markdown'),
      qawire_compare_runs: () => client.compareRuns('prj_1', 'run_0', 'run_1'),
      qawire_send_request: () => client.sendRequest({ method: 'GET', url: 'http://127.0.0.1:5000/health' }),
      qawire_import_blueprint: () => client.importBlueprint('prj_1', { endpoints: [] }),
      qawire_list_scenarios: () => client.listScenarios('prj_1'),
      qawire_add_scenario: () => client.addScenario('prj_1', { name: 'S1' }),
      qawire_update_scenario: () => client.updateScenario('prj_1', 'sc_1', { name: 'S2' }),
      qawire_batch_upsert_scenarios: () => client.batchUpsertScenarios('prj_1', [{ name: 'B1' }]),
      qawire_delete_scenario: () => client.deleteScenario('prj_1', 'sc_1'),
      qawire_run_scenario: () => client.runScenario('prj_1', 'sc_1'),
      qawire_get_response_fields: () => client.getEndpointResponseFields('prj_1', 'ep_1'),
      qawire_list_flows: () => client.listFlows('prj_1'),
      qawire_create_flow: () => client.createFlow('prj_1', { name: 'F1', steps: [] }),
      qawire_run_flow: () => client.runFlow('prj_1', 'flow_1'),
      qawire_generate_frontend_guide: () => client.generateFrontendGuide('prj_1', { targetStack: 'nextjs' }),
      qawire_get_frontend_guide: () => client.getFrontendGuide('prj_1', { guideId: 'fg_1', format: 'markdown' }),
      qawire_discover_protocols: () => client.discoverProtocols('prj_1', {}),
      qawire_get_protocol_catalog: () => client.getProtocolCatalog('prj_1'),
      qawire_list_protocol_tests: () => client.listProtocolTests('prj_1', 'websocket'),
      qawire_save_protocol_test: () => client.saveProtocolTest('prj_1', { protocol: 'websocket', name: 'WS1', spec: {} }),
      qawire_list_protocol_runs: () => client.listProtocolRuns('prj_1', 'websocket', 10),
      qawire_run_websocket_test: () => client.runWebSocketTest('prj_1', { testId: 'pt_1' }),
      qawire_inspect_grpc_services: () => client.inspectGrpcServices('prj_1', { useReflection: true, target: '127.0.0.1:50051' }),
      qawire_run_grpc_test: () => client.runGrpcTest('prj_1', { testId: 'pt_2' }),
      qawire_run_load_test: () => client.runLoadTest('prj_1', { config: { mode: 'staged_vus', stages: [] } }),
      qawire_get_load_run: () => client.getLoadRun('prj_1', 'lrun_1'),
      qawire_delete_project: () => client.deleteProject('prj_1'),
      qawire_delete_flow: () => client.deleteFlow('prj_1', 'flow_1'),
      qawire_delete_protocol_test: () => client.deleteProtocolTest('prj_1', 'pt_1'),
      qawire_get_drift: () => client.getDrift('prj_1'),
      qawire_activate_environment: () => client.activateEnvironment('prj_1', 'staging'),
      qawire_test_webhook: () => client.testWebhook('prj_1'),
      qawire_compose_assertions: () => client.composeAssertions('prj_1', { prompt: 'status is 200' }),
      qawire_get_executive_report: () => client.getExecutiveReport('prj_1'),
      qawire_get_settings: () => client.getSettings(),
      qawire_get_license: () => client.getLicense(),
    };

    try {
      expect(Object.keys(invocations).sort()).toEqual(QAWIRE_TOOLS.map((t) => t.name).sort());

      for (const [toolName, invoke] of Object.entries(invocations)) {
        const result = await invoke();
        expect(result, `Expected truthy result for ${toolName}`).toBeTruthy();
      }

      // Spot-check canonical method+route hits across all tool groups
      expect(hits).toContain('POST /api/projects');
      expect(hits).toContain('GET /api/projects');
      expect(hits).toContain('DELETE /api/projects/prj_1/scenarios/sc_1');
      expect(hits).toContain('POST /api/projects/prj_1/scenarios/batch');
      expect(hits).toContain('GET /api/projects/prj_1/frontend-guide/fg_1/export');
      expect(hits).toContain('POST /api/projects/prj_1/protocols/ws/run');
      expect(hits).toContain('POST /api/projects/prj_1/protocols/grpc/run');
      expect(hits).toContain('POST /api/projects/prj_1/load-tests/run');
      expect(hits).toContain('GET /api/projects/prj_1/load-tests/runs/lrun_1');
    } finally {
      mockServer.close();
    }
  });
});
