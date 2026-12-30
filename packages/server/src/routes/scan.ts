import { FastifyPluginAsync } from 'fastify';
import { db } from '../db/index.js';
import { projects } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { IngestionManager } from '@qawire/core';
import { upsertScannedBlueprint } from '../services/analysis.service.js';
import { protocolService } from '../services/protocol.service.js';
import { assertSafeTargetUrl, assertSafeWorkspacePath, SecurityGuardError } from '../services/security-guards.js';

export const scanRoutes: FastifyPluginAsync = async (app) => {
  const ingestionManager = new IngestionManager();

  // POST /api/projects/:id/scan — Ingest and discover endpoints (+ Hybrid Scan: OpenAPI + codebasePath)
  app.post<{ Params: { id: string }; Body?: { pruneStale?: boolean; codebasePath?: string } }>('/api/projects/:id/scan', async (req, reply) => {
    const { id } = req.params;
    const pruneStale = Boolean((req.body as any)?.pruneStale);
    const reqCodebasePath =
      typeof (req.body as any)?.codebasePath === 'string' && (req.body as any).codebasePath.trim()
        ? (req.body as any).codebasePath.trim()
        : undefined;
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });

    if (!project) {
      return reply.status(404).send({ success: false, error: 'Project not found' });
    }

    const existingConfig = (project.config as Record<string, any>) || {};
    const effectiveCodebasePath =
      reqCodebasePath ||
      (typeof existingConfig.codebasePath === 'string' && existingConfig.codebasePath.trim()
        ? existingConfig.codebasePath.trim()
        : undefined) ||
      (project.sourceType === 'code' ? project.sourceValue || undefined : undefined);

    if (effectiveCodebasePath) {
      assertSafeWorkspacePath(effectiveCodebasePath);
    }
    if (project.sourceType !== 'code' && project.sourceValue && /^https?:/i.test(project.sourceValue)) {
      assertSafeTargetUrl(project.sourceValue);
    }
    assertSafeTargetUrl(project.baseUrl);

    if (reqCodebasePath && reqCodebasePath !== existingConfig.codebasePath) {
      await db
        .update(projects)
        .set({
          config: { ...existingConfig, codebasePath: reqCodebasePath },
          updatedAt: new Date().toISOString(),
        })
        .where(eq(projects.id, id));
    }

    try {
      const blueprint = await ingestionManager.ingest({
        projectId: id,
        sourceType: (project.sourceType as any) || 'url',
        sourceValue: project.sourceValue || project.baseUrl,
        baseUrl: project.baseUrl,
      });

      const stats = await upsertScannedBlueprint(id, blueprint, { pruneStale });

      // Best-effort protocol discovery (bounded timeout; larger when scanning hybrid codebasePath)
      let protocolsSummary: { grpcServices: number; wsHubs: number } | undefined;
      const protoTimeoutMs = effectiveCodebasePath ? 8000 : 3500;
      try {
        const disc = await Promise.race([
          protocolService.discoverProtocols(id, {
            codebasePath: effectiveCodebasePath,
            probeGrpcReflection: true,
            insecureSkipVerify: true,
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), protoTimeoutMs)),
        ]);
        if (disc) {
          protocolsSummary = {
            grpcServices: disc.discoveredGrpcServicesCount,
            wsHubs: disc.discoveredWsHubsCount,
          };
        }
      } catch {
        // Non-blocking best-effort protocol discovery
      }

      const hybridMode = Boolean(effectiveCodebasePath && project.sourceType !== 'code');

      return reply.send({
        success: true,
        data: {
          projectId: id,
          hybridMode,
          ...(effectiveCodebasePath ? { codebasePath: effectiveCodebasePath } : {}),
          endpointsFound: blueprint.endpoints.length,
          endpointsSaved: stats.endpointsSaved,
          newEndpoints: stats.newEndpoints,
          updatedEndpoints: stats.updatedEndpoints,
          prunedEndpoints: stats.prunedEndpoints,
          fieldsDiscovered: stats.fieldsDiscovered,
          snapshotId: stats.snapshotId,
          drift: stats.drift,
          payloadDrift: stats.payloadDrift,
          ...(protocolsSummary ? { protocols: protocolsSummary } : {}),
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
      return reply.status(500).send({
        success: false,
        error: `Scanning failed: ${err.message}`,
      });
    }
  });
};
