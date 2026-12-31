import { describe, it, expect } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { QAWIRE_TOOLS } from './tools.js';
import { QawireApiClient } from './client.js';

describe('P1 Audit Fixes (#1, #6) — @qawire/mcp', () => {
  it('exposes Issue #6 run filter options on qawire_run_tests schema', () => {
    const tool = QAWIRE_TOOLS.find((t) => t.name === 'qawire_run_tests')!;
    const props = (tool.inputSchema as any).properties;
    expect(props.excludeFlowSteps).toBeDefined();
    expect(props.standaloneOnly).toBeDefined();
    expect(props.includeDependencies).toBeDefined();
    expect(props.scenarioIds).toBeDefined();
    expect(props.tags).toBeDefined();
    expect(props.skipUnresolvedState).toBeDefined();
  });

  it('derives baseUrl from config/env (defaults to :4700) and has zero hardcoded localhost:3000 report URLs', () => {
    const client = new QawireApiClient({ baseUrl: 'http://localhost:4700/' });
    expect(client.getBaseUrl()).toBe('http://localhost:4700');

    const src =
      fs.readFileSync(path.join(process.cwd(), 'src/index.ts'), 'utf8') +
      '\n' +
      fs.readFileSync(path.join(process.cwd(), 'src/full-handler.ts'), 'utf8');
    expect(src).not.toContain('http://localhost:3000');
    expect(src).toContain('result.endpointsSaved ?? result.endpointsFound');
    expect(src).toContain('client.getBaseUrl()');
  });

  it('surfaces json.message instead of generic string json.error on 403 responses', async () => {
    const mock = http.createServer((_req, res) => {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          statusCode: 403,
          error: 'Forbidden',
          message: 'Access to cloud metadata / link-local addresses is blocked',
        })
      );
    });
    await new Promise<void>((resolve) => mock.listen(0, '127.0.0.1', resolve));
    const addr = mock.address() as { port: number };

    try {
      const client = new QawireApiClient({ baseUrl: `http://127.0.0.1:${addr.port}` });
      await expect(
        client.sendRequest({ method: 'GET', url: 'http://169.254.169.254/latest/meta-data/' })
      ).rejects.toThrow(/cloud metadata/i);
    } finally {
      await new Promise<void>((resolve) => mock.close(() => resolve()));
    }
  });
});
