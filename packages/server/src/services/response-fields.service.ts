import fs from 'fs';
import path from 'path';
import { eq, desc } from 'drizzle-orm';
import {
  extractFieldsFromResponseSchema,
  extractFieldsFromSampleBody,
  type DiscoveredFieldDescriptor,
  type FieldValueType,
} from '@qawire/shared';
import { AssertionComposerAgent, LLMClient } from '@qawire/core';
import { db } from '../db/index.js';
import { testResults, manualRequests } from '../db/schema.js';
import { getActiveLLMConfig } from './analysis.service.js';

export interface EndpointFieldDiscoveryResult {
  source: 'observed' | 'openapi' | 'observed+openapi' | 'ai' | 'heuristic' | 'none';
  responseFields: DiscoveredFieldDescriptor[];
  requestFields: DiscoveredFieldDescriptor[];
  sampleResponse: any | null;
  responseSchema: any | null;
}

function mapEndpointFieldType(rawType?: string, format?: string): FieldValueType {
  const t = String(rawType || 'string').toLowerCase();
  const fmt = String(format || '').toLowerCase();
  if (t === 'integer' || t === 'int') return 'integer';
  if (t === 'number' || t === 'float' || t === 'decimal') return 'number';
  if (t === 'boolean' || t === 'bool') return 'boolean';
  if (t === 'array') return 'array';
  if (t === 'object') return 'object';
  if (fmt === 'uuid') return 'uuid';
  if (fmt === 'email') return 'email';
  if (fmt === 'date-time' || fmt === 'date') return 'iso_date';
  if (fmt === 'uri' || fmt === 'url') return 'url';
  return 'string';
}

function compactSample(val: any, depth = 0): any {
  if (val === null || val === undefined) return val;
  if (depth > 3) return typeof val;
  if (Array.isArray(val)) {
    return val.length > 0 ? [compactSample(val[0], depth + 1)] : [];
  }
  if (typeof val === 'string') {
    return val.length > 80 ? val.slice(0, 77) + '...' : val;
  }
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val).slice(0, 25)) {
      out[k] = compactSample(v, depth + 1);
    }
    return out;
  }
  return val;
}

/**
 * Safely locate a short backend source-code snippet referencing this endpoint path
 * when the project was scanned from a local codebase.
 */
function findCodeSnippetForEndpoint(codebaseDir: string | null | undefined, endpointPath: string): string | null {
  if (!codebaseDir || !endpointPath) return null;
  try {
    if (!fs.existsSync(codebaseDir) || !fs.statSync(codebaseDir).isDirectory()) return null;
  } catch {
    return null;
  }

  const segments = endpointPath
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('{') && !s.startsWith(':') && s.toLowerCase() !== 'api' && !/^v\d+$/i.test(s));
  const needle = segments[segments.length - 1] || endpointPath;
  if (!needle || needle.length < 2) return null;

  const allowedExt = new Set(['.ts', '.js', '.cs', '.py', '.go', '.java', '.kt', '.rb', '.php']);
  const skipDirs = new Set(['node_modules', '.git', 'dist', 'build', 'bin', 'obj', '.next', '__pycache__', 'venv']);
  const snippets: string[] = [];
  let scanned = 0;

  const walk = (dir: string, depth: number) => {
    if (depth > 5 || scanned > 180 || snippets.length >= 2) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (scanned > 180 || snippets.length >= 2) return;
      if (entry.isDirectory()) {
        if (!skipDirs.has(entry.name)) {
          walk(path.join(dir, entry.name), depth + 1);
        }
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (!allowedExt.has(ext)) continue;
      scanned++;
      const fullPath = path.join(dir, entry.name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > 150_000) continue;
        const content = fs.readFileSync(fullPath, 'utf8');
        const idx = content.toLowerCase().indexOf(needle.toLowerCase());
        if (idx !== -1) {
          const start = Math.max(0, idx - 600);
          const end = Math.min(content.length, idx + 2200);
          snippets.push(`// File: ${path.relative(codebaseDir, fullPath)}\n${content.slice(start, end)}`);
        }
      } catch {
        // Ignore unreadable files
      }
    }
  };

  walk(codebaseDir, 0);
  return snippets.length > 0 ? snippets.join('\n\n') : null;
}

/**
 * Discover concrete response & request fields for an endpoint from:
 * 1. Latest real observed 2xx response (test_results / manual_requests)
 * 2. OpenAPI / Swagger responseSchema
 * 3. Endpoint request fields ($req.*)
 * 4. Optional AI inference (including backend codebase inspection when available)
 */
export async function discoverEndpointResponseFields(params: {
  project: any;
  endpoint: any | null;
  method?: string;
  path?: string;
  inferAi?: boolean;
  overrideSample?: any;
}): Promise<EndpointFieldDiscoveryResult> {
  const { project, endpoint, inferAi = false, overrideSample } = params;
  const epMethod = (endpoint?.method || params.method || 'GET').toUpperCase();
  const epPath = endpoint?.path || params.path || '/';

  // 1. Request fields ($req.*)
  const requestFields: DiscoveredFieldDescriptor[] = (endpoint?.fields || [])
    .filter((f: any) => ['body', 'query'].includes(String(f.location || 'body').toLowerCase()))
    .map((f: any) => ({
      path: `$req.${f.name}`,
      label: `req.${f.name}`,
      expectedType: mapEndpointFieldType(f.type, f.format),
      nonEmpty: Boolean(f.required),
      source: 'request' as const,
    }));

  // 2. Find latest observed 2xx response sample
  let sampleResponse: any | null =
    overrideSample && typeof overrideSample === 'object' ? compactSample(overrideSample) : null;

  if (!sampleResponse && endpoint?.id) {
    const recentResults = await db.query.testResults.findMany({
      where: eq(testResults.endpointId, endpoint.id),
      orderBy: [desc(testResults.createdAt)],
      limit: 25,
    });
    for (const r of recentResults) {
      const resp = r.responseData as any;
      if (resp && resp.statusCode >= 200 && resp.statusCode < 300 && resp.body && typeof resp.body === 'object') {
        sampleResponse = compactSample(resp.body);
        break;
      }
    }
  }

  if (!sampleResponse && project?.id) {
    const recentManual = await db.query.manualRequests.findMany({
      where: eq(manualRequests.projectId, project.id),
      orderBy: [desc(manualRequests.createdAt)],
      limit: 40,
    });
    for (const m of recentManual) {
      if ((m.statusCode || 0) < 200 || (m.statusCode || 0) >= 300 || !m.responseBody || typeof m.responseBody !== 'object') {
        continue;
      }
      const mPath = (() => {
        try {
          const u = new URL(m.url);
          const b = new URL(project.baseUrl);
          const basePath = b.pathname.replace(/\/+$/, '');
          return basePath && u.pathname.startsWith(basePath)
            ? u.pathname.slice(basePath.length) || '/'
            : u.pathname;
        } catch {
          return m.url;
        }
      })();
      if (m.method.toUpperCase() === epMethod && mPath.toLowerCase() === epPath.toLowerCase()) {
        sampleResponse = compactSample(m.responseBody);
        break;
      }
    }
  }

  const responseSchema = endpoint?.responseSchema || null;

  // 3. Extract fields from observed 2xx sample & OpenAPI schema, merging by path (observed takes priority)
  const observedFields = sampleResponse ? extractFieldsFromSampleBody(sampleResponse) : [];
  const schemaFields = responseSchema ? extractFieldsFromResponseSchema(responseSchema) : [];

  const mergedMap = new Map<string, DiscoveredFieldDescriptor>();
  for (const f of schemaFields) {
    mergedMap.set(f.path, f);
  }
  for (const f of observedFields) {
    mergedMap.set(f.path, f);
  }

  let responseFields = Array.from(mergedMap.values());
  let source: EndpointFieldDiscoveryResult['source'] = 'none';

  if (observedFields.length > 0 && schemaFields.length > 0) {
    source = 'observed+openapi';
  } else if (observedFields.length > 0) {
    source = 'observed';
  } else if (schemaFields.length > 0) {
    source = 'openapi';
  }

  // 4. Optional AI inference (including backend codebase inspection when available)
  if (inferAi && (responseFields.length === 0 || project?.sourceType === 'codebase')) {
    const llmConfig = await getActiveLLMConfig();
    const composer = new AssertionComposerAgent(new LLMClient(llmConfig));
    const codeSnippet =
      project?.sourceType === 'codebase'
        ? findCodeSnippetForEndpoint(project.sourceValue, epPath)
        : null;
    const inferred = await composer.inferResponseFieldsWithAI({
      endpoint: {
        method: epMethod,
        path: epPath,
        summary: endpoint?.summary || '',
        fields: endpoint?.fields || [],
      },
      codeSnippet,
    });
    for (const f of inferred.fields) {
      if (!mergedMap.has(f.path)) {
        mergedMap.set(f.path, f);
      }
    }
    responseFields = Array.from(mergedMap.values());
    if (source === 'none') {
      source = inferred.source;
    }
  }

  return {
    source,
    responseFields,
    requestFields,
    sampleResponse,
    responseSchema,
  };
}
