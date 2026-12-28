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

function mapCSharpType(rawType: string): { type: BlueprintField['type']; format?: BlueprintField['format'] } {
  const clean = rawType.replace(/\?$/, '').trim();
  const lower = clean.toLowerCase();
  if (/^(?:list|ienumerable|icollection|ireadonlylist|hashset)<.+>$/i.test(clean) || clean.endsWith('[]')) {
    return { type: 'array' };
  }
  if (lower === 'int' || lower === 'long' || lower === 'short' || lower === 'byte' || lower === 'int32' || lower === 'int64') {
    return { type: 'integer' };
  }
  if (lower === 'decimal' || lower === 'double' || lower === 'float') {
    return { type: 'number' };
  }
  if (lower === 'bool' || lower === 'boolean') {
    return { type: 'boolean' };
  }
  if (lower === 'guid') {
    return { type: 'string', format: 'uuid' };
  }
  if (lower === 'datetime' || lower === 'datetimeoffset') {
    return { type: 'string', format: 'date-time' };
  }
  if (lower === 'dateonly') {
    return { type: 'string', format: 'date' };
  }
  if (lower === 'string') {
    return { type: 'string' };
  }
  return { type: 'string' };
}

function toCamelCase(name: string): string {
  if (!name) return name;
  return name.charAt(0).toLowerCase() + name.slice(1);
}

/**
 * Index compile-time C# string constants (e.g. `public const string ModuleName = "SuppliersPortal";`)
 * so interpolated [Route($"api/{Constants.ModuleName}/...")] attributes resolve accurately.
 */
function indexCSharpConstants(sources: string[]): Map<string, string> {
  const consts = new Map<string, string>();
  const constRegex = /\bconst\s+string\s+(\w+)\s*=\s*"([^"]+)"/g;
  for (const src of sources) {
    let m: RegExpExecArray | null;
    while ((m = constRegex.exec(src)) !== null) {
      if (!consts.has(m[1])) {
        consts.set(m[1], m[2]);
      }
    }
  }
  return consts;
}

/**
 * Resolve normal or C# interpolated [Route($"...")] templates into clean route strings.
 */
function resolveRouteTemplate(
  rawTemplate: string,
  isInterpolated: boolean,
  constants: Map<string, string>
): string {
  if (!isInterpolated) return rawTemplate;
  // 1. Temporarily protect escaped braces {{param}} -> __QAWIRE_OPEN__param__QAWIRE_CLOSE__
  let resolved = rawTemplate
    .replace(/\{\{/g, '__QAWIRE_OPEN__')
    .replace(/\}\}/g, '__QAWIRE_CLOSE__');

  // 2. Replace interpolated expressions like {Constants.ModuleName} or {ModuleName}
  resolved = resolved.replace(/\{([^{}]+)\}/g, (full, expr) => {
    const trimmed = String(expr).trim();
    const parts = trimmed.split('.');
    const key = parts[parts.length - 1];
    if (constants.has(key)) {
      return constants.get(key)!;
    }
    return full;
  });

  // 3. Restore escaped route params {{__tenant__}} -> {__tenant__}
  return resolved
    .replace(/__QAWIRE_OPEN__/g, '{')
    .replace(/__QAWIRE_CLOSE__/g, '}');
}

function extractSwaggerTag(block: string): string | null {
  const tagMatch = block.match(/Tags\s*=\s*new\s*(?:string)?\s*\[\s*\]\s*\{\s*([^}]+)\}/);
  if (!tagMatch) return null;
  const firstItem = tagMatch[1].split(',')[0].trim();
  const nameofMatch = firstItem.match(/nameof\s*\(\s*([\w.]+)\s*\)/);
  if (nameofMatch) {
    return nameofMatch[1].split('.').pop() || null;
  }
  const strMatch = firstItem.match(/"([^"]+)"/);
  return strMatch ? strMatch[1] : null;
}

/**
 * Index C# records and DTO/Command classes across the project so [FromBody] parameters
 * yield rich typed request fields even when Swagger/OpenAPI is unavailable.
 */
function indexCSharpDtos(sources: string[]): Map<string, BlueprintField[]> {
  const dtoMap = new Map<string, BlueprintField[]>();

  for (const src of sources) {
    // 1. Positional records: public record FooCommand(string Name, int Age = 10, Guid? ParentId = null)
    const recordRegex = /public\s+(?:sealed\s+)?record\s+(\w+)\s*\(([^)]{1,2000})\)/g;
    let rm: RegExpExecArray | null;
    while ((rm = recordRegex.exec(src)) !== null) {
      const typeName = rm[1];
      if (dtoMap.has(typeName)) continue;
      const paramsRaw = rm[2];
      const fields: BlueprintField[] = [];
      const parts = paramsRaw.split(',');
      for (const part of parts) {
        const cleaned = part.replace(/\[[^\]]+\]/g, '').trim();
        const pm = cleaned.match(/^([\w<>?.\[\]]+)\s+(\w+)(?:\s*=\s*([^,]+))?$/);
        if (!pm) continue;
        const rawType = pm[1];
        const rawName = pm[2];
        const hasDefault = pm[3] !== undefined;
        const isNullable = rawType.endsWith('?');
        const mapped = mapCSharpType(rawType);
        const fieldName = toCamelCase(rawName);
        const format: BlueprintField['format'] =
          mapped.format ||
          (/email/i.test(fieldName) ? 'email' : /url|uri/i.test(fieldName) ? 'uri' : undefined);
        const required = !isNullable && !hasDefault;
        fields.push({
          name: fieldName,
          location: 'body',
          type: mapped.type,
          format,
          required,
          isRequired: required,
          validations: required ? [{ type: 'required', rule: 'required' }] : [],
        });
      }
      if (fields.length > 0) {
        dtoMap.set(typeName, fields);
      }
    }

    // 2. Class DTOs & Vertical Slice Commands/Queries with auto-properties
    const classRegex =
      /public\s+(?:sealed\s+|partial\s+)?class\s+(\w+)\b([^{]{0,200})\{/g;
    let cm: RegExpExecArray | null;
    while ((cm = classRegex.exec(src)) !== null) {
      const typeName = cm[1];
      const inheritance = cm[2] || '';
      const isDtoLike =
        /(?:Request|Command|Query|Dto|Input|Model|Payload)$/.test(typeName) ||
        /\b(?:IRequest|ICommand|IQuery|ICreate|IUpdate|IDelete|IPageRequest)\b/.test(inheritance);
      if (!isDtoLike || dtoMap.has(typeName)) continue;

      const bodyStart = cm.index + cm[0].length;
      const bodyEnd = src.indexOf('\n    }', bodyStart);
      const fallbackEnd = src.indexOf('\n}', bodyStart);
      const endPos =
        bodyEnd > bodyStart && (fallbackEnd < 0 || bodyEnd < fallbackEnd)
          ? bodyEnd
          : fallbackEnd > bodyStart
            ? fallbackEnd
            : Math.min(src.length, bodyStart + 3000);
      const classBody = src.slice(bodyStart, endPos);
      const propRegex = /public\s+(?:required\s+|virtual\s+)?([\w<>?.\[\]]+)\s+(\w+)\s*\{\s*get;/g;
      const fields: BlueprintField[] = [];
      let pm: RegExpExecArray | null;
      while ((pm = propRegex.exec(classBody)) !== null) {
        const rawType = pm[1];
        const rawName = pm[2];
        const isNullable = rawType.endsWith('?');
        const mapped = mapCSharpType(rawType);
        const fieldName = toCamelCase(rawName);
        const format: BlueprintField['format'] =
          mapped.format ||
          (/email/i.test(fieldName) ? 'email' : /url|uri/i.test(fieldName) ? 'uri' : undefined);
        const required = !isNullable;
        fields.push({
          name: fieldName,
          location: 'body',
          type: mapped.type,
          format,
          required,
          isRequired: required,
          validations: required ? [{ type: 'required', rule: 'required' }] : [],
        });
      }
      if (fields.length > 0) {
        dtoMap.set(typeName, fields);
      }
    }
  }

  return dtoMap;
}

export class AspNetAnalyzer implements CodeAnalyzer {
  readonly framework = 'aspnet' as const;

  detect(projectDir: string): boolean {
    // Check .csproj files first (fast & never truncated by large .cs trees)
    const csprojFiles = walkSourceFiles(projectDir, ['.csproj'], 60);
    if (
      csprojFiles.some((f) => {
        try {
          return /Microsoft\.NET\.Sdk\.Web|Microsoft\.AspNetCore/.test(fs.readFileSync(f, 'utf8'));
        } catch {
          return false;
        }
      })
    ) {
      return true;
    }

    const csFiles = walkSourceFiles(projectDir, ['.cs'], 120);
    return csFiles.some((f) => {
      try {
        return /\[ApiController\]|\[ModuleApiController\b|:\s*(?:Api|Service)?ControllerBase\b|\.Map(Get|Post|Put|Delete|Patch)\s*\(/.test(
          fs.readFileSync(f, 'utf8')
        );
      } catch {
        return false;
      }
    });
  }

  async analyze(projectDir: string, baseUrl?: string): Promise<ApiBlueprint> {
    const files = walkSourceFiles(projectDir, ['.cs'], 2500).filter(
      (f) => !/(?:^|\/)(?:tests?|e2etest|migrations)(?:\/|$)/i.test(path.relative(projectDir, f))
    );
    const loadedFiles: Array<{ file: string; src: string }> = [];
    for (const file of files) {
      try {
        loadedFiles.push({ file, src: fs.readFileSync(file, 'utf8') });
      } catch {
        // skip unreadable
      }
    }

    const allSources = loadedFiles.map((f) => f.src);
    const constants = indexCSharpConstants(allSources);
    const dtoMap = indexCSharpDtos(allSources);
    const endpoints: BlueprintEndpoint[] = [];

    for (const { file, src } of loadedFiles) {
      // 1. Controller & REPR Vertical-Slice Endpoint classes ([Route("..." | $"...")] + [HttpGet/Post/Put/Patch/Delete])
      const classDeclRegex =
        /(?:public|internal)?\s*(?:sealed\s+|partial\s+)?class\s+(\w+?)(Controller|Endpoint)\b[^{]*\{/g;
      const classMatches: Array<{
        name: string;
        suffix: string;
        startIdx: number;
        bodyStartIdx: number;
        headerBlock: string;
      }> = [];
      let cm: RegExpExecArray | null;
      while ((cm = classDeclRegex.exec(src)) !== null) {
        // Slice header from previous class/statement end (NOT '{' which may appear inside [Route($"...{{__tenant__}}...")])
        const prevEnd = Math.max(
          src.lastIndexOf('}', cm.index),
          src.lastIndexOf(';', cm.index)
        );
        const rawHeader = src.slice(prevEnd >= 0 ? prevEnd + 1 : 0, cm.index);
        // Strip namespace opening brace if present so only class-level attributes remain
        const nsBrace = rawHeader.indexOf('{');
        const headerBlock =
          nsBrace >= 0 && /^\s*namespace\b/.test(rawHeader)
            ? rawHeader.slice(nsBrace + 1)
            : rawHeader;
        classMatches.push({
          name: cm[1],
          suffix: cm[2],
          startIdx: cm.index,
          bodyStartIdx: cm.index + cm[0].length,
          headerBlock,
        });
      }

      for (let ci = 0; ci < classMatches.length; ci++) {
        const cls = classMatches[ci];
        const nextClassStart = ci + 1 < classMatches.length ? classMatches[ci + 1].startIdx : src.length;
        const classBody = src.slice(cls.bodyStartIdx, nextClassStart);

        const controllerName = cls.name.toLowerCase();
        const routeAttr = cls.headerBlock.match(/\[Route\s*\(\s*(\$?)"([^"]+)"\s*\)\]/);
        const controllerPrefix = routeAttr
          ? resolveRouteTemplate(routeAttr[2], routeAttr[1] === '$', constants).replace(
              /\[controller\]/gi,
              controllerName
            )
          : `api/${controllerName}`;

        const classAuthorize = /\[Authorize\b/.test(cls.headerBlock);
        const classTag = extractSwaggerTag(cls.headerBlock);

        const httpAttrRegex =
          /\[Http(Get|Post|Put|Patch|Delete)(?:\s*\(\s*(\$?)"([^"]*)"\s*\))?\]/g;
        let match: RegExpExecArray | null;

        while ((match = httpAttrRegex.exec(classBody)) !== null) {
          const method = match[1].toUpperCase() as HttpMethod;
          const actionPath = match[3]
            ? resolveRouteTemplate(match[3], match[2] === '$', constants)
            : '';
          // In ASP.NET Core, an action template starting with '/' overrides the controller [Route] prefix
          const fullPath = actionPath.startsWith('/')
            ? normalizeRoutePath('', actionPath)
            : normalizeRoutePath(controllerPrefix, actionPath);
          const attrStart = Math.max(
            classBody.lastIndexOf('}', match.index),
            classBody.lastIndexOf(';', match.index),
            classBody.lastIndexOf('{', match.index)
          );
          const afterAttr = classBody.slice(match.index + match[0].length);
          const methodDeclRel = afterAttr.search(/\bpublic\s+(?:async\s+)?[\w<>?.\s]+\s+\w+\s*\(/);
          const nextSigIdx =
            methodDeclRel >= 0
              ? classBody.indexOf('(', match.index + match[0].length + methodDeclRel)
              : classBody.indexOf('(', match.index + match[0].length);
          const attrBlock = classBody.slice(
            attrStart >= 0 ? attrStart + 1 : 0,
            nextSigIdx >= 0 ? nextSigIdx : Math.min(classBody.length, match.index + 300)
          );
          const isPublic =
            /\[AllowAnonymous\]/.test(attrBlock) || (!classAuthorize && !/\[Authorize\b/.test(attrBlock));
          const actionTag = extractSwaggerTag(attrBlock) || classTag || cls.name;

          const fields = extractPathParamFields(fullPath);

          // Extract [FromQuery] and [FromBody] parameters from the method signature
          if (nextSigIdx >= 0) {
            const sigEndIdx = classBody.indexOf(')', nextSigIdx);
            if (sigEndIdx > nextSigIdx) {
              const sig = classBody.slice(nextSigIdx + 1, sigEndIdx);
              const queryRegex = /\[FromQuery(?:\([^)]*\))?\]\s*([\w<>?]+)\s+(\w+)/g;
              let qm: RegExpExecArray | null;
              while ((qm = queryRegex.exec(sig)) !== null) {
                const isOptional = qm[1].endsWith('?') || new RegExp(`${qm[2]}\\s*=`).test(sig);
                const mapped = mapCSharpType(qm[1]);
                fields.push({
                  name: qm[2],
                  location: 'query',
                  type: mapped.type,
                  format: mapped.format,
                  required: !isOptional,
                  isRequired: !isOptional,
                  validations: isOptional ? [] : [{ type: 'required', rule: 'required' }],
                });
              }

              const bodyMatch = sig.match(/\[FromBody(?:\([^)]*\))?\]\s*([\w.]+)\s+\w+/);
              if (bodyMatch) {
                const dtoTypeName = bodyMatch[1].split('.').pop()!;
                const dtoFields = dtoMap.get(dtoTypeName);
                if (dtoFields) {
                  for (const df of dtoFields) {
                    fields.push({ ...df });
                  }
                }
              }
            }
          }

          endpoints.push({
            id: createId('ep'),
            path: fullPath,
            method,
            summary: `${cls.name}${cls.suffix} ${method} ${fullPath}`,
            description: `ASP.NET Core endpoint from ${path.relative(projectDir, file)}`,
            tags: [actionTag],
            isPublic,
            fields,
            expectedResponses: [{ statusCode: method === 'POST' ? 201 : 200, description: 'Success' }],
          });
        }
      }

      // 2. Minimal APIs (.MapGet("/path", ...), .MapPost("/path", ...))
      const minimalRegex = /\.Map(Get|Post|Put|Patch|Delete)\s*\(\s*"([^"]+)"/g;
      let minMatch: RegExpExecArray | null;
      while ((minMatch = minimalRegex.exec(src)) !== null) {
        const method = minMatch[1].toUpperCase() as HttpMethod;
        const fullPath = normalizeRoutePath('', minMatch[2]);
        const after = src.slice(minMatch.index, Math.min(src.length, minMatch.index + 300));
        const isAuth = /\.RequireAuthorization\s*\(/.test(after);

        endpoints.push({
          id: createId('ep'),
          path: fullPath,
          method,
          summary: `Minimal API ${method} ${fullPath}`,
          description: `ASP.NET Minimal API from ${path.relative(projectDir, file)}`,
          tags: [path.basename(file, '.cs')],
          isPublic: !isAuth,
          fields: extractPathParamFields(fullPath),
          expectedResponses: [{ statusCode: method === 'POST' ? 201 : 200, description: 'Success' }],
        });
      }
    }

    return buildCodeBlueprint({
      framework: this.framework,
      projectDir,
      baseUrl: baseUrl || 'http://localhost:5000',
      endpoints,
    });
  }
}
