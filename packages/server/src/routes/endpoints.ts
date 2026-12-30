import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { eq, and } from 'drizzle-orm';
import { endpointService } from '../services/endpoint.service.js';
import { db } from '../db/index.js';
import {
  projects,
  endpoints,
  validationRules,
  testScenarios,
  testRuns,
} from '../db/schema.js';
import { AnalyzerAgent, ExecutionEngine, HealthScoreCalculator } from '@qawire/core';
import { CreateEndpointSchema, createId, TestScenario } from '@qawire/shared';
import { getActiveExecutionSettings, persistRunExecutionResults } from '../services/analysis.service.js';
import { resolveEffectiveExecutionContext } from '../services/environment.service.js';
import { isRunCancelled, clearRunCancellation } from '../services/run-registry.js';
import { discoverEndpointResponseFields } from '../services/response-fields.service.js';

export const endpointRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const analyzerAgent = new AnalyzerAgent();
  const healthCalculator = new HealthScoreCalculator();

  app.addHook('preHandler', async (request, reply) => {
    const params = request.params as { projectId?: string } | undefined;
    if (
      params?.projectId !== undefined &&
      (!params.projectId.trim() || params.projectId === 'undefined' || params.projectId === 'null')
    ) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'A valid projectId is required' },
      });
    }
  });

  // GET /api/projects/:projectId/endpoints — List endpoints (with query filters, pagination, and summaryOnly)
  app.get('/:projectId/endpoints', async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const query = (request.query as any) || {};

    const list = await endpointService.listByProject(projectId, query);
    const total = list.length;
    const hasPagination = query.page !== undefined || query.pageSize !== undefined;
    let paged = list as any[];
    let pagination:
      | { page: number; pageSize: number; total: number; totalPages: number; hasMore: boolean }
      | undefined;

    if (hasPagination) {
      const page = Math.max(1, Number(query.page) || 1);
      const pageSize = Math.min(200, Math.max(1, Number(query.pageSize) || 50));
      paged = list.slice((page - 1) * pageSize, page * pageSize) as any[];
      pagination = {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
        hasMore: page * pageSize < total,
      };
    }

    const summaryOnly = query.summaryOnly === 'true' || query.summaryOnly === true;
    const data = summaryOnly
      ? paged.map((ep) => ({
          id: ep.id,
          method: ep.method,
          path: ep.path,
          summary: ep.summary,
          tags: ep.tags,
          authRequired: ep.authRequired,
          fieldCount: ep.fieldCount,
          lastTestStatus: ep.lastTestStatus,
        }))
      : paged;

    return reply.send({
      success: true,
      data,
      ...(pagination ? { pagination } : {}),
    });
  });

  // GET /api/projects/:projectId/endpoints/:endpointId — Get single endpoint detail
  app.get('/:projectId/endpoints/:endpointId', async (request, reply) => {
    const { projectId, endpointId } = request.params as { projectId: string; endpointId: string };
    const endpoint = await endpointService.getById(projectId, endpointId);

    if (!endpoint) {
      return reply.status(404).send({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Endpoint with ID '${endpointId}' not found in project '${projectId}'`,
        },
      });
    }

    return reply.send({
      success: true,
      data: endpoint,
    });
  });

  // POST /api/projects/:projectId/endpoints — Create endpoint manually
  app.post('/:projectId/endpoints', async (request, reply) => {
    const { projectId } = request.params as { projectId: string };
    const parseResult = CreateEndpointSchema.safeParse(request.body);

    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid endpoint data',
          details: parseResult.error.errors,
        },
      });
    }

    const endpoint = await endpointService.create(projectId, parseResult.data);
    return reply.status(201).send({
      success: true,
      data: endpoint,
    });
  });

  // DELETE /api/projects/:projectId/endpoints/:endpointId — Delete endpoint & clean children
  app.delete('/:projectId/endpoints/:endpointId', async (request, reply) => {
    const { projectId, endpointId } = request.params as { projectId: string; endpointId: string };
    const deleted = await endpointService.delete(projectId, endpointId);
    if (!deleted) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Endpoint '${endpointId}' not found` },
      });
    }
    return reply.send({ success: true, data: { deleted: true, endpointId } });
  });

  // GET /api/projects/:projectId/endpoints/:endpointId/fields — List endpoint fields
  app.get('/:projectId/endpoints/:endpointId/fields', async (request, reply) => {
    const { projectId, endpointId } = request.params as { projectId: string; endpointId: string };
    const endpoint = await endpointService.getById(projectId, endpointId);

    if (!endpoint) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Endpoint '${endpointId}' not found` },
      });
    }

    const formatted = (endpoint.fields || []).map((f: any) => ({
      ...f,
      validationCount: (f.validations || []).length,
      constraints: {
        minLength: f.minLength,
        maxLength: f.maxLength,
        pattern: f.pattern,
        minimum: f.minimum,
        maximum: f.maximum,
        enumValues: f.enumValues,
      },
    }));

    return reply.send({ success: true, data: formatted });
  });

  // GET /api/projects/:projectId/endpoints/:endpointId/response-fields — Auto-discover response & request fields (Observed 2xx + OpenAPI + Optional AI/Codebase)
  app.get('/:projectId/endpoints/:endpointId/response-fields', async (request, reply) => {
    const { projectId, endpointId } = request.params as { projectId: string; endpointId: string };
    const query = request.query as { inferAi?: string };
    const [project, endpoint] = await Promise.all([
      db.query.projects.findFirst({ where: eq(projects.id, projectId) }),
      endpointService.getById(projectId, endpointId),
    ]);

    if (!project || !endpoint) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Project or endpoint not found' },
      });
    }

    const discovered = await discoverEndpointResponseFields({
      project,
      endpoint,
      inferAi: query?.inferAi === 'true' || query?.inferAi === '1',
    });

    return reply.send({ success: true, data: discovered });
  });

  // GET /api/projects/:projectId/endpoints/:endpointId/validations — List endpoint validation rules
  app.get('/:projectId/endpoints/:endpointId/validations', async (request, reply) => {
    const { projectId, endpointId } = request.params as { projectId: string; endpointId: string };
    const endpoint = await endpointService.getById(projectId, endpointId);

    if (!endpoint) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Endpoint '${endpointId}' not found` },
      });
    }

    const fieldMap = new Map<string, string>((endpoint.fields || []).map((f: any) => [f.id, f.name]));
    const formatted = (endpoint.validations || []).map((v: any) => ({
      ...v,
      fieldName: fieldMap.get(v.fieldId) || null,
    }));

    return reply.send({ success: true, data: formatted });
  });

  // POST /api/projects/:projectId/endpoints/:endpointId/probe — Live probe endpoint validations
  app.post('/:projectId/endpoints/:endpointId/probe', async (request, reply) => {
    const { projectId, endpointId } = request.params as { projectId: string; endpointId: string };
    const [project, endpoint] = await Promise.all([
      db.query.projects.findFirst({ where: eq(projects.id, projectId) }),
      endpointService.getById(projectId, endpointId),
    ]);

    if (!project || !endpoint) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Project or endpoint not found' },
      });
    }

    const authConfig = (project.authConfig as any) || {};
    const authHeader = authConfig.token ? `Bearer ${authConfig.token}` : undefined;

    const probed = await analyzerAgent.probeEndpointValidations(
      project.baseUrl,
      {
        id: endpoint.id,
        path: endpoint.path,
        method: endpoint.method,
        summary: endpoint.summary || '',
        tags: endpoint.tags || [],
        isPublic: !endpoint.authRequired,
        fields: (endpoint.fields || []).map((f: any) => ({
          name: f.name,
          location: f.location,
          type: f.type,
          format: f.format || undefined,
          required: Boolean(f.required),
          isRequired: Boolean(f.required),
          validations: [],
        })),
      },
      authHeader
    );

    const fieldByName = new Map<string, any>((endpoint.fields || []).map((f: any) => [f.name, f]));
    const now = new Date().toISOString();
    let confirmedCount = 0;

    for (const p of probed) {
      if (!p.confirmedLive) continue;
      const fld = fieldByName.get(p.fieldName);
      if (!fld) continue;

      confirmedCount++;
      await db.insert(validationRules).values({
        id: createId('val'),
        fieldId: fld.id,
        endpointId,
        type: p.ruleType,
        params: { probedPayload: p.testedPayload },
        errorHttpStatus: p.httpStatus,
        errorMessage: p.serverErrorMessage || null,
        discoveredBy: 'probe',
        verified: true,
        verifiedAt: now,
        severity: p.ruleType === 'required' ? 'critical' : 'medium',
      });
    }

    const totalValidations = await db
      .select()
      .from(validationRules)
      .where(eq(validationRules.endpointId, endpointId));

    await db
      .update(endpoints)
      .set({
        validationCount: totalValidations.length,
        lastProbedAt: now,
      })
      .where(eq(endpoints.id, endpointId));

    return reply.send({
      success: true,
      data: {
        endpointId,
        status: 'probed',
        probesExecuted: probed.length,
        confirmedLive: confirmedCount,
        totalValidations: totalValidations.length,
        results: probed,
      },
    });
  });

  // POST /api/projects/:projectId/endpoints/:endpointId/test — Test single endpoint
  app.post('/:projectId/endpoints/:endpointId/test', async (request, reply) => {
    const { projectId, endpointId } = request.params as { projectId: string; endpointId: string };
    const { defaultHeaders, env, variables } = (request.body as any) || {};
    const queryEnv = (request.query as any)?.env;

    const [project, endpoint] = await Promise.all([
      db.query.projects.findFirst({ where: eq(projects.id, projectId) }),
      db.query.endpoints.findFirst({
        where: and(eq(endpoints.projectId, projectId), eq(endpoints.id, endpointId)),
      }),
    ]);

    if (!project || !endpoint) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Project or endpoint not found' },
      });
    }

    const epScenarios = (await db.query.testScenarios.findMany({
      where: and(
        eq(testScenarios.projectId, projectId),
        eq(testScenarios.endpointId, endpointId),
        eq(testScenarios.enabled, true)
      ),
    })) as unknown as TestScenario[];

    if (epScenarios.length === 0) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'UNPROCESSABLE',
          message: 'No active scenarios found for this endpoint. Run /analyze first.',
        },
      });
    }

    const runId = createId('run');
    await db.insert(testRuns).values({
      id: runId,
      projectId,
      scope: 'endpoint',
      scopeTargetId: endpointId,
      status: 'running',
      startedAt: new Date().toISOString(),
      totalScenarios: epScenarios.length,
      config: project.config || {},
    });

    const existingConfig = (project.config as any) || {};
    const effectiveCtx = resolveEffectiveExecutionContext(
      project,
      env !== undefined ? env : queryEnv
    );
    const initialVariables = {
      ...effectiveCtx.initialVariables,
      ...(variables || {}),
    };
    const execSettings = await getActiveExecutionSettings(existingConfig);
    const executionEngine = new ExecutionEngine();

    try {
      const summary = await executionEngine.execute({
        runId,
        projectId,
        baseUrl: effectiveCtx.baseUrl,
        scenarios: epScenarios,
        authConfig: effectiveCtx.authConfig,
        secondaryAuthConfig: effectiveCtx.secondaryAuthConfig,
        personas: effectiveCtx.personas,
        defaultHeaders: {
          ...effectiveCtx.defaultHeaders,
          ...(defaultHeaders || {}),
        },
        initialVariables,
        sloConfig: effectiveCtx.sloConfig,
        ...execSettings,
        isCancelled: (rid) => isRunCancelled(rid),
      });

      const health = healthCalculator.calculate(summary.results, epScenarios);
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

      return reply.send({
        success: true,
        data: {
          runId,
          reportId,
          endpointId,
          status: finalStatus,
          totalScenarios: summary.total,
          executed: executedCount,
          passed: summary.passed,
          failed: summary.failed,
          skipped: summary.skipped,
          durationMs: summary.durationMs,
          healthScore: health.score,
        },
      });
    } catch (err: any) {
      request.log.error(err);
      await db
        .update(testRuns)
        .set({ status: 'failed', completedAt: new Date().toISOString() })
        .where(eq(testRuns.id, runId));
      return reply.status(500).send({
        success: false,
        error: { code: 'INTERNAL_ERROR', message: err.message || 'Endpoint test failed' },
      });
    } finally {
      clearRunCancellation(runId);
    }
  });
};
