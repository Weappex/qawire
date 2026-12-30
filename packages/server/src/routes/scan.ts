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

  // POST /api/projects/:id/scan — Ingest and discover endpoints (+ auto-discover gRPC & WS/SignalR protocols)
  app.post<{ Params: { id: string } }>('/api/projects/:id/scan', async (req, reply) => {
    const { id } = req.params;
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, id),
    });

    if (!project) {
      return reply.status(404).send({ success: false, error: 'Project not found' });
    }

    if (project.sourceType === 'code' && project.sourceValue) {
      assertSafeWorkspacePath(project.sourceValue);
    } else if (project.sourceValue && /^https?:/i.test(project.sourceValue)) {
      assertSafeTargetUrl(project.sourceValue);
    }
    assertSafeTargetUrl(project.baseUrl);

    try {
      const blueprint = await ingestionManager.ingest({
        projectId: id,
        sourceType: (project.sourceType as any) || 'url',
        sourceValue: project.sourceValue || project.baseUrl,
        baseUrl: project.baseUrl,
      });

      const stats = await upsertScannedBlueprint(id, blueprint);

      // Best-effort protocol discovery (bounded by 3.5s so REST scans never block)
      let protocolsSummary: { grpcServices: number; wsHubs: number } | undefined;
      try {
        const disc = await Promise.race([
          protocolService.discoverProtocols(id, {
            codebasePath: project.sourceType === 'code' ? project.sourceValue || undefined : undefined,
            probeGrpcReflection: true,
            insecureSkipVerify: true,
          }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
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

      return reply.send({
        success: true,
        data: {
          projectId: id,
          endpointsFound: blueprint.endpoints.length,
          endpointsSaved: stats.endpointsSaved,
          newEndpoints: stats.newEndpoints,
          updatedEndpoints: stats.updatedEndpoints,
          fieldsDiscovered: stats.fieldsDiscovered,
          snapshotId: stats.snapshotId,
          drift: stats.drift,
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
