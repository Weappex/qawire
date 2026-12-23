import type { FieldTypeAssertion, FieldValueType } from '../types/scenario.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const URL_RE = /^https?:\/\/[^\s]+$/i;

export interface ParsedStatusExpectation {
  statusCode: number;
  statusCodes?: number[];
  statusCodeRange?: [number, number];
}

export function parseStatusExpectationInput(raw: string | number): ParsedStatusExpectation {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { statusCode: Math.trunc(raw) };
  }
  const trimmed = String(raw || '').trim();
  if (!trimmed) return { statusCode: 200 };

  const pureRange = trimmed.match(/^(\d{3})\s*(?:-|to|\.\.)\s*(\d{3})$/i);
  if (pureRange) {
    const a = parseInt(pureRange[1], 10);
    const b = parseInt(pureRange[2], 10);
    const min = Math.min(a, b);
    const max = Math.max(a, b);
    return { statusCode: min, statusCodeRange: [min, max] };
  }

  const parts = trimmed.split(/[\s,|]+/).filter(Boolean);
  const codes = new Set<number>();

  for (const part of parts) {
    const rangeMatch = part.match(/^(\d{3})(?:-|\.\.)(\d{3})$/);
    if (rangeMatch) {
      const a = parseInt(rangeMatch[1], 10);
      const b = parseInt(rangeMatch[2], 10);
      const min = Math.min(a, b);
      const max = Math.min(Math.max(a, b), min + 100);
      for (let c = min; c <= max; c++) codes.add(c);
    } else if (/^\d{3}$/.test(part)) {
      codes.add(parseInt(part, 10));
    }
  }

  const sorted = Array.from(codes).sort((a, b) => a - b);
  if (sorted.length === 0) return { statusCode: 200 };
  if (sorted.length === 1) return { statusCode: sorted[0] };
  return { statusCode: sorted[0], statusCodes: sorted };
}

export function formatStatusExpectationInput(expected?: {
  statusCode?: number;
  statusCodes?: number[] | null;
  statusCodeRange?: [number, number] | null;
}): string {
  if (!expected) return '200';
  if (Array.isArray(expected.statusCodes) && expected.statusCodes.length > 0) {
    return expected.statusCodes.join(', ');
  }
  if (Array.isArray(expected.statusCodeRange) && expected.statusCodeRange.length === 2) {
    return `${expected.statusCodeRange[0]}-${expected.statusCodeRange[1]}`;
  }
  return String(expected.statusCode ?? 200);
}

export function detectSemanticValueType(value: unknown): FieldValueType {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'boolean') return 'boolean';
  if (typeof value === 'number') {
    return Number.isInteger(value) ? 'integer' : 'number';
  }
  if (typeof value === 'string') {
    if (UUID_RE.test(value)) return 'uuid';
    if (EMAIL_RE.test(value)) return 'email';
    if (ISO_DATE_RE.test(value)) return 'iso_date';
    if (URL_RE.test(value)) return 'url';
    return 'string';
  }
  return 'object';
}

export function inferShapeAssertionsFromSample(
  sample: any,
  prefix = '$',
  maxDepth = 3
): FieldTypeAssertion[] {
  const out: FieldTypeAssertion[] = [];
  if (sample === null || sample === undefined || typeof sample !== 'object') {
    out.push({
      path: prefix,
      expectedType: detectSemanticValueType(sample),
    });
    return out;
  }

  if (Array.isArray(sample)) {
    out.push({
      path: prefix,
      expectedType: 'array',
      nonEmpty: sample.length > 0,
    });
    if (sample.length > 0 && maxDepth > 0 && typeof sample[0] === 'object' && sample[0] !== null) {
      out.push(...inferShapeAssertionsFromSample(sample[0], `${prefix}[0]`, maxDepth - 1));
    }
    return out;
  }

  for (const [k, v] of Object.entries(sample)) {
    const childPath = `${prefix}.${k}`;
    const detected = detectSemanticValueType(v);
    if (detected === 'object' && maxDepth > 1 && v && Object.keys(v).length > 0) {
      out.push({ path: childPath, expectedType: 'object' });
      out.push(...inferShapeAssertionsFromSample(v, childPath, maxDepth - 1));
    } else if (detected === 'array') {
      out.push({
        path: childPath,
        expectedType: 'array',
        nonEmpty: Array.isArray(v) && v.length > 0,
      });
      if (Array.isArray(v) && v.length > 0 && maxDepth > 1 && typeof v[0] === 'object' && v[0] !== null) {
        out.push(...inferShapeAssertionsFromSample(v[0], `${childPath}[0]`, maxDepth - 1));
      }
    } else {
      out.push({
        path: childPath,
        expectedType: detected,
        nullable: v === null,
        nonEmpty: typeof v === 'string' && v.length > 0,
      });
    }
  }

  return out;
}

// ── Auto-Discovered Field Descriptors (Swagger / Observed 2xx / Request / AI) ──

export interface DiscoveredFieldDescriptor {
  path: string;
  label: string;
  expectedType: FieldValueType;
  nullable?: boolean;
  nonEmpty?: boolean;
  sample?: any;
  source: 'observed' | 'openapi' | 'request' | 'ai';
}

function mapSchemaTypeToValueType(schema: any): FieldValueType {
  if (!schema || typeof schema !== 'object') return 'string';
  const rawType = Array.isArray(schema.type)
    ? schema.type.find((t: string) => t !== 'null') || 'string'
    : schema.type;
  const fmt = String(schema.format || '').toLowerCase();

  if (rawType === 'array') return 'array';
  if (rawType === 'object' || schema.properties) return 'object';
  if (rawType === 'integer') return 'integer';
  if (rawType === 'number') return 'number';
  if (rawType === 'boolean') return 'boolean';
  if (rawType === 'null') return 'null';
  if (rawType === 'string' || !rawType) {
    if (fmt === 'uuid') return 'uuid';
    if (fmt === 'email') return 'email';
    if (fmt === 'date-time' || fmt === 'date') return 'iso_date';
    if (fmt === 'uri' || fmt === 'url') return 'url';
    return 'string';
  }
  return 'string';
}

function makeFieldLabel(path: string): string {
  if (path.startsWith('$.')) return path.slice(2);
  if (path.startsWith('$req.')) return `req.${path.slice(5)}`;
  return path;
}

/**
 * Recursively flatten an OpenAPI / JSON Schema response definition into
 * concrete JSONPath field descriptors for drag-and-drop and visual assertions.
 */
export function extractFieldsFromResponseSchema(
  schema: any,
  prefix = '$',
  maxDepth = 4
): DiscoveredFieldDescriptor[] {
  if (!schema || typeof schema !== 'object' || maxDepth < 0) return [];
  const out: DiscoveredFieldDescriptor[] = [];

  // Merge allOf properties if present
  let effective = schema;
  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const mergedProps: Record<string, any> = {};
    const mergedRequired: string[] = [];
    for (const part of schema.allOf) {
      if (part?.properties) Object.assign(mergedProps, part.properties);
      if (Array.isArray(part?.required)) mergedRequired.push(...part.required);
    }
    effective = { ...schema, type: 'object', properties: mergedProps, required: mergedRequired };
  } else if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    effective = schema.oneOf[0];
  } else if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    effective = schema.anyOf[0];
  }

  if (effective.type === 'array' || effective.items) {
    if (prefix !== '$') {
      out.push({
        path: prefix,
        label: makeFieldLabel(prefix),
        expectedType: 'array',
        nullable: Boolean(effective.nullable),
        nonEmpty: (effective.minItems ?? 0) > 0,
        source: 'openapi',
      });
    }
    if (effective.items && maxDepth > 0) {
      const itemType = mapSchemaTypeToValueType(effective.items);
      if (itemType === 'object' || effective.items.properties || effective.items.allOf) {
        out.push(...extractFieldsFromResponseSchema(effective.items, `${prefix}[0]`, maxDepth - 1));
      } else {
        out.push({
          path: `${prefix}[0]`,
          label: makeFieldLabel(`${prefix}[0]`),
          expectedType: itemType,
          nullable: Boolean(effective.items.nullable),
          sample: effective.items.example,
          source: 'openapi',
        });
      }
    }
    return out;
  }

  if (effective.properties && typeof effective.properties === 'object') {
    const requiredSet = new Set<string>(Array.isArray(effective.required) ? effective.required : []);
    for (const [key, propSchema] of Object.entries<any>(effective.properties)) {
      const childPath = `${prefix}.${key}`;
      const valType = mapSchemaTypeToValueType(propSchema);
      const isNullable =
        Boolean(propSchema?.nullable) ||
        (Array.isArray(propSchema?.type) && propSchema.type.includes('null'));

      if (valType === 'object' && propSchema?.properties && maxDepth > 1) {
        out.push({
          path: childPath,
          label: makeFieldLabel(childPath),
          expectedType: 'object',
          nullable: isNullable,
          nonEmpty: requiredSet.has(key),
          source: 'openapi',
        });
        out.push(...extractFieldsFromResponseSchema(propSchema, childPath, maxDepth - 1));
      } else if (valType === 'array' && maxDepth > 1) {
        out.push(...extractFieldsFromResponseSchema(propSchema, childPath, maxDepth - 1));
      } else {
        out.push({
          path: childPath,
          label: makeFieldLabel(childPath),
          expectedType: valType,
          nullable: isNullable,
          nonEmpty: valType === 'string' ? requiredSet.has(key) || (propSchema?.minLength ?? 0) > 0 : undefined,
          sample: propSchema?.example ?? propSchema?.default,
          source: 'openapi',
        });
      }
    }
  }

  return out;
}

/**
 * Flatten an observed live 2xx JSON response body into concrete JSONPath descriptors
 * including real sample values.
 */
export function extractFieldsFromSampleBody(
  sample: any,
  prefix = '$',
  maxDepth = 4
): DiscoveredFieldDescriptor[] {
  if (sample === null || sample === undefined || typeof sample !== 'object' || maxDepth < 0) {
    return [];
  }
  const out: DiscoveredFieldDescriptor[] = [];

  if (Array.isArray(sample)) {
    if (prefix !== '$') {
      out.push({
        path: prefix,
        label: makeFieldLabel(prefix),
        expectedType: 'array',
        nonEmpty: sample.length > 0,
        sample: `[${sample.length} items]`,
        source: 'observed',
      });
    }
    if (sample.length > 0 && maxDepth > 0) {
      const first = sample[0];
      if (first && typeof first === 'object') {
        out.push(...extractFieldsFromSampleBody(first, `${prefix}[0]`, maxDepth - 1));
      } else {
        out.push({
          path: `${prefix}[0]`,
          label: makeFieldLabel(`${prefix}[0]`),
          expectedType: detectSemanticValueType(first),
          sample: first,
          source: 'observed',
        });
      }
    }
    return out;
  }

  for (const [k, v] of Object.entries(sample)) {
    const childPath = `${prefix}.${k}`;
    const detected = detectSemanticValueType(v);
    if (detected === 'object' && v && Object.keys(v).length > 0 && maxDepth > 1) {
      out.push({
        path: childPath,
        label: makeFieldLabel(childPath),
        expectedType: 'object',
        nonEmpty: true,
        sample: `{${Object.keys(v).slice(0, 3).join(', ')}}`,
        source: 'observed',
      });
      out.push(...extractFieldsFromSampleBody(v, childPath, maxDepth - 1));
    } else if (detected === 'array') {
      out.push({
        path: childPath,
        label: makeFieldLabel(childPath),
        expectedType: 'array',
        nonEmpty: Array.isArray(v) && v.length > 0,
        sample: Array.isArray(v) ? `[${v.length} items]` : '[]',
        source: 'observed',
      });
      if (Array.isArray(v) && v.length > 0 && maxDepth > 1) {
        if (v[0] && typeof v[0] === 'object') {
          out.push(...extractFieldsFromSampleBody(v[0], `${childPath}[0]`, maxDepth - 1));
        } else {
          out.push({
            path: `${childPath}[0]`,
            label: makeFieldLabel(`${childPath}[0]`),
            expectedType: detectSemanticValueType(v[0]),
            sample: v[0],
            source: 'observed',
          });
        }
      }
    } else {
      out.push({
        path: childPath,
        label: makeFieldLabel(childPath),
        expectedType: detected,
        nullable: v === null,
        nonEmpty: typeof v === 'string' && v.length > 0,
        sample: typeof v === 'string' && v.length > 40 ? v.slice(0, 37) + '...' : v,
        source: 'observed',
      });
    }
  }

  return out;
}

// ── No-Code Visual Rule Builder <-> SafeExpressionEvaluator Compiler ──

export type VisualRuleOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'contains'
  | 'startsWith'
  | 'endsWith'
  | 'exists'
  | 'not_exists'
  | 'len_gt'
  | 'len_gte'
  | 'len_eq'
  | 'math_eq';

export type VisualMathOp = '+' | '-' | '*' | '/';

export interface VisualRuleDraft {
  left: string;
  operator: VisualRuleOperator;
  right: string;
  rightIsField?: boolean;
  mathOp?: VisualMathOp;
  mathRight?: string;
  mathRightIsField?: boolean;
}

function isFieldReferenceToken(raw: string): boolean {
  const s = raw.trim();
  return (
    s.startsWith('$.') ||
    s === '$' ||
    s.startsWith('$req.') ||
    s === '$req' ||
    (s.startsWith('{{') && s.endsWith('}}'))
  );
}

function formatRhsToken(raw: string, forceField?: boolean): string {
  const s = (raw ?? '').trim();
  if (!s) return "''";
  if (forceField || isFieldReferenceToken(s)) return s;
  if (/^(true|false|null)$/i.test(s)) return s.toLowerCase();
  if (/^-?\d+(\.\d+)?$/.test(s)) return s;
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s;
  }
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function stripQuotes(raw: string): string {
  const s = raw.trim();
  if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
    return s.slice(1, -1);
  }
  return s;
}

export function compileVisualRuleToExpression(rule: VisualRuleDraft): string {
  const left = (rule.left || '$.data').trim();
  switch (rule.operator) {
    case 'exists':
      return `${left} != null`;
    case 'not_exists':
      return `${left} == null`;
    case 'len_gt':
      return `len(${left}) > ${Number(rule.right || 0)}`;
    case 'len_gte':
      return `len(${left}) >= ${Number(rule.right || 1)}`;
    case 'len_eq':
      return `len(${left}) == ${Number(rule.right || 0)}`;
    case 'math_eq': {
      const a = formatRhsToken(rule.right, rule.rightIsField);
      const op = rule.mathOp || '+';
      const b = formatRhsToken(rule.mathRight || '0', rule.mathRightIsField);
      return `${left} == ${a} ${op} ${b}`;
    }
    case 'eq':
      return `${left} == ${formatRhsToken(rule.right, rule.rightIsField)}`;
    case 'neq':
      return `${left} != ${formatRhsToken(rule.right, rule.rightIsField)}`;
    case 'gt':
      return `${left} > ${formatRhsToken(rule.right, rule.rightIsField)}`;
    case 'gte':
      return `${left} >= ${formatRhsToken(rule.right, rule.rightIsField)}`;
    case 'lt':
      return `${left} < ${formatRhsToken(rule.right, rule.rightIsField)}`;
    case 'lte':
      return `${left} <= ${formatRhsToken(rule.right, rule.rightIsField)}`;
    case 'contains':
      return `${left} contains ${formatRhsToken(rule.right, rule.rightIsField)}`;
    case 'startsWith':
      return `${left} startsWith ${formatRhsToken(rule.right, rule.rightIsField)}`;
    case 'endsWith':
      return `${left} endsWith ${formatRhsToken(rule.right, rule.rightIsField)}`;
  }
}

/**
 * Parse a simple expression back into a VisualRuleDraft so existing expressions
 * open cleanly in the No-Code Visual Builder; returns null for complex custom formulas.
 */
export function parseExpressionToVisualRule(expression: string): VisualRuleDraft | null {
  const expr = (expression || '').trim();
  if (!expr || expr.includes('&&') || expr.includes('||')) return null;

  // exists($.path)
  const existsFn = expr.match(/^exists\(\s*([^)]+)\s*\)$/);
  if (existsFn) {
    return { left: existsFn[1].trim(), operator: 'exists', right: '' };
  }

  // len($.path) > N / >= N / == N  OR  $.path.length > N
  const lenFn = expr.match(/^len\(\s*([^)]+)\s*\)\s*(>|>=|==)\s*(\d+)$/);
  if (lenFn) {
    const opMap: Record<string, VisualRuleOperator> = {
      '>': 'len_gt',
      '>=': 'len_gte',
      '==': 'len_eq',
    };
    return { left: lenFn[1].trim(), operator: opMap[lenFn[2]], right: lenFn[3] };
  }
  const dotLen = expr.match(/^(\$[A-Za-z0-9_.\[\]-]+)\.length\s*(>|>=|==)\s*(\d+)$/);
  if (dotLen) {
    const opMap: Record<string, VisualRuleOperator> = {
      '>': 'len_gt',
      '>=': 'len_gte',
      '==': 'len_eq',
    };
    return { left: dotLen[1].trim(), operator: opMap[dotLen[2]], right: dotLen[3] };
  }

  // Math formula: LEFT == A (+|-|*|/) B
  const mathMatch = expr.match(
    /^((?:\$[A-Za-z0-9_.\[\]-]+|\{\{[^}]+\}\}))\s*==\s*((?:\$[A-Za-z0-9_.\[\]-]+|\{\{[^}]+\}\}|-?\d+(?:\.\d+)?))\s*([+\-*/])\s*((?:\$[A-Za-z0-9_.\[\]-]+|\{\{[^}]+\}\}|-?\d+(?:\.\d+)?))$/
  );
  if (mathMatch) {
    return {
      left: mathMatch[1].trim(),
      operator: 'math_eq',
      right: mathMatch[2].trim(),
      rightIsField: isFieldReferenceToken(mathMatch[2]),
      mathOp: mathMatch[3] as VisualMathOp,
      mathRight: mathMatch[4].trim(),
      mathRightIsField: isFieldReferenceToken(mathMatch[4]),
    };
  }

  // Null checks: LEFT != null / LEFT == null
  const nullCheck = expr.match(/^((?:\$[A-Za-z0-9_.\[\]-]+|\{\{[^}]+\}\}))\s*(!=|==)\s*null$/i);
  if (nullCheck) {
    return {
      left: nullCheck[1].trim(),
      operator: nullCheck[2] === '!=' ? 'exists' : 'not_exists',
      right: '',
    };
  }

  // Binary comparison: LEFT op RIGHT
  const binMatch = expr.match(
    /^((?:\$[A-Za-z0-9_.\[\]-]+|\{\{[^}]+\}\}))\s*(==|!=|>=|<=|>|<|contains|startsWith|endsWith)\s*(.+)$/
  );
  if (binMatch) {
    const opLookup: Record<string, VisualRuleOperator> = {
      '==': 'eq',
      '!=': 'neq',
      '>': 'gt',
      '>=': 'gte',
      '<': 'lt',
      '<=': 'lte',
      contains: 'contains',
      startsWith: 'startsWith',
      endsWith: 'endsWith',
    };
    const rhsRaw = binMatch[3].trim();
    // Bail to raw mode if RHS contains unquoted arithmetic or function calls
    if (/[+\-*/()]/.test(rhsRaw) && !rhsRaw.startsWith("'") && !rhsRaw.startsWith('"') && !rhsRaw.startsWith('{{')) {
      return null;
    }
    const isField = isFieldReferenceToken(rhsRaw);
    return {
      left: binMatch[1].trim(),
      operator: opLookup[binMatch[2]],
      right: isField ? rhsRaw : stripQuotes(rhsRaw),
      rightIsField: isField,
    };
  }

  return null;
}
