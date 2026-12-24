import type { FastifyPluginAsync } from 'fastify';
import { ActivateLicenseRequestSchema, StartTrialRequestSchema } from '@qawire/shared';
import { licenseService } from '../services/license.service.js';

export const licenseRoutes: FastifyPluginAsync = async (app) => {
  // GET /api/license — Return active plan, entitlements, limits & trial availability
  app.get('/api/license', async (_req, reply) => {
    const status = await licenseService.getStatus();
    return reply.send({ success: true, data: status });
  });

  // POST /api/license/activate — Verify & store an offline Ed25519-signed license key
  app.post('/api/license/activate', async (req, reply) => {
    const parsed = ActivateLicenseRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        },
      });
    }

    try {
      const status = await licenseService.activateKey(parsed.data.key);
      return reply.send({ success: true, data: status });
    } catch (err: any) {
      return reply.status(err?.statusCode || 400).send({
        success: false,
        error: {
          code: err?.code || 'INVALID_LICENSE_KEY',
          message: err?.message || 'Failed to activate license key',
        },
      });
    }
  });

  // POST /api/license/trial — Start a one-time local 14-day Pro Trial
  app.post('/api/license/trial', async (req, reply) => {
    const parsed = StartTrialRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues.map((i) => i.message).join('; '),
        },
      });
    }

    try {
      const status = await licenseService.startLocalTrial(
        parsed.data.email,
        parsed.data.organization
      );
      return reply.status(201).send({ success: true, data: status });
    } catch (err: any) {
      return reply.status(err?.statusCode || 409).send({
        success: false,
        error: {
          code: err?.code || 'TRIAL_ERROR',
          message: err?.message || 'Failed to start Pro Trial',
        },
      });
    }
  });

  // DELETE /api/license — Remove stored license key (reverts to trial or Community)
  app.delete('/api/license', async (_req, reply) => {
    const status = await licenseService.clearKey();
    return reply.send({ success: true, data: status });
  });
};
