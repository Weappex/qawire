import type { FastifyPluginAsync } from 'fastify';
import type { ProtocolType } from '@qawire/shared';
import { protocolService } from '../services/protocol.service.js';
import { LicenseRequiredError, licenseService } from '../services/license.service.js';

const PROTOCOLS_LICENSE_MSG =
  'gRPC & WebSocket/SignalR Studio requires Qawire Lifetime (one-time) or Pro Monthly/Annual (All-Access). Visit Settings → License & Plan to unlock.';

function handleServiceError(err: any, reply: any) {
  if (err instanceof LicenseRequiredError || err?.code === 'LICENSE_REQUIRED') {
    return reply.status(err?.statusCode || 402).send({
      success: false,
      error: {
        code: 'LICENSE_REQUIRED',
        message: err?.message || PROTOCOLS_LICENSE_MSG,
        feature: err?.feature,
        plan: err?.plan,
        limits: err?.limits,
      },
    });
  }
  if (err?.name === 'ZodError') {
    return reply.status(400).send({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues?.map((i: any) => `${i.path?.join('.') || 'field'}: ${i.message}`).join('; ') || err.message,
      },
    });
  }
  const isGrpcError = typeof err?.code === 'number' && err.code >= 1 && err.code <= 16;
  const rawMessage = String(err?.message || 'Protocol operation failed');
  let hint = '';
  if (isGrpcError) {
    if (/Protocol error/i.test(rawMessage)) {
      hint =
        ' (Hint: server did not speak HTTP/2 — try enabling TLS on the HTTPS port, or configure Kestrel HttpProtocols.Http2 on plaintext)';
    } else if (/UNIMPLEMENTED/i.test(rawMessage) || err.code === 12) {
      hint =
        ' (Hint: enable Server Reflection e.g. AddGrpcReflection() + MapGrpcReflectionService(), or use Paste .proto)';
    } else if (/self-signed|unable to verify|CERT|wrong version/i.test(rawMessage)) {
      hint =
        ' (Hint: for local HTTPS dev certs enable TLS + Allow Self-Signed; for plain HTTP ports disable TLS)';
    }
  }
  const statusCode = err?.statusCode || (isGrpcError ? (err.code === 3 ? 400 : 502) : 500);
  return reply.status(statusCode).send({
    success: false,
    error: {
      code: err?.code || (statusCode === 404 ? 'NOT_FOUND' : 'PROTOCOL_ERROR'),
      message: `${rawMessage}${hint}`,
    },
  });
}

export const protocolRoutes: FastifyPluginAsync = async (app) => {
  app.get<{ Params: { id: string }; Querystring: { protocol?: ProtocolType } }>(
    '/api/projects/:id/protocols/tests',
    async (req, reply) => {
      try {
        const data = await protocolService.listTests(req.params.id, req.query?.protocol);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/protocols/tests',
    async (req, reply) => {
      try {
        const data = await protocolService.createTest(req.params.id, req.body);
        return reply.status(201).send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.put<{ Params: { id: string; testId: string }; Body: unknown }>(
    '/api/projects/:id/protocols/tests/:testId',
    async (req, reply) => {
      try {
        const data = await protocolService.updateTest(req.params.id, req.params.testId, req.body);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.delete<{ Params: { id: string; testId: string } }>(
    '/api/projects/:id/protocols/tests/:testId',
    async (req, reply) => {
      try {
        await protocolService.deleteTest(req.params.id, req.params.testId);
        return reply.send({ success: true, data: { deleted: true } });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string }; Body: { testId?: string; spec?: unknown } }>(
    '/api/projects/:id/protocols/ws/run',
    async (req, reply) => {
      try {
        await licenseService.assertFeature('protocols_studio', PROTOCOLS_LICENSE_MSG);
        const data = await protocolService.runWebSocketTest(req.params.id, req.body || {});
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.get<{ Params: { id: string } }>(
    '/api/projects/:id/protocols/catalog',
    async (req, reply) => {
      try {
        const data = await protocolService.getCombinedCatalog(req.params.id);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.get<{ Params: { id: string } }>(
    '/api/projects/:id/protocols/ws/catalog',
    async (req, reply) => {
      try {
        const data = await protocolService.getWsCatalog(req.params.id);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/protocols/discover',
    async (req, reply) => {
      try {
        await licenseService.assertFeature('protocols_studio', PROTOCOLS_LICENSE_MSG);
        const data = await protocolService.discoverProtocols(req.params.id, req.body);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/protocols/generate-ai',
    async (req, reply) => {
      try {
        await licenseService.assertFeature('protocols_studio', PROTOCOLS_LICENSE_MSG);
        const data = await protocolService.generateProtocolTests(req.params.id, req.body);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.get<{ Params: { id: string } }>(
    '/api/projects/:id/protocols/grpc/catalog',
    async (req, reply) => {
      try {
        const data = await protocolService.getGrpcCatalog(req.params.id);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.delete<{ Params: { id: string } }>(
    '/api/projects/:id/protocols/grpc/catalog',
    async (req, reply) => {
      try {
        await protocolService.clearGrpcCatalog(req.params.id);
        return reply.send({ success: true, data: { cleared: true } });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string }; Body: unknown }>(
    '/api/projects/:id/protocols/grpc/inspect',
    async (req, reply) => {
      try {
        await licenseService.assertFeature('protocols_studio', PROTOCOLS_LICENSE_MSG);
        const data = await protocolService.inspectGrpcServices(req.params.id, req.body);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.post<{ Params: { id: string }; Body: { testId?: string; spec?: unknown } }>(
    '/api/projects/:id/protocols/grpc/run',
    async (req, reply) => {
      try {
        await licenseService.assertFeature('protocols_studio', PROTOCOLS_LICENSE_MSG);
        const data = await protocolService.runGrpcTest(req.params.id, req.body || {});
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );

  app.get<{ Params: { id: string }; Querystring: { protocol?: ProtocolType; limit?: string } }>(
    '/api/projects/:id/protocols/runs',
    async (req, reply) => {
      try {
        const limit = req.query?.limit ? Number(req.query.limit) : 30;
        const data = await protocolService.listRuns(req.params.id, req.query?.protocol, limit);
        return reply.send({ success: true, data });
      } catch (err) {
        return handleServiceError(err, reply);
      }
    }
  );
};
