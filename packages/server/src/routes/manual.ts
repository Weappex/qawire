import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { db } from '../db/index.js';
import { projects, manualRequests } from '../db/schema.js';
import { eq, desc } from 'drizzle-orm';
import { ExecutionStateMachine, HttpClient } from '@qawire/core';
import { createId } from '@qawire/shared';
import { resolveEffectiveExecutionContext } from '../services/environment.service.js';
import { resolveLoadHttpTargetUrl, resolveProjectAuthAndState } from '../services/execution-context-helper.js';
import { isMaskedSecret } from '../services/secrets.js';
import { assertSafeTargetUrl } from '../services/security-guards.js';

export const manualRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  const httpClient = new HttpClient();

  app.post('/send', async (request, reply) => {
    const { projectId, method, url, headers = {}, body, env } = request.body as {
      projectId?: string;
      method: string;
      url: string;
      headers?: Record<string, string>;
      body?: any;
      env?: string;
    };

    if (!url) {
      return reply.status(400).send({
        success: false,
        error: { code: 'VALIDATION_ERROR', message: 'URL is required' },
      });
    }

    const upperMethod = (method || 'GET').toUpperCase();
    let stateMachine = new ExecutionStateMachine();
    let currentProject: any = null;
    let resolvedUrl = stateMachine.interpolate(url);
    let resolvedHeaders: Record<string, string> = {};

    // Strip masked placeholder Authorization headers (e.g. "Bearer ••••1234") so real project auth can resolve
    const cleanIncomingHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers || {})) {
      if (k.toLowerCase() === 'authorization' && typeof v === 'string') {
        const rawTok = v.replace(/^Bearer\s+/i, '').trim();
        if (isMaskedSecret(rawTok) || isMaskedSecret(v.trim())) {
          continue;
        }
      }
      cleanIncomingHeaders[k] = v;
    }

    if (projectId) {
      currentProject = await db.query.projects.findFirst({
        where: eq(projects.id, projectId),
      });

      if (currentProject) {
        const effectiveCtx = resolveEffectiveExecutionContext(currentProject, env);
        const envelope = await resolveProjectAuthAndState(effectiveCtx, {
          extraHeaders: cleanIncomingHeaders,
          probeUrls: [url],
        });
        stateMachine = envelope.stateMachine;
        resolvedHeaders = envelope.headers;
        resolvedUrl = resolveLoadHttpTargetUrl(
          url,
          upperMethod,
          effectiveCtx.baseUrl,
          stateMachine,
          envelope.queryParams
        );
      } else {
        resolvedHeaders = stateMachine.interpolateObject(cleanIncomingHeaders);
      }
    } else {
      resolvedHeaders = stateMachine.interpolateObject(cleanIncomingHeaders);
    }

    // Auto-inject Bearer token if not explicitly supplied and not already resolved
    const activeToken = stateMachine.getVariable('AUTH_TOKEN');
    if (
      activeToken &&
      typeof activeToken === 'string' &&
      !isMaskedSecret(activeToken) &&
      !resolvedHeaders['Authorization'] &&
      !resolvedHeaders['authorization']
    ) {
      resolvedHeaders['Authorization'] = `Bearer ${activeToken}`;
    }

    let parsedBodyToSend = body;
    if (typeof body === 'string') {
      try {
        const parsed = JSON.parse(body);
        parsedBodyToSend = stateMachine.interpolateObject(parsed);
      } catch {
        parsedBodyToSend = stateMachine.interpolate(body);
      }
    } else if (body && typeof body === 'object') {
      parsedBodyToSend = stateMachine.interpolateObject(body);
    }

    assertSafeTargetUrl(resolvedUrl);

    const res = await httpClient.request({
      url: resolvedUrl,
      method: upperMethod,
      headers: resolvedHeaders,
      body: parsedBodyToSend,
      timeoutMs: 30000,
    });

    if (res.isError && res.statusCode === 0) {
      return reply.status(502).send({
        success: false,
        error: {
          code: 'PROXY_ERROR',
          message: res.errorMessage || 'Failed to reach target API',
          duration: res.durationMs,
        },
      });
    }

    // Automatically capture tokens or IDs from response into state
    if (typeof res.body === 'object' && res.body !== null) {
      stateMachine.extractFromResponse(res.body, [], { method: upperMethod, url: resolvedUrl });
    }

    // If project was loaded, update its persistent variables
    if (currentProject && projectId) {
      const updatedVars = stateMachine.getAllVariables();
      const existingConfig = currentProject.config || {};
      const existingAuthConfig = currentProject.authConfig || {};

      if (updatedVars['AUTH_TOKEN'] && existingAuthConfig.type === 'bearer' && !existingAuthConfig.token) {
        existingAuthConfig.token = updatedVars['AUTH_TOKEN'];
      }

      await db
        .update(projects)
        .set({
          config: { ...existingConfig, variables: updatedVars },
          authConfig: existingAuthConfig,
          updatedAt: new Date().toISOString(),
        })
        .where(eq(projects.id, projectId));
    }

    // Record in manual request history if projectId is associated
    if (projectId) {
      try {
        await db.insert(manualRequests).values({
          id: createId('req'),
          projectId,
          method: upperMethod,
          url: resolvedUrl,
          headers: resolvedHeaders,
          body: typeof parsedBodyToSend === 'string' ? parsedBodyToSend : JSON.stringify(parsedBodyToSend),
          responseData: {
            statusCode: res.statusCode,
            statusText: res.statusText,
            headers: res.headers,
            body: res.body,
            duration: res.durationMs,
          },
          sentAt: new Date().toISOString(),
        });
      } catch (logErr) {
        app.log.warn(`Failed to save manual request history: ${logErr}`);
      }
    }

    return reply.send({
      success: true,
      data: {
        statusCode: res.statusCode,
        statusText: res.statusText,
        headers: res.headers,
        body: res.body,
        duration: res.durationMs,
        bodySize: res.bodySizeBytes,
        resolvedUrl,
        variables: stateMachine.getAllVariables(),
      },
    });
  });

  // GET /api/manual/history — Get manual request history
  app.get<{ Querystring: { projectId?: string; limit?: string; offset?: string } }>(
    '/history',
    async (request, reply) => {
      const { projectId, limit = '50', offset = '0' } = request.query;
      const history = await db.query.manualRequests.findMany({
        where: projectId ? eq(manualRequests.projectId, projectId) : undefined,
        orderBy: [desc(manualRequests.sentAt)],
        limit: Math.min(parseInt(limit, 10) || 50, 100),
        offset: parseInt(offset, 10) || 0,
      });

      return reply.send({
        success: true,
        data: history,
      });
    }
  );

  // DELETE /api/manual/history/:id — Delete single history item
  app.delete<{ Params: { id: string } }>('/history/:id', async (request, reply) => {
    const { id } = request.params;
    await db.delete(manualRequests).where(eq(manualRequests.id, id));
    return reply.send({ success: true });
  });

  // DELETE /api/manual/history — Clear history
  app.delete<{ Querystring: { projectId?: string } }>('/history', async (request, reply) => {
    const { projectId } = request.query;
    if (projectId) {
      await db.delete(manualRequests).where(eq(manualRequests.projectId, projectId));
    } else {
      await db.delete(manualRequests);
    }
    return reply.send({ success: true });
  });
};
