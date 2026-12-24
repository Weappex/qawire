import {
  extractJsonPath,
  type ProtocolAssertion,
  type ProtocolAssertionResult,
} from '@qawire/shared';
import { SafeExpressionEvaluator } from './expression-evaluator.js';

/**
 * Recursively interpolate {{state:KEY}} and {{KEY}} placeholders in strings, arrays, and objects.
 */
export function interpolateProtocolValue(
  value: any,
  variables: Record<string, any> = {},
  state: Record<string, any> = {}
): any {
  if (typeof value === 'string') {
    const exactMatch = value.match(/^\{\{\s*(state:)?([a-zA-Z0-9_.-]+)\s*\}\}$/);
    if (exactMatch) {
      const isState = Boolean(exactMatch[1]);
      const key = exactMatch[2];
      const resolved = isState
        ? (state[key] !== undefined ? state[key] : variables[key])
        : (variables[key] !== undefined ? variables[key] : state[key]);
      if (resolved !== undefined) return resolved;
    }

    let out = value.replace(/\{\{\s*(state:)?([a-zA-Z0-9_.-]+)\s*\}\}/g, (raw, isState, key) => {
      const resolved = isState
        ? (state[key] !== undefined ? state[key] : variables[key])
        : (variables[key] !== undefined ? variables[key] : state[key]);
      if (resolved === undefined || resolved === null) return raw;
      return typeof resolved === 'object' ? JSON.stringify(resolved) : String(resolved);
    });

    // Also resolve single-brace {KEY} placeholders when a matching variable/state value exists
    out = out.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (raw, key) => {
      const resolved = variables[key] !== undefined ? variables[key] : state[key];
      if (resolved === undefined || resolved === null) return raw;
      return typeof resolved === 'object' ? JSON.stringify(resolved) : String(resolved);
    });

    return out;
  }

  if (Array.isArray(value)) {
    return value.map((item) => interpolateProtocolValue(item, variables, state));
  }

  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = interpolateProtocolValue(v, variables, state);
    }
    return out;
  }

  return value;
}

function getJsonValueType(val: any): string {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  return typeof val;
}

/**
 * Evaluate a list of ProtocolAssertion items against a JSON/text payload.
 */
export function evaluateProtocolAssertions(
  assertions: ProtocolAssertion[] | undefined,
  payload: any,
  stateVariables: Record<string, any> = {},
  requestBody?: any
): ProtocolAssertionResult[] {
  if (!assertions || assertions.length === 0) return [];

  const results: ProtocolAssertionResult[] = [];

  for (const rule of assertions) {
    const desc =
      rule.description ||
      (rule.operator === 'expression'
        ? `Expression: ${rule.expression}`
        : `${rule.path || '$'} ${rule.operator}${rule.expected !== undefined ? ` ${JSON.stringify(rule.expected)}` : ''}`);

    if (rule.operator === 'expression') {
      if (!rule.expression) {
        results.push({
          description: desc,
          passed: false,
          error: 'Expression assertion requires non-empty expression string',
        });
        continue;
      }
      const evalRes = SafeExpressionEvaluator.evaluate(rule.expression, {
        responseBody: payload,
        requestBody,
        stateVariables,
      });
      results.push({
        description: desc,
        passed: evalRes.passed,
        expected: true,
        actual: evalRes.value,
        ...(evalRes.error ? { error: evalRes.error } : {}),
      });
      continue;
    }

    const path = rule.path?.trim() || '$';
    const actual = path === '$' ? payload : extractJsonPath(payload, path.startsWith('$') ? path : `$.${path}`);
    const expected = interpolateProtocolValue(rule.expected, stateVariables, stateVariables);

    switch (rule.operator) {
      case 'exists': {
        const passed = actual !== undefined && actual !== null;
        results.push({ description: desc, passed, expected: 'defined', actual });
        break;
      }
      case 'equals': {
        const passed = JSON.stringify(actual) === JSON.stringify(expected) || actual === expected;
        results.push({ description: desc, passed, expected, actual });
        break;
      }
      case 'contains': {
        let passed = false;
        if (typeof actual === 'string') {
          passed = actual.includes(String(expected ?? ''));
        } else if (Array.isArray(actual)) {
          passed = actual.some((item) => JSON.stringify(item) === JSON.stringify(expected) || item === expected);
        }
        results.push({ description: desc, passed, expected, actual });
        break;
      }
      case 'regex': {
        try {
          const re = new RegExp(String(expected ?? ''));
          const passed = actual !== undefined && actual !== null && re.test(String(actual));
          results.push({ description: desc, passed, expected, actual });
        } catch (err: any) {
          results.push({
            description: desc,
            passed: false,
            expected,
            actual,
            error: `Invalid regex: ${err?.message || 'unknown error'}`,
          });
        }
        break;
      }
      case 'json_type': {
        const actualType = getJsonValueType(actual);
        const passed = actualType === String(expected);
        results.push({ description: desc, passed, expected, actual: actualType });
        break;
      }
    }
  }

  return results;
}

/**
 * Truncate preview payloads to avoid bloating SQLite or memory on huge frames.
 */
export function boundPayloadPreview(payload: any, maxChars = 4096): any {
  if (payload === undefined || payload === null) return payload;
  if (typeof payload === 'string') {
    return payload.length > maxChars ? `${payload.slice(0, maxChars)}… [truncated]` : payload;
  }
  try {
    const str = JSON.stringify(payload);
    if (str.length <= maxChars) return payload;
    return `${str.slice(0, maxChars)}… [truncated]`;
  } catch {
    return String(payload).slice(0, maxChars);
  }
}
