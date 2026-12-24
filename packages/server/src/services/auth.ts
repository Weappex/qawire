import crypto from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';

export function getConfiguredApiKey(): string {
  return (process.env.QAWIRE_API_KEY || process.env.ARGUS_API_KEY || '').trim();
}

export function assertProductionAuthConfig(): void {
  const allowUnauth =
    process.env.QAWIRE_ALLOW_UNAUTHENTICATED ?? process.env.ARGUS_ALLOW_UNAUTHENTICATED;
  if (
    process.env.NODE_ENV === 'production' &&
    !getConfiguredApiKey() &&
    allowUnauth !== 'true'
  ) {
    throw new Error(
      'QAWIRE_API_KEY must be set when NODE_ENV=production (or set QAWIRE_ALLOW_UNAUTHENTICATED=true explicitly for local-only use).'
    );
  }
}

export function verifyApiKey(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function extractApiKey(request: FastifyRequest): string {
  const headerKey = request.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  if (Array.isArray(headerKey) && headerKey[0]?.trim()) {
    return headerKey[0].trim();
  }

  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]?.trim()) {
      return match[1].trim();
    }
  }

  const query = request.query as Record<string, unknown> | undefined;
  if (query && typeof query.apiKey === 'string' && query.apiKey.trim()) {
    return query.apiKey.trim();
  }

  return '';
}

function isPublicPath(rawUrl: string): boolean {
  const path = rawUrl.split('?')[0] || '';
  if (path === '/api/health') return true;
  if (path === '/api/store' || path.startsWith('/api/store/')) return true;
  return false;
}

export function registerAuthHook(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    if (request.method === 'OPTIONS') return;
    if (isPublicPath(request.url)) return;

    const expected = getConfiguredApiKey();
    if (!expected) return;

    const provided = extractApiKey(request);
    if (!verifyApiKey(provided, expected)) {
      return reply.status(401).send({
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Invalid or missing Qawire API key',
        },
      });
    }
  });
}

export function getAllowedCorsOrigins(): string[] {
  const raw = (process.env.CORS_ORIGINS || '').trim();
  if (raw) {
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  if (process.env.NODE_ENV === 'production') {
    return ['http://localhost:3005', 'http://127.0.0.1:3005'];
  }
  return [
    'http://localhost:3005',
    'http://127.0.0.1:3005',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ];
}
