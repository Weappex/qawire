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
  if (/^(?:i?(?:readonly)?dictionary|concurrentdictionary)<.+>$/i.test(clean)) {
    return { type: 'object' };
  }
  if (/^(?:list|ienumerable|icollection|ireadonlylist|ireadonlycollection|ilist|hashset)<.+>$/i.test(clean) || clean.endsWith('[]')) {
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

function extractGenericTypeArgs(rawType: string): string[] {
  const clean = rawType.replace(/\?$/, '').trim();
  const lt = clean.indexOf('<');
  const gt = clean.lastIndexOf('>');
  if (lt === -1 || gt <= lt) return [];
  return splitTopLevelCommas(clean.slice(lt + 1, gt));
}

function unwrapCollectionElementType(rawType: string): string | null {
  const clean = rawType.replace(/\?$/, '').trim();
  if (clean.endsWith('[]')) return clean.slice(0, -2).trim();
  const m = clean.match(/^(?:list|ienumerable|icollection|ireadonlylist|ireadonlycollection|ilist|hashset)<([\s\S]+)>$/i);
  return m ? m[1].trim() : null;
}

function unwrapDictionaryValueType(rawType: string): string | null {
  const clean = rawType.replace(/\?$/, '').trim();
  if (!/^(?:i?(?:readonly)?dictionary|concurrentdictionary)<[\s\S]+>$/i.test(clean)) return null;
  const args = extractGenericTypeArgs(clean);
  return args.length >= 2 ? args[1].trim() : null;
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

function extractBalancedBlock(source: string, openBraceIdx: number): string {
  let depth = 0;
  let inString: '"' | "'" | null = null;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = openBraceIdx; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      if (ch === '\\') {
        i++;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      continue;
    }
    if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(openBraceIdx + 1, i);
      }
    }
  }
  return source.slice(openBraceIdx + 1);
}

function findMatchingParen(source: string, openParenIdx: number): number {
  let depth = 0;
  let inString: '"' | "'" | null = null;
  for (let i = openParenIdx; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === inString) inString = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevelCommas(raw: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of raw) {
    if (ch === '<' || ch === '(' || ch === '[') depth++;
    else if (ch === '>' || ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (cur.trim()) parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseDataAnnotationValidations(attrBlock: string): {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  pattern?: string;
  format?: BlueprintField['format'];
  validations: Array<{ type: string; rule: string; value?: any }>;
} {
  const validations: Array<{ type: string; rule: string; value?: any }> = [];
  let required = false;
  let minLength: number | undefined;
  let maxLength: number | undefined;
  let minimum: number | undefined;
  let maximum: number | undefined;
  let pattern: string | undefined;
  let format: BlueprintField['format'];

  if (/\[Required\b/.test(attrBlock)) {
    required = true;
    validations.push({ type: 'required', rule: 'required' });
  }
  const maxLenMatch = attrBlock.match(/\[MaxLength\s*\(\s*(\d+)/);
  if (maxLenMatch) {
    maxLength = Number(maxLenMatch[1]);
    validations.push({ type: 'maxLength', rule: 'maxLength', value: maxLength });
  }
  const minLenMatch = attrBlock.match(/\[MinLength\s*\(\s*(\d+)/);
  if (minLenMatch) {
    minLength = Number(minLenMatch[1]);
    validations.push({ type: 'minLength', rule: 'minLength', value: minLength });
  }
  const strLenMatch = attrBlock.match(/\[StringLength\s*\(\s*(\d+)([^\]]*)\]/);
  if (strLenMatch) {
    maxLength = Number(strLenMatch[1]);
    validations.push({ type: 'maxLength', rule: 'maxLength', value: maxLength });
    const innerMin = strLenMatch[2].match(/MinimumLength\s*=\s*(\d+)/);
    if (innerMin) {
      minLength = Number(innerMin[1]);
      validations.push({ type: 'minLength', rule: 'minLength', value: minLength });
    }
  }
  const rangeMatch = attrBlock.match(/\[Range\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (rangeMatch) {
    minimum = Number(rangeMatch[1]);
    maximum = Number(rangeMatch[2]);
    validations.push({ type: 'min', rule: 'min', value: minimum });
    validations.push({ type: 'max', rule: 'max', value: maximum });
  }
  const regexMatch = attrBlock.match(/\[RegularExpression\s*\(\s*@?"([^"]+)"/);
  if (regexMatch) {
    pattern = regexMatch[1];
    validations.push({ type: 'pattern', rule: 'pattern', value: pattern });
  }
  if (/\[EmailAddress\b/.test(attrBlock)) {
    format = 'email';
    validations.push({ type: 'format', rule: 'email' });
  } else if (/\[Url\b/.test(attrBlock)) {
    format = 'uri';
    validations.push({ type: 'format', rule: 'uri' });
  } else if (/\[Phone\b/.test(attrBlock)) {
    validations.push({ type: 'format', rule: 'phone' });
  }

  return {
    required: required || undefined,
    minLength,
    maxLength,
    minimum,
    maximum,
    pattern,
    format,
    validations,
  };
}

type DtoFieldWithMeta = BlueprintField & { _rawType?: string };

interface IndexedDtoRegistry {
  fieldsByName: Map<string, BlueprintField[]>;
  rawByName: Map<string, { typeParams: string[]; fields: DtoFieldWithMeta[] }>;
}

function parseAutoPropertiesFromBody(classBody: string): DtoFieldWithMeta[] {
  const fields: DtoFieldWithMeta[] = [];
  const seen = new Set<string>();
  const propRegex =
    /((?:\[[^\]]+\]\s*)*)public\s+(?:required\s+|virtual\s+|override\s+|new\s+)?([\w<>?.\[\],\s]+?)\s+(\w+)\s*\{\s*get\s*;/g;
  let pm: RegExpExecArray | null;
  while ((pm = propRegex.exec(classBody)) !== null) {
    const attrBlock = pm[1] || '';
    const rawType = pm[2].trim();
    const rawName = pm[3];
    if (seen.has(rawName.toLowerCase())) continue;
    seen.add(rawName.toLowerCase());

    const isNullable = rawType.endsWith('?');
    const mapped = mapCSharpType(rawType);
    const fieldName = toCamelCase(rawName);
    const ann = parseDataAnnotationValidations(attrBlock);
    const hasRequiredKeyword = /\brequired\s+/.test(pm[0]);
    const required = Boolean(ann.required || hasRequiredKeyword || !isNullable);
    const format: BlueprintField['format'] =
      ann.format ||
      mapped.format ||
      (/email/i.test(fieldName) ? 'email' : /url|uri/i.test(fieldName) ? 'uri' : undefined);
    const validations = [...ann.validations];
    if (required && !validations.some((v) => v.type === 'required')) {
      validations.unshift({ type: 'required', rule: 'required' });
    }

    fields.push({
      name: fieldName,
      location: 'body',
      type: mapped.type,
      format,
      required,
      isRequired: required,
      ...(ann.minLength !== undefined ? { minLength: ann.minLength } : {}),
      ...(ann.maxLength !== undefined ? { maxLength: ann.maxLength } : {}),
      ...(ann.minimum !== undefined ? { minimum: ann.minimum } : {}),
      ...(ann.maximum !== undefined ? { maximum: ann.maximum } : {}),
      ...(ann.pattern !== undefined ? { pattern: ann.pattern } : {}),
      validations,
      _rawType: rawType,
    });
  }
  return fields;
}

function normalizeSimpleTypeName(raw: string): string {
  const clean = raw.replace(/\?$/, '').replace(/<[\s\S]*>/g, '').trim();
  return clean.includes('.') ? clean.split('.').pop()! : clean;
}

function substituteTypeParams(rawType: string, bindings: Map<string, string>): string {
  if (bindings.size === 0) return rawType;
  return rawType.replace(/\b([A-Za-z_]\w*)\b/g, (m) => bindings.get(m) ?? m);
}

function stripMeta(field: DtoFieldWithMeta): BlueprintField {
  const { _rawType: _ignore, ...clean } = field;
  return clean;
}

function expandNestedDtoFields(
  fields: DtoFieldWithMeta[],
  registry: IndexedDtoRegistry,
  prefix = '',
  depth = 0,
  visited = new Set<string>(),
  maxDepth = 3
): BlueprintField[] {
  const out: BlueprintField[] = [];
  for (const f of fields) {
    const rawType = f._rawType || '';
    const fullName = prefix ? `${prefix}.${f.name}` : f.name;
    const baseClean = stripMeta(f);
    baseClean.name = fullName;

    if (depth < maxDepth && rawType) {
      const elemType = unwrapCollectionElementType(rawType);
      const dictValType = unwrapDictionaryValueType(rawType);

      if (elemType) {
        const elemSimple = normalizeSimpleTypeName(elemType);
        const elemEntry = registry.rawByName.get(elemSimple);
        if (elemEntry && elemEntry.fields.length > 0 && !visited.has(elemSimple)) {
          out.push(baseClean);
          const nextVisited = new Set(visited);
          nextVisited.add(elemSimple);
          out.push(
            ...expandNestedDtoFields(
              elemEntry.fields,
              registry,
              `${fullName}[]`,
              depth + 1,
              nextVisited,
              maxDepth
            )
          );
          continue;
        }
      } else if (dictValType) {
        // Keep Dictionary<K, V> as a single object field (don't flatten dynamic keys)
        out.push({ ...baseClean, type: 'object' });
        continue;
      } else if (!isPrimitiveOrFrameworkType(rawType)) {
        const nestedSimple = normalizeSimpleTypeName(rawType);
        const nestedEntry = registry.rawByName.get(nestedSimple);
        if (nestedEntry && nestedEntry.fields.length > 0 && !visited.has(nestedSimple)) {
          out.push({ ...baseClean, type: 'object' });
          const nextVisited = new Set(visited);
          nextVisited.add(nestedSimple);
          out.push(
            ...expandNestedDtoFields(
              nestedEntry.fields,
              registry,
              fullName,
              depth + 1,
              nextVisited,
              maxDepth
            )
          );
          continue;
        }
      }
    }

    out.push(baseClean);
  }
  return out;
}

function buildSchemaFromRawType(
  rawType: string,
  registry: IndexedDtoRegistry,
  depth = 0,
  visited = new Set<string>(),
  maxDepth = 3
): Record<string, any> | undefined {
  if (depth > maxDepth) return undefined;
  let clean = rawType.replace(/\?$/, '').trim();
  // Unwrap Task<T> / ValueTask<T> / ActionResult<T>
  const outerWrap = clean.match(/^(?:Task|ValueTask|ActionResult|IActionResult)<([\s\S]+)>$/i);
  if (outerWrap) {
    clean = outerWrap[1].trim();
  }

  const elemType = unwrapCollectionElementType(clean);
  if (elemType) {
    const itemSchema = buildSchemaFromRawType(elemType, registry, depth + 1, visited, maxDepth);
    return {
      type: 'array',
      ...(itemSchema ? { items: itemSchema } : {}),
    };
  }

  const dictValType = unwrapDictionaryValueType(clean);
  if (dictValType) {
    const valSchema = buildSchemaFromRawType(dictValType, registry, depth + 1, visited, maxDepth);
    return {
      type: 'object',
      additionalProperties: valSchema || true,
    };
  }

  if (isPrimitiveOrFrameworkType(clean)) {
    const mapped = mapCSharpType(clean);
    return { type: mapped.type, ...(mapped.format ? { format: mapped.format } : {}) };
  }

  const simple = normalizeSimpleTypeName(clean);
  const entry = registry.rawByName.get(simple);
  if (!entry || visited.has(simple)) return undefined;

  const typeArgs = extractGenericTypeArgs(clean);
  const bindings = new Map<string, string>();
  entry.typeParams.forEach((tp, idx) => {
    if (typeArgs[idx]) bindings.set(tp, typeArgs[idx]);
  });

  const nextVisited = new Set(visited);
  nextVisited.add(simple);

  const properties: Record<string, any> = {};
  const required: string[] = [];
  for (const f of entry.fields) {
    const resolvedFieldType = substituteTypeParams(f._rawType || f.type, bindings);
    const propSchema =
      buildSchemaFromRawType(resolvedFieldType, registry, depth + 1, nextVisited, maxDepth) || {
        type: f.type,
        ...(f.format ? { format: f.format } : {}),
      };
    properties[f.name] = propSchema;
    if (f.required || f.isRequired) required.push(f.name);
  }
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
  };
}

function isPrimitiveOrFrameworkType(rawType: string): boolean {
  const clean = normalizeSimpleTypeName(rawType).toLowerCase();
  return [
    'string',
    'int',
    'int32',
    'int64',
    'long',
    'short',
    'byte',
    'bool',
    'boolean',
    'decimal',
    'double',
    'float',
    'guid',
    'datetime',
    'datetimeoffset',
    'dateonly',
    'timeonly',
    'timespan',
    'object',
    'cancellationtoken',
    'httpcontext',
    'httprequest',
    'httpresponse',
    'iformfile',
    'claimsprincipal',
    'imediator',
    'isender',
  ].includes(clean);
}

/**
 * Index C# records, structs, and DTO/Command/Response classes across the project
 * with transitive base-class inheritance and DataAnnotations support.
 */
function indexCSharpDtos(sources: string[]): IndexedDtoRegistry {
  const rawDtos = new Map<string, { baseType?: string; typeParams: string[]; fields: DtoFieldWithMeta[] }>();

  const registerRaw = (
    name: string,
    baseType: string | undefined,
    typeParams: string[],
    fields: DtoFieldWithMeta[]
  ) => {
    if (!name) return;
    const prev = rawDtos.get(name);
    if (!prev) {
      rawDtos.set(name, { baseType, typeParams, fields });
      return;
    }
    const byName = new Map<string, DtoFieldWithMeta>();
    for (const f of prev.fields) byName.set(f.name.toLowerCase(), f);
    for (const f of fields) byName.set(f.name.toLowerCase(), f);
    rawDtos.set(name, {
      baseType: prev.baseType || baseType,
      typeParams: prev.typeParams.length > 0 ? prev.typeParams : typeParams,
      fields: Array.from(byName.values()),
    });
  };

  for (const src of sources) {
    // 1. Positional records (with optional inheritance and optional { ... } body properties)
    const recordRegex =
      /(?:public|internal)\s+(?:sealed\s+|abstract\s+|partial\s+)*record(?:\s+(?:class|struct))?\s+(\w+)(?:\s*<([^>]*)>)?\s*\(/g;
    let rm: RegExpExecArray | null;
    while ((rm = recordRegex.exec(src)) !== null) {
      const typeName = rm[1];
      const typeParams = rm[2]
        ? rm[2].split(',').map((t) => t.trim()).filter(Boolean)
        : [];
      const openParen = rm.index + rm[0].length - 1;
      const closeParen = findMatchingParen(src, openParen);
      if (closeParen < 0) continue;
      const paramsRaw = src.slice(openParen + 1, closeParen);

      const afterParen = src.slice(closeParen + 1, Math.min(src.length, closeParen + 300));
      const baseMatch = afterParen.match(/^\s*:\s*([A-Za-z0-9_.<>]+)/);
      const baseType = baseMatch ? normalizeSimpleTypeName(baseMatch[1]) : undefined;

      const fields: DtoFieldWithMeta[] = [];
      for (const part of splitTopLevelCommas(paramsRaw)) {
        const attrBlock = part.match(/^((?:\[[^\]]+\]\s*)+)/)?.[1] || '';
        const cleaned = part.replace(/\[[^\]]+\]/g, '').trim();
        const pm = cleaned.match(/^([\w<>?.\[\],\s]+?)\s+(\w+)(?:\s*=\s*([\s\S]+))?$/);
        if (!pm) continue;
        const rawType = pm[1].trim();
        const rawName = pm[2];
        const hasDefault = pm[3] !== undefined;
        const isNullable = rawType.endsWith('?');
        const mapped = mapCSharpType(rawType);
        const fieldName = toCamelCase(rawName);
        const ann = parseDataAnnotationValidations(attrBlock);
        const required = Boolean(ann.required || (!isNullable && !hasDefault));
        const format: BlueprintField['format'] =
          ann.format ||
          mapped.format ||
          (/email/i.test(fieldName) ? 'email' : /url|uri/i.test(fieldName) ? 'uri' : undefined);
        const validations = [...ann.validations];
        if (required && !validations.some((v) => v.type === 'required')) {
          validations.unshift({ type: 'required', rule: 'required' });
        }
        fields.push({
          name: fieldName,
          location: 'body',
          type: mapped.type,
          format,
          required,
          isRequired: required,
          ...(ann.minLength !== undefined ? { minLength: ann.minLength } : {}),
          ...(ann.maxLength !== undefined ? { maxLength: ann.maxLength } : {}),
          ...(ann.minimum !== undefined ? { minimum: ann.minimum } : {}),
          ...(ann.maximum !== undefined ? { maximum: ann.maximum } : {}),
          ...(ann.pattern !== undefined ? { pattern: ann.pattern } : {}),
          validations,
          _rawType: rawType,
        });
      }

      // Also parse optional body properties inside `{ ... }`
      const braceMatch = afterParen.match(/^[^{;]*\{/);
      if (braceMatch) {
        const openBraceIdx = closeParen + 1 + braceMatch[0].length - 1;
        const body = extractBalancedBlock(src, openBraceIdx);
        fields.push(...parseAutoPropertiesFromBody(body));
      }

      if (fields.length > 0 || baseType) {
        registerRaw(typeName, baseType, typeParams, fields);
      }
    }

    // 2. Non-positional records, structs, and classes (all public/internal DTO-capable types)
    const classRegex =
      /(?:public|internal)\s+(?:sealed\s+|abstract\s+|partial\s+)*(?:class|struct|record(?:\s+(?:class|struct))?)\s+(\w+)(?:\s*<([^>]*)>)?\s*(?::\s*([^{;]+))?\{/g;
    let cm: RegExpExecArray | null;
    while ((cm = classRegex.exec(src)) !== null) {
      const typeName = cm[1];
      if (/(?:Controller|Hub|Service|Repository|Handler|Validator|Middleware|DbContext|Program|Startup)$/.test(typeName)) {
        continue;
      }
      const typeParams = cm[2]
        ? cm[2].split(',').map((t) => t.trim()).filter(Boolean)
        : [];
      const inheritance = (cm[3] || '').replace(/\bwhere\b[\s\S]*$/i, '').trim();
      const firstBase = inheritance ? splitTopLevelCommas(inheritance)[0] : undefined;
      const baseType =
        firstBase && !/^I[A-Z]/.test(normalizeSimpleTypeName(firstBase))
          ? normalizeSimpleTypeName(firstBase)
          : undefined;
      const openIdx = cm.index + cm[0].length - 1;
      const classBody = extractBalancedBlock(src, openIdx);
      const fields = parseAutoPropertiesFromBody(classBody);
      if (fields.length > 0 || baseType) {
        registerRaw(typeName, baseType, typeParams, fields);
      }
    }
  }

  // 3. Resolve transitive inheritance (cycle-safe; child overrides same-named parent field)
  const rawByName = new Map<string, { typeParams: string[]; fields: DtoFieldWithMeta[] }>();
  const resolveRawDto = (typeName: string, visited = new Set<string>()): DtoFieldWithMeta[] => {
    if (rawByName.has(typeName)) return rawByName.get(typeName)!.fields;
    if (visited.has(typeName)) return [];
    const entry = rawDtos.get(typeName);
    if (!entry) return [];
    visited.add(typeName);

    const parentFields = entry.baseType ? resolveRawDto(entry.baseType, visited) : [];
    const byName = new Map<string, DtoFieldWithMeta>();
    for (const pf of parentFields) byName.set(pf.name.toLowerCase(), { ...pf });
    for (const cf of entry.fields) byName.set(cf.name.toLowerCase(), { ...cf });
    const finalFields = Array.from(byName.values());
    rawByName.set(typeName, { typeParams: entry.typeParams, fields: finalFields });
    return finalFields;
  };

  for (const name of rawDtos.keys()) {
    resolveRawDto(name);
  }

  const registry: IndexedDtoRegistry = {
    fieldsByName: new Map(),
    rawByName,
  };

  // 4. Expand nested DTOs & List<NestedDto> (max depth 3, cycle-safe)
  for (const [name, entry] of rawByName.entries()) {
    if (entry.fields.length > 0) {
      const expanded = expandNestedDtoFields(
        entry.fields,
        registry,
        '',
        0,
        new Set([name]),
        3
      );
      registry.fieldsByName.set(name, expanded);
    }
  }
  return registry;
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
    const dtoRegistry = indexCSharpDtos(allSources);
    const dtoMap = dtoRegistry.fieldsByName;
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
          const pathParamNames = new Set(fields.map((f) => f.name.toLowerCase()));
          const expectedResponses: Array<{ statusCode: number; description: string }> = [];
          let responseSchema: Record<string, any> | undefined;

          // Parse [ProducesResponseType(typeof(T), 200)] and [ProducesResponseType<T>(200)] (supports nested generics!)
          const producesGenericRe = /\[ProducesResponseType<\s*([\w.<>?,\s]+?)\s*>\s*\(\s*(?:StatusCodes\.Status(\d+)|(\d{3}))/g;
          let prm: RegExpExecArray | null;
          while ((prm = producesGenericRe.exec(attrBlock)) !== null) {
            const status = Number(prm[2] || prm[3]) || 200;
            const rawRespType = prm[1].trim();
            const respType = normalizeSimpleTypeName(rawRespType);
            expectedResponses.push({ statusCode: status, description: rawRespType });
            if (status >= 200 && status < 300 && !responseSchema) {
              responseSchema =
                buildSchemaFromRawType(rawRespType, dtoRegistry) ||
                (dtoMap.has(respType) ? buildSchemaFromRawType(respType, dtoRegistry) : undefined);
            }
          }
          const producesTypeofRe =
            /\[ProducesResponseType\s*\(\s*typeof\s*\(\s*([\w.<>?,\s]+?)\s*\)\s*(?:,\s*(?:StatusCodes\.Status(\d+)|(\d{3})))?/g;
          while ((prm = producesTypeofRe.exec(attrBlock)) !== null) {
            const status = Number(prm[2] || prm[3]) || 200;
            const rawRespType = prm[1].trim();
            const respType = normalizeSimpleTypeName(rawRespType);
            if (!expectedResponses.some((r) => r.statusCode === status)) {
              expectedResponses.push({ statusCode: status, description: rawRespType });
            }
            if (status >= 200 && status < 300 && !responseSchema) {
              responseSchema = buildSchemaFromRawType(rawRespType, dtoRegistry);
            }
          }
          if (!responseSchema) {
            const returnTypeMatch = attrBlock.match(/ActionResult<\s*([\w.<>?,\s]+?)\s*>/);
            if (returnTypeMatch) {
              responseSchema = buildSchemaFromRawType(returnTypeMatch[1].trim(), dtoRegistry);
            }
          }
          if (expectedResponses.length === 0) {
            expectedResponses.push({ statusCode: method === 'POST' ? 201 : 200, description: 'Success' });
          }

          // Extract [FromQuery], [FromBody], implicit body DTOs, and scalar query params using balanced parens
          if (nextSigIdx >= 0) {
            const sigEndIdx = findMatchingParen(classBody, nextSigIdx);
            if (sigEndIdx > nextSigIdx) {
              const sig = classBody.slice(nextSigIdx + 1, sigEndIdx);
              const existingFieldNames = new Set(fields.map((f) => f.name.toLowerCase()));
              const isWriteMethod = method === 'POST' || method === 'PUT' || method === 'PATCH';

              for (const rawParam of splitTopLevelCommas(sig)) {
                const param = rawParam.trim();
                if (!param) continue;
                const hasFromBody = /\[FromBody\b/.test(param);
                const hasFromQuery = /\[FromQuery\b/.test(param);
                const hasFromRoute = /\[FromRoute\b/.test(param);
                const hasFromHeader = /\[FromHeader\b/.test(param);
                const hasFromServices = /\[FromServices\b/.test(param);
                if (hasFromServices || hasFromRoute || hasFromHeader) continue;

                const withoutAttrs = param.replace(/\[[^\]]+\]\s*/g, '').trim();
                const pm = withoutAttrs.match(/^([\w<>?.\[\]]+)\s+(\w+)(?:\s*=\s*([\s\S]+))?$/);
                if (!pm) continue;
                const rawType = pm[1];
                const rawName = pm[2];
                const hasDefault = pm[3] !== undefined;
                const isOptional = rawType.endsWith('?') || hasDefault;
                const simpleType = normalizeSimpleTypeName(rawType);

                if (isPrimitiveOrFrameworkType(simpleType) || /^I[A-Z]/.test(simpleType)) {
                  if (
                    simpleType.toLowerCase().includes('cancellationtoken') ||
                    simpleType.toLowerCase().includes('httpcontext') ||
                    /^I[A-Z]/.test(simpleType)
                  ) {
                    continue;
                  }
                  if (hasFromQuery || (!hasFromBody && !pathParamNames.has(rawName.toLowerCase()))) {
                    const mapped = mapCSharpType(rawType);
                    if (!existingFieldNames.has(rawName.toLowerCase())) {
                      existingFieldNames.add(rawName.toLowerCase());
                      fields.push({
                        name: rawName,
                        location: 'query',
                        type: mapped.type,
                        format: mapped.format,
                        required: !isOptional,
                        isRequired: !isOptional,
                        validations: isOptional ? [] : [{ type: 'required', rule: 'required' }],
                      });
                    }
                  }
                  continue;
                }

                const dtoFields = dtoMap.get(simpleType);
                if (dtoFields && dtoFields.length > 0) {
                  if (hasFromQuery || (!hasFromBody && !isWriteMethod)) {
                    for (const df of dtoFields) {
                      if (!existingFieldNames.has(df.name.toLowerCase())) {
                        existingFieldNames.add(df.name.toLowerCase());
                        fields.push({ ...df, location: 'query' });
                      }
                    }
                  } else if (hasFromBody || isWriteMethod) {
                    for (const df of dtoFields) {
                      if (!existingFieldNames.has(df.name.toLowerCase())) {
                        existingFieldNames.add(df.name.toLowerCase());
                        fields.push({ ...df, location: 'body' });
                      }
                    }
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
            ...(responseSchema ? { responseSchema } : {}),
            expectedResponses,
          });
        }
      }

      // 2. Minimal APIs (.MapGet("/path", (Dto req, int page) => ...))
      const minimalRegex = /\.Map(Get|Post|Put|Patch|Delete)\s*\(\s*"([^"]+)"/g;
      let minMatch: RegExpExecArray | null;
      while ((minMatch = minimalRegex.exec(src)) !== null) {
        const method = minMatch[1].toUpperCase() as HttpMethod;
        const fullPath = normalizeRoutePath('', minMatch[2]);
        const after = src.slice(minMatch.index, Math.min(src.length, minMatch.index + 500));
        const isAuth = /\.RequireAuthorization\s*\(/.test(after);
        const minFields = extractPathParamFields(fullPath);
        const existingNames = new Set(minFields.map((f) => f.name.toLowerCase()));
        const isWriteMethod = method === 'POST' || method === 'PUT' || method === 'PATCH';

        const lambdaOpen = after.indexOf('(', after.indexOf(','));
        if (lambdaOpen >= 0) {
          const lambdaClose = findMatchingParen(after, lambdaOpen);
          if (lambdaClose > lambdaOpen && /^\s*(?:async\s*)?=>/.test(after.slice(lambdaClose + 1, lambdaClose + 12)) || /^\s*=>/.test(after.slice(lambdaClose + 1, lambdaClose + 8))) {
            const sig = after.slice(lambdaOpen + 1, lambdaClose);
            for (const rawParam of splitTopLevelCommas(sig)) {
              const cleaned = rawParam.replace(/\[[^\]]+\]\s*/g, '').trim();
              const pm = cleaned.match(/^([\w<>?.\[\]]+)\s+(\w+)(?:\s*=\s*([\s\S]+))?$/);
              if (!pm) continue;
              const simpleType = normalizeSimpleTypeName(pm[1]);
              if (dtoMap.has(simpleType)) {
                for (const df of dtoMap.get(simpleType)!) {
                  if (!existingNames.has(df.name.toLowerCase())) {
                    existingNames.add(df.name.toLowerCase());
                    minFields.push({ ...df, location: isWriteMethod ? 'body' : 'query' });
                  }
                }
              } else if (
                !isPrimitiveOrFrameworkType(simpleType) ||
                simpleType.toLowerCase().includes('cancellationtoken') ||
                simpleType.toLowerCase().includes('httpcontext')
              ) {
                continue;
              } else if (!existingNames.has(pm[2].toLowerCase())) {
                existingNames.add(pm[2].toLowerCase());
                const mapped = mapCSharpType(pm[1]);
                const isOptional = pm[1].endsWith('?') || pm[3] !== undefined;
                minFields.push({
                  name: pm[2],
                  location: 'query',
                  type: mapped.type,
                  format: mapped.format,
                  required: !isOptional,
                  isRequired: !isOptional,
                  validations: isOptional ? [] : [{ type: 'required', rule: 'required' }],
                });
              }
            }
          }
        }

        endpoints.push({
          id: createId('ep'),
          path: fullPath,
          method,
          summary: `Minimal API ${method} ${fullPath}`,
          description: `ASP.NET Minimal API from ${path.relative(projectDir, file)}`,
          tags: [path.basename(file, '.cs')],
          isPublic: !isAuth,
          fields: minFields,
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
