import { FastifyPluginAsync } from 'fastify';
import { eq, and, asc, desc, inArray } from 'drizzle-orm';
import { db, sqliteClient } from '../db/index.js';
import {
  projects,
  endpoints,
  businessFlows,
  flowSteps,
  testScenarios,
  testRuns,
  testResults,
  manualRequests,
} from '../db/schema.js';
import { ExecutionEngine, FlowAgent, HealthScoreCalculator, LLMClient } from '@qawire/core';
import { createId, TestScenario } from '@qawire/shared';
import {
  buildProjectBlueprint,
  getActiveExecutionSettings,
  getActiveLLMConfig,
  persistRunExecutionResults,
} from '../services/analysis.service.js';
import { resolveEffectiveExecutionContext } from '../services/environment.service.js';
import { isRunCancelled, clearRunCancellation } from '../services/run-registry.js';
import { LicenseRequiredError, licenseService } from '../services/license.service.js';

interface FlowStepInput {
  endpointId?: string;
  scenarioId?: string;
  method?: string;
  path?: string;
  action?: string;
  persona?: string | null;
  bodyOverrides?: Record<string, any> | null;
  queryOverrides?: Record<string, any> | null;
  headerOverrides?: Record<string, string> | null;
  outputCapture?: Record<string, string>;
  expectedStatus?: number;
  expected?: Record<string, any> | null;
}

function normalizeFlowPath(rawPath: string): string {
  const withoutQuery = String(rawPath || '').split('?')[0].trim();
  if (!withoutQuery) return '/';
  const withLeading = withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
  return withLeading.length > 1 ? withLeading.replace(/\/+$/, '') : withLeading;
}

function isTemplateSegment(seg: string): boolean {
  return (
    /^\{[^}]+\}$/.test(seg) ||
    /^\{\{[^}]+\}\}$/.test(seg) ||
    (seg.startsWith(':') && seg.length > 1)
  );
}

/**
 * Match a flow step's (method, rawPath) against project endpoints using exact match first,
 * then normalized OpenAPI template matching (`{param}`, `{{state:...}}`, `:param`).
 * NEVER silently falls back to `projectEndpoints[0]`.
 */
export function matchEndpointByPathTemplate<
  T extends { method: string; path: string },
>(projectEndpoints: T[], method?: string | null, rawPath?: string | null): T | undefined {
  if (!method || !rawPath) return undefined;
  const upperMethod = method.toUpperCase();
  const cleanStepPath = normalizeFlowPath(rawPath);
  const candidates = projectEndpoints.filter((e) => e.method.toUpperCase() === upperMethod);

  // Pass 1: exact normalized match
  const exact = candidates.find((e) => normalizeFlowPath(e.path) === cleanStepPath);
  if (exact) return exact;

  // Pass 2: segment-by-segment template match (pick most specific static segment count)
  const stepSegs = cleanStepPath.split('/').filter(Boolean);
  let bestMatch: T | undefined;
  let bestStaticScore = -1;

  for (const ep of candidates) {
    const epSegs = normalizeFlowPath(ep.path).split('/').filter(Boolean);
    if (epSegs.length !== stepSegs.length) continue;

    let allMatched = true;
    let staticScore = 0;

    for (let i = 0; i < epSegs.length; i++) {
      const epSeg = epSegs[i];
      const stSeg = stepSegs[i];
      if (epSeg.toLowerCase() === stSeg.toLowerCase()) {
        staticScore++;
        continue;
      }
      if (isTemplateSegment(epSeg)) {
        continue;
      }
      allMatched = false;
      break;
    }

    if (allMatched && staticScore > bestStaticScore) {
      bestStaticScore = staticScore;
      bestMatch = ep;
    }
  }

  return bestMatch;
}

async function persistFlowStepsAndScenarios(params: {
  projectId: string;
  flowId: string;
  flowName: string;
  domain: string;
  stepsInput: FlowStepInput[];
}): Promise<{ savedSteps: any[]; savedScenarios: number }> {
  const { projectId, flowId, flowName, domain, stepsInput } = params;

  const [projectEndpoints, existingProjectScenarios] = await Promise.all([
    db.query.endpoints.findMany({ where: eq(endpoints.projectId, projectId) }),
    db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, projectId) }),
  ]);

  const epById = new Map(projectEndpoints.map((e) => [e.id, e]));
  const scById = new Map(existingProjectScenarios.map((s) => [s.id, s]));

  // Clean previous steps and non-referenced flow scenarios cleanly
  await sqliteClient.execute({
    sql: 'UPDATE test_scenarios SET flow_id = NULL, flow_step_id = NULL, enabled = 0 WHERE flow_id = ?',
    args: [flowId],
  });
  await db.delete(flowSteps).where(eq(flowSteps.flowId, flowId));

  const now = new Date().toISOString();
  const savedSteps: any[] = [];
  let prevScenarioId: string | null = null;
  let savedScenarios = 0;

  for (let idx = 0; idx < stepsInput.length; idx++) {
    const raw = stepsInput[idx];
    const sourceSc = raw.scenarioId ? scById.get(raw.scenarioId) : undefined;
    let matchedEp =
      (raw.endpointId ? epById.get(raw.endpointId) : undefined) ||
      (sourceSc ? epById.get(sourceSc.endpointId) : undefined) ||
      matchEndpointByPathTemplate(projectEndpoints, raw.method, raw.path);

    if (!matchedEp) {
      // Auto-register dedicated endpoint instead of silently attaching to projectEndpoints[0]
      const createdEpId = createId('ep');
      const cleanPath = raw.path ? normalizeFlowPath(raw.path) : '/';
      const newEp = {
        id: createdEpId,
        projectId,
        path: cleanPath,
        method: (raw.method || 'GET').toUpperCase(),
        summary: raw.action || `${raw.method || 'GET'} ${cleanPath}`,
        tags: ['custom'],
        authRequired: false,
        discoveredBy: 'flow_step',
        fieldCount: 0,
      };
      await db.insert(endpoints).values(newEp as any);
      matchedEp = newEp as any;
      epById.set(createdEpId, matchedEp as any);
    }

    const stepId = createId('step');
    const stepOrder = idx + 1;
    const sourceReq = (sourceSc?.request as any) || {};
    const sourceExp = (sourceSc?.expected as any) || {};

    const resolvedMethod = (raw.method || sourceReq.method || matchedEp!.method || 'GET').toUpperCase();
    const resolvedPath = raw.path || sourceReq.path || matchedEp!.path;
    const resolvedPersona = raw.persona !== undefined ? raw.persona : sourceReq.persona || null;
    const resolvedBody =
      raw.bodyOverrides !== undefined ? raw.bodyOverrides : sourceReq.body ?? null;
    const resolvedHeaders =
      raw.headerOverrides !== undefined ? raw.headerOverrides : sourceReq.headers ?? null;
    const resolvedQuery =
      raw.queryOverrides !== undefined ? raw.queryOverrides : sourceReq.query ?? null;
    const resolvedOutputCapture =
      raw.outputCapture !== undefined
        ? raw.outputCapture
        : (sourceSc?.producesState as Record<string, string>) || {};
    const inferredExpectedStatus =
      raw.expected?.statusCode ??
      (Array.isArray(raw.expected?.statusCodes) && raw.expected.statusCodes.length > 0
        ? raw.expected.statusCodes[0]
        : undefined) ??
      (Array.isArray(raw.expected?.statusCodeRange) && raw.expected.statusCodeRange.length > 0
        ? raw.expected.statusCodeRange[0]
        : undefined) ??
      raw.expectedStatus ??
      sourceExp.statusCode ??
      (Array.isArray(sourceExp.statusCodes) && sourceExp.statusCodes.length > 0
        ? sourceExp.statusCodes[0]
        : undefined) ??
      (resolvedMethod === 'POST' ? 201 : 200);
    const resolvedExpected: Record<string, any> = {
      ...(sourceExp || {}),
      ...(raw.expected || {}),
      statusCode: inferredExpectedStatus,
    };
    const actionLabel =
      raw.action?.trim() ||
      sourceSc?.name ||
      matchedEp!.summary ||
      `${resolvedMethod} ${resolvedPath}`;

    await db.insert(flowSteps).values({
      id: stepId,
      flowId,
      endpointId: matchedEp!.id,
      stepOrder,
      action: actionLabel,
      persona: resolvedPersona,
      pathOverride: resolvedPath !== matchedEp!.path ? resolvedPath : null,
      inputMapping: {},
      outputCapture: resolvedOutputCapture,
      bodyOverrides: resolvedBody,
      queryOverrides: resolvedQuery,
      headerOverrides: resolvedHeaders,
      expectedStatus: resolvedExpected.statusCode || 200,
      expectedConfig: resolvedExpected,
    });

    const scId = createId('sc');
    await db.insert(testScenarios).values({
      id: scId,
      endpointId: matchedEp!.id,
      projectId,
      flowId,
      flowStepId: stepId,
      category: 'business',
      subcategory: 'flow_step',
      priority: 'high',
      tags: ['flow', domain, flowName],
      name: `[Flow: ${flowName}] Step ${stepOrder}: ${actionLabel}`,
      description: actionLabel,
      request: {
        method: resolvedMethod,
        path: resolvedPath,
        persona: resolvedPersona || undefined,
        headers: {
          ...(['POST', 'PUT', 'PATCH'].includes(resolvedMethod)
            ? { 'Content-Type': 'application/json' }
            : {}),
          ...(resolvedHeaders || {}),
        },
        query: resolvedQuery || undefined,
        body: resolvedBody !== null ? resolvedBody : undefined,
      },
      expected: resolvedExpected,
      dependsOn: prevScenarioId ? [prevScenarioId] : [],
      requiresState: {},
      producesState: resolvedOutputCapture,
      generatedBy: 'manual',
      enabled: true,
      createdAt: now,
      updatedAt: now,
    } as any);

    prevScenarioId = scId;
    savedScenarios++;
    savedSteps.push({
      id: stepId,
      flowId,
      endpointId: matchedEp!.id,
      stepOrder,
      order: stepOrder,
      action: actionLabel,
      persona: resolvedPersona,
      method: resolvedMethod,
      path: resolvedPath,
      bodyOverrides: resolvedBody,
      headerOverrides: resolvedHeaders,
      outputCapture: resolvedOutputCapture,
      expectedStatus: resolvedExpected.statusCode || 200,
      expectedConfig: resolvedExpected,
    });
  }

  return { savedSteps, savedScenarios };
}

export const flowRoutes: FastifyPluginAsync = async (app) => {
  const healthCalculator = new HealthScoreCalculator();

  // POST /api/projects/:id/flows — Create a custom Business Flow (from Endpoints, Scenarios, AI draft, or Recorded requests)
  app.post<{
    Params: { id: string };
    Body: {
      name: string;
      description?: string;
      domain?: string;
      priority?: number;
      discoveredBy?: string;
      steps: FlowStepInput[];
    };
  }>('/api/projects/:id/flows', async (req, reply) => {
    const { id } = req.params;
    const body = req.body || ({} as any);
    const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });

    if (!project) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Project not found' },
      });
    }

    if (!body.name?.trim() || !Array.isArray(body.steps) || body.steps.length === 0) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Flow name and at least one step are required' },
      });
    }

    try {
      const existingFlows = await db
        .select({ id: businessFlows.id })
        .from(businessFlows)
        .where(eq(businessFlows.projectId, id));
      await licenseService.assertFlowLimit(existingFlows.length);
    } catch (err: any) {
      if (err instanceof LicenseRequiredError || err?.code === 'LICENSE_REQUIRED') {
        return reply.status(err?.statusCode || 402).send({
          success: false,
          error: {
            code: 'LICENSE_REQUIRED',
            message: err?.message,
            feature: err?.feature,
            plan: err?.plan,
            limits: err?.limits,
          },
        });
      }
      throw err;
    }

    const flowId = createId('flow');
    const now = new Date().toISOString();
    const domain = body.domain || project.domain || 'custom';

    await db.insert(businessFlows).values({
      id: flowId,
      projectId: id,
      name: body.name.trim(),
      description: body.description?.trim() || null,
      domain,
      priority: body.priority ?? 1,
      status: 'confirmed',
      discoveredBy: body.discoveredBy || 'manual',
      createdAt: now,
      updatedAt: now,
    });

    const { savedSteps, savedScenarios } = await persistFlowStepsAndScenarios({
      projectId: id,
      flowId,
      flowName: body.name.trim(),
      domain,
      stepsInput: body.steps,
    });

    const configuredPersonas = new Set<string>(['default', 'userb']);
    const rawPersonas = ((project.config as any)?.personas || []) as Array<any>;
    for (const p of rawPersonas) {
      if (p?.key) configuredPersonas.add(String(p.key).trim().toLowerCase());
      if (p?.name) configuredPersonas.add(String(p.name).trim().toLowerCase());
      if (p?.id) configuredPersonas.add(String(p.id).trim().toLowerCase());
    }
    const warnings: string[] = [];
    for (const st of savedSteps) {
      if (st.persona && !configuredPersonas.has(String(st.persona).trim().toLowerCase())) {
        warnings.push(
          `Step ${st.stepOrder} references unconfigured persona "${st.persona}". Define it in project.config.personas or it will fall back to default auth.`
        );
      }
    }

    return reply.status(201).send({
      success: true,
      data: {
        id: flowId,
        projectId: id,
        name: body.name.trim(),
        description: body.description?.trim() || null,
        domain,
        status: 'confirmed',
        steps: savedSteps,
        savedScenarios,
        ...(warnings.length > 0 ? { warnings } : {}),
        createdAt: now,
      },
    });
  });

  // PUT /api/projects/:id/flows/:fid — Update an existing Business Flow and its steps
  app.put<{
    Params: { id: string; fid: string };
    Body: {
      name?: string;
      description?: string | null;
      domain?: string;
      steps?: FlowStepInput[];
    };
  }>('/api/projects/:id/flows/:fid', async (req, reply) => {
    const { id, fid } = req.params;
    const body = req.body || {};

    const flow = await db.query.businessFlows.findFirst({
      where: and(eq(businessFlows.projectId, id), eq(businessFlows.id, fid)),
    });
    if (!flow) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Business flow '${fid}' not found` },
      });
    }

    const nextName = body.name?.trim() || flow.name;
    const nextDesc = body.description !== undefined ? body.description : flow.description;
    const nextDomain = body.domain || flow.domain || 'custom';
    const now = new Date().toISOString();

    await db
      .update(businessFlows)
      .set({
        name: nextName,
        description: nextDesc,
        domain: nextDomain,
        status: 'modified',
        updatedAt: now,
      })
      .where(eq(businessFlows.id, fid));

    let savedSteps: any[] = [];
    const warnings: string[] = [];
    if (Array.isArray(body.steps)) {
      const res = await persistFlowStepsAndScenarios({
        projectId: id,
        flowId: fid,
        flowName: nextName,
        domain: nextDomain,
        stepsInput: body.steps,
      });
      savedSteps = res.savedSteps;

      const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
      const configuredPersonas = new Set<string>(['default', 'userb']);
      for (const p of ((project?.config as any)?.personas || []) as Array<any>) {
        if (p?.key) configuredPersonas.add(String(p.key).trim().toLowerCase());
        if (p?.name) configuredPersonas.add(String(p.name).trim().toLowerCase());
        if (p?.id) configuredPersonas.add(String(p.id).trim().toLowerCase());
      }
      for (const st of savedSteps) {
        if (st.persona && !configuredPersonas.has(String(st.persona).trim().toLowerCase())) {
          warnings.push(
            `Step ${st.stepOrder} references unconfigured persona "${st.persona}". Define it in project.config.personas or it will fall back to default auth.`
          );
        }
      }
    }

    return reply.send({
      success: true,
      data: {
        ...flow,
        name: nextName,
        description: nextDesc,
        domain: nextDomain,
        steps: savedSteps,
        ...(warnings.length > 0 ? { warnings } : {}),
        updatedAt: now,
      },
    });
  });

  // DELETE /api/projects/:id/flows/:fid — Delete a Business Flow
  app.delete<{ Params: { id: string; fid: string } }>(
    '/api/projects/:id/flows/:fid',
    async (req, reply) => {
      const { id, fid } = req.params;
      const flow = await db.query.businessFlows.findFirst({
        where: and(eq(businessFlows.projectId, id), eq(businessFlows.id, fid)),
      });
      if (!flow) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: `Business flow '${fid}' not found` },
        });
      }

      // Disable/detach flow scenarios cleanly so historical test_results FK remains intact
      await sqliteClient.execute({
        sql: 'UPDATE test_scenarios SET flow_id = NULL, flow_step_id = NULL, enabled = 0 WHERE flow_id = ?',
        args: [fid],
      });
      await db.delete(flowSteps).where(eq(flowSteps.flowId, fid));
      await db.delete(businessFlows).where(eq(businessFlows.id, fid));

      return reply.send({
        success: true,
        data: { deleted: true, flowId: fid },
      });
    }
  );

  // POST /api/projects/:id/flows/compose-ai — Compose multi-role Business Flow from Arabic/English prompt
  app.post<{
    Params: { id: string };
    Body: { prompt: string; domain?: string; save?: boolean };
  }>('/api/projects/:id/flows/compose-ai', async (req, reply) => {
    const { id } = req.params;
    const { prompt, domain, save } = req.body || ({} as any);

    if (!prompt || !prompt.trim()) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Flow prompt description is required' },
      });
    }

    const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
    if (!project) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Project not found' },
      });
    }

    const { blueprint } = await buildProjectBlueprint(project);
    const llmConfig = await getActiveLLMConfig();
    const flowAgent = new FlowAgent(new LLMClient(llmConfig));
    const personas = Array.isArray((project.config as any)?.personas)
      ? (project.config as any).personas
      : [];

    // Collect compact ground-truth 2xx response samples from previous test runs & manual console requests
    const compactSample = (val: any, depth = 0): any => {
      if (val === null || val === undefined) return val;
      if (depth > 3) return typeof val;
      if (Array.isArray(val)) {
        return val.length > 0 ? [compactSample(val[0], depth + 1)] : [];
      }
      if (typeof val === 'string') {
        return val.length > 80 ? val.slice(0, 77) + '...' : val;
      }
      if (typeof val === 'object') {
        const out: Record<string, any> = {};
        for (const [k, v] of Object.entries(val).slice(0, 20)) {
          out[k] = compactSample(v, depth + 1);
        }
        return out;
      }
      return val;
    };

    const sampleResponses: Record<string, any> = {};
    const epIds = blueprint.endpoints.map((e) => e.id).filter(Boolean) as string[];
    if (epIds.length > 0) {
      const recentResults = await db.query.testResults.findMany({
        where: inArray(testResults.endpointId, epIds),
        orderBy: [desc(testResults.createdAt)],
        limit: 120,
      });
      for (const r of recentResults) {
        if (sampleResponses[r.endpointId]) continue;
        const resp = r.responseData as any;
        if (resp && resp.statusCode >= 200 && resp.statusCode < 300 && resp.body && typeof resp.body === 'object') {
          sampleResponses[r.endpointId] = compactSample(resp.body);
        }
      }
      // Fallback to manual console requests for any endpoint without test_results yet
      const missingEps = blueprint.endpoints.filter((e) => e.id && !sampleResponses[e.id]);
      if (missingEps.length > 0) {
        const recentManual = await db.query.manualRequests.findMany({
          where: eq(manualRequests.projectId, id),
          orderBy: [desc(manualRequests.createdAt)],
          limit: 50,
        });
        for (const m of recentManual) {
          if ((m.statusCode || 0) < 200 || (m.statusCode || 0) >= 300 || !m.responseBody) continue;
          const mPath = (() => {
            try {
              const u = new URL(m.url);
              const b = new URL(project.baseUrl);
              const basePath = b.pathname.replace(/\/+$/, '');
              return basePath && u.pathname.startsWith(basePath)
                ? u.pathname.slice(basePath.length) || '/'
                : u.pathname;
            } catch {
              return m.url;
            }
          })();
          const match = missingEps.find(
            (e) =>
              e.id &&
              !sampleResponses[e.id] &&
              e.method.toUpperCase() === m.method.toUpperCase() &&
              e.path.toLowerCase() === mPath.toLowerCase()
          );
          if (match?.id) {
            sampleResponses[match.id] = compactSample(m.responseBody);
          }
        }
      }
    }

    const draft = await flowAgent.composeFlowFromPrompt({
      projectId: id,
      prompt: prompt.trim(),
      endpoints: blueprint.endpoints,
      personas,
      domain: ((domain || project.domain) as any) || 'custom',
      sampleResponses,
    });

    if (save && draft.steps.length > 0) {
      const flowId = createId('flow');
      const now = new Date().toISOString();
      await db.insert(businessFlows).values({
        id: flowId,
        projectId: id,
        name: draft.name,
        description: draft.description,
        domain: draft.domain,
        priority: 1,
        status: 'confirmed',
        discoveredBy: 'ai_composer',
        createdAt: now,
        updatedAt: now,
      });

      const { savedSteps } = await persistFlowStepsAndScenarios({
        projectId: id,
        flowId,
        flowName: draft.name,
        domain: draft.domain,
        stepsInput: draft.steps,
      });

      return reply.status(201).send({
        success: true,
        data: { ...draft, id: flowId, steps: savedSteps, saved: true },
      });
    }

    return reply.send({
      success: true,
      data: { ...draft, saved: false },
    });
  });

  // POST /api/projects/:id/flows/from-history — Convert Manual Console history or cURL sequence into an auto-chained Flow
  app.post<{
    Params: { id: string };
    Body: {
      name?: string;
      description?: string;
      manualRequestIds?: string[];
      requests?: Array<{
        method: string;
        url: string;
        headers?: Record<string, string>;
        body?: any;
        responseBody?: any;
        responseStatus?: number;
        persona?: string | null;
      }>;
      save?: boolean;
    };
  }>('/api/projects/:id/flows/from-history', async (req, reply) => {
    const { id } = req.params;
    const body = req.body || {};

    const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
    if (!project) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Project not found' },
      });
    }

    let recordedList = Array.isArray(body.requests) ? [...body.requests] : [];

    if (Array.isArray(body.manualRequestIds) && body.manualRequestIds.length > 0) {
      const rows = await db.query.manualRequests.findMany({
        where: and(
          eq(manualRequests.projectId, id),
          inArray(manualRequests.id, body.manualRequestIds)
        ),
      });
      // Preserve caller's chosen execution order
      const rowMap = new Map(rows.map((r) => [r.id, r]));
      for (const reqId of body.manualRequestIds) {
        const r = rowMap.get(reqId);
        if (!r) continue;
        const resp = (r.responseData as any) || {};
        recordedList.push({
          method: r.method,
          url: r.url,
          headers: (r.headers as Record<string, string>) || undefined,
          body: r.body,
          responseBody: resp.body,
          responseStatus: resp.statusCode,
        });
      }
    }

    if (recordedList.length === 0) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Provide manualRequestIds or requests array' },
      });
    }

    const { blueprint } = await buildProjectBlueprint(project);
    const flowAgent = new FlowAgent(new LLMClient());
    const draft = flowAgent.buildFlowFromRecordedRequests({
      projectId: id,
      name: body.name || 'Recorded Console Flow',
      description: body.description,
      baseUrl: project.baseUrl,
      requests: recordedList,
      endpoints: blueprint.endpoints,
      domain: (project.domain as any) || 'custom',
    });

    if (body.save && draft.steps.length > 0) {
      const flowId = createId('flow');
      const now = new Date().toISOString();
      await db.insert(businessFlows).values({
        id: flowId,
        projectId: id,
        name: draft.name,
        description: draft.description,
        domain: draft.domain,
        priority: 1,
        status: 'confirmed',
        discoveredBy: 'manual',
        createdAt: now,
        updatedAt: now,
      });

      const { savedSteps } = await persistFlowStepsAndScenarios({
        projectId: id,
        flowId,
        flowName: draft.name,
        domain: draft.domain,
        stepsInput: draft.steps,
      });

      return reply.status(201).send({
        success: true,
        data: { ...draft, id: flowId, steps: savedSteps, saved: true },
      });
    }

    return reply.send({
      success: true,
      data: { ...draft, saved: false },
    });
  });

  // GET /api/projects/:id/flows/:fid — Get single Business Flow detail with ordered steps
  app.get<{ Params: { id: string; fid: string } }>(
    '/api/projects/:id/flows/:fid',
    async (req, reply) => {
      const { id, fid } = req.params;
      const flow = await db.query.businessFlows.findFirst({
        where: and(eq(businessFlows.projectId, id), eq(businessFlows.id, fid)),
      });

      if (!flow) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: `Business flow '${fid}' not found` },
        });
      }

      const [steps, projectEndpoints] = await Promise.all([
        db.query.flowSteps.findMany({
          where: eq(flowSteps.flowId, fid),
          orderBy: [asc(flowSteps.stepOrder)],
        }),
        db.query.endpoints.findMany({
          where: eq(endpoints.projectId, id),
        }),
      ]);

      const epMap = new Map(projectEndpoints.map((e) => [e.id, e]));
      const enrichedSteps = steps.map((step) => {
        const ep = epMap.get(step.endpointId);
        return {
          ...step,
          order: step.stepOrder,
          endpoint: ep ? `${ep.method} ${step.pathOverride || ep.path}` : null,
          method: ep?.method || null,
          path: step.pathOverride || ep?.path || null,
        };
      });

      return reply.send({
        success: true,
        data: {
          ...flow,
          stepCount: enrichedSteps.length,
          steps: enrichedSteps,
        },
      });
    }
  );

  // POST /api/projects/:id/flows/:fid/run — Execute a Business Flow end-to-end
  app.post<{ Params: { id: string; fid: string }; Body?: { defaultHeaders?: Record<string, string>; env?: string } }>(
    '/api/projects/:id/flows/:fid/run',
    async (req, reply) => {
      const { id, fid } = req.params;

      const [project, flow] = await Promise.all([
        db.query.projects.findFirst({ where: eq(projects.id, id) }),
        db.query.businessFlows.findFirst({
          where: and(eq(businessFlows.projectId, id), eq(businessFlows.id, fid)),
        }),
      ]);

      if (!project) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: 'Project not found' },
        });
      }
      if (!flow) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: `Business flow '${fid}' not found` },
        });
      }

      // Prefer enabled scenarios explicitly bound to this flow
      let scenariosToRun = (await db.query.testScenarios.findMany({
        where: and(
          eq(testScenarios.projectId, id),
          eq(testScenarios.flowId, fid),
          eq(testScenarios.enabled, true)
        ),
      })) as unknown as TestScenario[];

      // Fallback: derive ordered scenarios from flow_steps + endpoints
      if (scenariosToRun.length === 0) {
        const [steps, projectEndpoints] = await Promise.all([
          db.query.flowSteps.findMany({
            where: eq(flowSteps.flowId, fid),
            orderBy: [asc(flowSteps.stepOrder)],
          }),
          db.query.endpoints.findMany({ where: eq(endpoints.projectId, id) }),
        ]);

        const epMap = new Map(projectEndpoints.map((e) => [e.id, e]));
        const now = new Date().toISOString();
        const derived: TestScenario[] = [];

        for (const step of steps) {
          const ep = epMap.get(step.endpointId);
          if (!ep) continue;
          const stepExpected = (step.expectedConfig as Record<string, any>) || {};
          derived.push({
            id: createId('sc'),
            projectId: id,
            endpointId: ep.id,
            flowId: fid,
            flowStepId: step.id,
            category: 'business',
            subcategory: 'flow_step',
            priority: 'high',
            tags: ['flow', flow.name],
            persona: step.persona || undefined,
            name: `[Flow: ${flow.name}] Step ${step.stepOrder}: ${step.action}`,
            description: step.action,
            request: {
              method: ep.method as any,
              path: step.pathOverride || ep.path,
              persona: step.persona || undefined,
              headers: (step.headerOverrides as Record<string, string>) || {},
              query: (step.queryOverrides as Record<string, any>) || undefined,
              body: step.bodyOverrides || undefined,
            },
            expected: {
              statusCode: stepExpected.statusCode || step.expectedStatus || 200,
              statusCodes: stepExpected.statusCodes,
              statusCodeRange:
                stepExpected.statusCodeRange !== undefined
                  ? stepExpected.statusCodeRange
                  : stepExpected.statusCodes
                    ? undefined
                    : [200, 299],
              fieldTypes: stepExpected.fieldTypes,
              expressions: stepExpected.expressions,
              bodySchema: stepExpected.bodySchema,
              businessAssertions: stepExpected.businessAssertions,
            },
            dependsOn: derived.length > 0 ? [derived[derived.length - 1].id] : [],
            requiresState: {},
            producesState: (step.outputCapture as Record<string, string>) || {},
            generatedBy: 'flow_derived',
            enabled: true,
            lastStatus: null,
            lastRunAt: null,
            createdAt: now,
            updatedAt: now,
          });
        }

        // Persist derived scenarios so test_results FK remains valid
        for (const sc of derived) {
          await db.insert(testScenarios).values({
            id: sc.id,
            endpointId: sc.endpointId,
            projectId: id,
            flowId: fid,
            flowStepId: sc.flowStepId,
            category: sc.category,
            subcategory: sc.subcategory,
            priority: sc.priority,
            tags: sc.tags,
            name: sc.name,
            description: sc.description,
            request: sc.request,
            expected: sc.expected,
            dependsOn: sc.dependsOn,
            requiresState: sc.requiresState,
            producesState: sc.producesState,
            generatedBy: sc.generatedBy,
            enabled: true,
          });
        }
        scenariosToRun = derived;
      }

      if (scenariosToRun.length === 0) {
        return reply.status(400).send({
          success: false,
          error: { code: 'UNPROCESSABLE', message: 'Business flow has no executable steps or scenarios' },
        });
      }

      const existingConfig = (project.config as any) || {};
      const effectiveCtx = resolveEffectiveExecutionContext(project, req.body?.env);
      try {
        await licenseService.assertMultiPersonaAccess(
          effectiveCtx.personas?.length || 0,
          Boolean(effectiveCtx.secondaryAuthConfig)
        );
      } catch (err: any) {
        if (err instanceof LicenseRequiredError || err?.code === 'LICENSE_REQUIRED') {
          return reply.status(err?.statusCode || 402).send({
            success: false,
            error: {
              code: 'LICENSE_REQUIRED',
              message: err?.message,
              feature: err?.feature,
              plan: err?.plan,
              limits: err?.limits,
            },
          });
        }
        throw err;
      }

      const runId = createId('run');
      await db.insert(testRuns).values({
        id: runId,
        projectId: id,
        scope: 'flow',
        scopeTargetId: fid,
        status: 'running',
        startedAt: new Date().toISOString(),
        totalScenarios: scenariosToRun.length,
        config: project.config || {},
      });

      const initialVariables = effectiveCtx.initialVariables;
      const execSettings = await getActiveExecutionSettings(existingConfig);
      const executionEngine = new ExecutionEngine();

      try {
        const summary = await executionEngine.execute({
          runId,
          projectId: id,
          baseUrl: effectiveCtx.baseUrl,
          scenarios: scenariosToRun,
          authConfig: effectiveCtx.authConfig,
          secondaryAuthConfig: effectiveCtx.secondaryAuthConfig,
          personas: effectiveCtx.personas,
          defaultHeaders: {
            ...effectiveCtx.defaultHeaders,
            ...(req.body?.defaultHeaders || {}),
          },
          initialVariables,
          sloConfig: effectiveCtx.sloConfig,
          ...execSettings,
          isCancelled: (rid) => isRunCancelled(rid),
        });

        const health = healthCalculator.calculate(summary.results, scenariosToRun);
        const finalStatus = summary.cancelled ? 'cancelled' : 'completed';

        const { reportId, executedCount } = await persistRunExecutionResults({
          project,
          runId,
          summary,
          healthBreakdown: health,
          finalStatus,
          environmentName: effectiveCtx.environmentName,
          updateProjectScore: false,
        });

        const now = new Date().toISOString();
        await db
          .update(businessFlows)
          .set({
            lastRunAt: now,
            lastRunPassed: summary.failed === 0 && !summary.cancelled,
            updatedAt: now,
          })
          .where(eq(businessFlows.id, fid));

        return reply.send({
          success: true,
          data: {
            runId,
            reportId,
            flowId: fid,
            flowName: flow.name,
            status: finalStatus,
            totalSteps: summary.total,
            executed: executedCount,
            passed: summary.passed,
            failed: summary.failed,
            skipped: summary.skipped,
            durationMs: summary.durationMs,
            healthScore: health.score,
            sloReport: summary.sloReport,
          },
        });
      } catch (err: any) {
        req.log.error(err);
        await db
          .update(testRuns)
          .set({ status: 'failed', completedAt: new Date().toISOString() })
          .where(eq(testRuns.id, runId));

        return reply.status(500).send({
          success: false,
          error: { code: 'FLOW_EXECUTION_ERROR', message: err.message || 'Flow execution failed' },
        });
      } finally {
        clearRunCancellation(runId);
      }
    }
  );
};
