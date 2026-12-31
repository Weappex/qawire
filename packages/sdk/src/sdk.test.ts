import { describe, it, expect } from 'vitest';
import {
  QawireApiClient,
  QAWIRE_SDK_DOCS_DTS,
  QAWIRE_SDK_NAMESPACE_ORDER,
  QAWIRE_TOOL_TO_SDK_MAP,
  createQawireSdk,
  createReadonlyQawireSdk,
  getSdkDocs,
} from './index.js';

describe('@qawire/sdk', () => {
  it('maps all 47/47 MCP tools into 11 strictly cohesive namespaces', () => {
    expect(QAWIRE_SDK_NAMESPACE_ORDER).toHaveLength(11);
    expect(Object.keys(QAWIRE_TOOL_TO_SDK_MAP)).toHaveLength(47);

    // Standalone utilities remain isolated
    expect(QAWIRE_TOOL_TO_SDK_MAP.qawire_send_request.namespace).toBe('http');
    expect(QAWIRE_TOOL_TO_SDK_MAP.qawire_test_webhook.namespace).toBe('webhooks');

    const counts: Record<string, number> = {};
    for (const meta of Object.values(QAWIRE_TOOL_TO_SDK_MAP)) {
      counts[meta.namespace] = (counts[meta.namespace] || 0) + 1;
    }
    expect(counts).toEqual({
      projects: 6,
      discovery: 6,
      scenarios: 6,
      runs: 8,
      flows: 4,
      protocols: 9,
      load: 2,
      guide: 2,
      http: 1,
      webhooks: 1,
      platform: 2,
    });
  });

  it('keeps compact .d.ts docs concise (< 2.8 KB)', () => {
    const bytes = Buffer.byteLength(QAWIRE_SDK_DOCS_DTS, 'utf8');
    expect(bytes).toBeLessThan(2800);
    expect(getSdkDocs('projects')).toContain('activateEnvironment');
    expect(getSdkDocs('nonexistent')).toContain('Unknown namespace');
  });

  it('physically omits mutating methods, http, and webhooks in readonly SDK', () => {
    const client = new QawireApiClient({ baseUrl: 'http://127.0.0.1:4700' });
    const ro = createReadonlyQawireSdk(client) as any;

    expect(ro.http).toBeUndefined();
    expect(ro.webhooks).toBeUndefined();
    expect(ro.projects.create).toBeUndefined();
    expect(ro.projects.update).toBeUndefined();
    expect(ro.projects.delete).toBeUndefined();
    expect(ro.discovery.scan).toBeUndefined();
    expect(ro.runs.runTests).toBeUndefined();
    expect(ro.flows.create).toBeUndefined();
    expect(ro.protocols.ws).toBeUndefined();
    expect(ro.protocols.runGrpcTest).toBeUndefined();
    expect(ro.load.run).toBeUndefined();
    expect(ro.guide.generate).toBeUndefined();

    expect(typeof ro.projects.list).toBe('function');
    expect(typeof ro.discovery.listAllEndpoints).toBe('function');
    expect(typeof ro.scenarios.composeAssertions).toBe('function');
    expect(typeof ro.platform.getLicense).toBe('function');

    const rw = createQawireSdk(client) as any;
    expect(typeof rw.http.sendRequest).toBe('function');
    expect(typeof rw.webhooks.test).toBe('function');
    expect(typeof rw.runs.executeAndRefine).toBe('function');
    expect(typeof rw.load.runAndWait).toBe('function');
  });
});
