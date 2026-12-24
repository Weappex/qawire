import fs from 'fs';
import path from 'path';
import { ApiBlueprint, BlueprintEndpoint, BlueprintField, HttpMethod, createId } from '@qawire/shared';
import {
  CodeAnalyzer,
  walkSourceFiles,
  normalizeRoutePath,
  extractPathParamFields,
  buildCodeBlueprint,
} from './base.js';

export class FastAPIAnalyzer implements CodeAnalyzer {
  readonly framework = 'fastapi' as const;

  detect(projectDir: string): boolean {
    const files = walkSourceFiles(projectDir, ['.py'], 50);
    return files.some((f) => {
      try {
        return /\b(from\s+fastapi\s+import|import\s+fastapi)\b/.test(fs.readFileSync(f, 'utf8'));
      } catch {
        return false;
      }
    });
  }

  async analyze(projectDir: string, baseUrl?: string): Promise<ApiBlueprint> {
    const files = walkSourceFiles(projectDir, ['.py']);
    const endpoints: BlueprintEndpoint[] = [];

    for (const file of files) {
      let src: string;
      try {
        src = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }

      const prefixMatch = src.match(/APIRouter\s*\([^)]*prefix\s*=\s*['"]([^'"]+)['"]/);
      const prefix = prefixMatch ? prefixMatch[1] : '';
      const tag = path.basename(file, '.py');

      const routeRegex = /@\w+\.(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"][^)]*\)\s*\n\s*(?:async\s+)?def\s+(\w+)\s*\(([^)]*)\)/gi;
      let match: RegExpExecArray | null;

      while ((match = routeRegex.exec(src)) !== null) {
        const method = match[1].toUpperCase() as HttpMethod;
        const fullPath = normalizeRoutePath(prefix, match[2]);
        const funcName = match[3];
        const paramsStr = match[4] || '';

        const isAuth = /Depends\s*\([^)]*(auth|user|token|jwt|security)/i.test(paramsStr);
        const fields: BlueprintField[] = [...extractPathParamFields(fullPath)];
        const pathParamNames = new Set(fields.map((f) => f.name));

        // Extract simple scalar query parameters from function signature
        for (const param of paramsStr.split(',')) {
          const trimmed = param.trim();
          if (!trimmed || trimmed.includes('Depends(') || trimmed.startsWith('request:')) continue;
          const m = trimmed.match(/^(\w+)\s*:\s*([A-Za-z_][\w\[\], ]*)(?:\s*=\s*(.+))?$/);
          if (!m) continue;
          const [, name, pyType, defaultVal] = m;
          if (pathParamNames.has(name)) continue;
          const lowerType = pyType.toLowerCase();
          const isScalar = ['str', 'int', 'float', 'bool'].some((t) => lowerType.includes(t));
          if (isScalar) {
            fields.push({
              name,
              location: 'query',
              type: lowerType.includes('int')
                ? 'integer'
                : lowerType.includes('float')
                  ? 'number'
                  : lowerType.includes('bool')
                    ? 'boolean'
                    : 'string',
              required: !defaultVal && !lowerType.includes('optional'),
              isRequired: !defaultVal && !lowerType.includes('optional'),
              validations: [],
            });
          }
        }

        endpoints.push({
          id: createId('ep'),
          path: fullPath,
          method,
          summary: `${funcName} (${method} ${fullPath})`,
          description: `FastAPI route from ${path.relative(projectDir, file)}`,
          tags: [tag],
          isPublic: !isAuth,
          fields,
          expectedResponses: [{ statusCode: method === 'POST' ? 201 : 200, description: 'Success' }],
        });
      }
    }

    return buildCodeBlueprint({
      framework: this.framework,
      projectDir,
      baseUrl: baseUrl || 'http://localhost:8000',
      endpoints,
    });
  }
}

