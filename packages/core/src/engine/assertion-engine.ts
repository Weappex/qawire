import {
  AssertionResult,
  BusinessAssertion,
  FieldTypeAssertion,
  ScenarioExpectation,
  detectSemanticValueType,
  extractJsonPath,
  createId,
} from '@qawire/shared';
import { HttpClient, HttpResponseResult } from './http-client.js';
import { ExecutionStateMachine } from './state-machine.js';
import { SafeExpressionEvaluator } from './expression-evaluator.js';

export interface SchemaValidationResult {
  valid: boolean;
  errors: string[];
}

export interface AssertionContext {
  baseUrl: string;
  httpClient: HttpClient;
  stateMachine: ExecutionStateMachine;
  defaultHeaders?: Record<string, string>;
  requestBody?: any;
  checkDataExposure?: boolean;
}

const SENSITIVE_LEAK_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Node.js stack trace', regex: /(?:\\n|\n)\s+at\s+[\w.<>]+\s+\([^)]+:\d+:\d+\)/ },
  { label: 'Python traceback', regex: /Traceback \(most recent call last\):/ },
  {
    label: 'SQL error leak',
    regex: /\b(?:SQLSTATE\[[0-9A-Z]+\]|SqlState:\s*[0-9A-Z]{5}\b|Npgsql\.PostgresException\b|Microsoft\.EntityFrameworkCore\.\w+Exception\b|ORA-\d{5}\b|PG::\w+Error\b|sqlite3\.OperationalError\b)/,
  },
  {
    label: '.NET stack trace',
    regex: /\b(?:System|Microsoft|Npgsql|Swashbuckle)(?:\.\w+)*Exception\b[\s\S]*?(?:\\n|\n)\s*at\s+[\w.<>]+\.|\bin\s+\/[^\s"']+\.cs:line\s+\d+/,
  },
  { label: 'Bcrypt password hash', regex: /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/ },
];

export class AssertionEngine {
  /**
   * Evaluate synchronous assertion layers (Status, JSON Schema, Body Contains,
   * Body Not Contains, Body Exact Match, Headers, Response Time, Security Data Exposure).
   */
  evaluateExpectation(
    resultId: string,
    expectation: ScenarioExpectation,
    response: HttpResponseResult,
    options?: {
      checkDataExposure?: boolean;
      requestBody?: any;
      stateVariables?: Record<string, any>;
    }
  ): AssertionResult[] {
    const results: AssertionResult[] = [];

    // ── Layer 1: Multi-Code List, Status Code Range, or Exact Status Code ──
    if (Array.isArray(expectation.statusCodes) && expectation.statusCodes.length > 0) {
      const allowed = expectation.statusCodes;
      const passed = allowed.includes(response.statusCode);
      results.push({
        id: createId('ast'),
        resultId,
        type: 'status_codes',
        description: `HTTP Status Code in [${allowed.join(', ')}]`,
        passed,
        expected: allowed.join(', '),
        actual: response.statusCode,
        message: passed
          ? null
          : `Expected HTTP status in [${allowed.join(', ')}], but received ${response.statusCode}`,
        severity: 'critical',
      });
    } else if (expectation.statusCodeRange) {
      const [min, max] = expectation.statusCodeRange;
      const passed = response.statusCode >= min && response.statusCode <= max;
      results.push({
        id: createId('ast'),
        resultId,
        type: 'status_code_range',
        description: `HTTP Status Code between ${min} and ${max}`,
        passed,
        expected: `${min}-${max}`,
        actual: response.statusCode,
        message: passed ? null : `Expected HTTP status ${min}-${max}, but received ${response.statusCode}`,
        severity: 'critical',
      });
    } else if (expectation.statusCode) {
      const passed = response.statusCode === expectation.statusCode;
      results.push({
        id: createId('ast'),
        resultId,
        type: 'status_code',
        description: `HTTP Status Code equals ${expectation.statusCode}`,
        passed,
        expected: expectation.statusCode,
        actual: response.statusCode,
        message: passed ? null : `Expected HTTP status ${expectation.statusCode}, but received ${response.statusCode}`,
        severity: 'critical',
      });
    }

    // ── Layer 2: Response JSON Schema Validation ──
    if (expectation.bodySchema && typeof expectation.bodySchema === 'object') {
      const validation = this.validateJsonSchema(response.body, expectation.bodySchema, '$');
      results.push({
        id: createId('ast'),
        resultId,
        type: 'body_schema',
        description: 'Response body matches expected JSON schema',
        passed: validation.valid,
        expected: expectation.bodySchema,
        actual: validation.valid ? 'Valid schema' : validation.errors,
        message: validation.valid ? null : `Schema validation failed: ${validation.errors.join('; ')}`,
        severity: 'major',
      });
    }

    // ── Layer 2b: Field Type & Shape Assertions (Type check without brittle exact values) ──
    if (Array.isArray(expectation.fieldTypes) && expectation.fieldTypes.length > 0) {
      for (const ft of expectation.fieldTypes) {
        results.push(this.evaluateFieldTypeAssertion(resultId, ft, response.body));
      }
    }

    // ── Layer 3: Body Contains (supports top-level keys, dot paths, JSONPath, and '*') ──
    if (expectation.bodyContains && typeof expectation.bodyContains === 'object') {
      for (const [key, expectedVal] of Object.entries(expectation.bodyContains)) {
        const actualVal = this.resolveFieldValue(response.body, key);
        const passed =
          actualVal !== undefined &&
          (expectedVal === '*' || this.deepEqual(actualVal, expectedVal));
        results.push({
          id: createId('ast'),
          resultId,
          type: 'body_contains',
          description: `Response body contains '${key}'`,
          passed,
          expected: expectedVal,
          actual: actualVal,
          message: passed
            ? null
            : `Field '${key}' was missing or did not match expected value in response body`,
          severity: 'major',
        });
      }
    }

    // ── Layer 4: Body Not Contains ──
    if (Array.isArray(expectation.bodyNotContains) && expectation.bodyNotContains.length > 0) {
      const bodyStr =
        typeof response.body === 'string'
          ? response.body
          : JSON.stringify(response.body ?? '');

      for (const forbidden of expectation.bodyNotContains) {
        const found = bodyStr.includes(forbidden);
        results.push({
          id: createId('ast'),
          resultId,
          type: 'body_not_contains',
          description: `Response body does NOT contain "${forbidden}"`,
          passed: !found,
          expected: `Absent: "${forbidden}"`,
          actual: found ? `Found "${forbidden}"` : 'Not found',
          message: found ? `Forbidden value "${forbidden}" was exposed in response body` : null,
          severity: 'major',
        });
      }
    }

    // ── Layer 5: Body Exact Match ──
    if (expectation.bodyExactMatch !== undefined && expectation.bodyExactMatch !== null) {
      const passed = this.deepEqual(response.body, expectation.bodyExactMatch);
      results.push({
        id: createId('ast'),
        resultId,
        type: 'body_exact',
        description: 'Response body matches expected payload exactly',
        passed,
        expected: expectation.bodyExactMatch,
        actual: response.body,
        message: passed ? null : 'Response body did not exactly match expected payload',
        severity: 'major',
      });
    }

    // ── Layer 5b: Safe Math & Business Expression Assertions ──
    if (Array.isArray(expectation.expressions) && expectation.expressions.length > 0) {
      for (const exprRule of expectation.expressions) {
        if (!exprRule?.expression?.trim()) continue;
        const evalRes = SafeExpressionEvaluator.evaluate(exprRule.expression, {
          responseBody: response.body,
          requestBody: options?.requestBody,
          stateVariables: options?.stateVariables,
          tolerance: exprRule.tolerance,
        });
        const passed = evalRes.passed && !evalRes.error;
        let detailSuffix = '';
        if (!passed && evalRes.resolvedRefs && Object.keys(evalRes.resolvedRefs).length > 0) {
          const parts = Object.entries(evalRes.resolvedRefs).map(([k, v]) => {
            if (v === undefined) return `${k} = undefined`;
            try {
              const s = JSON.stringify(v);
              return `${k} = ${s && s.length > 60 ? s.slice(0, 57) + '...' : s}`;
            } catch {
              return `${k} = ${String(v)}`;
            }
          });
          const hasUndefined = Object.values(evalRes.resolvedRefs).some((v) => v === undefined);
          const topKeys =
            hasUndefined && response.body && typeof response.body === 'object' && !Array.isArray(response.body)
              ? `; response keys: ${Object.keys(response.body).slice(0, 8).join(', ')}`
              : '';
          detailSuffix = ` [${parts.join(', ')}${topKeys}]`;
        }
        results.push({
          id: createId('ast'),
          resultId,
          type: 'expression',
          description: exprRule.description || `Expression holds: ${exprRule.expression}`,
          passed,
          expected: exprRule.expression,
          actual: evalRes.error ? `Error: ${evalRes.error}` : evalRes.value,
          message: passed
            ? null
            : evalRes.error
              ? `Expression error in "${exprRule.expression}": ${evalRes.error}`
              : `Expression evaluated to false: ${exprRule.expression}${detailSuffix}`,
          severity: 'major',
        });
      }
    }

    // ── Layer 6: Expected Headers & Max Latency Duration ──
    if (expectation.headers) {
      for (const [headerKey, expectedHeaderVal] of Object.entries(expectation.headers)) {
        const actualHeaderVal = response.headers[headerKey.toLowerCase()];
        const passed =
          actualHeaderVal !== undefined &&
          (expectedHeaderVal === '*' || actualHeaderVal.includes(expectedHeaderVal));
        results.push({
          id: createId('ast'),
          resultId,
          type: 'header_value',
          description: `Header '${headerKey}' matches expected value`,
          passed,
          expected: expectedHeaderVal,
          actual: actualHeaderVal,
          message: passed
            ? null
            : `Expected header '${headerKey}: ${expectedHeaderVal}', got '${actualHeaderVal}'`,
          severity: 'minor',
        });
      }
    }

    if (expectation.maxDuration) {
      const passed = response.durationMs <= expectation.maxDuration;
      results.push({
        id: createId('ast'),
        resultId,
        type: 'response_time',
        description: `Response time SLA under ${expectation.maxDuration}ms`,
        passed,
        expected: `< ${expectation.maxDuration}ms`,
        actual: `${response.durationMs}ms`,
        message: passed
          ? null
          : `Response latency ${response.durationMs}ms exceeded threshold of ${expectation.maxDuration}ms`,
        severity: 'minor',
      });
    }

    // ── Layer 8: Security Exposure Check (stack traces, SQL errors, password hashes) ──
    if (options?.checkDataExposure !== false && response.body !== null && response.body !== undefined) {
      results.push(...this.checkSecurityExposure(resultId, response.body));
    }

    return results;
  }

  /**
   * Evaluate all layers including Layer 7 async cross-request Business Logic assertions.
   */
  async evaluateAll(
    resultId: string,
    expectation: ScenarioExpectation,
    response: HttpResponseResult,
    context?: AssertionContext
  ): Promise<AssertionResult[]> {
    const results = this.evaluateExpectation(resultId, expectation, response, {
      checkDataExposure: context?.checkDataExposure,
      requestBody: context?.requestBody,
      stateVariables: context?.stateMachine?.getAllVariables(),
    });

    if (
      context &&
      Array.isArray(expectation.businessAssertions) &&
      expectation.businessAssertions.length > 0
    ) {
      for (const assertion of expectation.businessAssertions) {
        const bizResult = await this.evaluateBusinessAssertion(resultId, assertion, context);
        results.push(bizResult);
      }
    }

    return results;
  }

  /**
   * Layer 7: Execute cross-request business logic assertion against checkEndpoint.
   */
  async evaluateBusinessAssertion(
    resultId: string,
    assertion: BusinessAssertion,
    context: AssertionContext
  ): Promise<AssertionResult> {
    const normalizedBase = context.baseUrl.replace(/\/+$/, '');
    const resolvedPath = context.stateMachine.interpolate(assertion.checkEndpoint.path);
    const url = resolvedPath.startsWith('http')
      ? resolvedPath
      : `${normalizedBase}${resolvedPath.startsWith('/') ? '' : '/'}${resolvedPath}`;

    const headers: Record<string, string> = { ...(context.defaultHeaders || {}) };
    const activeToken = context.stateMachine.getVariable('AUTH_TOKEN');
    if (activeToken && !headers['Authorization'] && !headers['authorization']) {
      headers['Authorization'] = `Bearer ${activeToken}`;
    }

    const checkRes = await context.httpClient.request({
      url,
      method: assertion.checkEndpoint.method,
      headers,
    });

    if (checkRes.isError || checkRes.statusCode >= 400) {
      return {
        id: createId('ast'),
        resultId,
        type: 'business_logic',
        description: assertion.description,
        passed: false,
        expected: assertion.expected,
        actual: `HTTP ${checkRes.statusCode}`,
        message: `Business check endpoint ${assertion.checkEndpoint.method} ${resolvedPath} failed with HTTP ${checkRes.statusCode}`,
        severity: 'major',
      };
    }

    const extracted = this.resolveFieldValue(checkRes.body, assertion.checkPath);
    const expectedResolved = context.stateMachine.interpolateObject(assertion.expected);

    let passed = false;
    switch (assertion.type) {
      case 'exists_in': {
        if (Array.isArray(extracted)) {
          passed = extracted.some((item) => this.deepEqual(item, expectedResolved));
        } else if (typeof extracted === 'string') {
          passed = extracted.includes(String(expectedResolved));
        } else {
          passed = this.deepEqual(extracted, expectedResolved);
        }
        break;
      }
      case 'not_exists_in': {
        if (Array.isArray(extracted)) {
          passed = !extracted.some((item) => this.deepEqual(item, expectedResolved));
        } else if (typeof extracted === 'string') {
          passed = !extracted.includes(String(expectedResolved));
        } else {
          passed = !this.deepEqual(extracted, expectedResolved);
        }
        break;
      }
      case 'value_equals': {
        passed = this.deepEqual(extracted, expectedResolved);
        break;
      }
      case 'count_changed': {
        const count = Array.isArray(extracted)
          ? extracted.length
          : typeof extracted === 'number'
            ? extracted
            : 0;
        passed = typeof expectedResolved === 'number' ? count === expectedResolved : count > 0;
        break;
      }
    }

    return {
      id: createId('ast'),
      resultId,
      type: 'business_logic',
      description: assertion.description,
      passed,
      expected: expectedResolved,
      actual: extracted,
      message: passed
        ? null
        : `Business assertion (${assertion.type}) failed on ${assertion.checkPath}`,
      severity: 'major',
    };
  }

  /**
   * Recursive JSON Schema validator supporting Draft-07 / OpenAPI 3.0 subset.
   */
  validateJsonSchema(data: any, schema: Record<string, any>, path = '$'): SchemaValidationResult {
    const errors: string[] = [];

    if (data === null) {
      if (schema.nullable === true || schema.type === 'null' || (Array.isArray(schema.type) && schema.type.includes('null'))) {
        return { valid: true, errors };
      }
      errors.push(`${path}: expected non-null value, got null`);
      return { valid: false, errors };
    }

    if (schema.type) {
      const allowedTypes = Array.isArray(schema.type) ? schema.type : [schema.type];
      const matchesType = allowedTypes.some((t: string) => this.matchesSchemaType(data, t));
      if (!matchesType) {
        const actualType = Array.isArray(data) ? 'array' : typeof data;
        errors.push(`${path}: expected ${allowedTypes.join('|')}, got ${actualType}`);
        return { valid: false, errors };
      }
    }

    if (Array.isArray(schema.enum) && !schema.enum.some((v: any) => this.deepEqual(data, v))) {
      errors.push(`${path}: value not in enum [${schema.enum.join(', ')}]`);
    }

    if (typeof data === 'string') {
      if (typeof schema.minLength === 'number' && data.length < schema.minLength) {
        errors.push(`${path}: string length ${data.length} < minLength ${schema.minLength}`);
      }
      if (typeof schema.maxLength === 'number' && data.length > schema.maxLength) {
        errors.push(`${path}: string length ${data.length} > maxLength ${schema.maxLength}`);
      }
      if (typeof schema.pattern === 'string') {
        try {
          if (!new RegExp(schema.pattern).test(data)) {
            errors.push(`${path}: string does not match pattern ${schema.pattern}`);
          }
        } catch {
          // Ignore invalid regex in external spec
        }
      }
    }

    if (typeof data === 'number') {
      if (typeof schema.minimum === 'number' && data < schema.minimum) {
        errors.push(`${path}: value ${data} < minimum ${schema.minimum}`);
      }
      if (typeof schema.maximum === 'number' && data > schema.maximum) {
        errors.push(`${path}: value ${data} > maximum ${schema.maximum}`);
      }
    }

    if (Array.isArray(data)) {
      if (typeof schema.minItems === 'number' && data.length < schema.minItems) {
        errors.push(`${path}: array length ${data.length} < minItems ${schema.minItems}`);
      }
      if (typeof schema.maxItems === 'number' && data.length > schema.maxItems) {
        errors.push(`${path}: array length ${data.length} > maxItems ${schema.maxItems}`);
      }
      if (schema.items && typeof schema.items === 'object') {
        for (let i = 0; i < data.length; i++) {
          const itemCheck = this.validateJsonSchema(data[i], schema.items, `${path}[${i}]`);
          errors.push(...itemCheck.errors);
        }
      }
    }

    if (typeof data === 'object' && !Array.isArray(data)) {
      if (Array.isArray(schema.required)) {
        for (const reqKey of schema.required) {
          if (!(reqKey in data) || data[reqKey] === undefined) {
            errors.push(`${path}.${reqKey}: missing required property`);
          }
        }
      }

      if (schema.properties && typeof schema.properties === 'object') {
        for (const [propKey, propSchema] of Object.entries<any>(schema.properties)) {
          if (propKey in data && data[propKey] !== undefined) {
            const propCheck = this.validateJsonSchema(data[propKey], propSchema, `${path}.${propKey}`);
            errors.push(...propCheck.errors);
          }
        }
      }
    }

    return { valid: errors.length === 0, errors };
  }

  private checkSecurityExposure(resultId: string, body: any): AssertionResult[] {
    const serialized = typeof body === 'string' ? body : JSON.stringify(body);
    const findings: AssertionResult[] = [];

    for (const pattern of SENSITIVE_LEAK_PATTERNS) {
      if (pattern.regex.test(serialized)) {
        findings.push({
          id: createId('ast'),
          resultId,
          type: 'security',
          description: `No ${pattern.label} exposed in response`,
          passed: false,
          expected: 'Clean API response without internal traces or secrets',
          actual: `Detected ${pattern.label}`,
          message: `SECURITY: Detected ${pattern.label} in API response body`,
          severity: 'major',
        });
      }
    }

    return findings;
  }

  private evaluateFieldTypeAssertion(
    resultId: string,
    rule: FieldTypeAssertion,
    body: any
  ): AssertionResult {
    const val = this.resolveFieldValue(body, rule.path);
    const label = rule.description || `Field '${rule.path}' is type '${rule.expectedType}'`;

    if (val === undefined) {
      return {
        id: createId('ast'),
        resultId,
        type: 'field_type',
        description: label,
        passed: false,
        expected: rule.expectedType,
        actual: 'undefined',
        message: `Field '${rule.path}' was missing in response body`,
        severity: 'major',
      };
    }

    if (val === null) {
      const ok = Boolean(rule.nullable) || rule.expectedType === 'null';
      return {
        id: createId('ast'),
        resultId,
        type: 'field_type',
        description: label,
        passed: ok,
        expected: rule.nullable ? `${rule.expectedType} | null` : rule.expectedType,
        actual: 'null',
        message: ok ? null : `Field '${rule.path}' was null, expected ${rule.expectedType}`,
        severity: 'major',
      };
    }

    const detected = detectSemanticValueType(val);
    let typeMatches = false;
    switch (rule.expectedType) {
      case 'string':
        typeMatches = typeof val === 'string';
        break;
      case 'number':
        typeMatches = typeof val === 'number' && !Number.isNaN(val);
        break;
      case 'integer':
        typeMatches = typeof val === 'number' && Number.isInteger(val);
        break;
      case 'boolean':
        typeMatches = typeof val === 'boolean';
        break;
      case 'array':
        typeMatches = Array.isArray(val);
        break;
      case 'object':
        typeMatches = typeof val === 'object' && !Array.isArray(val);
        break;
      case 'null':
        typeMatches = val === null;
        break;
      case 'uuid':
      case 'email':
      case 'iso_date':
      case 'url':
        typeMatches = detected === rule.expectedType;
        break;
    }

    if (!typeMatches) {
      return {
        id: createId('ast'),
        resultId,
        type: 'field_type',
        description: label,
        passed: false,
        expected: rule.expectedType,
        actual: detected,
        message: `Field '${rule.path}' expected type '${rule.expectedType}', got '${detected}'`,
        severity: 'major',
      };
    }

    if (rule.nonEmpty) {
      const isEmpty =
        (typeof val === 'string' && val.trim().length === 0) ||
        (Array.isArray(val) && val.length === 0) ||
        (typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length === 0);
      if (isEmpty) {
        return {
          id: createId('ast'),
          resultId,
          type: 'field_type',
          description: label,
          passed: false,
          expected: `non-empty ${rule.expectedType}`,
          actual: `empty ${rule.expectedType}`,
          message: `Field '${rule.path}' expected non-empty ${rule.expectedType}`,
          severity: 'major',
        };
      }
    }

    if (Array.isArray(rule.enumValues) && rule.enumValues.length > 0) {
      const inEnum = rule.enumValues.some((e) => this.deepEqual(e, val));
      if (!inEnum) {
        return {
          id: createId('ast'),
          resultId,
          type: 'field_type',
          description: label,
          passed: false,
          expected: `one of [${rule.enumValues.join(', ')}]`,
          actual: val,
          message: `Field '${rule.path}' value '${val}' not in allowed enum [${rule.enumValues.join(', ')}]`,
          severity: 'major',
        };
      }
    }

    return {
      id: createId('ast'),
      resultId,
      type: 'field_type',
      description: label,
      passed: true,
      expected: rule.expectedType,
      actual: detected,
      message: null,
      severity: 'major',
    };
  }

  private matchesSchemaType(data: any, type: string): boolean {
    switch (type) {
      case 'string':
        return typeof data === 'string';
      case 'number':
        return typeof data === 'number' && !Number.isNaN(data);
      case 'integer':
        return typeof data === 'number' && Number.isInteger(data);
      case 'boolean':
        return typeof data === 'boolean';
      case 'array':
        return Array.isArray(data);
      case 'object':
        return typeof data === 'object' && data !== null && !Array.isArray(data);
      case 'null':
        return data === null;
      default:
        return true;
    }
  }

  private resolveFieldValue(body: any, key: string): any {
    if (!body || typeof body !== 'object') return undefined;
    if (key.startsWith('$')) {
      return extractJsonPath(body, key);
    }
    if (key in body) return body[key];
    if (key.includes('.')) {
      return extractJsonPath(body, `$.${key}`);
    }
    return undefined;
  }

  private deepEqual(a: any, b: any): boolean {
    if (a === b) return true;
    if (a == null || b == null || typeof a !== typeof b) return false;
    if (typeof a !== 'object') return false;
    if (Array.isArray(a) !== Array.isArray(b)) return false;

    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      return a.every((v, i) => this.deepEqual(v, b[i]));
    }

    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    return keysA.every((k) => Object.prototype.hasOwnProperty.call(b, k) && this.deepEqual(a[k], b[k]));
  }
}
