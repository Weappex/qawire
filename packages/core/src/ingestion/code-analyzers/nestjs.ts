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

export class NestJSAnalyzer implements CodeAnalyzer {
  readonly framework = 'nestjs' as const;

  detect(projectDir: string): boolean {
    const pkgPath = path.join(projectDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
        if (deps['@nestjs/common'] || deps['@nestjs/core']) return true;
      } catch {
        // ignore
      }
    }
    const files = walkSourceFiles(projectDir, ['.ts'], 40);
    return files.some((f) => {
      try {
        return /@Controller\s*\(/.test(fs.readFileSync(f, 'utf8'));
      } catch {
        return false;
      }
    });
  }

  async analyze(projectDir: string, baseUrl?: string): Promise<ApiBlueprint> {
    const files = walkSourceFiles(projectDir, ['.ts']);
    const endpoints: BlueprintEndpoint[] = [];

    for (const file of files) {
      let src: string;
      try {
        src = fs.readFileSync(file, 'utf8');
      } catch {
        continue;
      }

      const controllerMatch = src.match(/@Controller\s*\(\s*['"`]?([^'"`)]*)['"`]?\s*\)/);
      if (!controllerMatch) continue;

      const controllerPrefix = controllerMatch[1].trim();
      const classHasGuard = /@UseGuards\s*\(/.test(src.slice(0, controllerMatch.index! + 200));
      const tag = controllerPrefix.split('/').filter(Boolean)[0] || path.basename(file, '.ts');

      const methodRegex = /@(Get|Post|Put|Patch|Delete)\s*\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/g;
      let match: RegExpExecArray | null;

      while ((match = methodRegex.exec(src)) !== null) {
        const method = match[1].toUpperCase() as HttpMethod;
        const subPath = match[2] || '';
        const fullPath = normalizeRoutePath(controllerPrefix, subPath);

        const lookBehind = src.slice(Math.max(0, match.index - 200), match.index);
        const lookAhead = src.slice(match.index, Math.min(src.length, match.index + 400));
        const isPublic =
          /@Public\s*\(/.test(lookBehind) ||
          (!classHasGuard && !/@UseGuards\s*\(/.test(lookBehind));

        const fields: BlueprintField[] = [...extractPathParamFields(fullPath)];
        const queryMatches = lookAhead.matchAll(/@Query\s*\(\s*['"`]([^'"`]+)['"`]\s*\)/g);
        for (const qm of queryMatches) {
          fields.push({
            name: qm[1],
            location: 'query',
            type: 'string',
            required: false,
            isRequired: false,
            validations: [],
          });
        }

        endpoints.push({
          id: createId('ep'),
          path: fullPath,
          method,
          summary: `${method} ${fullPath}`,
          description: `NestJS controller route from ${path.relative(projectDir, file)}`,
          tags: [tag],
          isPublic,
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

