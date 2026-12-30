import { describe, it, expect } from 'vitest';
import http from 'node:http';
import { isPublicBootstrapEndpoint, type BlueprintEndpoint, type TestScenario } from '@qawire/shared';
import {
  SecurityAgent,
  IngestionManager,
  SafeExpressionEvaluator,
  HealthScoreCalculator,
  LoadRunner,
  DagBuilder,
  ExecutionEngine,
  ExecutionStateMachine,
} from './index.js';

function makeScenario(overrides: Partial<TestScenario>): TestScenario {
  const now = new Date().toISOString();
  return {
    id: 'sc_default',
    projectId: 'prj_1',
    endpointId: 'ep_1',
    flowId: null,
    flowStepId: null,
    name: 'Test Scenario',
    description: '',
    category: 'happy',
    subcategory: null,
    priority: 'high',
    tags: [],
    request: { method: 'GET', path: '/items' },
    expected: { statusCode: 200 },
    dependsOn: [],
    requiresState: {},
    producesState: {},
    generatedBy: 'manual',
    enabled: true,
    lastStatus: null,
    lastRunAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('P1 Audit Fixes (#1, #2, #6) — @qawire/core & @qawire/shared', () => {
  describe('Issue #1: isPublicBootstrapEndpoint & IngestionManager blueprint guard', () => {
    it('flags sensitive nested health/status routes as protected and keeps root/versioned GET health public', () => {
      // Must NOT be public
      expect(isPublicBootstrapEndpoint('/api/v1/clinic/students/{studentId}/health-summary', 'GET')).toBe(false);
      expect(isPublicBootstrapEndpoint('/api/v1/students/{id}/status', 'PATCH')).toBe(false);
      expect(isPublicBootstrapEndpoint('/api/v1/students/transfers/{transferId}/status', 'POST')).toBe(false);
      expect(isPublicBootstrapEndpoint('/api/v1/settings/health', 'GET')).toBe(false);
      expect(isPublicBootstrapEndpoint('/health', 'POST')).toBe(false);
      expect(isPublicBootstrapEndpoint('/api/v1/status', 'DELETE')).toBe(false);

      // Must remain public
      expect(isPublicBootstrapEndpoint('/health', 'GET')).toBe(true);
      expect(isPublicBootstrapEndpoint('/api/health', 'GET')).toBe(true);
      expect(isPublicBootstrapEndpoint('/api/v1/health', 'GET')).toBe(true);
      expect(isPublicBootstrapEndpoint('/healthz', 'HEAD')).toBe(true);
      expect(isPublicBootstrapEndpoint('/readyz', 'GET')).toBe(true);
      expect(isPublicBootstrapEndpoint('/swagger/v1/swagger.json', 'GET')).toBe(true);
      expect(isPublicBootstrapEndpoint('/api/v1/auth/login', 'POST')).toBe(true);
      expect(isPublicBootstrapEndpoint('/api/v1/students/{id}/status', 'OPTIONS')).toBe(true);
    });

    it('generates OWASP API2 broken_auth checks for sensitive health/status routes', () => {
      const agent = new SecurityAgent();
      const endpoints: BlueprintEndpoint[] = [
        {
          id: 'ep_clinic',
          path: '/api/v1/clinic/students/{studentId}/health-summary',
          method: 'GET',
          summary: 'Get student health summary',
          tags: ['Clinic'],
          isPublic: false,
          fields: [],
          expectedResponses: [],
        },
        {
          id: 'ep_status',
          path: '/api/v1/students/{id}/status',
          method: 'PATCH',
          summary: 'Update student status',
          tags: ['Students'],
          isPublic: false,
          fields: [{ name: 'status', type: 'string', location: 'body', required: true }],
          expectedResponses: [],
        },
      ];

      const scenarios = agent.generateSecurityScenarios('prj_sec', endpoints);
      const clinicAuth = scenarios.filter(
        (s) => s.endpointId === 'ep_clinic' && s.subcategory === 'broken_auth'
      );
      const statusAuth = scenarios.filter(
        (s) => s.endpointId === 'ep_status' && s.subcategory === 'broken_auth'
      );
      expect(clinicAuth.length).toBeGreaterThanOrEqual(1);
      expect(statusAuth.length).toBeGreaterThanOrEqual(1);
    });

    it('rejects non-JSON URL sourceValue cleanly for blueprint ingestion', async () => {
      const manager = new IngestionManager();
      await expect(
        manager.ingest({
          projectId: 'prj_bp',
          sourceType: 'blueprint',
          sourceValue: 'http://localhost:5073',
          baseUrl: 'http://localhost:5073',
        })
      ).rejects.toThrow(/Invalid blueprint JSON/i);
    });
  });

  describe('Issue #2: SafeExpressionEvaluator, HealthScoreCalculator, LoadRunner', () => {
    it('fails len($) >= 0 cleanly on empty string, null, undefined, and plain-text error bodies', () => {
      const expr = 'exists($.data) || len($) >= 0';
      expect(SafeExpressionEvaluator.evaluate(expr, { responseBody: '' }).passed).toBe(false);
      expect(SafeExpressionEvaluator.evaluate(expr, { responseBody: null }).passed).toBe(false);
      expect(SafeExpressionEvaluator.evaluate(expr, { responseBody: undefined }).passed).toBe(false);
      expect(SafeExpressionEvaluator.evaluate(expr, { responseBody: 'Unauthorized' }).passed).toBe(false);

      // Valid JSON collections/objects continue to pass
      expect(SafeExpressionEvaluator.evaluate(expr, { responseBody: [] }).passed).toBe(true);
      expect(SafeExpressionEvaluator.evaluate(expr, { responseBody: { data: [] } }).passed).toBe(true);
      expect(SafeExpressionEvaluator.evaluate('len($.name) == 5', { responseBody: { name: 'Ahmed' } }).passed).toBe(true);
      expect(SafeExpressionEvaluator.evaluate('null >= 0', { responseBody: {} }).passed).toBe(false);
    });

    it('caps HealthScore at 75 when any critical/happy scenario fails and excludes failed calls from performanceScore', () => {
      const calc = new HealthScoreCalculator();
      const scenarios = [
        { id: 'sc_h1', category: 'happy', priority: 'critical' },
        { id: 'sc_v1', category: 'validation', priority: 'high' },
        { id: 'sc_v2', category: 'validation', priority: 'high' },
        { id: 'sc_s1', category: 'security', priority: 'high' },
        { id: 'sc_s2', category: 'security', priority: 'high' },
        { id: 'sc_s3', category: 'security', priority: 'high' },
      ];
      const results: any[] = [
        { id: 'r1', status: 'failed', duration: 15, scenarioId: 'sc_h1', request: { url: '/a' }, assertions: [] },
        { id: 'r2', status: 'passed', duration: 1500, scenarioId: 'sc_v1', request: { url: '/b' }, assertions: [] },
        { id: 'r3', status: 'passed', duration: 200, scenarioId: 'sc_v2', request: { url: '/c' }, assertions: [] },
        { id: 'r4', status: 'passed', duration: 200, scenarioId: 'sc_s1', request: { url: '/d' }, assertions: [] },
        { id: 'r5', status: 'passed', duration: 200, scenarioId: 'sc_s2', request: { url: '/e' }, assertions: [] },
        { id: 'r6', status: 'passed', duration: 200, scenarioId: 'sc_s3', request: { url: '/f' }, assertions: [] },
      ];

      const health = calc.calculate(results, scenarios);
      expect(health.score).toBeLessThanOrEqual(75);
      // 4/5 passing calls are <1000ms (failed fast 15ms call excluded) => 80%
      expect(health.performanceScore).toBe(80);
    });

    it('enforces maxRps cap in staged_vus mode and flags 0% 2xx runs', async () => {
      let hitCount = 0;
      const server = http.createServer((_req, res) => {
        hitCount++;
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;

      try {
        const runner = new LoadRunner();
        const result = await runner.run({
          config: {
            mode: 'staged_vus',
            targetProtocol: 'http',
            stages: [{ durationSec: 1, target: 5 }],
            maxVus: 5,
            maxRps: 20,
            targets: [{ method: 'GET', url: `${baseUrl}/protected` }],
          },
        });

        expect(result.summary.totalRequests).toBeLessThanOrEqual(25);
        expect(result.summary.avgRps).toBeLessThanOrEqual(25);
        expect(result.summary.twoXxRatePct).toBe(0);
        expect(result.summary.warnings?.some((w) => w.includes('0% 2xx'))).toBe(true);
        expect(result.summary.passedThresholds).toBe(false);
        expect(hitCount).toBe(result.summary.totalRequests);

        // expectedStatuses: [401] marks 401 as ok while still warning on 0% 2xx unless opted out
        const optOutResult = await runner.run({
          config: {
            mode: 'staged_vus',
            targetProtocol: 'http',
            stages: [{ durationSec: 1, target: 2 }],
            maxVus: 2,
            maxRps: 10,
            targets: [{ method: 'GET', url: `${baseUrl}/protected`, expectedStatuses: [401] }],
          },
          thresholds: { warnOnZero2xx: false },
        });
        expect(optOutResult.summary.failedRequests).toBe(0);
        expect(optOutResult.summary.warnings).toBeUndefined();
        expect(optOutResult.summary.passedThresholds).toBe(true);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });

  describe('Issue #6: DAG missing dependency reporting & strict unresolved {{state:*}} skipping', () => {
    it('detects missing cross-filter dependsOn prerequisites cleanly', () => {
      const dag = new DagBuilder();
      const missing = dag.findMissingDependencies([
        makeScenario({ id: 'sc_pub', dependsOn: ['sc_prereq'] }),
        makeScenario({ id: 'sc_self', dependsOn: ['sc_self'] }),
      ]);
      expect(missing.get('sc_pub')).toEqual(['sc_prereq']);
      expect(missing.has('sc_self')).toBe(false);
    });

    it('never turns unresolved {{state:*_ID}} into fake UUID in strict interpolateWithReport', () => {
      const sm = new ExecutionStateMachine();
      const pathRes = sm.interpolateWithReport('/exams/{{state:F1_SCHED_ID}}', {
        allowFakeUuidFallback: false,
      });
      expect(pathRes.value).toBe('/exams/{{state:F1_SCHED_ID}}');
      expect(pathRes.unresolved).toEqual(['F1_SCHED_ID']);

      const bodyRes = sm.interpolateObjectWithReport(
        { expectedRowVersion: '{{state:F1_WF_VER}}', id: '{{state:F1_SCHED_ID}}' },
        { allowFakeUuidFallback: false }
      );
      expect(bodyRes.unresolved).toEqual(['F1_WF_VER', 'F1_SCHED_ID']);
      expect(bodyRes.value.id).not.toBe('11111111-1111-1111-1111-111111111111');
    });

    it('skips scenarios with unresolved state or missing dependencies without sending HTTP requests', async () => {
      let requestsSent = 0;
      const server = http.createServer((_req, res) => {
        requestsSent++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{}');
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const addr = server.address() as { port: number };

      try {
        const engine = new ExecutionEngine();
        const summary = await engine.execute({
          runId: 'run_skip_test',
          projectId: 'prj_skip',
          baseUrl: `http://127.0.0.1:${addr.port}`,
          skipUnresolvedState: true,
          skipMissingDependencies: true,
          scenarios: [
            makeScenario({
              id: 'sc_missing_state',
              request: {
                method: 'POST',
                path: '/exams/{{state:F1_SCHED_ID}}/publish',
                body: { expectedRowVersion: '{{state:F1_WF_VER}}' },
              },
            }),
            makeScenario({
              id: 'sc_missing_dep',
              dependsOn: ['sc_excluded_prereq'],
              request: { method: 'POST', path: '/workflows/publish' },
            }),
          ],
        });

        expect(requestsSent).toBe(0);
        expect(summary.skipped).toBe(2);
        const rState = summary.results.find((r) => r.scenarioId === 'sc_missing_state')!;
        expect(rState.status).toBe('skipped');
        expect(rState.error?.message).toContain('F1_SCHED_ID');
        expect(rState.error?.message).toContain('F1_WF_VER');

        const rDep = summary.results.find((r) => r.scenarioId === 'sc_missing_dep')!;
        expect(rDep.status).toBe('skipped');
        expect(rDep.error?.message).toContain('sc_excluded_prereq');
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });
});
