import fs from 'fs';
import path from 'path';
import { ApiBlueprint, BlueprintEndpoint, HttpMethod, createId } from '@qawire/shared';
import {
  CodeAnalyzer,
  walkSourceFiles,
  normalizeRoutePath,
  extractPathParamFields,
  buildCodeBlueprint,
} from './base.js';

export class DjangoRestAnalyzer implements CodeAnalyzer {
  readonly framework = 'django-rest' as const;

  detect(projectDir: string): boolean {
    const files = walkSourceFiles(projectDir, ['.py'], 60);
    return files.some((f) => {
      try {
        return /\b(from\s+rest_framework|import\s+rest_framework|django\.urls)\b/.test(
          fs.readFileSync(f, 'utf8')
        );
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

      const tag = path.basename(file, '.py');

      // 1. DRF router.register(r'prefix', ViewSet)
      const routerReg = /router\.register\s*\(\s*r?['"]([^'"]+)['"]\s*,\s*(\w+)/g;
      let match: RegExpExecArray | null;
      while ((match = routerReg.exec(src)) !== null) {
        const prefix = normalizeRoutePath('/api', match[1]);
        const viewSet = match[2];
        const crud: Array<{ method: HttpMethod; p: string; action: string }> = [
          { method: 'GET', p: prefix, action: 'List' },
          { method: 'POST', p: prefix, action: 'Create' },
          { method: 'GET', p: `${prefix}/{id}`, action: 'Retrieve' },
          { method: 'PUT', p: `${prefix}/{id}`, action: 'Update' },
          { method: 'DELETE', p: `${prefix}/{id}`, action: 'Delete' },
        ];
        for (const item of crud) {
          endpoints.push({
            id: createId('ep'),
            path: item.p,
            method: item.method,
            summary: `${item.action} ${viewSet}`,
            description: `DRF ViewSet route from ${path.relative(projectDir, file)}`,
            tags: [viewSet],
            isPublic: false,
            fields: extractPathParamFields(item.p),
            expectedResponses: [{ statusCode: item.method === 'POST' ? 201 : 200, description: 'Success' }],
          });
        }
      }

      // 2. Django path('route/<int:pk>/', view)
      const urlPathRegex = /\bpath\s*\(\s*['"]([^'"]+)['"]\s*,\s*([^,\n)]+)/g;
      while ((match = urlPathRegex.exec(src)) !== null) {
        const rawRoute = match[1].replace(/<(?:[a-z]+:)?(\w+)>/g, '{$1}');
        if (rawRoute.includes('admin/') || match[2].includes('include(')) continue;
        const fullPath = normalizeRoutePath('', rawRoute);

        endpoints.push({
          id: createId('ep'),
          path: fullPath,
          method: 'GET',
          summary: `GET ${fullPath}`,
          description: `Django URL route from ${path.relative(projectDir, file)}`,
          tags: [tag],
          isPublic: true,
          fields: extractPathParamFields(fullPath),
          expectedResponses: [{ statusCode: 200, description: 'Success' }],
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

