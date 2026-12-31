import { FastifyPluginAsync } from 'fastify';
import {
  FrontendGuideExportQuerySchema,
  GenerateFrontendGuideSchema,
} from '@qawire/shared';
import { frontendGuideService } from '../services/frontend-guide.service.js';
import { licenseService } from '../services/license.service.js';

const FRONTEND_GUIDE_LICENSE_MSG =
  'Post-Test Frontend Integration Guide & Live Prototype requires Qawire Pro Monthly/Annual (All-Access) or a 14-day Pro Trial. Visit Settings → License & Plan to unlock.';

export const frontendGuideRoutes: FastifyPluginAsync = async (app) => {
  // POST /api/projects/:id/frontend-guide — Generate & persist a Frontend Implementation Guide
  app.post<{ Params: { id: string } }>(
    '/api/projects/:id/frontend-guide',
    async (req, reply) => {
      try {
        await licenseService.assertFeature('frontend_guide', FRONTEND_GUIDE_LICENSE_MSG);
      } catch (err: any) {
        return reply.status(err?.statusCode || 402).send({
          success: false,
          error: {
            code: err?.code || 'LICENSE_REQUIRED',
            message: err?.message || FRONTEND_GUIDE_LICENSE_MSG,
            feature: err?.feature,
            plan: err?.plan,
          },
        });
      }

      const parsed = GenerateFrontendGuideSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return reply.status(400).send({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
          },
        });
      }

      const guide = await frontendGuideService.generateForProject(req.params.id, parsed.data);
      if (!guide) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: `Project '${req.params.id}' not found` },
        });
      }

      return reply.status(201).send({ success: true, data: guide });
    }
  );

  // GET /api/projects/:id/frontend-guide — List saved guides or fetch latest (?latest=true)
  app.get<{ Params: { id: string }; Querystring: { latest?: string } }>(
    '/api/projects/:id/frontend-guide',
    async (req, reply) => {
      const { id } = req.params;
      if (req.query.latest === 'true') {
        const latest = await frontendGuideService.getLatest(id);
        return reply.send({ success: true, data: latest });
      }
      const list = await frontendGuideService.listByProject(id);
      return reply.send({ success: true, data: list });
    }
  );

  // GET /api/projects/:id/frontend-guide/:gid — Fetch a persisted FrontendGuide by ID
  app.get<{ Params: { id: string; gid: string } }>(
    '/api/projects/:id/frontend-guide/:gid',
    async (req, reply) => {
      const { id, gid } = req.params;
      const guide = await frontendGuideService.getById(id, gid);
      if (!guide) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: `Frontend guide '${gid}' not found for project '${id}'` },
        });
      }
      return reply.send({ success: true, data: guide });
    }
  );

  // GET /api/projects/:id/frontend-guide/:gid/export?format=html|markdown|json&stack=agnostic|nextjs|flutter|vue
  app.get<{ Params: { id: string; gid: string }; Querystring: { format?: string; stack?: string } }>(
    '/api/projects/:id/frontend-guide/:gid/export',
    async (req, reply) => {
      try {
        await licenseService.assertFeature('frontend_guide', FRONTEND_GUIDE_LICENSE_MSG);
      } catch (err: any) {
        return reply.status(err?.statusCode || 402).send({
          success: false,
          error: {
            code: err?.code || 'LICENSE_REQUIRED',
            message: err?.message || FRONTEND_GUIDE_LICENSE_MSG,
            feature: err?.feature,
            plan: err?.plan,
          },
        });
      }

      const parsed = FrontendGuideExportQuerySchema.safeParse({
        format: req.query.format || 'html',
        stack: req.query.stack || undefined,
      });

      if (!parsed.success) {
        return reply.status(400).send({
          success: false,
          error: {
            code: 'VALIDATION_ERROR',
            message: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '),
          },
        });
      }

      const exported = await frontendGuideService.buildExportPayload(
        req.params.id,
        req.params.gid,
        parsed.data.format,
        parsed.data.stack
      );

      if (!exported) {
        return reply.status(404).send({
          success: false,
          error: {
            code: 'NOT_FOUND',
            message: `Frontend guide '${req.params.gid}' not found for project '${req.params.id}'`,
          },
        });
      }

      reply.header('Content-Type', exported.contentType);
      if (parsed.data.format !== 'html') {
        reply.header('Content-Disposition', `attachment; filename="${exported.filename}"`);
      }
      return reply.send(exported.body);
    }
  );

  // DELETE /api/projects/:id/frontend-guide/:gid
  app.delete<{ Params: { id: string; gid: string } }>(
    '/api/projects/:id/frontend-guide/:gid',
    async (req, reply) => {
      const deleted = await frontendGuideService.deleteById(req.params.id, req.params.gid);
      if (!deleted) {
        return reply.status(404).send({
          success: false,
          error: {
            code: 'NOT_FOUND',
            message: `Frontend guide '${req.params.gid}' not found for project '${req.params.id}'`,
          },
        });
      }
      return reply.send({ success: true, data: { deleted: true } });
    }
  );
};
