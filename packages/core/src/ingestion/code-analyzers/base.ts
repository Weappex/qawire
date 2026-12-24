import fs from 'fs';
import path from 'path';
import { ApiBlueprint, BlueprintEndpoint, BlueprintField, HttpMethod, createId } from '@qawire/shared';

export type SupportedFramework = 'express' | 'nestjs' | 'fastapi' | 'aspnet' | 'django-rest';

export interface CodeAnalyzer {
  readonly framework: SupportedFramework;
  detect(projectDir: string): boolean;
  analyze(projectDir: string, baseUrl?: string): Promise<ApiBlueprint>;
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.turbo',
  'bin',
  'obj',
  '.venv',
  'venv',
  '__pycache__',
  'coverage',
]);

/**
 * Recursively collect source files matching allowed extensions inside a project directory.
 */
export function walkSourceFiles(dir: string, extensions: string[], maxFiles = 500): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  const visit = (current: string) => {
    if (results.length >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      if (IGNORED_DIRS.has(entry.name)) continue;

      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
      } else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
        results.push(fullPath);
      }
    }
  };

  visit(dir);
  return results;
}

export function normalizeRoutePath(prefix: string, routePath: string): string {
  const joined = `${prefix || ''}/${routePath || ''}`
    .replace(/\/+/g, '/')
    // Strip ASP.NET / FastAPI-style inline route constraints like {id:guid} -> {id}
    .replace(/\{([a-zA-Z_]\w*):[^}]+\}/g, '{$1}')
    // Convert Express / NestJS / Rails path params like /:id -> /{id} without touching {id:guid}
    .replace(/(^|\/):([a-zA-Z_]\w*)/g, '$1{$2}');
  const cleaned = joined.startsWith('/') ? joined : `/${joined}`;
  return cleaned.length > 1 ? cleaned.replace(/\/+$/, '') : cleaned;
}

export function extractPathParamFields(routePath: string): BlueprintField[] {
  const fields: BlueprintField[] = [];
  const regex = /\{([^}:]+)(?::[^}]+)?\}/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(routePath)) !== null) {
    fields.push({
      name: match[1],
      location: 'path',
      type: 'string',
      required: true,
      isRequired: true,
      validations: [{ type: 'required', rule: 'required' }],
    });
  }
  return fields;
}

export function buildCodeBlueprint(params: {
  framework: SupportedFramework;
  projectDir: string;
  baseUrl?: string;
  endpoints: BlueprintEndpoint[];
}): ApiBlueprint {
  // Deduplicate by METHOD:path
  const seen = new Set<string>();
  const deduped: BlueprintEndpoint[] = [];
  for (const ep of params.endpoints) {
    const key = `${ep.method.toUpperCase()}:${ep.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push({
      ...ep,
      id: ep.id || createId('ep'),
      method: ep.method.toUpperCase() as HttpMethod,
    });
  }

  return {
    version: '1.0.0',
    metadata: {
      title: `${path.basename(params.projectDir)} (${params.framework})`,
      version: '1.0.0',
      description: `Endpoints extracted from ${params.framework} source code at ${params.projectDir}`,
      baseUrl: params.baseUrl || 'http://localhost:3000',
      source: 'code_analysis',
      extractedAt: new Date().toISOString(),
    },
    endpoints: deduped,
  };
}

