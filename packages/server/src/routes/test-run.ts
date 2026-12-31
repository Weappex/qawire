import { FastifyPluginAsync } from 'fastify';
import { db } from '../db/index.js';
import { 
  projects, 
  endpoints, 
  testScenarios, 
  testRuns, 
  testResults, 
  businessFlows, 
  flowSteps 
} from '../db/schema.js';
import { eq, desc, and } from 'drizzle-orm';
import { ExecutionEngine, HealthScoreCalculator, RegressionAnalyzer } from '@qawire/core';
import { createId, TestScenario } from '@qawire/shared';
import { markRunCancelled, isRunCancelled, clearRunCancellation } from '../services/run-registry.js';
import {
  getActiveExecutionSettings,
  persistRunExecutionResults,
  isEphemeralEntityVariable,
} from '../services/analysis.service.js';
import { resolveEffectiveExecutionContext } from '../services/environment.service.js';
import { reportService } from '../services/report.service.js';
import { LicenseRequiredError, licenseService } from '../services/license.service.js';
import { resolveControllerName } from '@qawire/shared';

export interface ScenarioRunFilterOptions {
  categories?: string[];
  endpointFilter?: string;
  excludeFlowSteps?: boolean;
  standaloneOnly?: boolean;
  scenarioIds?: string[];
  tags?: string[];
  includeDependencies?: boolean;
  skipUnresolvedState?: boolean;
}

export function selectScenariosForRun<
  T extends {
    id: string;
    name?: string | null;
    category?: string | null;
    flowId?: string | null;
    flowStepId?: string | null;
    tags?: unknown;
    dependsOn?: unknown;
    request?: unknown;
  },
>(
  allEnabledScenarios: T[],
  options: ScenarioRunFilterOptions
): {
  scenarios: T[];
  missingDependenciesByScenarioId: Record<string, string[]>;
  isFiltered: boolean;
} {
  let scenarios = [...allEnabledScenarios];
  let isFiltered = false;

  if (options.excludeFlowSteps || options.standaloneOnly) {
    isFiltered = true;
    scenarios = scenarios.filter((s) => !s.flowId && !s.flowStepId);
  }

  if (Array.isArray(options.scenarioIds) && options.scenarioIds.length > 0) {
    isFiltered = true;
    const allowedIds = new Set(options.scenarioIds.map((x) => String(x).trim()).filter(Boolean));
    scenarios = scenarios.filter((s) => allowedIds.has(s.id));
  }

  if (Array.isArray(options.categories) && options.categories.length > 0) {
    isFiltered = true;
    const allowedCats = new Set(options.categories.map((c) => c.toLowerCase()));
    scenarios = scenarios.filter((s) => allowedCats.has((s.category || '').toLowerCase()));
  }

  if (Array.isArray(options.tags) && options.tags.length > 0) {
    isFiltered = true;
    const allowedTags = new Set(options.tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean));
    scenarios = scenarios.filter((s) => {
      const scTags = Array.isArray(s.tags) ? s.tags : [];
      return scTags.some((t) => allowedTags.has(String(t).trim().toLowerCase()));
    });
  }

  if (options.endpointFilter && options.endpointFilter.trim()) {
    isFiltered = true;
    const needle = options.endpointFilter.trim().toLowerCase();
    scenarios = scenarios.filter((s) => {
      const reqPath = ((s.request as any)?.path || '').toLowerCase();
      const scName = (s.name || '').toLowerCase();
      return reqPath.includes(needle) || scName.includes(needle);
    });
  }

  const allById = new Map(allEnabledScenarios.map((s) => [s.id, s]));
  const selectedIds = new Set(scenarios.map((s) => s.id));

  if (options.includeDependencies) {
    const queue = [...scenarios];
    while (queue.length > 0) {
      const current = queue.shift()!;
      const deps = Array.isArray(current.dependsOn) ? (current.dependsOn as string[]) : [];
      for (const depId of deps) {
        if (!depId || depId === current.id || selectedIds.has(depId)) continue;
        const depScenario = allById.get(depId);
        if (depScenario) {
          selectedIds.add(depId);
          scenarios.push(depScenario);
          queue.push(depScenario);
        }
      }
    }
  }

  const missingDependenciesByScenarioId: Record<string, string[]> = {};
  for (const sc of scenarios) {
    const deps = Array.isArray(sc.dependsOn) ? (sc.dependsOn as string[]) : [];
    const missing = deps.filter((depId) => depId && depId !== sc.id && !selectedIds.has(depId));
    if (missing.length > 0) {
      missingDependenciesByScenarioId[sc.id] = Array.from(new Set(missing));
    }
  }

  // Transitively mark dependents of skipped scenarios so they do not execute without upstream state
  let changed = true;
  while (changed) {
    changed = false;
    for (const sc of scenarios) {
      const deps = Array.isArray(sc.dependsOn) ? (sc.dependsOn as string[]) : [];
      const blockedDeps = deps.filter(
        (depId) =>
          depId &&
          depId !== sc.id &&
          Object.prototype.hasOwnProperty.call(missingDependenciesByScenarioId, depId)
      );
      if (blockedDeps.length > 0) {
        const existing = new Set(missingDependenciesByScenarioId[sc.id] || []);
        const prevSize = existing.size;
        for (const d of blockedDeps) existing.add(d);
        if (existing.size > prevSize) {
          missingDependenciesByScenarioId[sc.id] = Array.from(existing);
          changed = true;
        }
      }
    }
  }

  return { scenarios, missingDependenciesByScenarioId, isFiltered };
}

export const testRunRoutes: FastifyPluginAsync = async (app) => {
  const healthCalculator = new HealthScoreCalculator();

  // POST /api/projects/:id/test — Execute automated test suite (Synchronous)
  app.post<{
    Params: { id: string };
    Querystring?: { env?: string };
    Body?: {
      defaultHeaders?: Record<string, string>;
      variables?: Record<string, any>;
      categories?: string[];
      endpointFilter?: string;
      excludeFlowSteps?: boolean;
      standaloneOnly?: boolean;
      scenarioIds?: string[];
      tags?: string[];
      includeDependencies?: boolean;
      skipUnresolvedState?: boolean;
      isolatedState?: boolean;
      env?: string;
    };
  }>(
    '/api/projects/:id/test',
    async (req, reply) => {
      const { id } = req.params;
      const project = await db.query.projects.findFirst({
        where: eq(projects.id, id),
      });

      if (!project) {
        return reply.status(404).send({ success: false, error: 'Project not found' });
      }

      const allScenarios = await db.query.testScenarios.findMany({
        where: and(eq(testScenarios.projectId, id), eq(testScenarios.enabled, true)),
      });

      const { scenarios, missingDependenciesByScenarioId, isFiltered } = selectScenariosForRun(
        allScenarios,
        {
          categories: req.body?.categories,
          endpointFilter: req.body?.endpointFilter,
          excludeFlowSteps: req.body?.excludeFlowSteps,
          standaloneOnly: req.body?.standaloneOnly,
          scenarioIds: req.body?.scenarioIds,
          tags: req.body?.tags,
          includeDependencies: req.body?.includeDependencies,
          skipUnresolvedState: req.body?.skipUnresolvedState,
        }
      );

      if (scenarios.length === 0) {
        const errorMessage =
          allScenarios.length === 0
            ? 'No test scenarios found. Please run /api/projects/:id/analyze first.'
            : req.body?.scenarioIds && req.body.scenarioIds.length > 0
              ? 'No matching scenarios found for the provided scenarioIds.'
              : 'No matching test scenarios found for the supplied filters.';
        return reply.status(400).send({
          success: false,
          error: errorMessage,
        });
      }

      const existingConfig = (project.config as any) || {};
      const effectiveCtx = resolveEffectiveExecutionContext(
        project,
        req.body?.env !== undefined ? req.body.env : req.query?.env
      );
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

      // Create TestRun record
      await db.insert(testRuns).values({
        id: runId,
        projectId: id,
        scope: 'full',
        status: 'running',
        startedAt: new Date().toISOString(),
        totalScenarios: scenarios.length,
        config: project.config || {},
      });

      try {
        const isolatedState = Boolean(req.body?.isolatedState);
        const seedBase = isolatedState
          ? Object.fromEntries(
              Object.entries(effectiveCtx.initialVariables || {}).filter(
                ([k]) => !isEphemeralEntityVariable(k)
              )
            )
          : effectiveCtx.initialVariables;
        const initialVariables = {
          ...seedBase,
          ...(req.body?.variables || {}),
        };
        const execSettings = await getActiveExecutionSettings(existingConfig);
        const executionEngine = new ExecutionEngine();

        const summary = await executionEngine.execute({
          runId,
          projectId: id,
          baseUrl: effectiveCtx.baseUrl,
          scenarios: scenarios as unknown as TestScenario[],
          authConfig: effectiveCtx.authConfig,
          secondaryAuthConfig: effectiveCtx.secondaryAuthConfig,
          personas: effectiveCtx.personas,
          defaultHeaders: {
            ...effectiveCtx.defaultHeaders,
            ...(req.body?.defaultHeaders || {}),
          },
          initialVariables,
          sloConfig: effectiveCtx.sloConfig,
          skipUnresolvedState: req.body?.skipUnresolvedState ?? isFiltered,
          missingDependenciesByScenarioId,
          ...execSettings,
          isCancelled: (rid) => isRunCancelled(rid),
        });

        const healthBreakdown = healthCalculator.calculate(summary.results, scenarios);
        const wasCancelled = summary.cancelled || isRunCancelled(runId);
        const finalStatus = wasCancelled ? 'cancelled' : 'completed';

        const { reportId, executedCount } = await persistRunExecutionResults({
          project,
          runId,
          summary,
          healthBreakdown,
          finalStatus,
          environmentName: effectiveCtx.environmentName,
          isolatedState,
        });

        return reply.send({
          success: true,
          data: {
            runId,
            reportId,
            environment: effectiveCtx.environmentName,
            status: finalStatus,
            totalScenarios: summary.total,
            executed: executedCount,
            passed: summary.passed,
            failed: summary.failed,
            skipped: summary.skipped,
            durationMs: summary.durationMs,
            healthScore: healthBreakdown.score,
            healthBreakdown,
            sloReport: summary.sloReport,
            cleanup: summary.cleanup,
          },
        });
      } catch (err: any) {
        req.log.error(err);
        await db.update(testRuns).set({
          status: 'failed',
          completedAt: new Date().toISOString(),
        }).where(eq(testRuns.id, runId));

        return reply.status(500).send({
          success: false,
          error: `Test execution failed: ${err.message || 'Unknown error'}`,
        });
      } finally {
        clearRunCancellation(runId);
      }
    }
  );

  // GET /api/projects/:id/test/stream — Server-Sent Events (SSE) Live Execution Stream
  app.get<{
    Params: { id: string };
    Querystring: {
      categories?: string;
      endpointFilter?: string;
      excludeFlowSteps?: string;
      standaloneOnly?: string;
      scenarioIds?: string;
      tags?: string;
      includeDependencies?: string;
      skipUnresolvedState?: string;
      isolatedState?: string;
      env?: string;
    };
  }>('/api/projects/:id/test/stream', async (req, reply) => {
    const { id } = req.params;
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });

    if (!project) {
      return reply.status(404).send({ success: false, error: 'Project not found' });
    }

    const allScenarios = await db.query.testScenarios.findMany({
      where: and(eq(testScenarios.projectId, id), eq(testScenarios.enabled, true)),
    });

    const parseCsv = (raw?: string) =>
      raw
        ? raw
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean)
        : undefined;
    const parseBool = (raw?: string) =>
      raw === 'true' || raw === '1' ? true : raw === 'false' || raw === '0' ? false : undefined;

    const { scenarios, missingDependenciesByScenarioId, isFiltered } = selectScenariosForRun(
      allScenarios,
      {
        categories: parseCsv(req.query.categories),
        endpointFilter: req.query.endpointFilter,
        excludeFlowSteps: parseBool(req.query.excludeFlowSteps),
        standaloneOnly: parseBool(req.query.standaloneOnly),
        scenarioIds: parseCsv(req.query.scenarioIds),
        tags: parseCsv(req.query.tags),
        includeDependencies: parseBool(req.query.includeDependencies),
        skipUnresolvedState: parseBool(req.query.skipUnresolvedState),
      }
    );

    if (scenarios.length === 0) {
      return reply.status(400).send({
        success: false,
        error: 'No matching test scenarios found. Please run /api/projects/:id/analyze or broaden your filter.',
      });
    }

    // Set SSE Headers
    reply.raw.setHeader('Content-Type', 'text/event-stream');
    reply.raw.setHeader('Cache-Control', 'no-cache, no-transform');
    reply.raw.setHeader('Connection', 'keep-alive');
    reply.raw.setHeader('X-Accel-Buffering', 'no');
    reply.raw.flushHeaders();

    const sendEvent = (event: string, data: any) => {
      reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    const runId = createId('run');

    // Create TestRun record
    await db.insert(testRuns).values({
      id: runId,
      projectId: id,
      scope: 'full',
      status: 'running',
      startedAt: new Date().toISOString(),
      totalScenarios: scenarios.length,
      config: project.config || {},
    });

    sendEvent('run_started', {
      runId,
      projectId: id,
      totalScenarios: scenarios.length,
      timestamp: new Date().toISOString(),
    });

    let isAborted = false;
    req.raw.on('close', () => {
      isAborted = true;
    });

    try {
      let scenarioCounter = 0;
      const existingConfig = (project.config as any) || {};
      const effectiveCtx = resolveEffectiveExecutionContext(project, req.query.env);
      const isolatedState = Boolean(parseBool(req.query.isolatedState));
      const initialVariables = isolatedState
        ? Object.fromEntries(
            Object.entries(effectiveCtx.initialVariables || {}).filter(
              ([k]) => !isEphemeralEntityVariable(k)
            )
          )
        : effectiveCtx.initialVariables;
      const execSettings = await getActiveExecutionSettings(existingConfig);
      const executionEngine = new ExecutionEngine();

      const summary = await executionEngine.execute({
        runId,
        projectId: id,
        baseUrl: effectiveCtx.baseUrl,
        scenarios: scenarios as unknown as TestScenario[],
        authConfig: effectiveCtx.authConfig,
        secondaryAuthConfig: effectiveCtx.secondaryAuthConfig,
        personas: effectiveCtx.personas,
        defaultHeaders:
          Object.keys(effectiveCtx.defaultHeaders).length > 0
            ? effectiveCtx.defaultHeaders
            : undefined,
        initialVariables,
        sloConfig: effectiveCtx.sloConfig,
        skipUnresolvedState: parseBool(req.query.skipUnresolvedState) ?? isFiltered,
        missingDependenciesByScenarioId,
        ...execSettings,
        isCancelled: (rid) => isAborted || isRunCancelled(rid),
        onEvent: (event) => {
          if (isAborted) return;
          if (event.type === 'scenario_completed') {
            scenarioCounter++;
            sendEvent('scenario_completed', {
              ...event.data,
              index: scenarioCounter,
              total: scenarios.length,
            });
          }
        },
      });

      const healthBreakdown = healthCalculator.calculate(summary.results, scenarios);
      const wasCancelled = summary.cancelled || isAborted || isRunCancelled(runId);
      const finalStatus = wasCancelled ? 'cancelled' : 'completed';

      const { reportId, executedCount } = await persistRunExecutionResults({
        project,
        runId,
        summary,
        healthBreakdown,
        finalStatus,
        environmentName: effectiveCtx.environmentName,
        isolatedState,
      });

      if (!isAborted) {
        sendEvent(wasCancelled ? 'run_cancelled' : 'run_completed', {
          runId,
          reportId,
          environment: effectiveCtx.environmentName,
          status: finalStatus,
          totalScenarios: summary.total,
          executed: executedCount,
          passed: summary.passed,
          failed: summary.failed,
          skipped: summary.skipped,
          durationMs: summary.durationMs,
          healthScore: healthBreakdown.score,
          healthBreakdown,
          sloReport: summary.sloReport,
        });
      }

      reply.raw.end();
    } catch (err: any) {
      await db.update(testRuns).set({
        status: 'failed',
        completedAt: new Date().toISOString(),
      }).where(eq(testRuns.id, runId));

      if (!isAborted) {
        sendEvent('run_error', {
          error: err.message || 'Execution error occurred',
        });
      }
      reply.raw.end();
    } finally {
      clearRunCancellation(runId);
    }
  });

  // GET /api/runs/:id/report — Export downloadable report in HTML, Markdown, JUnit, or JSON format
  app.get<{ Params: { id: string }; Querystring: { format?: string } }>('/api/runs/:id/report', async (req, reply) => {
    const { id } = req.params;
    const format = (req.query.format || 'html').toLowerCase();

    const run = await db.query.testRuns.findFirst({
      where: eq(testRuns.id, id),
    });

    if (!run) {
      return reply.status(404).send({ success: false, error: 'Run not found' });
    }

    const exported = await reportService.buildExportPayload(run.projectId, run.id, format);
    if (!exported) {
      return reply.status(404).send({ success: false, error: 'Report not found' });
    }

    reply.header('Content-Type', exported.contentType);
    if (format !== 'html') {
      reply.header('Content-Disposition', `attachment; filename="${exported.filename}"`);
    }
    return reply.send(exported.body);
  });

  // GET /api/projects/:id/scenarios — List scenarios for a project (with query filters, pagination, and summaryOnly)
  app.get<{
    Params: { id: string };
    Querystring: {
      includeArchived?: string;
      endpointId?: string;
      category?: string;
      priority?: string;
      status?: string;
      search?: string;
      controllerFilter?: string;
      tag?: string;
      method?: string;
      excludeFlowSteps?: string;
      page?: string;
      pageSize?: string;
      summaryOnly?: string;
    };
  }>(
    '/api/projects/:id/scenarios',
    async (req, reply) => {
      const { id } = req.params;
      const {
        includeArchived,
        endpointId,
        category,
        priority,
        status,
        search,
        controllerFilter,
        tag,
        method,
        excludeFlowSteps,
        page,
        pageSize,
        summaryOnly,
      } = req.query;
      let scenarios = await db.query.testScenarios.findMany({
        where:
          includeArchived === 'true'
            ? eq(testScenarios.projectId, id)
            : and(eq(testScenarios.projectId, id), eq(testScenarios.enabled, true)),
      });

      if (excludeFlowSteps === 'true') {
        scenarios = scenarios.filter((s) => !s.flowId && !s.flowStepId);
      }
      if (endpointId) scenarios = scenarios.filter((s) => s.endpointId === endpointId);
      if (category) scenarios = scenarios.filter((s) => s.category === category);
      if (priority) scenarios = scenarios.filter((s) => s.priority === priority);
      if (status) scenarios = scenarios.filter((s) => s.lastStatus === status);
      if (method) {
        const mUpper = method.toUpperCase();
        scenarios = scenarios.filter(
          (s) => String((s.request as any)?.method || '').toUpperCase() === mUpper
        );
      }
      if (tag) {
        const tLower = tag.toLowerCase();
        scenarios = scenarios.filter(
          (s) =>
            Array.isArray(s.tags) &&
            s.tags.some((t) => String(t).toLowerCase() === tLower)
        );
      }
      if (controllerFilter && controllerFilter.trim()) {
        const needle = controllerFilter.trim().toLowerCase();
        const projEps = await db.query.endpoints.findMany({ where: eq(endpoints.projectId, id) });
        const epMap = new Map(projEps.map((e) => [e.id, e]));
        scenarios = scenarios.filter((s) => {
          const ep = epMap.get(s.endpointId);
          const ctrl = ep ? resolveControllerName(ep).toLowerCase() : '';
          const tagMatch =
            ep && Array.isArray(ep.tags) && ep.tags.some((t) => String(t).toLowerCase().includes(needle));
          const pathMatch = String((s.request as any)?.path || '').toLowerCase().includes(needle);
          return ctrl.includes(needle) || Boolean(tagMatch) || pathMatch;
        });
      }
      if (search) {
        const q = search.toLowerCase();
        scenarios = scenarios.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            (s.description || '').toLowerCase().includes(q)
        );
      }

      const total = scenarios.length;
      const hasPagination = page !== undefined || pageSize !== undefined;
      let pagination:
        | { page: number; pageSize: number; total: number; totalPages: number; hasMore: boolean }
        | undefined;
      if (hasPagination) {
        const p = Math.max(1, Number(page) || 1);
        const ps = Math.min(200, Math.max(1, Number(pageSize) || 50));
        scenarios = scenarios.slice((p - 1) * ps, p * ps);
        pagination = {
          page: p,
          pageSize: ps,
          total,
          totalPages: Math.max(1, Math.ceil(total / ps)),
          hasMore: p * ps < total,
        };
      }

      const data =
        summaryOnly === 'true'
          ? scenarios.map((s) => ({
              id: s.id,
              endpointId: s.endpointId,
              flowId: s.flowId,
              name: s.name,
              category: s.category,
              subcategory: s.subcategory,
              priority: s.priority,
              method: (s.request as any)?.method,
              path: (s.request as any)?.path,
              tags: s.tags,
              enabled: s.enabled,
              lastStatus: s.lastStatus,
              lastRunAt: s.lastRunAt,
            }))
          : scenarios;

      return reply.send({
        success: true,
        data,
        ...(pagination ? { pagination } : {}),
      });
    }
  );

  // GET /api/projects/:id/flows — List business flows for a project (with filtering, pagination, and summaryOnly)
  app.get<{
    Params: { id: string };
    Querystring: {
      page?: string;
      pageSize?: string;
      domain?: string;
      search?: string;
      summaryOnly?: string;
    };
  }>('/api/projects/:id/flows', async (req, reply) => {
    const { id } = req.params;
    const { page, pageSize, domain, search, summaryOnly } = req.query;
    const [allFlows, projectEndpoints] = await Promise.all([
      db.query.businessFlows.findMany({ where: eq(businessFlows.projectId, id) }),
      db.query.endpoints.findMany({ where: eq(endpoints.projectId, id) }),
    ]);
    const epMap = new Map(projectEndpoints.map((e) => [e.id, e]));

    let flows = allFlows;
    if (domain && domain.trim()) {
      const dLower = domain.trim().toLowerCase();
      flows = flows.filter((f) => String(f.domain || '').toLowerCase() === dLower);
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      flows = flows.filter(
        (f) =>
          f.name.toLowerCase().includes(q) ||
          String(f.description || '').toLowerCase().includes(q)
      );
    }

    const total = flows.length;
    const hasPagination = page !== undefined || pageSize !== undefined;
    let pagination:
      | { page: number; pageSize: number; total: number; totalPages: number; hasMore: boolean }
      | undefined;
    if (hasPagination) {
      const p = Math.max(1, Number(page) || 1);
      const ps = Math.min(200, Math.max(1, Number(pageSize) || 50));
      flows = flows.slice((p - 1) * ps, p * ps);
      pagination = {
        page: p,
        pageSize: ps,
        total,
        totalPages: Math.max(1, Math.ceil(total / ps)),
        hasMore: p * ps < total,
      };
    }

    const isSummary = summaryOnly === 'true';
    const flowsWithSteps = await Promise.all(
      flows.map(async (flow) => {
        const steps = (
          await db.query.flowSteps.findMany({
            where: eq(flowSteps.flowId, flow.id),
          })
        )
          .sort((a, b) => a.stepOrder - b.stepOrder)
          .map((s) => {
            const ep = epMap.get(s.endpointId);
            const method = ep?.method || 'GET';
            const path = s.pathOverride || ep?.path || '/';
            if (isSummary) {
              return {
                id: s.id,
                stepOrder: s.stepOrder,
                method,
                path,
                action: s.action,
                persona: s.persona,
                expectedStatus: s.expectedStatus,
              };
            }
            return { ...s, method, path };
          });
        if (isSummary) {
          return {
            id: flow.id,
            name: flow.name,
            description: flow.description,
            domain: flow.domain,
            status: flow.status,
            priority: flow.priority,
            stepCount: steps.length,
            steps,
          };
        }
        return { ...flow, steps };
      })
    );

    return reply.send({
      success: true,
      data: flowsWithSteps,
      ...(pagination ? { pagination } : {}),
    });
  });

  // GET /api/runs/:id — Get details and results for a run
  app.get<{ Params: { id: string } }>('/api/runs/:id', async (req, reply) => {
    const { id } = req.params;
    const run = await db.query.testRuns.findFirst({
      where: eq(testRuns.id, id),
    });

    if (!run) {
      return reply.status(404).send({ success: false, error: 'Test run not found' });
    }

    const results = await db.query.testResults.findMany({
      where: eq(testResults.runId, id),
    });

    return reply.send({ success: true, data: { run, results } });
  });

  // GET /api/projects/:id/runs — Get run history for a project
  app.get<{ Params: { id: string } }>('/api/projects/:id/runs', async (req, reply) => {
    const { id } = req.params;
    const runs = await db.query.testRuns.findMany({
      where: eq(testRuns.projectId, id),
      orderBy: [desc(testRuns.startedAt)],
    });
    return reply.send({ success: true, data: runs });
  });

  // GET /api/projects/:id/runs/:rid — Get single run detail under project namespace
  app.get<{ Params: { id: string; rid: string } }>(
    '/api/projects/:id/runs/:rid',
    async (req, reply) => {
      const { id, rid } = req.params;
      const run = await db.query.testRuns.findFirst({
        where: and(eq(testRuns.projectId, id), eq(testRuns.id, rid)),
      });
      if (!run) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: `Test run '${rid}' not found` },
        });
      }
      return reply.send({ success: true, data: run });
    }
  );

  // GET /api/projects/:id/runs/:rid/results — Get filtered run results
  app.get<{
    Params: { id: string; rid: string };
    Querystring: { status?: string; endpointId?: string; category?: string };
  }>('/api/projects/:id/runs/:rid/results', async (req, reply) => {
    const { id, rid } = req.params;
    const { status, endpointId, category } = req.query;

    const run = await db.query.testRuns.findFirst({
      where: and(eq(testRuns.projectId, id), eq(testRuns.id, rid)),
    });
    if (!run) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Test run '${rid}' not found` },
      });
    }

    const [results, scenarios] = await Promise.all([
      db.query.testResults.findMany({ where: eq(testResults.runId, rid) }),
      db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, id) }),
    ]);

    const scenarioMap = new Map(scenarios.map((s) => [s.id, s]));

    let filtered = results.map((r) => {
      const sc = scenarioMap.get(r.scenarioId);
      return {
        ...r,
        scenarioName: sc?.name || null,
        category: sc?.category || null,
      };
    });

    if (status) filtered = filtered.filter((r) => r.status === status);
    if (endpointId) filtered = filtered.filter((r) => r.endpointId === endpointId);
    if (category) filtered = filtered.filter((r) => r.category === category);

    return reply.send({ success: true, data: filtered });
  });

  // GET /api/projects/:id/scenarios/:sid/results — Get recent execution attempts for a scenario
  app.get<{
    Params: { id: string; sid: string };
  }>('/api/projects/:id/scenarios/:sid/results', async (req, reply) => {
    const { id, sid } = req.params;

    const scenario = await db.query.testScenarios.findFirst({
      where: and(eq(testScenarios.projectId, id), eq(testScenarios.id, sid)),
    });
    if (!scenario) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Scenario '${sid}' not found` },
      });
    }

    const rows = await db.query.testResults.findMany({
      where: eq(testResults.scenarioId, sid),
      orderBy: [desc(testResults.createdAt)],
      limit: 20,
    });

    return reply.send({ success: true, data: rows });
  });

  // GET /api/projects/:id/runs/compare — Compare two test runs for regressions & breaking changes
  app.get<{ Params: { id: string }; Querystring: { base: string; target: string } }>(
    '/api/projects/:id/runs/compare',
    async (req, reply) => {
      const { id } = req.params;
      const { base: baseId, target: targetId } = req.query;

      if (!baseId || !targetId) {
        return reply.status(400).send({
          success: false,
          error: 'Query parameters "base" and "target" are required',
        });
      }

      const [baseRun, targetRun, baseResults, targetResults, projectEndpoints, projectScenarios] =
        await Promise.all([
          db.query.testRuns.findFirst({ where: eq(testRuns.id, baseId) }),
          db.query.testRuns.findFirst({ where: eq(testRuns.id, targetId) }),
          db.query.testResults.findMany({ where: eq(testResults.runId, baseId) }),
          db.query.testResults.findMany({ where: eq(testResults.runId, targetId) }),
          db.query.endpoints.findMany({ where: eq(endpoints.projectId, id) }),
          db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, id) }),
        ]);

      if (!baseRun || !targetRun) {
        return reply.status(404).send({
          success: false,
          error: 'One or both test runs could not be found',
        });
      }

      const diff = RegressionAnalyzer.compare({
        baseRun,
        baseResults: baseResults as any,
        targetRun,
        targetResults: targetResults as any,
        baseEndpoints: projectEndpoints as any,
        targetEndpoints: projectEndpoints as any,
        scenarios: projectScenarios as any,
      });

      return reply.send({ success: true, data: diff });
    }
  );

  // GET /api/projects/:id/runs/latest-diff — Automatic regression diff between latest two runs
  app.get<{ Params: { id: string } }>('/api/projects/:id/runs/latest-diff', async (req, reply) => {
    const { id } = req.params;
    const runs = await db.query.testRuns.findMany({
      where: eq(testRuns.projectId, id),
      orderBy: [desc(testRuns.startedAt)],
      limit: 2,
    });

    if (runs.length < 2) {
      return reply.send({
        success: true,
        data: {
          hasDiff: false,
          message: 'At least two test runs are required to compute regression diff.',
        },
      });
    }

    const latest = runs[0];
    const previous = runs[1];

    const [prevResults, latestResults, projectEndpoints, projectScenarios] = await Promise.all([
      db.query.testResults.findMany({ where: eq(testResults.runId, previous.id) }),
      db.query.testResults.findMany({ where: eq(testResults.runId, latest.id) }),
      db.query.endpoints.findMany({ where: eq(endpoints.projectId, id) }),
      db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, id) }),
    ]);

    const diff = RegressionAnalyzer.compare({
      baseRun: previous,
      baseResults: prevResults as any,
      targetRun: latest,
      targetResults: latestResults as any,
      baseEndpoints: projectEndpoints as any,
      targetEndpoints: projectEndpoints as any,
      scenarios: projectScenarios as any,
    });

    return reply.send({
      success: true,
      data: {
        hasDiff: true,
        diff,
      },
    });
  });

  // POST /api/projects/:id/runs/:rid/cancel — Cancel running test
  app.post<{ Params: { id: string; rid: string } }>('/api/projects/:id/runs/:rid/cancel', async (req, reply) => {
    const { id, rid } = req.params;
    const run = await db.query.testRuns.findFirst({
      where: and(eq(testRuns.id, rid), eq(testRuns.projectId, id)),
    });

    if (!run) {
      return reply.status(404).send({ success: false, error: 'Run not found' });
    }

    if (run.status !== 'running') {
      return reply.status(400).send({
        success: false,
        error: `Cannot cancel test run with status '${run.status}'`,
      });
    }

    markRunCancelled(rid);

    await db.update(testRuns).set({
      status: 'cancelled',
      completedAt: new Date().toISOString(),
    }).where(eq(testRuns.id, rid));

    return reply.send({
      success: true,
      data: {
        runId: rid,
        status: 'cancelled',
        message: 'Test run was cancelled successfully',
      },
    });
  });
};
