import { describe, it, expect } from 'vitest';
import { ReportWriter, type ReportData } from './reporting/report-writer.js';
import { ScenarioAgent } from './agents/scenario-agent.js';
import { SpecDriftAnalyzer } from './reporting/spec-drift.js';
import { FlowAgent } from './agents/flow-agent.js';
import { DataAgent } from './agents/data-agent.js';
import type { BlueprintEndpoint } from '@qawire/shared';

describe('Issue #8 P2 Correctness Regressions', () => {
  it('renders skipped scenarios as SKIP in Markdown, HTML, and JUnit XML', () => {
    const data: ReportData = {
      title: 'Clinic Audit',
      baseUrl: 'http://localhost:5073',
      runId: 'run_skip_1',
      timestamp: '2026-12-31T10:00:00Z',
      durationMs: 250,
      total: 3,
      passed: 1,
      failed: 1,
      health: {
        score: 70,
        passRate: 50,
        validationScore: 80,
        securityScore: 60,
        performanceScore: 90,
        reliabilityScore: 70,
        breakdown: {
          passedCount: 1,
          failedCount: 1,
          skippedCount: 1,
          totalCount: 3,
          avgResponseMs: 50,
          p95ResponseMs: 100,
          criticalFailures: 0,
          securityFailures: 0,
        },
      } as any,
      results: [],
      hierarchy: [
        {
          orderIndex: 1,
          name: 'Clinic',
          precedence: { rank: 4, code: 'P4', label: 'Domain' },
          totalEndpoints: 1,
          totalOperations: 3,
          passed: 1,
          failed: 1,
          skipped: 1,
          passRate: 33,
          securityLeaks: 0,
          endpoints: [
            {
              method: 'GET',
              path: '/api/v1/clinic/students/{studentId}/health-summary',
              authRequired: true,
              totalOperations: 3,
              passed: 1,
              failed: 1,
              skipped: 1,
              avgDurationMs: 20,
              securityLeaks: 0,
              operations: [
                {
                  scenarioId: 'sc_1',
                  executionOrder: 1,
                  name: '[Happy Path] GET health-summary',
                  category: 'happy',
                  status: 'passed',
                  statusCode: 200,
                  durationMs: 30,
                  assertionsPassed: 1,
                  assertionsFailed: 0,
                  failedAssertions: [],
                  assertions: [],
                  hasSecurityLeak: false,
                  dependsOn: [],
                  producesState: {},
                  precedenceLabel: 'P4',
                },
                {
                  scenarioId: 'sc_2',
                  executionOrder: 2,
                  name: '[Validation] Missing studentId',
                  category: 'validation',
                  status: 'failed',
                  statusCode: 500,
                  durationMs: 40,
                  assertionsPassed: 0,
                  assertionsFailed: 1,
                  failedAssertions: [{ type: 'status', description: 'Status 400', passed: false, message: 'Expected 400, got 500' }],
                  assertions: [],
                  hasSecurityLeak: false,
                  dependsOn: [],
                  producesState: {},
                  precedenceLabel: 'P4',
                },
                {
                  scenarioId: 'sc_3',
                  executionOrder: 3,
                  name: '[OWASP API1] BOLA / IDOR Cross-User Probe (userB)',
                  category: 'security',
                  status: 'skipped',
                  statusCode: null,
                  durationMs: 0,
                  assertionsPassed: 0,
                  assertionsFailed: 0,
                  failedAssertions: [{ type: 'skip', description: 'Skipped', passed: false, message: 'Secondary auth persona not configured' }],
                  assertions: [],
                  hasSecurityLeak: false,
                  dependsOn: [],
                  producesState: {},
                  precedenceLabel: 'P4',
                },
              ],
            },
          ],
        },
      ] as any,
    };

    const md = ReportWriter.generateMarkdown(data);
    expect(md).toContain('| #3 | ⏭️ SKIP | `security` | [OWASP API1] BOLA / IDOR Cross-User Probe (userB) |');
    expect(md).not.toContain('| #3 | ❌ FAIL |');
    expect(md).toContain('Secondary auth persona not configured');

    const junit = ReportWriter.generateJUnitXml(data);
    expect(junit).toContain('skipped="1"');
    expect(junit).toMatch(/<testcase[^>]*BOLA \/ IDOR[^>]*>\s*<skipped message="Secondary auth persona not configured" \/>\s*<\/testcase>/);

    const html = ReportWriter.generateHtml(data);
    expect(html).toContain('badge-skip">SKIP<');
  });

  it('produces zero false-positive payloadDrift when endpoint has both body and query fields', () => {
    const endpoint: BlueprintEndpoint & { id: string } = {
      id: 'ep_matrix_1',
      method: 'POST',
      path: '/api/v1/academic/matrix/rows',
      summary: 'Create academic matrix row',
      tags: ['Academic'],
      authRequired: true,
      fields: [
        {
          name: 'title',
          location: 'body',
          type: 'string',
          required: true,
          isRequired: true,
          validations: [],
        },
        {
          name: 'termSequenceOrder',
          location: 'query',
          type: 'integer',
          required: false,
          isRequired: false,
          validations: [],
        },
      ],
      validations: [],
      expectedResponses: [{ statusCode: 201, description: 'Created' }],
    } as any;

    const dataAgent = new DataAgent();
    const generated = dataAgent.generatePayloads(endpoint.fields, 'education', {
      path: endpoint.path,
      method: endpoint.method,
    });
    expect(generated.valid).toHaveProperty('title');
    expect(generated.valid).not.toHaveProperty('termSequenceOrder');
    expect(generated.queryValid).toHaveProperty('termSequenceOrder');

    const scenarioAgent = new ScenarioAgent();
    const scenarios = scenarioAgent.generateForEndpoint('prj_1', endpoint, 'education');
    const happy = scenarios.find((s) => s.category === 'happy')!;
    expect(happy.request.body).toHaveProperty('title');
    expect(happy.request.body).not.toHaveProperty('termSequenceOrder');
    expect(happy.request.query).toHaveProperty('termSequenceOrder');

    const warnings = SpecDriftAnalyzer.detectPayloadDrift([endpoint], scenarios as any[]);
    expect(warnings).toEqual([]);
  });

  it('prevents heuristic lifecycle flows from binding unrelated sub-resource GET steps', async () => {
    const endpoints: BlueprintEndpoint[] = [
      {
        id: 'ep_1',
        method: 'POST',
        path: '/api/v1/academic/years',
        summary: 'Create year',
        tags: ['Academic'],
        authRequired: true,
        fields: [],
        validations: [],
        expectedResponses: [{ statusCode: 201, description: 'Created' }],
      },
      {
        id: 'ep_2',
        method: 'GET',
        path: '/api/v1/academic/tracks/{gradeId}/eligibility',
        summary: 'Check track eligibility',
        tags: ['Academic'],
        authRequired: true,
        fields: [],
        validations: [],
        expectedResponses: [{ statusCode: 200, description: 'OK' }],
      },
      {
        id: 'ep_3',
        method: 'PUT',
        path: '/api/v1/academic/years/{id}',
        summary: 'Update year',
        tags: ['Academic'],
        authRequired: true,
        fields: [],
        validations: [],
        expectedResponses: [{ statusCode: 200, description: 'OK' }],
      },
      {
        id: 'ep_4',
        method: 'DELETE',
        path: '/api/v1/academic/years/{id}',
        summary: 'Delete year',
        tags: ['Academic'],
        authRequired: true,
        fields: [],
        validations: [],
        expectedResponses: [{ statusCode: 200, description: 'OK' }],
      },
    ] as any;

    const flowAgent = new FlowAgent({} as any);
    const flows = await flowAgent.buildFlows(
      'prj_1',
      endpoints,
      [
        {
          name: 'Academic',
          endpoints,
          isAuthResource: false,
        } as any,
      ],
      'education',
      { useAi: false }
    );

    expect(flows.length).toBe(1);
    const stepEndpointIds = flows[0].steps.map((s) => s.endpointId);
    expect(stepEndpointIds).toEqual(['ep_1', 'ep_3', 'ep_4']);
    expect(stepEndpointIds).not.toContain('ep_2');
  });
});
