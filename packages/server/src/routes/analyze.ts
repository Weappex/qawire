import { FastifyPluginAsync } from 'fastify';
import { db } from '../db/index.js';
import { projects } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { AgentOrchestrator } from '@qawire/core';
import { resolveControllerName } from '@qawire/shared';
import {
  getActiveLLMConfig,
  buildProjectBlueprint,
  replaceProjectAnalysisSafely,
} from '../services/analysis.service.js';

export const analyzeRoutes: FastifyPluginAsync = async (app) => {
  // POST /api/projects/:id/analyze — Run analysis, build flows, and generate test scenarios
  app.post<{
    Params: { id: string };
    Body?: {
      probeLive?: boolean;
      useAi?: boolean;
      preserveExisting?: boolean;
      controllerFilter?: string[];
      endpointFilter?: string;
    };
  }>(
    '/api/projects/:id/analyze',
    async (req, reply) => {
      const { id } = req.params;
      const project = await db.query.projects.findFirst({
        where: eq(projects.id, id),
      });

      if (!project) {
        return reply.status(404).send({ success: false, error: 'Project not found' });
      }

      const { blueprint, endpointCount } = await buildProjectBlueprint(project);

      if (endpointCount === 0) {
        return reply.status(400).send({
          success: false,
          error: 'No endpoints found for project. Run /api/projects/:id/scan first.',
        });
      }

      const normalizeCtrl = (v: string) =>
        String(v || '').trim().toLowerCase().replace(/controller$/i, '');

      const controllerFilters = Array.isArray(req.body?.controllerFilter)
        ? req.body!.controllerFilter.map(normalizeCtrl).filter(Boolean)
        : [];
      const endpointFilter = req.body?.endpointFilter
        ? String(req.body.endpointFilter).trim().toLowerCase()
        : '';

      const getEndpointCtrlTokens = (ep: (typeof blueprint.endpoints)[number]): string[] => {
        const tokens = new Set<string>();
        const resolvedCtrl = normalizeCtrl(resolveControllerName(ep as any));
        if (resolvedCtrl) tokens.add(resolvedCtrl);
        if (Array.isArray(ep.tags)) {
          for (const t of ep.tags) {
            const norm = normalizeCtrl(String(t));
            if (norm) tokens.add(norm);
          }
        }
        return Array.from(tokens);
      };

      const matchesEndpointFilter = (ep: (typeof blueprint.endpoints)[number]): boolean => {
        if (!endpointFilter) return true;
        const haystacks = [
          ep.path.toLowerCase(),
          (ep.summary || '').toLowerCase(),
          ...(Array.isArray(ep.tags) ? ep.tags.map((t) => String(t).toLowerCase()) : []),
        ];
        return haystacks.some((h) => h.includes(endpointFilter));
      };

      let scopedEndpoints = blueprint.endpoints;
      if (controllerFilters.length > 0) {
        const exactMatches = blueprint.endpoints.filter((ep) => {
          const ctrlTokens = getEndpointCtrlTokens(ep);
          return ctrlTokens.some((t) => controllerFilters.includes(t));
        });
        scopedEndpoints =
          exactMatches.length > 0
            ? exactMatches
            : blueprint.endpoints.filter((ep) => {
                const ctrlTokens = getEndpointCtrlTokens(ep);
                return controllerFilters.some((cf) =>
                  ctrlTokens.some((t) => t.includes(cf))
                );
              });
      }
      scopedEndpoints = scopedEndpoints.filter(matchesEndpointFilter);

      if (scopedEndpoints.length === 0) {
        return reply.status(400).send({
          success: false,
          error: 'No endpoints matched the supplied controllerFilter/endpointFilter.',
        });
      }

      const targetBlueprint =
        scopedEndpoints.length === blueprint.endpoints.length
          ? blueprint
          : { ...blueprint, endpoints: scopedEndpoints };

      try {
        const useAi = req.body?.useAi ?? true;
        const probeLive = req.body?.probeLive ?? false;
        const llmConfig = useAi ? await getActiveLLMConfig() : {};
        const orchestrator = new AgentOrchestrator(llmConfig);

        const result = await orchestrator.processBlueprint(id, targetBlueprint, {
          domain: (project.domain as any) || 'ecommerce',
          probeLive,
          useAi,
        });

        // Replace auto-generated analysis or merge/preserve existing when requested
        const { savedFlows, savedScenarios, activeScenarioCount } =
          await replaceProjectAnalysisSafely(id, result, {
            preserveExisting: req.body?.preserveExisting === true,
          });

        // Update Project metadata
        await db
          .update(projects)
          .set({
            status: 'ready',
            scenarioCount: activeScenarioCount,
            updatedAt: new Date().toISOString(),
          })
          .where(eq(projects.id, id));

        return reply.send({
          success: true,
          data: {
            projectId: id,
            analysisMode: useAi ? 'ai' : 'deterministic',
            endpointsAnalyzed: targetBlueprint.endpoints.length,
            flowsGenerated: savedFlows,
            scenariosGenerated: savedScenarios,
            activeScenarios: activeScenarioCount,
            resourceGroups: result.groups.map((g) => ({
              name: g.name,
              endpointCount: g.endpoints.length,
            })),
            probedValidationsCount: result.probedValidations?.length || 0,
          },
        });
      } catch (err: any) {
        req.log.error(err);
        return reply.status(500).send({
          success: false,
          error: `Analysis failed: ${err.message || 'Unknown error'}`,
        });
      }
    }
  );
};
