import { describe, it, expect, vi } from 'vitest';
import type { TestScenario } from '@qawire/shared';
import { refineUnresolvedWithLLM } from './agents/refine-llm.js';
import { LLMClient } from './agents/llm-client.js';

function makeScenario(overrides: Partial<TestScenario> = {}): TestScenario {
  return {
    id: 'sc_1',
    endpointId: 'ep_1',
    name: 'Create Order',
    category: 'happy',
    request: {
      method: 'POST',
      path: '/api/orders',
      headers: {},
      query: {},
      body: { currency: 'INVALID' },
    },
    expected: { statusCode: 201 },
    dependsOn: [],
    priority: 1,
    tags: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('RefineAgent LLM Pass 2 (refineUnresolvedWithLLM)', () => {
  it('patches unknown business-rule scenario failures and flags real api_bugs without weakening tests', async () => {
    const scFix = makeScenario({ id: 'sc_fix', name: 'Create Order Enum' });
    const scBug = makeScenario({
      id: 'sc_bug',
      name: 'Checkout Crash',
      request: { method: 'POST', path: '/api/checkout', headers: {}, query: {}, body: {} },
    });

    const llm = new LLMClient({ provider: 'gemini', apiKey: 'dummy-key' });
    vi.spyOn(llm, 'generateStructured').mockResolvedValue({
      decisions: [
        {
          scenarioId: 'sc_fix',
          classification: 'scenario_fix',
          reason: 'Currency must be USD or SAR per API error',
          patch: { body: { currency: 'USD' } },
        },
        {
          scenarioId: 'sc_bug',
          classification: 'api_bug',
          reason: 'Server threw unhandled NullReferenceException (500)',
        },
      ],
    });

    const out = await refineUnresolvedWithLLM({
      llm,
      scenarios: [scFix, scBug],
      endpoints: [
        { method: 'POST', path: '/api/orders', summary: 'Create order' },
        { method: 'POST', path: '/api/checkout', summary: 'Checkout' },
      ],
      unresolvedFailures: [
        {
          scenarioId: 'sc_fix',
          scenarioName: scFix.name,
          category: 'happy',
          method: 'POST',
          path: '/api/orders',
          statusCode: 400,
          requestBody: { currency: 'INVALID' },
          responseBodySnippet: '{"error":"currency must be one of USD, SAR"}',
          failedAssertions: [{ message: 'Expected 201, got 400' }],
          error: null,
        },
        {
          scenarioId: 'sc_bug',
          scenarioName: scBug.name,
          category: 'happy',
          method: 'POST',
          path: '/api/checkout',
          statusCode: 500,
          requestBody: {},
          responseBodySnippet: 'NullReferenceException',
          failedAssertions: [{ message: 'Expected 201, got 500' }],
          error: null,
        },
      ],
    });

    expect(out.llmAttempted).toBe(true);
    expect(out.updatedScenarios).toHaveLength(1);
    expect(out.updatedScenarios[0].id).toBe('sc_fix');
    expect(out.updatedScenarios[0].request.body.currency).toBe('USD');
    expect(out.findings[0].type).toBe('llm_adaptive');
    expect(out.apiBugs).toHaveLength(1);
    expect(out.apiBugs[0].scenarioId).toBe('sc_bug');
  });

  it('refuses to downgrade happy-path expectedStatus to 4xx', async () => {
    const scHappy = makeScenario({ id: 'sc_happy', category: 'happy', expected: { statusCode: 200 } });
    const llm = new LLMClient({ provider: 'gemini', apiKey: 'dummy-key' });
    vi.spyOn(llm, 'generateStructured').mockResolvedValue({
      decisions: [
        {
          scenarioId: 'sc_happy',
          classification: 'scenario_fix',
          reason: 'Weakening happy path to 400',
          patch: { expectedStatus: 400 },
        },
      ],
    });

    const out = await refineUnresolvedWithLLM({
      llm,
      scenarios: [scHappy],
      endpoints: [],
      unresolvedFailures: [
        {
          scenarioId: 'sc_happy',
          scenarioName: scHappy.name,
          category: 'happy',
          method: 'POST',
          path: '/api/orders',
          statusCode: 400,
          requestBody: {},
          responseBodySnippet: '{"error":"bad"}',
          failedAssertions: [],
          error: null,
        },
      ],
    });

    expect(out.updatedScenarios).toHaveLength(0);
  });
});
