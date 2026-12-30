import Fastify, { FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { projectRoutes } from './routes/projects.js';
import { endpointRoutes } from './routes/endpoints.js';
import { manualRoutes } from './routes/manual.js';
import { healthRoutes } from './routes/health.js';
import { scanRoutes } from './routes/scan.js';
import { analyzeRoutes } from './routes/analyze.js';
import { testRunRoutes } from './routes/test-run.js';
import { sampleStoreRoutes } from './routes/sample-store.js';
import { settingsRoutes } from './routes/settings.js';
import { flowRoutes } from './routes/flows.js';
import { reportRoutes } from './routes/reports.js';
import { frontendGuideRoutes } from './routes/frontend-guide.js';
import { protocolRoutes } from './routes/protocols.js';
import { loadTestRoutes } from './routes/load-tests.js';
import { licenseRoutes } from './routes/license.js';
import {
  assertProductionAuthConfig,
  getAllowedCorsOrigins,
  registerAuthHook,
} from './services/auth.js';

export async function buildApp(): Promise<FastifyInstance> {
  assertProductionAuthConfig();
  const app = Fastify({
    bodyLimit: 5 * 1024 * 1024, // 5 MB max JSON payload
    logger: {
      level: process.env.LOG_LEVEL || 'info',
      transport: process.env.NODE_ENV === 'development' ? {
        target: 'pino-pretty',
        options: {
          translateTime: 'HH:MM:ss Z',
          ignore: 'pid,hostname',
        },
      } : undefined,
    },
  });

  // Security headers
  await app.register(helmet, {
    contentSecurityPolicy: false,
  });

  // Rate limiting (configurable via QAWIRE_RATE_LIMIT_MAX)
  await app.register(rateLimit, {
    max: parseInt(process.env.QAWIRE_RATE_LIMIT_MAX || '300', 10),
    timeWindow: '1 minute',
    allowList: (req) => req.url.split('?')[0] === '/api/health',
  });

  // Enable CORS with explicit allowlist
  const allowedOrigins = new Set(getAllowedCorsOrigins());
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.has(origin)) {
        cb(null, true);
        return;
      }
      cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    credentials: false,
  });

  // Enforce API key authentication when QAWIRE_API_KEY is configured
  registerAuthHook(app);

  // Support empty JSON body on POST/PUT/PATCH
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, defaultDone) => {
    if (!body || (typeof body === 'string' && body.trim() === '')) {
      defaultDone(null, {});
      return;
    }
    try {
      defaultDone(null, JSON.parse(body));
    } catch (err: any) {
      defaultDone(err, undefined);
    }
  });

  // Global error handler — MUST be registered before route plugins so Fastify encapsulation inherits it
  app.setErrorHandler((error, _request, reply) => {
    app.log.error(error);
    const statusCode = error.statusCode || 500;
    return reply.status(statusCode).send({
      success: false,
      error: {
        code: error.code || 'INTERNAL_SERVER_ERROR',
        message: error.message || 'An unexpected error occurred',
      },
    });
  });

  // Register routes
  await app.register(healthRoutes, { prefix: '/api/health' });
  await app.register(projectRoutes, { prefix: '/api/projects' });
  await app.register(endpointRoutes, { prefix: '/api/projects' });
  await app.register(manualRoutes, { prefix: '/api/manual' });
  await app.register(scanRoutes);
  await app.register(analyzeRoutes);
  await app.register(testRunRoutes);
  await app.register(flowRoutes);
  await app.register(reportRoutes);
  await app.register(frontendGuideRoutes);
  await app.register(protocolRoutes);
  await app.register(loadTestRoutes);
  await app.register(licenseRoutes);
  // Register built-in sample store unless explicitly disabled (powers 1-click Demo Workspace)
  if (process.env.ENABLE_SAMPLE_STORE !== 'false') {
    await app.register(sampleStoreRoutes, { prefix: '/api/store' });
  }
  await app.register(settingsRoutes);

  return app;
}

