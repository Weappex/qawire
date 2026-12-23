import { HttpClient } from './http-client.js';

export interface TrackedResource {
  entityId: string;
  resourcePath: string;
  deleteUrl: string;
  headers?: Record<string, string>;
}

export interface CleanupEntryResult {
  entityId: string;
  deleteUrl: string;
  outcome: 'cleaned' | 'already_deleted' | 'warning';
  statusCode: number;
  message?: string;
}

export interface CleanupSummary {
  total: number;
  cleaned: number;
  alreadyDeleted: number;
  warnings: number;
  entries: CleanupEntryResult[];
}

const NON_DELETABLE_PATH_SEGMENTS = [
  '/login',
  '/logout',
  '/refresh',
  '/revoke',
  '/token',
  '/search',
  '/verify',
  '/forgot-password',
  '/reset-password',
  '/validate',
  '/activate',
  '/deactivate',
  '/approve',
  '/reject',
  '/cancel',
  '/start',
  '/stop',
  '/complete',
  '/publish',
  '/generate',
  '/auto-generate',
  '/provision',
  '/schedule',
  '/assign',
  '/submit',
  '/grade',
  '/sync',
  '/export',
  '/import',
];

/**
 * Tracks resources created during test runs and cleans them up in REVERSE order (LIFO)
 * so child records are deleted before parent records (FK-safe).
 * Cleanup failures are always recorded as non-fatal warnings.
 */
export class CleanupManager {
  private readonly tracked: TrackedResource[] = [];
  private readonly seenUrls = new Set<string>();

  /**
   * Automatically detect and register a created entity from a successful POST response.
   */
  trackFromResponse(params: {
    method: string;
    requestUrl: string;
    statusCode: number;
    responseBody: any;
    headers?: Record<string, string>;
  }): void {
    if (params.method.toUpperCase() !== 'POST') return;
    if (params.statusCode < 200 || params.statusCode >= 300) return;
    if (!params.responseBody || typeof params.responseBody !== 'object') return;

    const lowerUrl = params.requestUrl.toLowerCase();
    if (NON_DELETABLE_PATH_SEGMENTS.some((seg) => lowerUrl.includes(seg))) {
      return;
    }

    const body = params.responseBody;
    const rawId =
      body.id ??
      body._id ??
      body.data?.id ??
      body.data?._id ??
      body.orderId ??
      body.productId ??
      body.userId;

    if (rawId === undefined || rawId === null || rawId === '') return;

    const entityId = String(rawId);
    const cleanUrl = params.requestUrl.split('?')[0].replace(/\/+$/, '');
    const deleteUrl = `${cleanUrl}/${encodeURIComponent(entityId)}`;

    this.track({
      entityId,
      resourcePath: cleanUrl,
      deleteUrl,
      headers: params.headers,
    });
  }

  /**
   * Explicitly track a resource for LIFO cleanup.
   */
  track(resource: TrackedResource): void {
    if (this.seenUrls.has(resource.deleteUrl)) return;
    this.seenUrls.add(resource.deleteUrl);
    this.tracked.push(resource);
  }

  getQueue(): TrackedResource[] {
    return [...this.tracked].reverse();
  }

  /**
   * Execute DELETE requests in reverse creation order.
   */
  async cleanup(
    httpClient: HttpClient,
    defaultHeaders?: Record<string, string>
  ): Promise<CleanupSummary> {
    const queue = this.getQueue();
    const entries: CleanupEntryResult[] = [];
    let cleaned = 0;
    let alreadyDeleted = 0;
    let warnings = 0;

    for (const item of queue) {
      const headers: Record<string, string> = {
        ...(defaultHeaders || {}),
        ...(item.headers || {}),
      };
      delete headers['Content-Type'];
      delete headers['content-type'];

      const res = await httpClient.request({
        url: item.deleteUrl,
        method: 'DELETE',
        headers,
        timeoutMs: 5000,
      });

      if (res.statusCode === 200 || res.statusCode === 204) {
        cleaned++;
        entries.push({
          entityId: item.entityId,
          deleteUrl: item.deleteUrl,
          outcome: 'cleaned',
          statusCode: res.statusCode,
        });
      } else if (res.statusCode === 404) {
        alreadyDeleted++;
        entries.push({
          entityId: item.entityId,
          deleteUrl: item.deleteUrl,
          outcome: 'already_deleted',
          statusCode: 404,
          message: 'Already deleted (or cascaded)',
        });
      } else {
        warnings++;
        entries.push({
          entityId: item.entityId,
          deleteUrl: item.deleteUrl,
          outcome: 'warning',
          statusCode: res.statusCode,
          message: res.errorMessage || `Cleanup returned HTTP ${res.statusCode}`,
        });
      }
    }

    return {
      total: queue.length,
      cleaned,
      alreadyDeleted,
      warnings,
      entries,
    };
  }
}

