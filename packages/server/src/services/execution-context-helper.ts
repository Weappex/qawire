import {
  AuthHandler,
  ExecutionStateMachine,
  interpolateEndpointPathWithState,
  joinBaseUrlAndPath,
} from '@qawire/core';
import type { EffectiveExecutionContext } from './environment.service.js';

export interface ResolvedExecutionEnvelope {
  stateMachine: ExecutionStateMachine;
  headers: Record<string, string>;
  queryParams: Record<string, string>;
}

/**
 * Resolve project authConfig (Bearer, API Key, Basic, OAuth2, Login Endpoint, or AUTH_TOKEN fallback),
 * multi-tenant defaults, and interpolated default headers for LoadRunner, WebSocketRunner, and GrpcRunner.
 */
export async function resolveProjectAuthAndState(
  effectiveCtx: EffectiveExecutionContext,
  options: {
    extraVariables?: Record<string, any>;
    extraHeaders?: Record<string, string>;
    probeUrls?: string[];
  } = {}
): Promise<ResolvedExecutionEnvelope> {
  const stateMachine = new ExecutionStateMachine();
  const mergedVars = {
    ...(effectiveCtx.initialVariables || {}),
    ...(options.extraVariables || {}),
  };

  for (const [k, v] of Object.entries(mergedVars)) {
    if (v !== undefined && v !== null) {
      stateMachine.setVariable(k, v);
    }
  }

  // Smart multi-tenant auto-seeding if any URL has a {tenant} placeholder and no tenant var is set
  const hasTenantVar = Boolean(
    stateMachine.getVariable('__tenant__') ||
      stateMachine.getVariable('tenant') ||
      stateMachine.getVariable('TENANT') ||
      stateMachine.getVariable('tenantId')
  );

  if (!hasTenantVar && options.probeUrls?.some((u) => /\{+[^}]*tenant[^}]*\}+/i.test(u))) {
    let inferredTenant = 'default';
    for (const [hk, hv] of Object.entries({ ...effectiveCtx.defaultHeaders, ...(options.extraHeaders || {}) })) {
      if (['x-tenant-id', 'x-tenant', '__tenant__', 'tenant'].includes(hk.toLowerCase()) && hv?.trim()) {
        inferredTenant = hv.trim();
        break;
      }
    }
    stateMachine.setVariable('__tenant__', inferredTenant);
    stateMachine.setVariable('tenant', inferredTenant);
  }

  const authHandler = new AuthHandler();
  const resolvedAuth = await authHandler.resolveAuth(
    effectiveCtx.authConfig as any,
    stateMachine,
    effectiveCtx.baseUrl,
    effectiveCtx.defaultHeaders
  );

  // Fallback to AUTH_TOKEN variable if no Authorization header was produced by authConfig
  const hasAuthHeader = Object.keys(resolvedAuth.headers).some(
    (k) => k.toLowerCase() === 'authorization'
  );
  if (!hasAuthHeader) {
    const fallbackTok = stateMachine.getVariable('AUTH_TOKEN');
    if (typeof fallbackTok === 'string' && fallbackTok.trim() && !fallbackTok.startsWith('••••')) {
      const cleanTok = fallbackTok.startsWith('Bearer ') ? fallbackTok.slice(7) : fallbackTok;
      resolvedAuth.headers['Authorization'] = `Bearer ${cleanTok}`;
    }
  }

  const rawMergedHeaders: Record<string, string> = {
    ...(effectiveCtx.defaultHeaders || {}),
    ...resolvedAuth.headers,
    ...(options.extraHeaders || {}),
  };

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawMergedHeaders)) {
    if (v !== undefined && v !== null) {
      headers[k] = stateMachine.interpolate(String(v));
    }
  }

  return {
    stateMachine,
    headers,
    queryParams: resolvedAuth.queryParams,
  };
}

/**
 * Interpolate {__tenant__}, {id}, {{state:...}}, and {{var}} in an HTTP target URL,
 * deduplicate overlapping baseUrl/path segments, and append auth queryParams if any.
 */
export function resolveLoadHttpTargetUrl(
  rawUrl: string,
  method: string,
  baseUrl: string,
  stateMachine: ExecutionStateMachine,
  authQueryParams: Record<string, string> = {}
): string {
  const varsMap = stateMachine.getAllVariables();
  const bindFallbackLastId = (pathExpr: string): string => {
    const lastId = varsMap['LAST_ID'];
    if (lastId === undefined || lastId === null || lastId === '') return pathExpr;
    return pathExpr.replace(/\{\{state:(ENTITY_[A-Z0-9_]+_ID)\}\}/g, (full, key) =>
      varsMap[key] !== undefined ? full : '{{state:LAST_ID}}'
    );
  };

  let normalizedRaw = rawUrl.trim();
  // Normalize bare host+path inputs (e.g. "api.example.com/api/v1" or "localhost:5000/items")
  if (
    !/^https?:\/\//i.test(normalizedRaw) &&
    !normalizedRaw.startsWith('/') &&
    /^(?:localhost|(?:[a-z0-9-]+\.)+[a-z]{2,}|(?:\d{1,3}\.){3}\d{1,3})(?::\d+)?(?:\/|$)/i.test(normalizedRaw)
  ) {
    let proto = 'https:';
    try {
      proto = new URL(baseUrl).protocol;
    } catch {
      // Keep https: fallback
    }
    normalizedRaw = `${proto}//${normalizedRaw}`;
  }

  const isFullUrl = /^https?:\/\//i.test(normalizedRaw);

  let finalUrl: string;
  if (isFullUrl) {
    const parsed = new URL(normalizedRaw);
    const decodedPath = decodeURIComponent(parsed.pathname);
    const step1 = decodedPath.includes('{')
      ? bindFallbackLastId(interpolateEndpointPathWithState(decodedPath, method).resolvedPath)
      : decodedPath;
    const interpolatedPath = stateMachine.interpolate(step1);
    const interpolatedSearch = parsed.search ? stateMachine.interpolate(decodeURIComponent(parsed.search)) : '';
    finalUrl = `${parsed.origin}${interpolatedPath.startsWith('/') ? '' : '/'}${interpolatedPath}${interpolatedSearch}`;
  } else {
    const step1 = normalizedRaw.includes('{')
      ? bindFallbackLastId(interpolateEndpointPathWithState(normalizedRaw, method).resolvedPath)
      : normalizedRaw;
    const interpolated = stateMachine.interpolate(step1);
    finalUrl = joinBaseUrlAndPath(baseUrl, interpolated);
  }

  if (Object.keys(authQueryParams).length > 0) {
    const u = new URL(finalUrl);
    for (const [qk, qv] of Object.entries(authQueryParams)) {
      if (!u.searchParams.has(qk)) {
        u.searchParams.set(qk, qv);
      }
    }
    finalUrl = u.toString();
  }

  return finalUrl;
}
