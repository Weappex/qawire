import { FastifyPluginAsync } from 'fastify';
import { reportService } from '../services/report.service.js';
import { licenseService } from '../services/license.service.js';

export const reportRoutes: FastifyPluginAsync = async (app) => {
  // GET /api/projects/:id/reports — List persisted reports for a project
  app.get<{ Params: { id: string } }>('/api/projects/:id/reports', async (req, reply) => {
    const { id } = req.params;
    const list = await reportService.listByProject(id);
    return reply.send({ success: true, data: list });
  });

  // GET /api/projects/:id/reports/executive — Unified print-ready Executive HTML/PDF Audit Report (Pro / Trial)
  app.get<{
    Params: { id: string };
    Querystring: { clientName?: string; auditorName?: string; reportTitle?: string; accentColor?: string; download?: string };
  }>('/api/projects/:id/reports/executive', async (req, reply) => {
    try {
      await licenseService.assertFeature(
        'executive_audit_report',
        'Executive Audit Report (HTML / Print-PDF) requires Qawire Pro Monthly/Annual (All-Access), Team, Enterprise, or an active 14-day Pro Trial. Visit Settings → License & Plan to unlock.'
      );
    } catch (err: any) {
      return reply.status(err?.statusCode || 402).send({
        success: false,
        error: {
          code: err?.code || 'LICENSE_REQUIRED',
          message: err?.message,
          feature: err?.feature,
          plan: err?.plan,
        },
      });
    }

    const exported = await reportService.buildExecutiveAuditHtml(req.params.id, {
      clientName: req.query.clientName,
      auditorName: req.query.auditorName,
      reportTitle: req.query.reportTitle,
      accentColor: req.query.accentColor,
    });

    if (!exported) {
      return reply.status(404).send({
        success: false,
        error: { code: 'NOT_FOUND', message: `Project '${req.params.id}' not found` },
      });
    }

    reply.header('Content-Type', 'text/html; charset=utf-8');
    if (req.query.download === 'true') {
      reply.header('Content-Disposition', `attachment; filename="${exported.filename}"`);
    }
    return reply.send(exported.body);
  });

  // GET /api/projects/:id/reports/:rid — Get single persisted report (by reportId or runId)
  app.get<{ Params: { id: string; rid: string } }>(
    '/api/projects/:id/reports/:rid',
    async (req, reply) => {
      const { id, rid } = req.params;
      const report = await reportService.getById(id, rid);
      if (!report) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: `Report '${rid}' not found for project '${id}'` },
        });
      }
      return reply.send({ success: true, data: report });
    }
  );

  // GET /api/projects/:id/reports/:rid/export?format=html|markdown|json|junit
  app.get<{ Params: { id: string; rid: string }; Querystring: { format?: string } }>(
    '/api/projects/:id/reports/:rid/export',
    async (req, reply) => {
      const { id, rid } = req.params;
      const format = req.query.format || 'html';
      const fmtLower = format.toLowerCase();

      if (fmtLower === 'junit' || fmtLower === 'xml') {
        try {
          await licenseService.assertFeature(
            'ci_junit_gate',
            'CI/CD JUnit XML export requires Qawire Pro Monthly/Annual (All-Access), Team, Enterprise, or an active 14-day Pro Trial. Visit Settings → License & Plan to unlock.'
          );
        } catch (err: any) {
          return reply.status(err?.statusCode || 402).send({
            success: false,
            error: {
              code: err?.code || 'LICENSE_REQUIRED',
              message: err?.message,
              feature: err?.feature,
              plan: err?.plan,
            },
          });
        }
      }

      const exported = await reportService.buildExportPayload(id, rid, format);

      if (!exported) {
        return reply.status(404).send({
          success: false,
          error: { code: 'NOT_FOUND', message: `Report '${rid}' not found for project '${id}'` },
        });
      }

      reply.header('Content-Type', exported.contentType);
      if (fmtLower !== 'html') {
        reply.header('Content-Disposition', `attachment; filename="${exported.filename}"`);
      }
      return reply.send(exported.body);
    }
  );
};

