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

const AUTH_MIDDLEWARE_REGEX = /\b(auth|authenticate|requireAuth|verifyToken|jwt|passport|protect|isAuthenticated)\b/i;

export class ExpressAnalyzer implements CodeAnalyzer {
  readonly framework = 'express' as const;

  detect(projectDir: string): boolean {
    const pkgPath = path.join(projectDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
        if (deps.express || deps.fastify) return true;
      } catch {
        // ignore
      }
    }
    const files = walkSourceFiles(projectDir, ['.ts', '.js', '.mjs'], 40);
    return files.some((f) => {
      try {
        const src = fs.readFileSync(f, 'utf8');
        return /from\s+['"](express|fastify)['"]|require\(['"](express|fastify)['"]\)/.test(src);
      } catch {
        return false;
      }
    });
  }

  async analyze(projectDir: string, baseUrl?: string): Promise<ApiBlueprint> {
    const files = walkSourceFiles(projectDir, ['.ts', '.js', '.mjs']);
    const endpoints: BlueprintEndpoint[] = [];
    const routeRegex =
      /\b(?:app|router|fastify|server)\.(get|post|put|patch|delete)\s*(?:<[^>]*>)?\s*\(\s*['"`]([^'"`]+)['"`]([^)]*)/gi;

    for (const file of files) {
      let src: string;
      try {
        src = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }

      const tag = path.basename(file, path.extname(file));
      let match: RegExpExecArray | null;
      while ((match = routeRegex.exec(src)) !== null) {
        const method = match[1].toUpperCase() as HttpMethod;
        const routePath = normalizeRoutePath('', match[2]);
        const argsTail = match[3] || '';
        const isAuth = AUTH_MIDDLEWARE_REGEX.test(argsTail);

        // Extract destructured req.body / req.query fields near handler
        const windowSlice = src.slice(match.index, Math.min(src.length, match.index + 600));
        const fields: BlueprintField[] = [...extractPathParamFields(routePath)];

        const bodyDestruct = windowSlice.match(/const\s*\{([^}]+)\}\s*=\s*(?:req|request)\.body/);
        if (bodyDestruct) {
          for (const rawField of bodyDestruct[1].split(',')) {
            const name = rawField.split(':')[0].split('=')[0].trim();
            if (name && /^\w+$/.test(name)) {
              fields.push({
                name,
                location: 'body',
                type: 'string',
                required: true,
                isRequired: true,
                validations: [],
              });
            }
          }
        }

        const queryDestruct = windowSlice.match(/const\s*\{([^}]+)\}\s*=\s*(?:req|request)\.query/);
        if (queryDestruct) {
          for (const rawField of queryDestruct[1].split(',')) {
            const name = rawField.split(':')[0].split('=')[0].trim();
            if (name && /^\w+$/.test(name)) {
              fields.push({
                name,
                location: 'query',
                type: 'string',
                required: false,
                isRequired: false,
                validations: [],
              });
            }
          }
        }

        endpoints.push({
          id: createId('ep'),
          path: routePath,
          method,
          summary: `${method} ${routePath}`,
          description: `Extracted from ${path.relative(projectDir, file)}`,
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
      baseUrl,
      endpoints,
    });
  }
}

