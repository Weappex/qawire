import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { projectService } from '../services/project.service.js';
import { CreateProjectSchema, UpdateProjectSchema, createId, TestScenario, ApiBlueprint } from '@qawire/shared';
import { db, sqliteClient } from '../db/index.js';
import { 
  projects, 
  endpoints, 
  fields, 
  validationRules, 
  testScenarios, 
  testRuns, 
  testResults,
  businessFlows,
  flowSteps,
  blueprintSnapshots,
} from '../db/schema.js';
import { eq, and, desc, inArray } from 'drizzle-orm';
import { 
  RefineAgent,
  refineUnresolvedWithLLM,
  ExecutionEngine, 
  IngestionManager, 
  AgentOrchestrator, 
  HealthScoreCalculator,
  SpecDriftAnalyzer,
  AssertionComposerAgent,
  LLMClient,
} from '@qawire/core';
import { endpointService } from '../services/endpoint.service.js';
import { discoverEndpointResponseFields } from '../services/response-fields.service.js';
import {
  getActiveLLMConfig,
  getActiveExecutionSettings,
  buildProjectBlueprint,
  replaceProjectAnalysisSafely,
  upsertScannedBlueprint,
  persistRunExecutionResults,
} from '../services/analysis.service.js';
import { maskProjectSecrets } from '../services/secrets.js';
import { assertSafeTargetUrl, assertSafeWorkspacePath, SecurityGuardError } from '../services/security-guards.js';
import { protocolService } from '../services/protocol.service.js';
import { matchEndpointByPathTemplate } from './flows.js';
import { resolveEffectiveExecutionContext } from '../services/environment.service.js';
import { dispatchProjectWebhooks } from '../services/webhook.service.js';
import { isRunCancelled, clearRunCancellation } from '../services/run-registry.js';

export const projectRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  app.addHook('preHandler', async (request, reply) => {
    const params = request.params as { id?: string } | undefined;
    if (
      params?.id !== undefined &&
      (!params.id.trim() || params.id === 'undefined' || params.id === 'null')
    ) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'A valid projectId is required' },
      });
    }
  });

  // List projects
  app.get('/', async (request, reply) => {
    const query = request.query as any;
    const result = await projectService.list({
      page: query.page ? parseInt(query.page, 10) : 1,
      limit: query.limit ? parseInt(query.limit, 10) : 20,
      search: query.search,
      status: query.status,
    });

    return reply.send({
      success: true,
      data: result.projects.map((p) => maskProjectSecrets(p)),
      pagination: {
        page: query.page ? parseInt(query.page, 10) : 1,
        limit: query.limit ? parseInt(query.limit, 10) : 20,
        total: result.total,
        totalPages: Math.ceil(result.total / (query.limit ? parseInt(query.limit, 10) : 20)),
      },
    });
  });

  // 1-Click Live Demo Store workspace seeder (registers built-in /api/store OpenAPI spec)
  app.post('/demo', async (_request, reply) => {
    const demoName = 'Qawire Live Demo Store';
    const existing = await db.query.projects.findFirst({
      where: eq(projects.name, demoName),
    });

    if (existing) {
      return reply.send({
        success: true,
        data: {
          project: maskProjectSecrets(existing),
          endpointsCount: existing.endpointCount,
          reused: true,
        },
      });
    }

    const port = process.env.PORT || '4700';
    const storeBaseUrl = `http://127.0.0.1:${port}/api/store`;
    const openApiUrl = `${storeBaseUrl}/openapi.json`;

    const project = await projectService.create({
      name: demoName,
      description: 'Built-in interactive e-commerce sandbox for testing Qawire discovery, scenarios, security probes, and load benchmarks.',
      baseUrl: storeBaseUrl,
      sourceType: 'openapi',
      sourceValue: openApiUrl,
      domain: 'ecommerce',
    });

    let endpointsCount = 0;
    try {
      const res = await app.inject({ method: 'GET', url: '/api/store/openapi.json' });
      if (res.statusCode === 200) {
        const ingestionManager = new IngestionManager();
        const blueprint = await ingestionManager.ingest({
          projectId: project.id,
          sourceType: 'openapi',
          sourceValue: res.body,
          baseUrl: storeBaseUrl,
        });
        const stats = await upsertScannedBlueprint(project.id, blueprint);
        endpointsCount = stats.endpointsSaved;
      }
    } catch {
      // Leave created project available even if sample store is disabled
    }

    const refreshed = await db.query.projects.findFirst({
      where: eq(projects.id, project.id),
    });

    return reply.status(201).send({
      success: true,
      data: {
        project: maskProjectSecrets(refreshed || project),
        endpointsCount,
        reused: false,
      },
    });
  });

  // Create project
  app.post('/', async (request, reply) => {
    const parseResult = CreateProjectSchema.safeParse(request.body);
    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid project data',
          details: parseResult.error.errors,
        },
      });
    }

    assertSafeTargetUrl(parseResult.data.baseUrl);
    if (parseResult.data.sourceType === 'code' && parseResult.data.sourceValue) {
      assertSafeWorkspacePath(parseResult.data.sourceValue);
    }
    const rawCreateCodebase =
      (parseResult.data as any).codebasePath ||
      (parseResult.data.config as any)?.codebasePath;
    if (typeof rawCreateCodebase === 'string' && rawCreateCodebase.trim()) {
      assertSafeWorkspacePath(rawCreateCodebase.trim());
    }

    const project = await projectService.create(parseResult.data);
    return reply.status(201).send({
      success: true,
      data: maskProjectSecrets(project),
    });
  });

  // Get project by ID
  app.get('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = await projectService.getById(id);

    if (!project) {
      return reply.status(404).send({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Project with ID '${id}' not found`,
        },
      });
    }

    return reply.send({
      success: true,
      data: maskProjectSecrets(project),
    });
  });

  // Update project
  app.put('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parseResult = UpdateProjectSchema.safeParse(request.body);

    if (!parseResult.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Invalid project update data',
          details: parseResult.error.errors,
        },
      });
    }

    if (parseResult.data.baseUrl) {
      assertSafeTargetUrl(parseResult.data.baseUrl);
    }
    if (parseResult.data.sourceType === 'code' && parseResult.data.sourceValue) {
      assertSafeWorkspacePath(parseResult.data.sourceValue);
    }
    const rawUpdateCodebase =
      (parseResult.data as any).codebasePath ||
      (parseResult.data.config as any)?.codebasePath;
    if (typeof rawUpdateCodebase === 'string' && rawUpdateCodebase.trim()) {
      assertSafeWorkspacePath(rawUpdateCodebase.trim());
    }

    const updated = await projectService.update(id, parseResult.data);
    if (!updated) {
      return reply.status(404).send({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Project with ID '${id}' not found`,
        },
      });
    }

    return reply.send({
      success: true,
      data: maskProjectSecrets(updated),
    });
  });

  // Delete project
  app.delete('/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const deleted = await projectService.delete(id);

    if (!deleted) {
      return reply.status(404).send({
        success: false,
        error: {
          code: 'NOT_FOUND',
          message: `Project with ID '${id}' not found`,
        },
      });
    }

    return reply.send({
      success: true,
      message: `Project '${id}' deleted successfully`,
    });
  });

  // Import Qawire Blueprint into Project (from AI Agent / MCP)
  app.post('/:id/blueprint', async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = await projectService.getById(id);
    if (!project) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Project with ID '${id}' not found` },
      });
    }

    const body = request.body as any;
    const blueprintData = body.blueprint || body;
    const endpointsList = blueprintData.endpoints || [];
    const scenariosList = blueprintData.scenarios || [];

    let insertedEndpoints = 0;
    let insertedFields = 0;
    let insertedScenarios = 0;

    for (const ep of endpointsList) {
      const existing = await db.query.endpoints.findFirst({
        where: and(
          eq(endpoints.projectId, id),
          eq(endpoints.path, ep.path),
          eq(endpoints.method, ep.method)
        ),
      });

      const epId = existing ? existing.id : (ep.id || createId('ep'));

      if (existing) {
        await db.update(endpoints).set({
          summary: ep.summary || null,
          description: ep.description || null,
          tags: ep.tags || [],
          authRequired: Boolean(ep.authRequired),
          fieldCount: ep.fields?.length || 0,
        }).where(eq(endpoints.id, epId));
        await db.delete(fields).where(eq(fields.endpointId, epId));
      } else {
        await db.insert(endpoints).values({
          id: epId,
          projectId: id,
          path: ep.path,
          method: ep.method,
          summary: ep.summary || null,
          description: ep.description || null,
          tags: ep.tags || [],
          authRequired: Boolean(ep.authRequired),
          discoveredBy: 'ai_blueprint',
          fieldCount: ep.fields?.length || 0,
        });
        insertedEndpoints++;
      }

      for (const f of ep.fields || []) {
        const fldId = createId('fld');
        await db.insert(fields).values({
          id: fldId,
          endpointId: epId,
          name: f.name,
          path: f.name,
          location: f.location || 'body',
          type: f.type || 'string',
          format: f.format || null,
          required: Boolean(f.required || f.isRequired),
          description: f.description || null,
          discoveredBy: 'ai_blueprint',
        });
        insertedFields++;

        for (const v of f.validations || []) {
          await db.insert(validationRules).values({
            id: createId('val'),
            fieldId: fldId,
            endpointId: epId,
            type: v.type,
            params: v.value !== undefined ? { value: v.value } : null,
            errorMessage: v.errorMessage || null,
            errorCode: v.errorCode || null,
            errorHttpStatus: v.errorHttpStatus || 400,
            discoveredBy: 'ai_blueprint',
          });
        }
      }
    }

    // Insert Scenarios if provided (match by endpointId or normalized template path fallback to request.path/method)
    const projectEndpointsForMatch = await db.query.endpoints.findMany({
      where: eq(endpoints.projectId, id),
    });
    const projectEpIds = new Set(projectEndpointsForMatch.map((e) => e.id));
    const skippedScenarios: Array<{
      name: string;
      method: string | null;
      path: string | null;
      reason: string;
    }> = [];

    for (const sc of scenariosList) {
      const scMethod = sc.method || sc.request?.method || null;
      const scPath = sc.endpointPath || sc.request?.path || null;
      let targetEpId = sc.endpointId && projectEpIds.has(sc.endpointId) ? sc.endpointId : undefined;
      if (!targetEpId && scPath && scMethod) {
        targetEpId = matchEndpointByPathTemplate(projectEndpointsForMatch, scMethod, scPath)?.id;
      }

      if (targetEpId) {
        await db.insert(testScenarios).values({
          id: sc.id || createId('sc'),
          endpointId: targetEpId,
          projectId: id,
          category: sc.category || 'happy',
          subcategory: sc.subcategory || null,
          priority: sc.priority || 'medium',
          tags: sc.tags || [],
          name: sc.name || `${scMethod || 'GET'} ${scPath || '/'}`,
          description: sc.description || sc.name || `${scMethod || 'GET'} ${scPath || '/'}`,
          request: sc.request || { method: scMethod || 'GET', path: scPath || '/' },
          expected: sc.expected || { statusCode: 200 },
          dependsOn: sc.dependsOn || [],
          requiresState: sc.requiresState || {},
          producesState: sc.producesState || {},
          generatedBy: sc.generatedBy || 'ai_generated',
          enabled: sc.enabled !== undefined ? sc.enabled : true,
        });
        insertedScenarios++;
      } else {
        skippedScenarios.push({
          name: sc.name || sc.id || 'unnamed',
          method: scMethod,
          path: scPath,
          reason: 'No matching endpoint found in project blueprint',
        });
      }
    }

    return reply.send({
      success: true,
      data: {
        message: 'Blueprint imported successfully',
        insertedEndpoints,
        insertedFields,
        insertedScenarios,
        skippedCount: skippedScenarios.length,
        ...(skippedScenarios.length > 0 ? { skippedScenarios } : {}),
      },
    });
  });

  // Add a single custom scenario to project
  app.post('/:id/scenarios', async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = await projectService.getById(id);
    if (!project) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Project with ID '${id}' not found` },
      });
    }

    const body = request.body as any;
    let targetEpId = body.endpointId;

    if (!targetEpId && body.request?.path && body.request?.method) {
      const found = await db.query.endpoints.findFirst({
        where: and(
          eq(endpoints.projectId, id),
          eq(endpoints.path, body.request.path),
          eq(endpoints.method, body.request.method)
        ),
      });
      targetEpId = found?.id;
    }

    if (!targetEpId) {
      const anyEp = await db.query.endpoints.findFirst({
        where: eq(endpoints.projectId, id),
      });
      targetEpId = anyEp?.id;
    }

    if (!targetEpId) {
      return reply.status(400).send({
        success: false,
        error: { message: 'Could not associate scenario with an endpoint. Please provide a valid endpointId or request.path' },
      });
    }

    const scenarioId = body.id || createId('sc');
    const newScenario = {
      id: scenarioId,
      endpointId: targetEpId,
      projectId: id,
      category: body.category || 'happy',
      subcategory: body.subcategory || null,
      priority: body.priority || 'medium',
      tags: body.tags || [],
      name: body.name || 'Custom Scenario',
      description: body.description || body.name || 'User confirmed scenario',
      request: body.request || { method: 'GET', path: '/' },
      expected: body.expected || { statusCode: 200 },
      dependsOn: body.dependsOn || [],
      requiresState: body.requiresState || {},
      producesState: body.producesState || {},
      generatedBy: body.generatedBy || 'manual',
      enabled: body.enabled !== undefined ? body.enabled : true,
    };

    await db.insert(testScenarios).values(newScenario as any);

    return reply.status(201).send({
      success: true,
      data: newScenario,
    });
  });

  // POST /api/projects/:id/scenarios/batch — Bulk create or update up to 200 scenarios in one call
  app.post('/:id/scenarios/batch', async (request, reply) => {
    const { id } = request.params as { id: string };
    const project = await projectService.getById(id);
    if (!project) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Project with ID '${id}' not found` },
      });
    }

    const body = (request.body as any) || {};
    const items: any[] = body.scenarios;
    if (!Array.isArray(items) || items.length === 0) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'scenarios array is required and must be non-empty' },
      });
    }
    if (items.length > 200) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Batch size cannot exceed 200 scenarios per call' },
      });
    }

    const [projectEndpoints, existingScenarios] = await Promise.all([
      db.query.endpoints.findMany({ where: eq(endpoints.projectId, id) }),
      db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, id) }),
    ]);

    const epById = new Map(projectEndpoints.map((e) => [e.id, e]));
    const epByMethodPath = new Map(
      projectEndpoints.map((e) => [`${e.method.toUpperCase()}:${e.path.toLowerCase()}`, e])
    );
    const scById = new Map(existingScenarios.map((s) => [s.id, s]));
    const firstEp = projectEndpoints[0];

    const now = new Date().toISOString();
    let created = 0;
    let updated = 0;
    const results: Array<{ action: 'created' | 'updated'; id: string; name: string }> = [];
    const errors: Array<{ index: number; id?: string; error: string }> = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i] || {};
      const targetId = item.scenarioId || item.id;
      const existing = targetId ? scById.get(targetId) : undefined;

      if (existing) {
        const updates: Record<string, any> = { updatedAt: now };
        if (item.name !== undefined) updates.name = item.name;
        if (item.description !== undefined) updates.description = item.description;
        if (item.category !== undefined) updates.category = item.category;
        if (item.subcategory !== undefined) updates.subcategory = item.subcategory;
        if (item.priority !== undefined) updates.priority = item.priority;
        if (item.tags !== undefined) updates.tags = item.tags;
        if (item.request !== undefined) updates.request = item.request;
        if (item.expected !== undefined) updates.expected = item.expected;
        if (item.dependsOn !== undefined) updates.dependsOn = item.dependsOn;
        if (item.requiresState !== undefined) updates.requiresState = item.requiresState;
        if (item.producesState !== undefined) updates.producesState = item.producesState;
        if (item.enabled !== undefined) updates.enabled = item.enabled;

        await db.update(testScenarios).set(updates).where(eq(testScenarios.id, existing.id));
        updated++;
        results.push({
          action: 'updated',
          id: existing.id,
          name: String(updates.name ?? existing.name),
        });
        continue;
      }

      if (!item.name || !String(item.name).trim()) {
        errors.push({ index: i, id: targetId, error: 'Scenario name is required when creating a new scenario' });
        continue;
      }

      const rawMethod = String(item.request?.method || item.method || '').toUpperCase();
      const rawPath = String(item.request?.path || item.endpointPath || '').split('?')[0];
      const matchedEp =
        (item.endpointId ? epById.get(item.endpointId) : undefined) ||
        (rawMethod && rawPath ? epByMethodPath.get(`${rawMethod}:${rawPath.toLowerCase()}`) : undefined) ||
        firstEp;

      if (!matchedEp) {
        errors.push({
          index: i,
          id: targetId,
          error: 'Could not associate scenario with an endpoint (project has no endpoints yet).',
        });
        continue;
      }

      const newId = targetId || createId('sc');
      const resolvedMethod = rawMethod || matchedEp.method || 'GET';
      const resolvedPath = item.request?.path || item.endpointPath || matchedEp.path || '/';
      const scenarioRow = {
        id: newId,
        endpointId: matchedEp.id,
        projectId: id,
        category: item.category || 'happy',
        subcategory: item.subcategory || null,
        priority: item.priority || 'medium',
        tags: item.tags || [],
        name: String(item.name).trim(),
        description: item.description || String(item.name).trim(),
        request: item.request || { method: resolvedMethod, path: resolvedPath },
        expected: item.expected || { statusCode: resolvedMethod === 'POST' ? 201 : 200 },
        dependsOn: item.dependsOn || [],
        requiresState: item.requiresState || {},
        producesState: item.producesState || {},
        generatedBy: item.generatedBy || 'mcp_agent',
        enabled: item.enabled !== undefined ? item.enabled : true,
        createdAt: now,
        updatedAt: now,
      };

      await db.insert(testScenarios).values(scenarioRow as any);
      scById.set(newId, scenarioRow as any);
      created++;
      results.push({ action: 'created', id: newId, name: scenarioRow.name });
    }

    const activeScenarios = await db.query.testScenarios.findMany({
      where: and(eq(testScenarios.projectId, id), eq(testScenarios.enabled, true)),
    });
    await db
      .update(projects)
      .set({ scenarioCount: activeScenarios.length, updatedAt: now })
      .where(eq(projects.id, id));

    return reply.send({
      success: true,
      data: {
        projectId: id,
        created,
        updated,
        failed: errors.length,
        activeScenarios: activeScenarios.length,
        items: results,
        errors,
      },
    });
  });

  // Get single scenario detail
  app.get('/:id/scenarios/:scenarioId', async (request, reply) => {
    const { id, scenarioId } = request.params as { id: string; scenarioId: string };
    const existing = await db.query.testScenarios.findFirst({
      where: and(eq(testScenarios.id, scenarioId), eq(testScenarios.projectId, id)),
    });
    if (!existing) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Scenario '${scenarioId}' not found in project '${id}'` },
      });
    }
    return reply.send({ success: true, data: existing });
  });

  // Update a scenario
  app.put('/:id/scenarios/:scenarioId', async (request, reply) => {
    const { id, scenarioId } = request.params as { id: string; scenarioId: string };
    const body = request.body as any;

    const existing = await db.query.testScenarios.findFirst({
      where: and(eq(testScenarios.id, scenarioId), eq(testScenarios.projectId, id)),
    });

    if (!existing) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Scenario '${scenarioId}' not found in project '${id}'` },
      });
    }

    const updates: any = {
      updatedAt: new Date().toISOString(),
    };

    if (body.name !== undefined) updates.name = body.name;
    if (body.description !== undefined) updates.description = body.description;
    if (body.category !== undefined) updates.category = body.category;
    if (body.subcategory !== undefined) updates.subcategory = body.subcategory;
    if (body.priority !== undefined) updates.priority = body.priority;
    if (body.tags !== undefined) updates.tags = body.tags;
    if (body.request !== undefined) updates.request = body.request;
    if (body.expected !== undefined) updates.expected = body.expected;
    if (body.dependsOn !== undefined) updates.dependsOn = body.dependsOn;
    if (body.requiresState !== undefined) updates.requiresState = body.requiresState;
    if (body.producesState !== undefined) updates.producesState = body.producesState;
    if (body.enabled !== undefined) updates.enabled = body.enabled;

    await db.update(testScenarios).set(updates).where(eq(testScenarios.id, scenarioId));

    const updated = await db.query.testScenarios.findFirst({
      where: eq(testScenarios.id, scenarioId),
    });

    return reply.send({
      success: true,
      data: updated,
    });
  });

  // Delete a scenario
  app.delete('/:id/scenarios/:scenarioId', async (request, reply) => {
    const { id, scenarioId } = request.params as { id: string; scenarioId: string };

    const existing = await db.query.testScenarios.findFirst({
      where: and(eq(testScenarios.id, scenarioId), eq(testScenarios.projectId, id)),
    });

    if (!existing) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Scenario '${scenarioId}' not found in project '${id}'` },
      });
    }

    await db.delete(testScenarios).where(eq(testScenarios.id, scenarioId));

    return reply.send({
      success: true,
      data: { message: `Scenario '${scenarioId}' deleted successfully` },
    });
  });

  // POST /api/projects/:id/scenarios/compose-assertions — Natural-language (Arabic/English) AI Assertion Composer
  app.post('/:id/scenarios/compose-assertions', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body as any) || {};
    const promptText = String(body.prompt || '').trim();

    if (!promptText) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'Assertion prompt is required' },
      });
    }

    const project = await db.query.projects.findFirst({ where: eq(projects.id, id) });
    if (!project) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: 'Project not found' },
      });
    }

    const projectEndpoints = await db.query.endpoints.findMany({
      where: eq(endpoints.projectId, id),
    });

    const reqMethod = String(body.method || 'GET').toUpperCase();
    const reqPath = String(body.path || '/').split('?')[0];
    const matchedEpSummary =
      (body.endpointId ? projectEndpoints.find((e) => e.id === body.endpointId) : undefined) ||
      projectEndpoints.find(
        (e) => e.method.toUpperCase() === reqMethod && e.path.toLowerCase() === reqPath.toLowerCase()
      ) ||
      null;

    const fullEndpoint = matchedEpSummary
      ? await endpointService.getById(id, matchedEpSummary.id)
      : null;

    const discovered = await discoverEndpointResponseFields({
      project,
      endpoint: fullEndpoint,
      method: reqMethod,
      path: reqPath,
      overrideSample: body.sampleResponse,
    });

    const llmConfig = await getActiveLLMConfig();
    const composer = new AssertionComposerAgent(new LLMClient(llmConfig));
    const composed = await composer.composeAssertionsFromPrompt({
      prompt: promptText,
      method: fullEndpoint?.method || reqMethod,
      path: fullEndpoint?.path || reqPath,
      summary: fullEndpoint?.summary || undefined,
      responseFields: discovered.responseFields,
      requestFields: discovered.requestFields,
      responseSchema: discovered.responseSchema,
      observedResponseSample: discovered.sampleResponse,
      projectEndpoints: projectEndpoints.map((e) => ({
        method: e.method,
        path: e.path,
        summary: e.summary || undefined,
      })),
    });

    return reply.send({
      success: true,
      data: {
        ...composed,
        discoveredFieldsSource: discovered.source,
      },
    });
  });

  // POST /api/projects/:id/scenarios/:scenarioId/run — Execute single scenario independently
  app.post('/:id/scenarios/:scenarioId/run', async (request, reply) => {
    const { id, scenarioId } = request.params as { id: string; scenarioId: string };

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });
    if (!project) {
      return reply.status(404).send({ success: false, error: 'Project not found' });
    }

    const scenario = await db.query.testScenarios.findFirst({
      where: and(eq(testScenarios.id, scenarioId), eq(testScenarios.projectId, id)),
    });
    if (!scenario) {
      return reply.status(404).send({ success: false, error: 'Scenario not found' });
    }

    const runId = createId('single');
    const existingConfig = (project.config as any) || {};
    const reqQuery = request.query as any;
    const reqBody = (request.body as any) || {};
    const effectiveCtx = resolveEffectiveExecutionContext(
      project,
      reqBody.env !== undefined ? reqBody.env : reqQuery?.env
    );
    const initialVariables = effectiveCtx.initialVariables;
    const execSettings = await getActiveExecutionSettings(existingConfig);

    const executionEngine = new ExecutionEngine();
    const summary = await executionEngine.execute({
      runId,
      projectId: id,
      baseUrl: effectiveCtx.baseUrl,
      scenarios: [scenario as unknown as TestScenario],
      authConfig: effectiveCtx.authConfig,
      secondaryAuthConfig: effectiveCtx.secondaryAuthConfig,
      personas: effectiveCtx.personas,
      defaultHeaders:
        Object.keys(effectiveCtx.defaultHeaders).length > 0
          ? effectiveCtx.defaultHeaders
          : undefined,
      initialVariables,
      sloConfig: effectiveCtx.sloConfig,
      ...execSettings,
    });

    const result = summary.results[0];

    // Update scenario & endpoint status in DB
    if (result) {
      const now = new Date().toISOString();
      await db.update(testScenarios).set({
        lastStatus: result.status,
        lastRunAt: now,
        updatedAt: now,
      }).where(eq(testScenarios.id, scenarioId));

      await db.update(endpoints).set({
        lastTestStatus: result.status,
        lastTestedAt: now,
      }).where(eq(endpoints.id, scenario.endpointId));

      // Persist newly captured state variables to project config
      if (summary.variables && Object.keys(summary.variables).length > 0) {
        const updatedVars = { ...initialVariables, ...summary.variables };
        const existingAuthConfig = (project.authConfig as any) || {};
        if (summary.variables['AUTH_TOKEN']) {
          existingAuthConfig.token = summary.variables['AUTH_TOKEN'];
        }
        await db.update(projects).set({
          config: { ...existingConfig, variables: updatedVars },
          authConfig: existingAuthConfig,
          updatedAt: new Date().toISOString(),
        }).where(eq(projects.id, id));
      }
    }

    return reply.send({
      success: true,
      data: {
        scenarioId,
        status: result?.status || 'failed',
        duration: result?.duration || 0,
        request: result?.request,
        response: result?.response,
        assertions: result?.assertions || [],
        error: result?.error,
        variables: summary.variables,
      },
    });
  });

  // POST /api/projects/:id/full-pipeline — Full Pipeline (Scan → Analyze → Test)
  app.post('/:id/full-pipeline', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { probeLive, defaultHeaders, useAi: reqUseAi } = (request.body as any) || {};
    const useAi = reqUseAi ?? true;

    const project = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });
    if (!project) {
      return reply.status(404).send({ success: false, error: 'Project not found' });
    }

    const existingProjectConfig = (project.config as Record<string, any>) || {};
    const hybridCodebasePath =
      typeof existingProjectConfig.codebasePath === 'string' && existingProjectConfig.codebasePath.trim()
        ? existingProjectConfig.codebasePath.trim()
        : undefined;
    if (project.sourceType === 'code' && project.sourceValue) {
      assertSafeWorkspacePath(project.sourceValue);
    } else if (project.sourceValue && /^https?:/i.test(project.sourceValue)) {
      assertSafeTargetUrl(project.sourceValue);
    }
    if (hybridCodebasePath) {
      assertSafeWorkspacePath(hybridCodebasePath);
    }
    assertSafeTargetUrl(project.baseUrl);

    try {
      // Step 1: Scan (shared atomic upserter prevents field duplication; reuse stored blueprint for blueprint projects)
      let scanStats: {
        totalEndpoints: number;
        endpointsSaved: number;
        newEndpoints: number;
        updatedEndpoints: number;
        fieldsDiscovered: number;
        snapshotId: string | null;
        drift: any;
      };
      let reconstructedBlueprint: ApiBlueprint;

      if (project.sourceType === 'blueprint') {
        const built = await buildProjectBlueprint(project);
        reconstructedBlueprint = built.blueprint;
        scanStats = {
          totalEndpoints: reconstructedBlueprint.endpoints.length,
          endpointsSaved: reconstructedBlueprint.endpoints.length,
          newEndpoints: 0,
          updatedEndpoints: 0,
          fieldsDiscovered: reconstructedBlueprint.endpoints.reduce(
            (acc, ep) => acc + (ep.fields?.length || 0),
            0
          ),
          snapshotId: null,
          drift: null,
        };
      } else {
        const ingestionManager = new IngestionManager();
        const blueprint = await ingestionManager.ingest({
          projectId: id,
          sourceType: (project.sourceType as any) || 'url',
          sourceValue: project.sourceValue || project.baseUrl,
          baseUrl: project.baseUrl,
        });

        scanStats = await upsertScannedBlueprint(id, blueprint);
        const built = await buildProjectBlueprint(project);
        reconstructedBlueprint = built.blueprint;
      }

      // Step 2: Analyze (using persisted LLM settings when useAi=true, or fast deterministic heuristics when useAi=false)
      const llmConfig = useAi ? await getActiveLLMConfig() : {};
      const orchestrator = new AgentOrchestrator(llmConfig);

      const analysisResult = await orchestrator.processBlueprint(id, reconstructedBlueprint, {
        domain: (project.domain as any) || 'ecommerce',
        probeLive: !!probeLive,
        useAi,
      });

      if (hybridCodebasePath) {
        try {
          await Promise.race([
            protocolService.discoverProtocols(id, {
              codebasePath: hybridCodebasePath,
              probeGrpcReflection: true,
              insecureSkipVerify: true,
            }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 8000)),
          ]);
        } catch {
          // Non-blocking best-effort hybrid protocol discovery
        }
      }

      const { savedFlows, activeScenarioCount } = await replaceProjectAnalysisSafely(
        id,
        analysisResult
      );

      // Step 3: Test (all active enabled scenarios)
      const runId = createId('run');
      const scenariosToRun = (await db.query.testScenarios.findMany({
        where: and(eq(testScenarios.projectId, id), eq(testScenarios.enabled, true)),
      })) as unknown as TestScenario[];

      await db.insert(testRuns).values({
        id: runId,
        projectId: id,
        scope: 'full',
        status: 'running',
        startedAt: new Date().toISOString(),
        totalScenarios: scenariosToRun.length,
        config: project.config || {},
      });

      const existingConfig = (project.config as any) || {};
      const { env } = (request.body as any) || {};
      const effectiveCtx = resolveEffectiveExecutionContext(project, env);
      const initialVariables = effectiveCtx.initialVariables;
      const execSettings = await getActiveExecutionSettings(existingConfig);

      const executionEngine = new ExecutionEngine();
      const healthCalculator = new HealthScoreCalculator();

      let summary;
      try {
        summary = await executionEngine.execute({
          runId,
          projectId: id,
          baseUrl: effectiveCtx.baseUrl,
          scenarios: scenariosToRun,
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
      } finally {
        clearRunCancellation(runId);
      }

      const healthBreakdown = healthCalculator.calculate(summary.results, scenariosToRun);
      const finalStatus = summary.cancelled ? 'cancelled' : 'completed';

      const { reportId, executedCount, passRate } = await persistRunExecutionResults({
        project,
        runId,
        summary,
        healthBreakdown,
        finalStatus,
        environmentName: effectiveCtx.environmentName,
        extraProjectSets: {
          status: 'ready',
          lastScanAt: new Date().toISOString(),
          endpointCount: scanStats.totalEndpoints,
          scenarioCount: activeScenarioCount,
        },
      });

      return reply.send({
        success: true,
        data: {
          projectId: id,
          environment: effectiveCtx.environmentName,
          scan: {
            endpointsFound: scanStats.totalEndpoints,
            fieldsFound: scanStats.fieldsDiscovered,
            snapshotId: scanStats.snapshotId,
            drift: scanStats.drift,
          },
          analyze: {
            analysisMode: useAi ? 'ai' : 'deterministic',
            validationsDiscovered: analysisResult.probedValidations?.length || 0,
            flowsIdentified: savedFlows,
            scenariosGenerated: analysisResult.scenarios.length,
          },
          test: {
            runId,
            reportId,
            status: finalStatus,
            total: summary.total,
            executed: executedCount,
            passed: summary.passed,
            failed: summary.failed,
            skipped: summary.skipped,
            passRate: Number(passRate.toFixed(1)),
            healthScore: healthBreakdown.score,
            sloReport: summary.sloReport,
          },
        },
      });
    } catch (err: any) {
      if (err instanceof SecurityGuardError || err?.statusCode === 403 || err?.statusCode === 400) {
        return reply.status(err.statusCode).send({
          success: false,
          error: {
            code: err.code || 'SECURITY_POLICY_VIOLATION',
            message: err.message,
          },
        });
      }
      request.log.error(err);
      return reply.status(500).send({
        success: false,
        error: { code: 'PIPELINE_ERROR', message: err.message || 'Pipeline execution failed' },
      });
    }
  });

  // POST /api/projects/:id/auto-refine — Adaptive learning and self-healing from previous run
  app.post('/:id/auto-refine', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { runId: requestedRunId, useAi = true, includeBusinessFlows = true } = (request.body as any) || {};

    let targetRunId = requestedRunId;
    if (!targetRunId) {
      const latestRun = await db.query.testRuns.findFirst({
        where: eq(testRuns.projectId, id),
        orderBy: [desc(testRuns.startedAt)],
      });
      targetRunId = latestRun?.id;
    }

    if (!targetRunId) {
      return reply.status(400).send({
        success: false,
        error: { code: 'NO_RUN_FOUND', message: 'No test runs found to refine from.' },
      });
    }

    // Fetch all results for this run (failed for self-healing, passed 2xx for baseline fieldTypes learning)
    const runResults = await db.query.testResults.findMany({
      where: eq(testResults.runId, targetRunId),
    });
    const failedResults = runResults.filter((r) => r.status === 'failed');
    const passedResults = runResults.filter((r) => r.status === 'passed');

    if (failedResults.length === 0 && passedResults.length === 0) {
      return reply.send({
        success: true,
        data: {
          runId: targetRunId,
          message: 'No test results found in this run to refine!',
          scenariosRefined: 0,
          fieldsUpdated: 0,
          findings: [],
        },
      });
    }

    // Fetch all scenarios and project endpoints
    const allScenarios = await db.query.testScenarios.findMany({
      where: eq(testScenarios.projectId, id),
    });
    const projectEndpoints = await db.query.endpoints.findMany({
      where: eq(endpoints.projectId, id),
    });

    const refiner = new RefineAgent();
    const { updatedScenarios, result } = refiner.refine(
      targetRunId,
      failedResults as any,
      allScenarios as any,
      projectEndpoints as any,
      passedResults as any,
      { includeBusinessFlows: includeBusinessFlows !== false }
    );

    // Apply scenario updates to database
    for (const sc of updatedScenarios) {
      await db.update(testScenarios).set({
        request: sc.request,
        expected: sc.expected,
        dependsOn: sc.dependsOn,
        requiresState: sc.requiresState,
        producesState: sc.producesState,
        updatedAt: new Date().toISOString(),
      }).where(eq(testScenarios.id, sc.id));
    }

    // Apply field updates (uniqueness / required) strictly scoped to this project's endpoints
    const projectEndpointIds = projectEndpoints.map((ep) => ep.id);
    if (projectEndpointIds.length > 0) {
      for (const finding of result.findings) {
        for (const fUpdate of finding.fieldUpdates) {
          if (fUpdate.isUnique !== undefined || fUpdate.required !== undefined) {
            const sets: any = {};
            if (fUpdate.isUnique !== undefined) sets.isUnique = fUpdate.isUnique;
            if (fUpdate.required !== undefined) sets.required = fUpdate.required;

            await db.update(fields).set(sets).where(
              and(
                inArray(fields.endpointId, projectEndpointIds),
                eq(fields.name, fUpdate.fieldName)
              )
            );
          }
        }
      }
    }

    // Collect unresolved failures (not patched by deterministic Pass 1) and cluster them for Agent Pass 2
    const patchedIds = new Set(updatedScenarios.map((s) => s.id));
    const scenarioMap = new Map(allScenarios.map((s) => [s.id, s]));
    const unresolvedRaw = failedResults.filter((r) => !patchedIds.has(r.scenarioId));

    const truncateSnippet = (val: unknown, maxLen = 400): string | null => {
      if (val === undefined || val === null) return null;
      const str = typeof val === 'string' ? val : JSON.stringify(val);
      return str.length > maxLen ? `${str.slice(0, maxLen - 3)}...` : str;
    };

    const extractPrimaryReason = (r: any): string => {
      const err = r.errorData;
      if (typeof err === 'string' && err.trim()) return err.trim().slice(0, 120);
      if (err && typeof err === 'object' && typeof err.message === 'string' && err.message.trim()) {
        return err.message.trim().slice(0, 120);
      }
      const failedAssertion = Array.isArray(r.assertionsData)
        ? r.assertionsData.find((a: any) => a && a.passed === false)
        : null;
      if (failedAssertion?.message) return String(failedAssertion.message).slice(0, 120);
      const body = r.responseData?.body;
      if (body && typeof body === 'object') {
        const msg = body.message || body.error?.message || body.title || body.detail;
        if (typeof msg === 'string' && msg.trim()) return msg.trim().slice(0, 120);
      }
      if (typeof body === 'string' && body.trim()) return body.trim().slice(0, 120);
      return `HTTP ${r.responseData?.statusCode ?? 'error'}`;
    };

    const clusterMap = new Map<
      string,
      { signature: string; statusCode: number | null; sampleError: string; count: number; scenarioIds: string[] }
    >();

    const unresolvedFailures = unresolvedRaw.slice(0, 50).map((r) => {
      const sc = scenarioMap.get(r.scenarioId);
      const reqData = (r.requestData as any) || {};
      const respData = (r.responseData as any) || {};
      const statusCode = typeof respData.statusCode === 'number' ? respData.statusCode : null;
      const failedAssertions = Array.isArray(r.assertionsData)
        ? r.assertionsData.filter((a: any) => a && a.passed === false)
        : [];

      return {
        scenarioId: r.scenarioId,
        scenarioName: sc?.name || r.scenarioId,
        category: sc?.category || 'unknown',
        method: reqData.method || (sc?.request as any)?.method || 'GET',
        path: (sc?.request as any)?.path || reqData.url || '/',
        statusCode,
        requestBody: reqData.body ?? (sc?.request as any)?.body ?? null,
        responseBodySnippet: truncateSnippet(respData.body, 400),
        failedAssertions,
        error: r.errorData || null,
      };
    });

    // Pass 2: LLM-powered adaptive diagnosis for failures not matched by deterministic Pass 1
    let llmRefinedCount = 0;
    let llmAttempted = false;
    let llmError: string | null = null;
    let apiBugs: any[] = [];
    const pass2PatchedIds = new Set<string>();

    if (unresolvedFailures.length > 0 && useAi !== false) {
      const llm = new LLMClient(await getActiveLLMConfig());
      if (llm.isConfigured) {
        const llmPass = await refineUnresolvedWithLLM({
          llm,
          unresolvedFailures,
          scenarios: allScenarios as any,
          endpoints: projectEndpoints as any,
        });
        llmAttempted = llmPass.llmAttempted;
        llmError = llmPass.llmError || null;
        apiBugs = llmPass.apiBugs;

        for (const sc of llmPass.updatedScenarios) {
          await db.update(testScenarios).set({
            request: sc.request,
            expected: sc.expected,
            dependsOn: sc.dependsOn,
            requiresState: sc.requiresState,
            producesState: sc.producesState,
            updatedAt: new Date().toISOString(),
          }).where(eq(testScenarios.id, sc.id));
          pass2PatchedIds.add(sc.id);
        }

        llmRefinedCount = llmPass.updatedScenarios.length;
        result.findings.push(...llmPass.findings);
        result.scenariosRefined += llmRefinedCount;
      }
    }

    const remainingUnresolvedRaw = unresolvedRaw.filter((r) => !pass2PatchedIds.has(r.scenarioId));
    const remainingUnresolvedFailures = unresolvedFailures.filter((f) => !pass2PatchedIds.has(f.scenarioId));

    for (const r of remainingUnresolvedRaw) {
      const respData = (r.responseData as any) || {};
      const statusCode = typeof respData.statusCode === 'number' ? respData.statusCode : null;
      const reason = extractPrimaryReason(r);
      const signature = `${statusCode ?? 'none'}|${reason}`;
      const existingCluster = clusterMap.get(signature);
      if (existingCluster) {
        existingCluster.count++;
        existingCluster.scenarioIds.push(r.scenarioId);
      } else {
        clusterMap.set(signature, {
          signature,
          statusCode,
          sampleError: reason,
          count: 1,
          scenarioIds: [r.scenarioId],
        });
      }
    }

    const unresolvedClusters = Array.from(clusterMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 25);

    return reply.send({
      success: true,
      data: {
        ...result,
        llmAttempted,
        llmRefinedCount,
        llmError,
        apiBugs,
        unresolvedCount: remainingUnresolvedRaw.length,
        unresolvedClusters,
        unresolvedFailures: remainingUnresolvedFailures,
      },
    });
  });

  // POST /api/projects/:id/environment/activate — Quick-switch active environment profile
  app.post('/:id/environment/activate', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { environment } = (request.body as { environment?: string | null }) || {};
    const project = await projectService.getById(id);
    if (!project) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Project '${id}' not found` },
      });
    }

    const cfg = ((project as any).config as Record<string, any>) || {};
    const envs: any[] = Array.isArray(cfg.environments) ? cfg.environments : [];
    let resolvedName: string | null = null;

    if (environment) {
      const match = envs.find(
        (e) => e.id === environment || e.name?.toLowerCase() === environment.toLowerCase()
      );
      if (!match) {
        return reply.status(400).send({
          success: false,
          error: { code: 'INVALID_ENVIRONMENT', message: `Environment '${environment}' is not configured` },
        });
      }
      resolvedName = match.name;
    }

    const updated = await projectService.update(id, {
      config: {
        ...cfg,
        activeEnvironment: resolvedName,
      },
    });

    return reply.send({
      success: true,
      data: maskProjectSecrets(updated),
    });
  });

  // GET /api/projects/:id/drift — Inspect OpenAPI/blueprint snapshots and breaking-change drift
  app.get('/:id/drift', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { base, target } = (request.query as { base?: string; target?: string }) || {};

    const snapshots = await db.query.blueprintSnapshots.findMany({
      where: eq(blueprintSnapshots.projectId, id),
      orderBy: [desc(blueprintSnapshots.createdAt)],
      limit: 20,
    });

    let comparedDrift: any = snapshots[0]?.driftSummary || null;
    if (base && target) {
      const baseSnap = snapshots.find((s) => s.id === base);
      const targetSnap = snapshots.find((s) => s.id === target);
      if (!baseSnap || !targetSnap) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: 'One or both snapshot IDs were not found' },
        });
      }
      comparedDrift = SpecDriftAnalyzer.diff(
        (baseSnap.blueprintData as any) || [],
        (targetSnap.blueprintData as any) || []
      );
    }

    return reply.send({
      success: true,
      data: {
        latestSnapshotId: snapshots[0]?.id || null,
        latestDrift: comparedDrift,
        snapshots: snapshots.map((s) => ({
          id: s.id,
          versionLabel: s.versionLabel,
          sourceType: s.sourceType,
          endpointsCount: s.endpointsCount,
          driftSummary: s.driftSummary,
          createdAt: s.createdAt,
        })),
      },
    });
  });

  // POST /api/projects/:id/webhooks/test — Send live test notification to configured webhook(s)
  app.post('/:id/webhooks/test', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { webhookId } = (request.body as { webhookId?: string }) || {};
    const project = await projectService.getById(id);
    if (!project) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Project '${id}' not found` },
      });
    }

    const deliveries = await dispatchProjectWebhooks(
      (project as any).config,
      'run_completed',
      {
        projectId: id,
        projectName: project.name,
        environment: (project as any).config?.activeEnvironment || 'default',
        healthScore: project.lastHealthScore ?? 100,
        passed: 1,
        failed: 0,
        skipped: 0,
        durationMs: 42,
        p95DurationMs: 42,
        summaryText: `Test alert from Qawire QA workspace "${project.name}". Webhook integration is connected and operational.`,
      },
      { targetWebhookId: webhookId, forceAllMatching: true }
    );

    return reply.send({
      success: true,
      data: {
        sent: deliveries.length,
        deliveries,
      },
    });
  });
};

