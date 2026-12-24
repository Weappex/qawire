import { ApiBlueprint, createId } from '@qawire/shared';
import { OpenApiParser } from './openapi-parser.js';

export interface CrawlOptions {
  baseUrl: string;
  projectId: string;
  timeoutMs?: number;
}

export interface CrawlResult {
  foundSpec: boolean;
  specUrl?: string;
  blueprint?: ApiBlueprint;
  discoveredEndpoints: Array<{
    path: string;
    method: string;
    status: number;
  }>;
}

const COMMON_SPEC_PATHS = [
  '/swagger.json',
  '/v2/swagger.json',
  '/api/swagger.json',
  '/v1/swagger.json',
  '/openapi.json',
  '/api/openapi.json',
  '/v3/api-docs',
  '/v2/api-docs',
  '/swagger/v1/swagger.json',
  '/api-docs/swagger.json',
];

const COMMON_PROBE_PATHS = [
  '/api',
  '/api/v1',
  '/health',
  '/api/health',
  '/status',
  '/ping',
  '/version',
];

export class UrlCrawler {
  private parser = new OpenApiParser();

  /**
   * Crawl a live base URL to find OpenAPI specifications or probe for active endpoints.
   */
  async crawl(options: CrawlOptions): Promise<CrawlResult> {
    const rawBaseUrl = options.baseUrl.replace(/\/+$/, '');
    const timeout = options.timeoutMs || 4000;

    // 1. Try to discover OpenAPI / Swagger JSON spec automatically
    for (const specPath of COMMON_SPEC_PATHS) {
      const fullUrl = `${rawBaseUrl}${specPath}`;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);

        const res = await fetch(fullUrl, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        clearTimeout(timer);

        if (res.ok) {
          const contentType = res.headers.get('content-type') || '';
          if (contentType.includes('json') || contentType.includes('text/plain')) {
            const body: any = await res.json();
            if (body && (body.openapi || body.swagger || body.paths)) {
              // Valid spec discovered!
              const blueprint = await this.parser.parse({
                projectId: options.projectId,
                specContent: body,
                defaultBaseUrl: rawBaseUrl,
              });

              return {
                foundSpec: true,
                specUrl: fullUrl,
                blueprint,
                discoveredEndpoints: blueprint.endpoints.map((e) => ({
                  path: e.path,
                  method: e.method,
                  status: 200,
                })),
              };
            }
          }
        }
      } catch {
        // Continue probing other candidate paths
      }
    }

    // 2. If no spec was found, probe common health/status endpoints to confirm API availability
    const discovered: Array<{ path: string; method: string; status: number }> = [];

    for (const probePath of COMMON_PROBE_PATHS) {
      const fullUrl = `${rawBaseUrl}${probePath}`;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout);

        const res = await fetch(fullUrl, { signal: controller.signal });
        clearTimeout(timer);

        if (res.status < 500) {
          discovered.push({
            path: probePath,
            method: 'GET',
            status: res.status,
          });
        }
      } catch {
        // Silently skip offline or unreachable probe paths
      }
    }

    return {
      foundSpec: false,
      discoveredEndpoints: discovered,
    };
  }
}
