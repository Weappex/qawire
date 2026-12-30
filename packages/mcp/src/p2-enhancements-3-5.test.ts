import { describe, it, expect } from 'vitest';
import http from 'node:http';
import { QAWIRE_TOOLS } from './tools.js';
import { QawireApiClient } from './client.js';

describe('P2 Enhancements (#3, #5) — @qawire/mcp', () => {
  it('exposes Context Shield pagination/filter params and isolatedState/pruneStale on schemas', () => {
    const epProps = (QAWIRE_TOOLS.find((t) => t.name === 'qawire_list_endpoints')!.inputSchema as any).properties;
    expect(epProps.page).toBeDefined();
    expect(epProps.pageSize).toBeDefined();
    expect(epProps.controllerFilter).toBeDefined();
    expect(epProps.tag).toBeDefined();
    expect(epProps.method).toBeDefined();
    expect(epProps.search).toBeDefined();
    expect(epProps.summaryOnly).toBeDefined();

    const scProps = (QAWIRE_TOOLS.find((t) => t.name === 'qawire_list_scenarios')!.inputSchema as any).properties;
    expect(scProps.page).toBeDefined();
    expect(scProps.pageSize).toBeDefined();
    expect(scProps.summaryOnly).toBeDefined();
    expect(scProps.excludeFlowSteps).toBeDefined();

    const flowProps = (QAWIRE_TOOLS.find((t) => t.name === 'qawire_list_flows')!.inputSchema as any).properties;
    expect(flowProps.page).toBeDefined();
    expect(flowProps.pageSize).toBeDefined();
    expect(flowProps.summaryOnly).toBeDefined();

    const scanProps = (QAWIRE_TOOLS.find((t) => t.name === 'qawire_scan_api')!.inputSchema as any).properties;
    expect(scanProps.pruneStale).toBeDefined();

    const runProps = (QAWIRE_TOOLS.find((t) => t.name === 'qawire_run_tests')!.inputSchema as any).properties;
    expect(runProps.isolatedState).toBeDefined();
  });

  it('forwards Context Shield query params and parses pagination envelope in getEndpointsPaged', async () => {
    let seenUrl = '';
    const mock = http.createServer((req, res) => {
      seenUrl = req.url || '';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          success: true,
          data: [{ id: 'ep_1', method: 'GET', path: '/api/v1/academic/years' }],
          pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1, hasMore: false },
        })
      );
    });
    await new Promise<void>((resolve) => mock.listen(0, '127.0.0.1', resolve));
    const addr = mock.address() as { port: number };

    try {
      const client = new QawireApiClient({ baseUrl: `http://127.0.0.1:${addr.port}` });
      const env = await client.getEndpointsPaged('prj_1', {
        tag: 'Academic',
        page: 1,
        pageSize: 20,
        summaryOnly: true,
      });
      expect(seenUrl).toContain('tag=Academic');
      expect(seenUrl).toContain('page=1');
      expect(seenUrl).toContain('pageSize=20');
      expect(seenUrl).toContain('summaryOnly=true');
      expect(env.data).toHaveLength(1);
      expect(env.pagination?.total).toBe(1);
    } finally {
      await new Promise<void>((resolve) => mock.close(() => resolve()));
    }
  });
});
