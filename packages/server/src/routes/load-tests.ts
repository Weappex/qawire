import type { FastifyPluginAsync } from 'fastify';
import { loadTestService } from '../services/load-test.service.js';

function handleLoadError(err: any, reply: any) {
  if (err?.name === 'ZodError') {
    return reply.status(400).send({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues?.map((i: any) => `${i.path?.join('.') || 'field'}: ${i.message}`).join('; ') || err.message,
      },
    });
  }
  const statusCode = err?.statusCode || 500;
  return reply.status(statusCode).send({
    success: false,
    error: {
      code: err?.code || (statusCode === 404 ? 'NOT_FOUND' : 'LOAD_TEST_ERROR'),
      message: err?.message || 'Load test operation failed',
      ...(err?.feature ? { feature: err.feature } : {}),
      ...(err?.plan ? { plan: err.plan } : {}),
      ...(err?.limits ? { limits: err.limits } : {}),
    },
  });
}

export const loadTestRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Params: { id: string } }>(
    '/api/projects/:id/load-tests/profiles',
    async (req, reply) => {
      try {
        const data = await loadTestService.listProfiles(req.params.id);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleLoadError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/load-tests/profiles',
    async (req, reply) => {
      try {
        const data = await loadTestService.createProfile(req.params.id, req.body);
        return reply.status(201).send({ success: true, data });
      } catch (err) {
        return handleLoadError(err, reply);
      }
    }
  );

  app.put<{ Params: { id: string; profileId: string }; Body: unknown }>(
    '/api/projects/:id/load-tests/profiles/:profileId',
    async (req, reply) => {
      try {
        const data = await loadTestService.updateProfile(req.params.id, req.params.profileId, req.body);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleLoadError(err, reply);
      }
    }
  );

  app.delete<{ Params: { id: string; profileId: string } }>(
    '/api/projects/:id/load-tests/profiles/:profileId',
    async (req, reply) => {
      try {
        await loadTestService.deleteProfile(req.params.id, req.params.profileId);
        return reply.send({ success: true, data: { deleted: true } });
      } catch (err) {
        return handleLoadError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/load-tests/run',
    async (req, reply) => {
      try {
        const data = await loadTestService.startLoadRun(req.params.id, req.body || {});
        return reply.status(202).send({ success: true, data });
      } catch (err) {
        return handleLoadError(err, reply);
      }
    }
  );

  app.get<{ Params: { id: string }; Querystring: { limit?: string } }>(
    '/api/projects/:id/load-tests/runs',
    async (req, reply) => {
      try {
        const limit = req.query?.limit ? Number(req.query.limit) : 30;
        const data = await loadTestService.listRuns(req.params.id, limit);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleLoadError(err, reply);
      }
    }
  );

  app.get<{ Params: { id: string; runId: string } }>(
    '/api/projects/:id/load-tests/runs/:runId',
    async (req, reply) => {
      try {
        const data = await loadTestService.getRun(req.params.id, req.params.runId);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleLoadError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string; runId: string } }>(
    '/api/projects/:id/load-tests/runs/:runId/cancel',
    async (req, reply) => {
      try {
        const data = await loadTestService.cancelLoadRun(req.params.id, req.params.runId);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleLoadError(err, reply);
      }
    }
  );

  // SSE 1Hz telemetry stream
  app.get<{ Params: { id: string; runId: string } }>(
    '/api/projects/:id/load-tests/runs/:runId/stream',
    async (req, reply) => {
      try {
        const run = await loadTestService.getRun(req.params.id, req.params.runId);

        reply.hijack();
        reply.raw.setHeader('Content-Type', 'text/event-stream');
        reply.raw.setHeader('Cache-Control', 'no-cache, no-transform');
        reply.raw.setHeader('Connection', 'keep-alive');
        reply.raw.setHeader('X-Accel-Buffering', 'no');
        if (req.headers.origin) {
          reply.raw.setHeader('Access-Control-Allow-Origin', req.headers.origin);
          reply.raw.setHeader('Access-Control-Allow-Credentials', 'true');
        }
        reply.raw.flushHeaders();

        const sendEvent = (event: string, data: any) => {
          if (reply.raw.writableEnded) return;
          reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };

        // If already finished in DB, replay ticks + terminal event and close cleanly
        if (run.status !== 'running') {
          for (const tick of run.timeseries) {
            sendEvent('tick', tick);
          }
          sendEvent(run.status, {
            runId: run.id,
            status: run.status,
            summary: run.summary,
            completedAt: run.completedAt,
          });
          reply.raw.end();
          return;
        }

        let unsubscribed = false;
        let unsubscribe: (() => void) | null = null;
        const cleanup = () => {
          if (unsubscribed) return;
          unsubscribed = true;
          unsubscribe?.();
        };

        req.raw.on('close', cleanup);

        unsubscribe = loadTestService.subscribeToRun(run.id, (event, data) => {
          sendEvent(event, data);
          if (event === 'completed' || event === 'cancelled' || event === 'failed') {
            cleanup();
            if (!reply.raw.writableEnded) reply.raw.end();
          }
        });

        // Race condition guard: run finished between getRun() and subscribeToRun()
        if (!unsubscribe) {
          const refreshed = await loadTestService.getRun(req.params.id, req.params.runId);
          for (const tick of refreshed.timeseries) {
            sendEvent('tick', tick);
          }
          sendEvent(refreshed.status, {
            runId: refreshed.id,
            status: refreshed.status,
            summary: refreshed.summary,
            completedAt: refreshed.completedAt,
          });
          if (!reply.raw.writableEnded) reply.raw.end();
        }
      } catch (err) {
        if (!reply.sent && !reply.raw.headersSent) {
          return handleLoadError(err, reply);
        }
        if (!reply.raw.writableEnded) reply.raw.end();
      }
    }
  );
};
