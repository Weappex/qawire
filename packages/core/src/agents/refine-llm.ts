import { z } from 'zod';
import type { TestScenario } from '@qawire/shared';
import type { LLMClient } from './llm-client.js';
import type { RefineFinding } from './refine-agent.js';

export interface UnresolvedFailureInput {
  scenarioId: string;
  scenarioName: string;
  category: string;
  method: string;
  path: string;
  statusCode: number | null;
  requestBody: any;
  requestQuery?: Record<string, any>;
  responseBodySnippet: string | null;
  failedAssertions: Array<{ message?: string; type?: string; path?: string; expected?: any; actual?: any }>;
  error: any;
}

export interface RefineApiBug {
  scenarioId: string;
  scenarioName: string;
  method: string;
  path: string;
  statusCode: number | null;
  summary: string;
}

export interface RefineLlmPassResult {
  updatedScenarios: TestScenario[];
  findings: RefineFinding[];
  apiBugs: RefineApiBug[];
  llmAttempted: boolean;
  llmError?: string;
}

const LlmPatchSchema = z.object({
  path: z.string().optional(),
  body: z.record(z.string(), z.any()).optional(),
  query: z.record(z.string(), z.any()).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  expectedStatus: z.number().int().min(100).max(499).optional(),
  expectedStatusCodes: z.array(z.number().int().min(100).max(499)).optional(),
  requiresState: z.record(z.string(), z.boolean()).optional(),
  producesState: z.record(z.string(), z.string()).optional(),
  dependsOnScenarioIds: z.array(z.string()).optional(),
});

const LlmDecisionSchema = z.object({
  scenarioId: z.string(),
  classification: z.enum(['scenario_fix', 'api_bug']),
  reason: z.string(),
  patch: LlmPatchSchema.nullish(),
});

const LlmRefineResponseSchema = z.object({
  decisions: z.array(z.any()),
});

function isSafeStatusPatch(category: string, status: number): boolean {
  if (status >= 500) return false;
  if (category === 'happy' && status >= 400) return false;
  return true;
}

/**
 * LLM Pass 2: Diagnoses unresolved failures beyond hardcoded regex/domain rules.
 * Distinguishes fixable test-scenario issues from genuine backend API bugs.
 */
export async function refineUnresolvedWithLLM(params: {
  llm: LLMClient;
  unresolvedFailures: UnresolvedFailureInput[];
  scenarios: TestScenario[];
  endpoints: Array<{ id?: string; method: string; path: string; summary?: string | null }>;
  batchSize?: number;
}): Promise<RefineLlmPassResult> {
  const { llm, unresolvedFailures, scenarios, endpoints } = params;
  // Filter out pure network/transport timeouts (statusCode 0/null) so LLM focuses on real HTTP/assertion failures
  const actionableFailures = unresolvedFailures.filter(
    (f) => typeof f.statusCode === 'number' && f.statusCode > 0
  );
  if (!llm.isConfigured || actionableFailures.length === 0) {
    return { updatedScenarios: [], findings: [], apiBugs: [], llmAttempted: false };
  }

  const batchSize = Math.max(1, Math.min(15, params.batchSize ?? 8));
  const scenarioMap = new Map(scenarios.map((s) => [s.id, s]));
  const endpointCatalog = endpoints.slice(0, 25).map((e) => `${e.method} ${e.path}${e.summary ? ` (${e.summary})` : ''}`);
  const creatorScenarios = scenarios
    .filter((s) => s.request.method === 'POST' && s.category === 'happy')
    .slice(0, 15)
    .map((s) => ({ id: s.id, name: s.name, path: s.request.path, producesState: s.producesState }));

  const updatedScenarios: TestScenario[] = [];
  const findings: RefineFinding[] = [];
  const apiBugs: RefineApiBug[] = [];
  const seenIds = new Set<string>();

  const system = `You are an expert API QA engineer diagnosing failed API test scenarios.
For each failed scenario, inspect the actual HTTP request, expected criteria, and live API response.
Classify each failure strictly as:
1. "scenario_fix": The test scenario itself has a fixable mistake (missing/wrong body field, wrong format/enum, missing query param, missing {{state:VAR}} or dependsOnScenarioIds, or wrong expectedStatus for a validation/edge/auth test).
2. "api_bug": The server returned 5xx, crashed, broke a valid happy-path contract, or accepted invalid input in a validation test. NEVER weaken a test to hide a 500 error or turn a happy-path into expecting 4xx.

Return JSON matching: { "decisions": [ { "scenarioId": "...", "classification": "scenario_fix" | "api_bug", "reason": "...", "patch": { ... } } ] }.
Only include fields in "patch" that actually need to change.`;

  let lastLlmError: string | undefined;
  const batches = Math.min(3, Math.ceil(actionableFailures.length / batchSize));
  for (let b = 0; b < batches; b++) {
    const slice = actionableFailures.slice(b * batchSize, (b + 1) * batchSize);
    const prompt = JSON.stringify({
      availableEndpoints: endpointCatalog,
      availablePostCreators: creatorScenarios,
      failures: slice,
    });

    const res = await llm.generateStructured({
      system,
      prompt,
      schema: LlmRefineResponseSchema,
      heuristicFallback: () => ({ decisions: [] }),
    });
    const batchErr = llm.getLastError();
    if (batchErr) lastLlmError = batchErr;

    for (const rawDecision of res.decisions) {
      const parsed = LlmDecisionSchema.safeParse(rawDecision);
      if (!parsed.success) continue;
      const d = parsed.data;
      if (seenIds.has(d.scenarioId)) continue;
      const orig = scenarioMap.get(d.scenarioId);
      const failure = slice.find((f) => f.scenarioId === d.scenarioId);
      if (!orig || !failure) continue;
      seenIds.add(d.scenarioId);

      if (d.classification === 'api_bug') {
        apiBugs.push({
          scenarioId: orig.id,
          scenarioName: orig.name,
          method: orig.request.method,
          path: orig.request.path,
          statusCode: failure.statusCode,
          summary: d.reason,
        });
        continue;
      }

      const patch = d.patch;
      if (!patch) continue;

      const next: TestScenario = {
        ...orig,
        request: { ...orig.request },
        expected: { ...orig.expected },
      };

      let modified = false;

      if (patch.path && patch.path !== next.request.path) {
        next.request.path = patch.path;
        modified = true;
      }
      if (patch.body && Object.keys(patch.body).length > 0) {
        next.request.body = {
          ...(typeof next.request.body === 'object' && next.request.body !== null ? next.request.body : {}),
          ...patch.body,
        };
        modified = true;
      }
      if (patch.query && Object.keys(patch.query).length > 0) {
        next.request.query = { ...(next.request.query || {}), ...patch.query };
        modified = true;
      }
      if (patch.headers && Object.keys(patch.headers).length > 0) {
        next.request.headers = { ...(next.request.headers || {}), ...patch.headers };
        modified = true;
      }
      if (patch.expectedStatus !== undefined && isSafeStatusPatch(orig.category, patch.expectedStatus)) {
        next.expected.statusCode = patch.expectedStatus;
        modified = true;
      }
      if (Array.isArray(patch.expectedStatusCodes) && patch.expectedStatusCodes.length > 0) {
        const safeCodes = patch.expectedStatusCodes.filter((c) => isSafeStatusPatch(orig.category, c));
        if (safeCodes.length > 0) {
          next.expected.statusCodes = safeCodes;
          if (!safeCodes.includes(next.expected.statusCode)) {
            next.expected.statusCode = safeCodes[0];
          }
          modified = true;
        }
      }
      if (patch.requiresState && Object.keys(patch.requiresState).length > 0) {
        next.requiresState = { ...(next.requiresState || {}), ...patch.requiresState };
        modified = true;
      }
      if (patch.producesState && Object.keys(patch.producesState).length > 0) {
        next.producesState = { ...(next.producesState || {}), ...patch.producesState };
        modified = true;
      }
      if (Array.isArray(patch.dependsOnScenarioIds) && patch.dependsOnScenarioIds.length > 0) {
        const validDeps = patch.dependsOnScenarioIds.filter((depId) => depId !== orig.id && scenarioMap.has(depId));
        if (validDeps.length > 0) {
          next.dependsOn = Array.from(new Set([...(next.dependsOn || []), ...validDeps]));
          modified = true;
        }
      }

      if (modified) {
        next.updatedAt = new Date().toISOString();
        updatedScenarios.push(next);
        findings.push({
          scenarioId: orig.id,
          scenarioName: orig.name,
          type: 'llm_adaptive',
          description: d.reason,
          fieldUpdates: [],
          ...(patch.body ? { payloadUpdates: patch.body } : {}),
          expectedUpdates: next.expected,
          ...(patch.path ? { pathUpdates: patch.path } : {}),
          ...(next.dependsOn ? { dependsOnUpdates: next.dependsOn } : {}),
        });
      }
    }
  }

  return {
    updatedScenarios,
    findings,
    apiBugs,
    llmAttempted: true,
    ...(lastLlmError ? { llmError: lastLlmError } : {}),
  };
}
