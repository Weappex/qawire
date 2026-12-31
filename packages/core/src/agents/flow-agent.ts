import {
  BlueprintEndpoint,
  BusinessFlow,
  FlowStep,
  ProjectPersona,
  ScenarioExpectation,
  createId,
  DomainType,
  TestScenario,
} from '@qawire/shared';
import { ResourceGroup } from './explorer-agent.js';
import { LLMClient } from './llm-client.js';
import { DataAgent } from './data-agent.js';
import { configureAuthScenarioState } from '../engine/state-machine.js';
import { z } from 'zod';

export interface ComposedFlowStepDraft {
  endpointId: string;
  method: string;
  path: string;
  action: string;
  persona?: string | null;
  bodyOverrides?: Record<string, any> | null;
  headerOverrides?: Record<string, string> | null;
  outputCapture?: Record<string, string>;
  expectedStatus: number;
  expected?: Partial<ScenarioExpectation> | null;
}

export interface ComposedFlowDraft {
  name: string;
  description: string;
  domain: DomainType;
  steps: ComposedFlowStepDraft[];
  source: 'ai' | 'heuristic' | 'recorded';
}

const AiComposedFlowSchema = z.object({
  name: z.string(),
  description: z.string().nullable().optional(),
  steps: z.array(
    z.object({
      endpointId: z.string().nullable().optional(),
      method: z.string(),
      path: z.string(),
      action: z.string().nullable().optional(),
      persona: z.string().nullable().optional(),
      bodyOverrides: z.record(z.any()).nullable().optional(),
      outputCapture: z.record(z.string()).nullable().optional(),
      expectedStatus: z.number().int().nullable().optional(),
      expectedStatusCodes: z.array(z.number().int()).nullable().optional(),
      expressions: z
        .array(
          z.object({
            expression: z.string(),
            description: z.string().nullable().optional(),
          })
        )
        .nullable()
        .optional(),
      fieldTypes: z
        .array(
          z.object({
            path: z.string(),
            expectedType: z.enum([
              'string',
              'number',
              'integer',
              'boolean',
              'array',
              'object',
              'null',
              'uuid',
              'email',
              'iso_date',
              'url',
            ]),
            nonEmpty: z.boolean().nullable().optional(),
          })
        )
        .nullable()
        .optional(),
    })
  ),
});

const FlowOutputSchema = z.object({
  flows: z.array(z.object({
    name: z.string(),
    description: z.string(),
    stepPaths: z.array(z.object({
      path: z.string(),
      method: z.string(),
      action: z.string(),
    })),
  })),
});

export class FlowAgent {
  private llm: LLMClient;

  constructor(llm: LLMClient) {
    this.llm = llm;
  }

  /**
   * Identifies multi-step business flow sequences from resources and endpoints.
   * When options.useAi is false, skips LLM calls and builds flows deterministically via heuristics.
   */
  async buildFlows(
    projectId: string, 
    endpoints: BlueprintEndpoint[], 
    groups: ResourceGroup[],
    domain: DomainType = 'ecommerce',
    options: { useAi?: boolean } = {}
  ): Promise<BusinessFlow[]> {
    const useAi = options.useAi !== false;
    const rawResult = useAi
      ? await this.llm.generateStructured({
          system: 'You are Qawire Flow Agent. Create realistic end-to-end business flows (e.g. Auth, CRUD lifecycle, E-Commerce checkout) by chaining dependent API endpoints in logical order.',
          prompt: `Endpoints:\n${JSON.stringify(endpoints.map((e) => ({ path: e.path, method: e.method, summary: e.summary })), null, 2)}`,
          schema: FlowOutputSchema,
          cacheKey: `flows_${projectId}_${endpoints.length}`,
          heuristicFallback: () => this.heuristicFlows(endpoints, groups),
        })
      : this.heuristicFlows(endpoints, groups);

    const now = new Date().toISOString();

    return rawResult.flows.map((f, flowIdx) => {
      const flowId = createId('flow');
      const steps: FlowStep[] = [];

      f.stepPaths.forEach((sp, idx) => {
        const match = endpoints.find(
          (e) => e.path === sp.path && e.method.toUpperCase() === sp.method.toUpperCase()
        );

        if (match) {
          const stepId = createId('step');
          const outputCapture: Record<string, string> = {};

          if (match.path.includes('login') || match.path.includes('token')) {
            outputCapture['token'] = '$.token || $.access_token';
          }
          if (match.method === 'POST') {
            outputCapture['id'] = '$.id || $.data.id';
          }

          const pathLow = match.path.toLowerCase();
          const isTokenReturn =
            pathLow.includes('login') ||
            pathLow.includes('signin') ||
            pathLow.includes('refresh') ||
            pathLow.includes('logout') ||
            pathLow.includes('revoke');

          steps.push({
            id: stepId,
            flowId,
            endpointId: match.id || createId('ep'),
            order: idx + 1,
            action: sp.action || match.summary || `${match.method} ${match.path}`,
            inputMapping: {},
            outputCapture,
            bodyOverrides: null,
            queryOverrides: null,
            headerOverrides: null,
            skipIf: null,
            failIf: null,
            expectedStatus: isTokenReturn ? 200 : match.method === 'POST' ? 201 : 200,
          });
        }
      });

      return {
        id: flowId,
        projectId,
        name: f.name,
        description: f.description || null,
        domain,
        priority: flowIdx + 1,
        status: 'discovered',
        steps,
        lastRunAt: null,
        lastRunPassed: null,
        discoveredBy: useAi ? 'ai_inference' : 'heuristic',
        createdAt: now,
        updatedAt: now,
      };
    });
  }

  private heuristicFlows(
    endpoints: BlueprintEndpoint[], 
    groups: ResourceGroup[]
  ): { flows: Array<{ name: string; description: string; stepPaths: Array<{ path: string; method: string; action: string }> }> } {
    const flows: Array<{ name: string; description: string; stepPaths: Array<{ path: string; method: string; action: string }> }> = [];

    // 1. Auth Flow (if login/register exist)
    const registerEp = endpoints.find((e) => e.path.includes('register') || (e.method === 'POST' && e.path.includes('users')));
    const loginEp = endpoints.find((e) => e.path.includes('login') || e.path.includes('token') || e.path.includes('authenticate'));

    if (registerEp || loginEp) {
      const stepPaths: Array<{ path: string; method: string; action: string }> = [];
      if (registerEp) stepPaths.push({ path: registerEp.path, method: registerEp.method, action: 'Register new account' });
      if (loginEp) stepPaths.push({ path: loginEp.path, method: loginEp.method, action: 'Authenticate and obtain token' });

      flows.push({
        name: 'User Authentication & Session Initialization',
        description: 'End-to-end credential creation and token verification sequence',
        stepPaths,
      });
    }

    // 2. Resource CRUD Lifecycles for major domain groups (strict same-prefix matching)
    const isParamSegment = (seg: string) =>
      /^\{[^}]+\}$/.test(seg) || (seg.startsWith(':') && seg.length > 1);

    const extractResourceBasePath = (rawPath: string): string => {
      const clean = String(rawPath || '').split('?')[0].replace(/\/+$/, '');
      const segments = clean.split('/').filter(Boolean);
      const staticPrefix: string[] = [];
      for (const seg of segments) {
        if (isParamSegment(seg)) break;
        staticPrefix.push(seg.toLowerCase());
      }
      return `/${staticPrefix.join('/')}`;
    };

    const pickMatchingDetailEndpoint = (
      basePath: string,
      candidates: BlueprintEndpoint[]
    ): BlueprintEndpoint | undefined => {
      const prefix = basePath === '/' ? '/' : `${basePath}/`;
      const exactSingleParam: BlueprintEndpoint[] = [];
      const deeperSamePrefix: BlueprintEndpoint[] = [];

      for (const ep of candidates) {
        const clean = String(ep.path || '').split('?')[0].replace(/\/+$/, '');
        if (!clean.toLowerCase().startsWith(prefix)) continue;
        const remainder = clean.slice(prefix.length).split('/').filter(Boolean);
        if (remainder.length === 0 || !isParamSegment(remainder[0])) continue;
        if (remainder.length === 1) {
          exactSingleParam.push(ep);
        } else {
          // Allow sub-actions only when they don't introduce another unrelated param
          const extraHasParam = remainder.slice(1).some(isParamSegment);
          if (!extraHasParam) deeperSamePrefix.push(ep);
        }
      }

      return exactSingleParam[0] || deeperSamePrefix[0];
    };

    for (const group of groups) {
      if (group.isAuthResource) continue;

      const groupEndpoints = group.endpoints;
      const postCandidates = groupEndpoints.filter((e) => e.method === 'POST' && !e.path.includes('{'));
      const getCandidates = groupEndpoints.filter((e) => e.method === 'GET' && e.path.includes('{'));
      const updateCandidates = groupEndpoints.filter(
        (e) => (e.method === 'PUT' || e.method === 'PATCH') && e.path.includes('{')
      );
      const deleteCandidates = groupEndpoints.filter((e) => e.method === 'DELETE' && e.path.includes('{'));

      let bestSteps: Array<{ path: string; method: string; action: string }> = [];

      if (postCandidates.length > 0) {
        for (const postEp of postCandidates) {
          const basePath = extractResourceBasePath(postEp.path);
          const getDetailEp = pickMatchingDetailEndpoint(basePath, getCandidates);
          const updateEp = pickMatchingDetailEndpoint(basePath, updateCandidates);
          const deleteEp = pickMatchingDetailEndpoint(basePath, deleteCandidates);

          const candidateSteps: Array<{ path: string; method: string; action: string }> = [
            { path: postEp.path, method: postEp.method, action: `Create ${group.name}` },
          ];
          if (getDetailEp) {
            candidateSteps.push({
              path: getDetailEp.path,
              method: getDetailEp.method,
              action: `Fetch ${group.name} details by ID`,
            });
          }
          if (updateEp) {
            candidateSteps.push({
              path: updateEp.path,
              method: updateEp.method,
              action: `Update ${group.name}`,
            });
          }
          if (deleteEp) {
            candidateSteps.push({
              path: deleteEp.path,
              method: deleteEp.method,
              action: `Delete ${group.name}`,
            });
          }
          if (candidateSteps.length > bestSteps.length) {
            bestSteps = candidateSteps;
          }
        }
      } else {
        // No POST endpoint: group parameterized endpoints by shared resource base path
        const bases = new Set<string>([
          ...getCandidates.map((e) => extractResourceBasePath(e.path)),
          ...updateCandidates.map((e) => extractResourceBasePath(e.path)),
          ...deleteCandidates.map((e) => extractResourceBasePath(e.path)),
        ]);
        for (const basePath of bases) {
          const getDetailEp = pickMatchingDetailEndpoint(basePath, getCandidates);
          const updateEp = pickMatchingDetailEndpoint(basePath, updateCandidates);
          const deleteEp = pickMatchingDetailEndpoint(basePath, deleteCandidates);
          const candidateSteps: Array<{ path: string; method: string; action: string }> = [];
          if (getDetailEp) {
            candidateSteps.push({
              path: getDetailEp.path,
              method: getDetailEp.method,
              action: `Fetch ${group.name} details by ID`,
            });
          }
          if (updateEp) {
            candidateSteps.push({
              path: updateEp.path,
              method: updateEp.method,
              action: `Update ${group.name}`,
            });
          }
          if (deleteEp) {
            candidateSteps.push({
              path: deleteEp.path,
              method: deleteEp.method,
              action: `Delete ${group.name}`,
            });
          }
          if (candidateSteps.length > bestSteps.length) {
            bestSteps = candidateSteps;
          }
        }
      }

      if (bestSteps.length >= 2) {
        flows.push({
          name: `${group.name} Complete Lifecycle Flow`,
          description: `Full state creation, verification, mutation, and teardown for ${group.name}`,
          stepPaths: bestSteps,
        });
      }
    }

    return { flows };
  }

  /**
   * Transforms BusinessFlow definitions into an executable chain of TestScenarios with DAG dependencies.
   */
  generateFlowScenarios(
    projectId: string,
    flows: BusinessFlow[],
    endpoints: BlueprintEndpoint[]
  ): TestScenario[] {
    const dataAgent = new DataAgent();
    const scenarios: TestScenario[] = [];
    const now = new Date().toISOString();

    for (const flow of flows) {
      let previousScenarioId: string | null = null;

      for (const step of flow.steps) {
        const ep = endpoints.find((e) => e.id === step.endpointId || (e.path === (step as any).path && e.method === (step as any).method));
        if (!ep) continue;

        const hasBodyFields = ep.fields.some((f) => f.location === 'body');
        const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(ep.method.toUpperCase()) || hasBodyFields;
        const { valid } = dataAgent.generatePayloads(ep.fields, 'general', {
          path: ep.path,
          method: ep.method,
        });
        const scenarioId = createId('sc');

        const producesState: Record<string, string> = { ...(step.outputCapture || {}) };
        const requiresState: Record<string, any> = {};

        // Configure auth-specific chaining cleanly via shared helper
        const pathLower = ep.path.toLowerCase();
        const body = { ...valid };
        const authResult = configureAuthScenarioState({
          path: ep.path,
          method: ep.method,
          payload: body,
          fields: ep.fields,
          producesState,
          requiresState,
        });

        if (!authResult.isAuthEndpoint && ep.method === 'POST') {
          producesState['LAST_ID'] = '$.id || $.data.id';
          if (pathLower.includes('student')) {
            producesState['STUDENT_ID'] = '$.id || $.data.id';
            producesState['LAST_STUDENT_ID'] = '$.id || $.data.id';
          } else if (pathLower.includes('section')) {
            producesState['SECTION_ID'] = '$.id || $.data.id';
            producesState['LAST_SECTION_ID'] = '$.id || $.data.id';
          } else if (pathLower.includes('grade')) {
            producesState['GRADE_ID'] = '$.id || $.data.id';
            producesState['LAST_GRADE_ID'] = '$.id || $.data.id';
          } else if (pathLower.includes('year')) {
            producesState['ACADEMIC_YEAR_ID'] = '$.id || $.data.id';
            producesState['LAST_YEAR_ID'] = '$.id || $.data.id';
          } else if (pathLower.includes('stage')) {
            producesState['STAGE_ID'] = '$.id || $.data.id';
            producesState['LAST_STAGE_ID'] = '$.id || $.data.id';
          } else if (pathLower.includes('event')) {
            producesState['EVENT_ID'] = '$.id || $.data.id';
            producesState['LAST_EVENT_ID'] = '$.id || $.data.id';
          } else if (pathLower.includes('department')) {
            producesState['DEPARTMENT_ID'] = '$.id || $.data.id';
            producesState['LAST_DEPARTMENT_ID'] = '$.id || $.data.id';
          } else if (pathLower.includes('room')) {
            producesState['ROOM_ID'] = '$.id || $.data.id';
            producesState['LAST_ROOM_ID'] = '$.id || $.data.id';
          } else if (pathLower.includes('guardian')) {
            producesState['GUARDIAN_ID'] = '$.id || $.data.id';
            producesState['LAST_GUARDIAN_ID'] = '$.id || $.data.id';
          }
        }

        let stepPath = ep.path;
        if (stepPath.includes('{')) {
          stepPath = stepPath.replace(/\{([^}]+)\}/g, (_, paramName) => {
            const lp = paramName.toLowerCase();
            if (lp.includes('tenant')) {
              requiresState[paramName] = true;
              return `{{state:${paramName}}}`;
            }
            if (lp.includes('student') || pathLower.includes('student')) {
              requiresState['STUDENT_ID'] = true;
              return '{{state:STUDENT_ID}}';
            }
            if (lp.includes('section') || pathLower.includes('section')) {
              requiresState['SECTION_ID'] = true;
              return '{{state:SECTION_ID}}';
            }
            if (lp.includes('grade') || pathLower.includes('grade')) {
              requiresState['GRADE_ID'] = true;
              return '{{state:GRADE_ID}}';
            }
            if (lp.includes('year') || pathLower.includes('year')) {
              requiresState['ACADEMIC_YEAR_ID'] = true;
              return '{{state:ACADEMIC_YEAR_ID}}';
            }
            if (lp.includes('stage') || pathLower.includes('stage')) {
              requiresState['STAGE_ID'] = true;
              return '{{state:STAGE_ID}}';
            }
            if (lp.includes('event') || pathLower.includes('event')) {
              requiresState['EVENT_ID'] = true;
              return '{{state:EVENT_ID}}';
            }
            if (lp.includes('department') || pathLower.includes('department')) {
              requiresState['DEPARTMENT_ID'] = true;
              return '{{state:DEPARTMENT_ID}}';
            }
            if (lp.includes('room') || pathLower.includes('room')) {
              requiresState['ROOM_ID'] = true;
              return '{{state:ROOM_ID}}';
            }
            if (lp !== 'id' && !lp.endsWith('id')) {
              requiresState[paramName] = true;
              return `{{state:${paramName}}}`;
            }
            requiresState['LAST_ID'] = true;
            return '{{state:LAST_ID}}';
          });
        }

        const dependsOn: string[] = previousScenarioId ? [previousScenarioId] : [];
        const finalBody =
          step.bodyOverrides !== undefined && step.bodyOverrides !== null
            ? step.bodyOverrides
            : isMutation && Object.keys(body).length > 0
              ? body
              : undefined;
        const finalHeaders: Record<string, string> = {
          ...(isMutation ? { 'Content-Type': 'application/json' } : {}),
          ...(step.headerOverrides || {}),
        };
        const stepExpected = step.expected || {};

        scenarios.push({
          id: scenarioId,
          projectId,
          endpointId: ep.id || createId('ep'),
          flowId: flow.id,
          flowStepId: step.id,
          category: 'business',
          subcategory: 'flow_chain',
          priority: 'critical',
          tags: ['flow', 'chained', flow.domain],
          persona: step.persona || undefined,
          name: `[Flow: ${flow.name}] Step ${step.order}: ${step.action}`,
          description: `Chained execution step ${step.order} of flow '${flow.name}'`,
          request: {
            method: ep.method,
            path: stepPath,
            persona: step.persona || undefined,
            headers: finalHeaders,
            query: step.queryOverrides || undefined,
            body: finalBody,
          },
          expected: {
            statusCode:
              stepExpected.statusCode ??
              (Array.isArray(stepExpected.statusCodes) && stepExpected.statusCodes.length > 0
                ? stepExpected.statusCodes[0]
                : undefined) ??
              (Array.isArray(stepExpected.statusCodeRange) && stepExpected.statusCodeRange.length > 0
                ? stepExpected.statusCodeRange[0]
                : undefined) ??
              step.expectedStatus ??
              (ep.method === 'POST' ? 201 : 200),
            statusCodes: stepExpected.statusCodes ?? undefined,
            statusCodeRange:
              stepExpected.statusCodeRange !== undefined
                ? stepExpected.statusCodeRange
                : stepExpected.statusCodes
                  ? undefined
                  : [200, 204],
            bodySchema: stepExpected.bodySchema ?? null,
            fieldTypes: stepExpected.fieldTypes ?? null,
            expressions: stepExpected.expressions ?? null,
            bodyContains: stepExpected.bodyContains ?? null,
            bodyNotContains: stepExpected.bodyNotContains ?? null,
            businessAssertions: stepExpected.businessAssertions ?? null,
            maxDuration: stepExpected.maxDuration ?? 4000,
          },
          dependsOn,
          requiresState,
          producesState,
          generatedBy: 'flow_derived',
          enabled: true,
          lastStatus: null,
          lastRunAt: null,
          createdAt: now,
          updatedAt: now,
        });

        previousScenarioId = scenarioId;
      }
    }

    return scenarios;
  }

  /**
   * Natural-Language Multi-Role Flow Composer:
   * Turns an Arabic or English journey description into a structured Business Flow draft
   * grounded strictly in the project's real endpoints and configured Personas.
   */
  async composeFlowFromPrompt(params: {
    projectId: string;
    prompt: string;
    endpoints: BlueprintEndpoint[];
    personas?: ProjectPersona[];
    domain?: DomainType;
    sampleResponses?: Record<string, any>;
  }): Promise<ComposedFlowDraft> {
    const { prompt, endpoints, personas = [], domain = 'custom', sampleResponses = {} } = params;
    const epCatalog = endpoints.map((e) => {
      const sample = (e.id && sampleResponses[e.id]) || undefined;
      return {
        id: e.id || '',
        method: e.method,
        path: e.path,
        summary: e.summary,
        fields: (e.fields || []).map((f) => ({
          name: f.name,
          location: f.location,
          type: f.type,
          required: Boolean(f.isRequired ?? f.required),
          format: f.format,
        })),
        ...(e.responseSchema ? { responseSchema: e.responseSchema } : {}),
        ...(sample !== undefined ? { observedResponseSample: sample } : {}),
      };
    });
    const personaCatalog = personas.map((p) => ({
      key: p.key,
      name: p.name,
      description: p.description || '',
    }));

    const dataAgent = new DataAgent();
    let usedHeuristic = false;
    const raw = await this.llm.generateStructured({
      system: `You are Qawire AI Flow Architect. Convert the user's natural-language journey (Arabic or English) into a concrete multi-step API Business Flow using ONLY endpoints from the provided endpoint catalog.

You MUST return a single JSON object matching this EXACT schema:
{
  "name": "Short descriptive flow title",
  "description": "Concise summary of the business journey",
  "steps": [
    {
      "endpointId": "exact id from Available Endpoints",
      "method": "GET|POST|PUT|PATCH|DELETE",
      "path": "exact path from Available Endpoints (replace {id} with {{state:VAR}} if produced by an earlier step)",
      "action": "clear step label",
      "persona": "matching key from Available Personas or null",
      "bodyOverrides": { "valid realistic request payload matching endpoint body fields, or null for GET/DELETE" },
      "outputCapture": { "AUTH_TOKEN": "$.data.token", "PRODUCT_ID": "$.data[0].id" },
      "expectedStatus": 200,
      "expectedStatusCodes": [200, 201],
      "expressions": [{ "expression": "$.success == true", "description": "Verify operation succeeded" }],
      "fieldTypes": [{ "path": "$.data", "expectedType": "object", "nonEmpty": true }]
    }
  ]
}

Rules:
1. Match each action accurately: "يسجل دخول / login" MUST map to a login endpoint (/login, /signin, /token), NEVER /register.
2. Provide valid realistic bodyOverrides for every POST/PUT/PATCH step respecting required fields and formats (valid email, min lengths, positive integers).
3. Assign 'persona' from Available Personas whenever actors switch (e.g. customer vs manager/admin). Use null if no personas are defined.
4. Wire outputCapture (especially AUTH_TOKEN on login/register and resource IDs on GET/POST) and reuse captured values in downstream bodyOverrides/paths via "{{state:VAR}}" when applicable.
5. GROUND-TRUTH RESPONSE PATHS ONLY: When 'observedResponseSample' or 'responseSchema' is provided for an endpoint, ALL JSONPaths in 'outputCapture', 'expressions', and 'fieldTypes' MUST match that EXACT JSON structure (e.g. if the response is { "success": true, "data": { "token": "..." } }, use "$.data.token", NEVER "$.token"; if products are in { "data": [...] }, use "$.data.length > 0" and "$.data[0].id", NEVER "$.products").
6. NO HALLUCINATED ASSERTION PATHS: If neither 'observedResponseSample' nor 'responseSchema' is provided for an endpoint, leave 'expressions' and 'fieldTypes' as [] unless the user explicitly asked for a specific field check, and use fallback '||' paths in outputCapture (e.g. "$.data.token || $.token").`,
      prompt: `User Journey:\n${prompt}\n\nAvailable Personas:\n${JSON.stringify(personaCatalog, null, 2)}\n\nAvailable Endpoints:\n${JSON.stringify(epCatalog, null, 2)}`,
      schema: AiComposedFlowSchema,
      heuristicFallback: () => {
        usedHeuristic = true;
        return this.heuristicComposeFromPrompt(prompt, endpoints, personas);
      },
    });

    const mappedSteps: ComposedFlowStepDraft[] = [];
    for (const s of raw.steps || []) {
      const matchedEp =
        endpoints.find((e) => s.endpointId && e.id === s.endpointId) ||
        endpoints.find(
          (e) =>
            e.method.toUpperCase() === (s.method || '').toUpperCase() &&
            e.path.toLowerCase() === (s.path || '').toLowerCase()
        ) ||
        endpoints.find((e) => e.path.toLowerCase().includes((s.path || '').toLowerCase()));

      if (!matchedEp) continue;

      const isLoginStep = /login|signin|\/token|authenticate/i.test(matchedEp.path);
      const defaultStatus = isLoginStep ? 200 : matchedEp.method === 'POST' ? 201 : 200;
      const expectedObj: Partial<ScenarioExpectation> = {
        statusCode: s.expectedStatus || defaultStatus,
      };
      if (Array.isArray(s.expectedStatusCodes) && s.expectedStatusCodes.length > 0) {
        expectedObj.statusCodes = s.expectedStatusCodes;
      }
      if (Array.isArray(s.expressions) && s.expressions.length > 0) {
        expectedObj.expressions = s.expressions.map((ex) => ({
          expression: ex.expression,
          description: ex.description || undefined,
        }));
      }
      if (Array.isArray(s.fieldTypes) && s.fieldTypes.length > 0) {
        expectedObj.fieldTypes = s.fieldTypes.map((ft) => ({
          path: ft.path,
          expectedType: ft.expectedType,
          nonEmpty: ft.nonEmpty ?? undefined,
        }));
      }

      // Ensure POST/PUT/PATCH steps always have a realistic bodyOverrides payload if omitted
      let finalBodyOverrides = s.bodyOverrides ?? null;
      if (
        !finalBodyOverrides &&
        ['POST', 'PUT', 'PATCH'].includes(matchedEp.method.toUpperCase()) &&
        matchedEp.fields.length > 0
      ) {
        const { valid } = dataAgent.generatePayloads(matchedEp.fields, domain, {
          path: matchedEp.path,
          method: matchedEp.method,
        });
        if (Object.keys(valid).length > 0) {
          finalBodyOverrides = valid;
        }
      }

      mappedSteps.push({
        endpointId: matchedEp.id || createId('ep'),
        method: matchedEp.method,
        path: s.path && s.path.includes('{{state:') ? s.path : matchedEp.path,
        action: s.action || matchedEp.summary || `${matchedEp.method} ${matchedEp.path}`,
        persona: s.persona || null,
        bodyOverrides: finalBodyOverrides,
        outputCapture: s.outputCapture || {},
        expectedStatus: expectedObj.statusCode || defaultStatus,
        expected: expectedObj,
      });
    }

    return {
      name: raw.name || 'Custom AI Flow',
      description: raw.description || prompt.slice(0, 180),
      domain,
      steps: mappedSteps,
      source: usedHeuristic ? 'heuristic' : 'ai',
    };
  }

  private heuristicComposeFromPrompt(
    prompt: string,
    endpoints: BlueprintEndpoint[],
    personas: ProjectPersona[]
  ): z.infer<typeof AiComposedFlowSchema> {
    const clauses = prompt
      .split(/(?:->|➔| ثم | وبعدها | بعدها | وبعدين | يرجع | then | after that | and then |,|\n|،)/i)
      .map((c) => c.trim())
      .filter((c) => c.length > 2);

    const keywordSynonyms: Array<{ patterns: RegExp[]; endpointHints: RegExp[]; methods?: string[] }> = [
      { patterns: [/register|تسجيل جديد|ينشئ حساب|حساب جديد/i], endpointHints: [/register|signup/i], methods: ['POST'] },
      { patterns: [/login|سجل دخول|يسجل دخول|دخول|signin/i], endpointHints: [/login|signin|\/token|authenticate/i], methods: ['POST'] },
      { patterns: [/product|منتج|المنتجات|catalog|قائمة/i], endpointHints: [/product|item|catalog/i], methods: ['GET'] },
      { patterns: [/cart|سلة|السلة|يضيف في السله/i], endpointHints: [/cart|basket/i], methods: ['POST'] },
      { patterns: [/checkout|دفع|شراء|اتمام|تأكيد الطلب|يااكد/i], endpointHints: [/checkout|order/i], methods: ['POST'] },
      { patterns: [/approve|موافقة|يوافق|قبول|confirm/i], endpointHints: [/approve|confirm|accept|status/i], methods: ['POST', 'PUT', 'PATCH'] },
      { patterns: [/status|حالة|حالات|يغير|تحديث|update/i], endpointHints: [/status|state|order|update/i], methods: ['PATCH', 'PUT', 'POST'] },
      { patterns: [/delete|حذف|يمسح|الغاء|cancel/i], endpointHints: [/delete|cancel|remove/i], methods: ['DELETE', 'POST'] },
    ];

    const adminPersona =
      personas.find((p) => /admin|manager|مدير|مشرف/i.test(`${p.key} ${p.name}`))?.key || 'admin';
    const userPersona =
      personas.find((p) => /user|customer|buyer|عميل|مستخدم/i.test(`${p.key} ${p.name}`))?.key || null;

    let activePersona: string | null = userPersona;
    const steps: z.infer<typeof AiComposedFlowSchema>['steps'] = [];

    for (const clause of clauses) {
      if (/مدير|المدير|admin|manager|supervisor|مشرف/i.test(clause)) {
        activePersona = adminPersona;
      } else if (/مستخدم|عميل|العميل|customer|buyer|user/i.test(clause)) {
        activePersona = userPersona;
      }

      let matched: BlueprintEndpoint | undefined;
      for (const rule of keywordSynonyms) {
        if (rule.patterns.some((re) => re.test(clause))) {
          matched = endpoints.find(
            (e) =>
              rule.endpointHints.some((eh) => eh.test(`${e.path} ${e.summary}`)) &&
              (!rule.methods || rule.methods.includes(e.method.toUpperCase()))
          );
          if (matched) break;
        }
      }

      if (!matched) {
        const words = clause
          .toLowerCase()
          .split(/[^a-z0-9_/-]+/)
          .filter((w) => w.length >= 3);
        matched = endpoints.find((e) =>
          words.some((w) => e.path.toLowerCase().includes(w) || (e.summary || '').toLowerCase().includes(w))
        );
      }

      if (!matched) continue;

      const outputCapture: Record<string, string> = {};
      if (matched.method === 'POST') {
        outputCapture['LAST_ID'] = '$.id || $.data.id || $.data.orderId || $.data.cartId';
      }
      if (/login|signin|token/i.test(matched.path)) {
        outputCapture['AUTH_TOKEN'] = '$.token || $.accessToken || $.data.token || $.data.accessToken';
      }

      steps.push({
        endpointId: matched.id,
        method: matched.method,
        path: matched.path,
        action: clause.slice(0, 90),
        persona: activePersona,
        outputCapture,
        expectedStatus: /login|signin|refresh/i.test(matched.path)
          ? 200
          : matched.method === 'POST'
            ? 201
            : 200,
      });
    }

    return {
      name: `Flow: ${prompt.slice(0, 48).trim()}${prompt.length > 48 ? '...' : ''}`,
      description: prompt.slice(0, 200),
      steps,
    };
  }

  /**
   * Idea #3 — Record / Import Flow from Manual Console History or Sequential cURL Commands:
   * Automatically correlates scalar IDs & tokens produced by step i and consumed by step j > i
   * into dynamic `outputCapture` + `{{state:STEP_i_KEY}}` chaining.
   */
  buildFlowFromRecordedRequests(params: {
    projectId: string;
    name: string;
    description?: string;
    baseUrl?: string;
    requests: Array<{
      method: string;
      url: string;
      headers?: Record<string, string> | null;
      body?: any;
      responseBody?: any;
      responseStatus?: number;
      persona?: string | null;
    }>;
    endpoints: BlueprintEndpoint[];
    domain?: DomainType;
  }): ComposedFlowDraft {
    const { name, description, baseUrl = '', requests, endpoints, domain = 'custom' } = params;
    const normalizedBase = baseUrl.replace(/\/+$/, '');

    const extractPath = (rawUrl: string): string => {
      try {
        if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
          if (normalizedBase && rawUrl.startsWith(normalizedBase)) {
            return rawUrl.slice(normalizedBase.length) || '/';
          }
          const u = new URL(rawUrl);
          return `${u.pathname}${u.search}`;
        }
      } catch {
        // Fallback to raw path
      }
      return rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
    };

    // Flatten candidate output values (id, orderId, token, etc.) from a response JSON
    const collectCapturableScalars = (
      obj: any,
      prefix = '$',
      depth = 0,
      out: Array<{ key: string; jsonPath: string; value: string }> = []
    ) => {
      if (!obj || typeof obj !== 'object' || depth > 3) return out;
      if (Array.isArray(obj)) {
        if (obj.length > 0) collectCapturableScalars(obj[0], `${prefix}[0]`, depth + 1, out);
        return out;
      }
      for (const [k, v] of Object.entries(obj)) {
        const p = `${prefix}.${k}`;
        if (typeof v === 'string' || typeof v === 'number') {
          const strVal = String(v);
          if (
            strVal.length >= 2 &&
            (/id$|token|code|key|slug|number|ref/i.test(k) || k.toLowerCase() === 'id')
          ) {
            out.push({ key: k, jsonPath: p, value: strVal });
          }
        } else if (v && typeof v === 'object') {
          collectCapturableScalars(v, p, depth + 1, out);
        }
      }
      return out;
    };

    const drafts: ComposedFlowStepDraft[] = requests.map((req, idx) => {
      const relPath = extractPath(req.url);
      const methodUpper = (req.method || 'GET').toUpperCase();
      let parsedBody = req.body;
      if (typeof parsedBody === 'string' && parsedBody.trim()) {
        try {
          parsedBody = JSON.parse(parsedBody);
        } catch {
          // Keep raw string
        }
      }

      // Match against project endpoints (exact or parameterized path pattern)
      const matchedEp =
        endpoints.find(
          (e) => e.method.toUpperCase() === methodUpper && e.path === relPath.split('?')[0]
        ) ||
        endpoints.find((e) => {
          if (e.method.toUpperCase() !== methodUpper) return false;
          const regexStr = '^' + e.path.replace(/\{[^}]+\}/g, '[^/]+') + '$';
          try {
            return new RegExp(regexStr).test(relPath.split('?')[0]);
          } catch {
            return false;
          }
        });

      const cleanHeaders: Record<string, string> = {};
      if (req.headers && typeof req.headers === 'object') {
        for (const [hk, hv] of Object.entries(req.headers)) {
          if (hk.toLowerCase() !== 'content-length' && hk.toLowerCase() !== 'host') {
            cleanHeaders[hk] = String(hv);
          }
        }
      }

      const expStatus =
        req.responseStatus && req.responseStatus >= 100 && req.responseStatus < 600
          ? req.responseStatus
          : methodUpper === 'POST'
            ? 201
            : 200;

      return {
        endpointId: matchedEp?.id || endpoints[0]?.id || createId('ep'),
        method: methodUpper,
        path: relPath,
        action: matchedEp?.summary || `Step ${idx + 1}: ${methodUpper} ${relPath}`,
        persona: req.persona || null,
        bodyOverrides: parsedBody && typeof parsedBody === 'object' ? parsedBody : null,
        headerOverrides: Object.keys(cleanHeaders).length > 0 ? cleanHeaders : null,
        outputCapture: {},
        expectedStatus: expStatus,
        expected: { statusCode: expStatus },
      };
    });

    // Auto-correlate response values from step i into subsequent steps j > i
    for (let i = 0; i < requests.length; i++) {
      const respBody = requests[i].responseBody;
      if (!respBody || typeof respBody !== 'object') continue;

      const candidates = collectCapturableScalars(respBody);
      for (const cand of candidates) {
        const varName = /token/i.test(cand.key)
          ? 'AUTH_TOKEN'
          : `STEP_${i + 1}_${cand.key.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
        const placeholder = `{{state:${varName}}}`;
        let referencedDownstream = false;

        for (let j = i + 1; j < drafts.length; j++) {
          if (drafts[j].path.includes(cand.value)) {
            drafts[j].path = drafts[j].path.split(cand.value).join(placeholder);
            referencedDownstream = true;
          }
          if (drafts[j].bodyOverrides) {
            const serialized = JSON.stringify(drafts[j].bodyOverrides);
            if (serialized.includes(cand.value)) {
              drafts[j].bodyOverrides = JSON.parse(serialized.split(cand.value).join(placeholder));
              referencedDownstream = true;
            }
          }
          if (drafts[j].headerOverrides) {
            for (const [hk, hv] of Object.entries(drafts[j].headerOverrides!)) {
              if (hv.includes(cand.value)) {
                drafts[j].headerOverrides![hk] = hv.split(cand.value).join(placeholder);
                referencedDownstream = true;
              }
            }
          }
        }

        if (referencedDownstream) {
          drafts[i].outputCapture = {
            ...(drafts[i].outputCapture || {}),
            [varName]: cand.jsonPath,
          };
        }
      }
    }

    return {
      name: name.trim() || 'Recorded Console Flow',
      description:
        description || `Auto-chained flow imported from ${requests.length} recorded request(s).`,
      domain,
      steps: drafts,
      source: 'recorded',
    };
  }
}
