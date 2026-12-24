import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  businessFlows,
  endpoints,
  fields,
  flowSteps,
  frontendGuides,
  projects,
  testResults,
  testRuns,
  testScenarios,
  validationRules,
} from '../db/schema.js';
import {
  FrontendGuideAgent,
  FrontendGuideBuilder,
  FrontendGuideWriter,
  LLMClient,
  retargetGuideStack,
} from '@qawire/core';
import type {
  Field,
  FrontendGuide,
  FrontendGuideSummary,
  FrontendTargetStack,
  GenerateFrontendGuideInput,
  ValidationRule,
} from '@qawire/shared';
import { getActiveLLMConfig } from './analysis.service.js';

const guideBuilder = new FrontendGuideBuilder();

export class FrontendGuideService {
  /**
   * Generate, optionally AI-enrich, and persist a Frontend Implementation Guide
   * grounded in the selected (or latest completed) TestRun for a project.
   */
  async generateForProject(
    projectId: string,
    options: Partial<GenerateFrontendGuideInput> = {}
  ): Promise<FrontendGuide | null> {
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
    });
    if (!project) return null;

    let selectedRun: any = null;
    if (options.runId) {
      selectedRun = await db.query.testRuns.findFirst({
        where: and(eq(testRuns.id, options.runId), eq(testRuns.projectId, projectId)),
      });
    } else {
      const completedRuns = await db.query.testRuns.findMany({
        where: and(eq(testRuns.projectId, projectId), eq(testRuns.status, 'completed')),
        orderBy: [desc(testRuns.createdAt)],
        limit: 1,
      });
      selectedRun = completedRuns[0] || null;
      if (!selectedRun) {
        const anyRuns = await db.query.testRuns.findMany({
          where: eq(testRuns.projectId, projectId),
          orderBy: [desc(testRuns.createdAt)],
          limit: 1,
        });
        selectedRun = anyRuns[0] || null;
      }
    }

    const [projectEndpoints, projectFlows, projectScenarios, rawResults] = await Promise.all([
      db.query.endpoints.findMany({ where: eq(endpoints.projectId, projectId) }),
      db.query.businessFlows.findMany({ where: eq(businessFlows.projectId, projectId) }),
      db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, projectId) }),
      selectedRun
        ? db.query.testResults.findMany({ where: eq(testResults.runId, selectedRun.id) })
        : Promise.resolve([]),
    ]);

    const endpointIds = projectEndpoints.map((e) => e.id);
    const flowIds = projectFlows.map((f) => f.id);

    const [allFields, allRules, allSteps] = await Promise.all([
      endpointIds.length > 0
        ? db.query.fields.findMany({ where: inArray(fields.endpointId, endpointIds) })
        : Promise.resolve([]),
      endpointIds.length > 0
        ? db.query.validationRules.findMany({ where: inArray(validationRules.endpointId, endpointIds) })
        : Promise.resolve([]),
      flowIds.length > 0
        ? db.query.flowSteps.findMany({ where: inArray(flowSteps.flowId, flowIds) })
        : Promise.resolve([]),
    ]);

    const fieldsByEndpoint = new Map<string, Field[]>();
    for (const f of allFields) {
      const list = fieldsByEndpoint.get(f.endpointId) || [];
      list.push(f as unknown as Field);
      fieldsByEndpoint.set(f.endpointId, list);
    }

    const validationsByEndpoint = new Map<string, ValidationRule[]>();
    for (const r of allRules) {
      const list = validationsByEndpoint.get(r.endpointId) || [];
      list.push(r as unknown as ValidationRule);
      validationsByEndpoint.set(r.endpointId, list);
    }

    const stepsByFlow = new Map<string, any[]>();
    for (const st of allSteps) {
      const list = stepsByFlow.get(st.flowId) || [];
      list.push({
        ...st,
        order: st.stepOrder,
      });
      stepsByFlow.set(st.flowId, list);
    }

    const normalizedFlows = projectFlows.map((f) => ({
      ...(f as any),
      steps: (stepsByFlow.get(f.id) || []).sort((a, b) => a.order - b.order),
    }));

    const normalizedResults = rawResults.map((r) => ({
      ...r,
      request: r.requestData as any,
      response: r.responseData as any,
      assertions: (r.assertionsData as any[]) || [],
      error: r.errorData as any,
    }));

    let guide = guideBuilder.build({
      project: project as any,
      run: selectedRun as any,
      endpoints: projectEndpoints as any,
      fieldsByEndpoint,
      validationsByEndpoint,
      flows: normalizedFlows,
      scenarios: projectScenarios as any,
      results: normalizedResults as any,
      options: {
        targetStack: options.targetStack || 'agnostic',
        language: options.language || 'bilingual',
        controllerFilter: options.controllerFilter,
      },
    });

    if (options.useAi) {
      const llmConfig = await getActiveLLMConfig();
      const agent = new FrontendGuideAgent(new LLMClient(llmConfig));
      const enriched = await agent.enrich(guide);
      guide = enriched.guide;
    }

    await db.insert(frontendGuides).values({
      id: guide.id,
      projectId,
      runId: guide.runId,
      targetStack: guide.targetStack,
      generationMode: guide.generationMode,
      language: guide.language,
      screenCount: guide.summary.totalScreens,
      readyEndpoints: guide.summary.verifiedEndpoints,
      blockedEndpoints: guide.summary.blockedEndpoints,
      guideData: guide as any,
      aiPrompt: guide.aiCodingPrompt,
      generatedAt: guide.generatedAt,
    });

    return guide;
  }

  async listByProject(projectId: string): Promise<FrontendGuideSummary[]> {
    const rows = await db.query.frontendGuides.findMany({
      where: eq(frontendGuides.projectId, projectId),
      orderBy: [desc(frontendGuides.generatedAt)],
    });

    return rows.map((row) => ({
      id: row.id,
      projectId: row.projectId,
      runId: row.runId ?? null,
      targetStack: row.targetStack as FrontendTargetStack,
      generationMode: row.generationMode as 'deterministic' | 'hybrid_ai',
      language: row.language as any,
      screenCount: row.screenCount,
      readyEndpoints: row.readyEndpoints,
      blockedEndpoints: row.blockedEndpoints,
      generatedAt: row.generatedAt,
    }));
  }

  async getLatest(projectId: string): Promise<FrontendGuide | null> {
    const row = await db.query.frontendGuides.findFirst({
      where: eq(frontendGuides.projectId, projectId),
      orderBy: [desc(frontendGuides.generatedAt)],
    });
    return row ? (row.guideData as FrontendGuide) : null;
  }

  async getById(projectId: string, guideId: string): Promise<FrontendGuide | null> {
    const row = await db.query.frontendGuides.findFirst({
      where: and(eq(frontendGuides.id, guideId), eq(frontendGuides.projectId, projectId)),
    });
    return row ? (row.guideData as FrontendGuide) : null;
  }

  async buildExportPayload(
    projectId: string,
    guideId: string,
    format: 'html' | 'markdown' | 'json',
    stackOverride?: FrontendTargetStack
  ): Promise<{ body: string; contentType: string; filename: string } | null> {
    const baseGuide = await this.getById(projectId, guideId);
    if (!baseGuide) return null;

    const guide = stackOverride ? retargetGuideStack(baseGuide, stackOverride) : baseGuide;
    const safeSlug = (guide.projectName || projectId).replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase();

    if (format === 'json') {
      return {
        body: FrontendGuideWriter.renderJson(guide),
        contentType: 'application/json; charset=utf-8',
        filename: `${safeSlug}-frontend-guide-${guide.targetStack}.json`,
      };
    }

    if (format === 'markdown') {
      return {
        body: FrontendGuideWriter.renderMarkdown(guide),
        contentType: 'text/markdown; charset=utf-8',
        filename: `${safeSlug}-frontend-guide-${guide.targetStack}.md`,
      };
    }

    return {
      body: FrontendGuideWriter.renderHtml(guide),
      contentType: 'text/html; charset=utf-8',
      filename: `${safeSlug}-frontend-guide-${guide.targetStack}.html`,
    };
  }

  async deleteById(projectId: string, guideId: string): Promise<boolean> {
    const existing = await db.query.frontendGuides.findFirst({
      where: and(eq(frontendGuides.id, guideId), eq(frontendGuides.projectId, projectId)),
    });
    if (!existing) return false;

    await db
      .delete(frontendGuides)
      .where(and(eq(frontendGuides.id, guideId), eq(frontendGuides.projectId, projectId)));
    return true;
  }
}

export const frontendGuideService = new FrontendGuideService();
