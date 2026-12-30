import { describe, it, expect } from 'vitest';
import {
  RegressionAnalyzer,
  SpecDriftAnalyzer,
  RefineAgent,
  parseProblemDetailsPath,
} from './index.js';
import type { BlueprintEndpoint, TestScenario } from '@qawire/shared';

describe('P2 Enhancements (#3, #5) — @qawire/core', () => {
  it('Issue #3: RegressionAnalyzer populates human-readable scenario names and scope-mismatch warnings', () => {
    const baseResults: any[] = [
      { scenarioId: 'sc_a', status: 'passed', duration: 100, request: { method: 'GET', url: '/a' }, assertions: [] },
      { scenarioId: 'sc_b', status: 'failed', duration: 120, request: { method: 'GET', url: '/b' }, assertions: [] },
      { scenarioId: 'sc_c', status: 'passed', duration: 80, request: { method: 'GET', url: '/c' }, assertions: [] },
      { scenarioId: 'sc_d', status: 'passed', duration: 90, request: { method: 'GET', url: '/d' }, assertions: [] },
    ];
    const targetResults: any[] = [
      { scenarioId: 'sc_a', status: 'failed', duration: 110, request: { method: 'GET', url: '/a' }, assertions: [] },
      { scenarioId: 'sc_b', status: 'passed', duration: 100, request: { method: 'GET', url: '/b' }, assertions: [] },
      { scenarioId: 'sc_e', status: 'passed', duration: 75, request: { method: 'GET', url: '/e' }, assertions: [] },
    ];

    const diff = RegressionAnalyzer.compare({
      baseRun: { id: 'run_1', healthScore: 80 },
      baseResults,
      targetRun: { id: 'run_2', healthScore: 70 },
      targetResults,
      scenarios: [
        { id: 'sc_a', name: 'Happy: List Academic Years' },
        { id: 'sc_b', name: 'Happy: Publish Workflow' },
      ],
    });

    expect(diff.regressions[0].name).toBe('Happy: List Academic Years');
    expect(diff.fixes[0].name).toBe('Happy: Publish Workflow');
    expect(diff.matchedScenarioCount).toBe(2);
    expect(diff.unmatchedBaseCount).toBe(2);
    expect(diff.unmatchedTargetCount).toBe(1);
    expect(diff.scopeOverlapPct).toBe(40);
    expect(diff.scopeWarning).toMatch(/40% scenario overlap/i);
  });

  it('Issue #5: SpecDriftAnalyzer.detectPayloadDrift catches unknown keys and missing required nested array fields', () => {
    const currentEndpoints: Array<BlueprintEndpoint & { id?: string }> = [
      {
        id: 'ep_dry_run',
        method: 'POST',
        path: '/api/v1/workflows/definitions/{id}/dry-run',
        summary: 'Dry run workflow',
        tags: ['Workflows'],
        isPublic: false,
        expectedResponses: [],
        fields: [
          { name: 'steps', path: 'steps', type: 'array', location: 'body', required: true },
          { name: 'simulatedRole', path: 'steps[].simulatedRole', type: 'string', location: 'body', required: true },
        ] as any,
      },
    ];

    const warnings = SpecDriftAnalyzer.detectPayloadDrift(
      currentEndpoints,
      [
        {
          id: 'sc_wf_dry',
          endpointId: 'ep_dry_run',
          name: 'Dry Run Workflow',
          category: 'business',
          enabled: true,
          request: {
            method: 'POST',
            path: '/api/v1/workflows/definitions/abc/dry-run',
            body: { steps: [{ actorRole: 'Principal' }] },
          },
        },
        {
          id: 'sc_neg_val',
          endpointId: 'ep_dry_run',
          name: 'Invalid Payload',
          category: 'validation',
          enabled: true,
          request: {
            method: 'POST',
            path: '/api/v1/workflows/definitions/abc/dry-run',
            body: {},
          },
        },
      ],
      [
        {
          id: 'step_dry',
          endpointId: 'ep_dry_run',
          action: 'Simulate workflow step',
          bodyOverrides: { steps: [{ actorRole: 'Teacher' }] },
        },
      ]
    );

    expect(warnings).toHaveLength(2);
    expect(warnings[0].targetType).toBe('scenario');
    expect(warnings[0].unknownFields).toContain('steps[].actorRole');
    expect(warnings[0].missingRequiredFields).toContain('steps[].simulatedRole');
    expect(warnings[1].targetType).toBe('flow_step');
    expect(warnings[1].unknownFields).toContain('steps[].actorRole');
    expect(warnings[1].missingRequiredFields).toContain('steps[].simulatedRole');
  });

  it('Issue #5: parseProblemDetailsPath & RefineAgent repair nested Steps[0].SimulatedRole on business/flow_step scenarios', () => {
    expect(parseProblemDetailsPath('Steps[0].SimulatedRole')).toEqual(['Steps', 0, 'SimulatedRole']);
    expect(parseProblemDetailsPath('$.Items[2].Product.Sku')).toEqual(['Items', 2, 'Product', 'Sku']);

    const now = new Date().toISOString();
    const scenario: TestScenario = {
      id: 'sc_flow_dry',
      projectId: 'prj_1',
      endpointId: 'ep_dry',
      flowId: 'flow_1',
      flowStepId: 'step_1',
      name: '[Flow: WF] Dry Run',
      description: 'Dry run',
      category: 'business',
      subcategory: 'flow_step',
      priority: 'high',
      tags: ['flow'],
      request: {
        method: 'POST',
        path: '/api/v1/workflows/definitions/{id}/dry-run',
        body: { steps: [{ actorRole: 'Admin' }] },
      },
      expected: { statusCode: 200 },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      generatedBy: 'manual',
      enabled: true,
      lastStatus: 'failed',
      lastRunAt: now,
      createdAt: now,
      updatedAt: now,
    };

    const refiner = new RefineAgent();
    const { updatedScenarios, result } = refiner.refine(
      'run_ref_1',
      [
        {
          scenarioId: 'sc_flow_dry',
          status: 'failed',
          requestData: scenario.request,
          responseData: {
            statusCode: 400,
            body: {
              errors: {
                'Steps[0].SimulatedRole': ['The SimulatedRole field is required.'],
              },
            },
          },
        },
      ],
      [scenario],
      []
    );

    expect(result.scenariosRefined).toBe(1);
    const patchedBody = updatedScenarios[0].request.body;
    expect(Array.isArray(patchedBody.steps)).toBe(true);
    expect(patchedBody.steps[0].actorRole).toBe('Admin');
    expect(patchedBody.steps[0].simulatedRole).toBe('valid_qawire_value');
  });
});
