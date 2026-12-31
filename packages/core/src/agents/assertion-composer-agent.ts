import { z } from 'zod';
import type {
  BlueprintEndpoint,
  BusinessAssertion,
  DiscoveredFieldDescriptor,
  ExpressionAssertion,
  FieldTypeAssertion,
  HttpMethod,
} from '@qawire/shared';
import { LLMClient } from './llm-client.js';

const ComposedFieldTypeSchema = z.object({
  path: z.string(),
  expectedType: z.enum([
    'string',
    'number',
    'integer',
    'boolean',
    'array',
    'object',
    'uuid',
    'email',
    'iso_date',
    'url',
    'null',
  ]),
  nullable: z.boolean().nullable().optional(),
  nonEmpty: z.boolean().nullable().optional(),
  description: z.string().nullable().optional(),
});

const ComposedExpressionSchema = z.object({
  expression: z.string(),
  description: z.string().nullable().optional(),
  tolerance: z.number().nullable().optional(),
});

const ComposedBusinessAssertionSchema = z.object({
  type: z.enum(['exists_in', 'not_exists_in', 'value_equals', 'count_changed']),
  checkEndpoint: z.object({
    method: z.string(),
    path: z.string(),
  }),
  checkPath: z.string(),
  expected: z.any().optional(),
  description: z.string(),
});

const AiComposedAssertionsSchema = z.object({
  summary: z.string().nullable().optional(),
  statusInput: z.string().nullable().optional(),
  fieldTypes: z.array(ComposedFieldTypeSchema).nullable().optional(),
  expressions: z.array(ComposedExpressionSchema).nullable().optional(),
  businessAssertions: z.array(ComposedBusinessAssertionSchema).nullable().optional(),
});

const AiInferredFieldsSchema = z.object({
  fields: z.array(
    z.object({
      path: z.string(),
      expectedType: z.enum([
        'string',
        'number',
        'integer',
        'boolean',
        'array',
        'object',
        'uuid',
        'email',
        'iso_date',
        'url',
        'null',
      ]),
      nullable: z.boolean().nullable().optional(),
      nonEmpty: z.boolean().nullable().optional(),
      sample: z.any().nullable().optional(),
    })
  ),
});

export interface ComposedAssertionsResult {
  source: 'ai' | 'heuristic';
  summary: string;
  statusInput: string | null;
  fieldTypes: FieldTypeAssertion[];
  expressions: ExpressionAssertion[];
  businessAssertions: BusinessAssertion[];
}

export class AssertionComposerAgent {
  constructor(private llm: LLMClient) {}

  /**
   * Convert an Arabic or English natural-language verification request into structured
   * HTTP status expectations, FieldTypeAssertions, SafeExpressionEvaluator rules, and
   * optional cross-endpoint BusinessAssertions grounded in real endpoint fields.
   */
  async composeAssertionsFromPrompt(params: {
    prompt: string;
    method: string;
    path: string;
    summary?: string;
    responseFields: DiscoveredFieldDescriptor[];
    requestFields: DiscoveredFieldDescriptor[];
    responseSchema?: any;
    observedResponseSample?: any;
    projectEndpoints?: Array<{ method: string; path: string; summary?: string }>;
  }): Promise<ComposedAssertionsResult> {
    const {
      prompt,
      method,
      path,
      summary,
      responseFields,
      requestFields,
      responseSchema,
      observedResponseSample,
      projectEndpoints = [],
    } = params;

    let usedHeuristic = false;
    const raw = await this.llm.generateStructured({
      system: `You are Qawire AI Assertion Architect. Convert the user's natural-language testing requirement (Arabic or English) into concrete API test assertions for the target endpoint.

You MUST return a single JSON object matching this EXACT schema:
{
  "summary": "Short explanation of what assertions were generated",
  "statusInput": "Optional HTTP status string like '200', '200, 201', '400-499', or null if user did not mention status codes",
  "fieldTypes": [
    { "path": "$.data.id", "expectedType": "string|number|integer|boolean|array|object|uuid|email|iso_date|url|null", "nonEmpty": true, "nullable": false, "description": "optional" }
  ],
  "expressions": [
    { "expression": "$.data.total == $.data.subtotal + $.data.tax", "description": "Verify total calculation", "tolerance": 0.01 }
  ],
  "businessAssertions": [
    { "type": "value_equals|exists_in|not_exists_in|count_changed", "checkEndpoint": { "method": "GET", "path": "/orders/{{state:LAST_ID}}" }, "checkPath": "$.data.status", "expected": "approved", "description": "Verify side effect" }
  ]
}

SafeExpressionEvaluator syntax (ONLY use supported syntax):
- Response fields: $.field, $.data.total, $.data[0].price
- Request body fields: $req.quantity, $req.amount
- State variables: {{state:PREV_BALANCE}}
- Operators: ==, !=, >, >=, <, <=, +, -, *, /, %, &&, ||, !, contains, startsWith, endsWith
- Functions: len(arr), sum(arr, 'prop'), abs(x), round(x, 2), floor(x), ceil(x), min(a,b), max(a,b), exists(x), coalesce(a,b), lower(s), upper(s)

CRITICAL RULES:
1. GROUND-TRUTH PATHS ONLY: Use exact JSONPaths from 'Discovered Response Fields' / 'Observed Response Sample' / 'Response Schema' (e.g. if the field is $.data.status, NEVER invent $.status).
2. Use 'fieldTypes' for shape/type checks ("تأكد إنه نص / رقم / مصفوفة / uuid / email / مش فاضي").
3. Use 'expressions' for math formulas, value comparisons, array counts, or request-vs-response checks ("المجموع يساوي السعر ضرب الكمية", "الحالة تكون confirmed", "يرجع منتجات أكثر من صفر").
4. Use 'businessAssertions' ONLY when the user asks to verify persistence/side effects on another endpoint from 'Project Endpoints'.
5. Leave unused arrays as [] and statusInput as null unless the user mentioned HTTP status codes.`,
      prompt: `User Verification Request:
${prompt}

Target Endpoint: ${method.toUpperCase()} ${path}${summary ? ` (${summary})` : ''}

Discovered Response Fields:
${JSON.stringify(responseFields, null, 2)}

Request Body/Query Fields ($req.*):
${JSON.stringify(requestFields, null, 2)}

${observedResponseSample ? `Observed Live 2xx Response Sample:\n${JSON.stringify(observedResponseSample, null, 2)}` : ''}
${responseSchema ? `OpenAPI Response Schema:\n${JSON.stringify(responseSchema, null, 2)}` : ''}
${projectEndpoints.length > 0 ? `Other Project Endpoints (for optional cross-endpoint business checks):\n${JSON.stringify(projectEndpoints.slice(0, 30), null, 2)}` : ''}`,
      schema: AiComposedAssertionsSchema,
      heuristicFallback: () => {
        usedHeuristic = true;
        return this.heuristicComposeAssertions(prompt, responseFields, requestFields);
      },
    });

    const fieldTypes: FieldTypeAssertion[] = (raw.fieldTypes || []).map((ft) => ({
      path: ft.path,
      expectedType: ft.expectedType,
      ...(ft.nullable !== null && ft.nullable !== undefined ? { nullable: ft.nullable } : {}),
      ...(ft.nonEmpty !== null && ft.nonEmpty !== undefined ? { nonEmpty: ft.nonEmpty } : {}),
      ...(ft.description ? { description: ft.description } : {}),
    }));

    const expressions: ExpressionAssertion[] = (raw.expressions || [])
      .filter((ex) => Boolean(ex.expression?.trim()))
      .map((ex) => ({
        expression: ex.expression.trim(),
        ...(ex.description ? { description: ex.description } : {}),
        ...(typeof ex.tolerance === 'number' ? { tolerance: ex.tolerance } : {}),
      }));

    const businessAssertions: BusinessAssertion[] = (raw.businessAssertions || []).map((ba) => ({
      type: ba.type,
      checkEndpoint: {
        method: ((ba.checkEndpoint.method || 'GET').toUpperCase() as HttpMethod),
        path: ba.checkEndpoint.path,
      },
      checkPath: ba.checkPath,
      expected: ba.expected,
      description: ba.description,
    }));

    return {
      source: usedHeuristic ? 'heuristic' : 'ai',
      summary:
        raw.summary ||
        `Generated ${fieldTypes.length} type check(s), ${expressions.length} expression(s), and ${businessAssertions.length} business check(s).`,
      statusInput: raw.statusInput || null,
      fieldTypes,
      expressions,
      businessAssertions,
    };
  }

  /**
   * Infer probable response fields via AI when neither OpenAPI responseSchema nor
   * a live 2xx observed response is available yet (e.g. codebase or manual endpoints).
   */
  async inferResponseFieldsWithAI(params: {
    endpoint: Partial<BlueprintEndpoint> & { method: string; path: string };
    codeSnippet?: string | null;
  }): Promise<{ source: 'ai' | 'heuristic'; fields: DiscoveredFieldDescriptor[] }> {
    const { endpoint, codeSnippet } = params;
    let usedHeuristic = false;

    const raw = await this.llm.generateStructured({
      system: `You are Qawire API Schema Analyst. Infer the most likely JSON response fields returned by the given API endpoint on HTTP 2xx success.

Return ONLY a JSON object with this exact shape:
{
  "fields": [
    { "path": "$.data.id", "expectedType": "string|number|integer|boolean|array|object|uuid|email|iso_date|url|null", "nonEmpty": true, "nullable": false, "sample": "example value" }
  ]
}

Rules:
- If source code is provided, extract the EXACT returned JSON structure and field names from the code.
- Otherwise infer clean REST conventions for the method & path (e.g. GET list returns array + total, POST returns created id/object, login returns token).
- Keep the list focused (4 to 14 key fields).`,
      prompt: `Endpoint: ${endpoint.method.toUpperCase()} ${endpoint.path}
Summary: ${endpoint.summary || 'N/A'}
Request Fields: ${JSON.stringify((endpoint.fields || []).map((f) => ({ name: f.name, type: f.type, location: f.location })))}
${codeSnippet ? `\nRelevant Backend Source Code:\n${codeSnippet.slice(0, 6000)}` : ''}`,
      schema: AiInferredFieldsSchema,
      heuristicFallback: () => {
        usedHeuristic = true;
        return this.heuristicInferFields(endpoint);
      },
    });

    const fields: DiscoveredFieldDescriptor[] = (raw.fields || []).map((f) => ({
      path: f.path.startsWith('$') ? f.path : `$.${f.path}`,
      label: (f.path.startsWith('$.') ? f.path.slice(2) : f.path).trim(),
      expectedType: f.expectedType,
      ...(f.nullable !== null && f.nullable !== undefined ? { nullable: f.nullable } : {}),
      ...(f.nonEmpty !== null && f.nonEmpty !== undefined ? { nonEmpty: f.nonEmpty } : {}),
      ...(f.sample !== undefined && f.sample !== null ? { sample: f.sample } : {}),
      source: 'ai',
    }));

    return { source: usedHeuristic ? 'heuristic' : 'ai', fields };
  }

  private heuristicComposeAssertions(
    prompt: string,
    responseFields: DiscoveredFieldDescriptor[],
    _requestFields: DiscoveredFieldDescriptor[]
  ): z.infer<typeof AiComposedAssertionsSchema> {
    const lower = prompt.toLowerCase();
    const fieldTypes: z.infer<typeof ComposedFieldTypeSchema>[] = [];
    const expressions: z.infer<typeof ComposedExpressionSchema>[] = [];

    // Status code detection (e.g. "200-299", "200, 201", or "HTTP 200" / "status 201")
    let statusInput: string | null = null;
    const rangeMatch = prompt.match(/\b([1-5]\d{2}\s*-\s*[1-5]\d{2})\b/);
    const multiMatch = prompt.match(/\b([1-5]\d{2}(?:\s*,\s*[1-5]\d{2})+)\b/);
    const explicitSingleMatch = prompt.match(
      /\b(?:http|status(?:\s+code)?|code|returns?|expect(?:ed)?)\s*(?:is|==|=|:)?\s*([1-5]\d{2})\b/i
    );
    const knownSingleMatch = prompt.match(
      /\b(200|201|202|204|400|401|403|404|409|422|429|500|502|503)\b(?!\s*(?:ms|s|kb|mb|bytes?|items?|chars?))/i
    );
    if (rangeMatch) statusInput = rangeMatch[1].replace(/\s+/g, '');
    else if (multiMatch) statusInput = multiMatch[1];
    else if (explicitSingleMatch) statusInput = explicitSingleMatch[1];
    else if (knownSingleMatch) statusInput = knownSingleMatch[1];

    const pushFieldType = (path: string, expectedType: z.infer<typeof ComposedFieldTypeSchema>['expectedType'], nonEmpty?: boolean) => {
      if (!fieldTypes.some((ft) => ft.path.toLowerCase() === path.toLowerCase())) {
        fieldTypes.push({ path, expectedType, ...(nonEmpty ? { nonEmpty: true } : {}) });
      }
    };

    // Match mentioned response fields by name
    for (const f of responseFields) {
      const leaf = f.path.split('.').pop()?.replace(/\[\d+\]/g, '') || '';
      if (!leaf || leaf.length < 2) continue;
      if (lower.includes(leaf.toLowerCase())) {
        if (/(type|نوع|string|number|int|array|uuid|email|نص|رقم|مصفوفة|غير فارغ|مش فاضي|not empty)/i.test(prompt)) {
          pushFieldType(
            f.path,
            f.expectedType,
            f.expectedType === 'string' || f.expectedType === 'array' ? true : undefined
          );
        }
        // Check equality value mentioned next to the field (e.g. status == confirmed / status تساوي confirmed)
        const eqRe = new RegExp(
          `${leaf}\\s*(?:==|=|equals|is|تساوي|يساوي|يكون|تكون)\\s*['"]?([\\w.-]+)['"]?`,
          'i'
        );
        const eqMatch = prompt.match(eqRe);
        if (eqMatch && eqMatch[1]) {
          const val = eqMatch[1];
          const formatted = /^(true|false|null|-?\d+(\.\d+)?)$/i.test(val) ? val.toLowerCase() : `'${val}'`;
          expressions.push({
            expression: `${f.path} == ${formatted}`,
            description: `Verify ${leaf} equals ${val}`,
          });
        }
      }
    }

    // Prompt-only structural heuristics (works even when responseFields is empty)
    const arrayFieldMatch = prompt.match(
      /\b([a-zA-Z_][\w.]*)\s+(?:is\s+(?:a\s+|an\s+)?)?(?:(non[- ]?empty)\s+)?(?:array|list)\b/i
    );
    const wantsNonEmpty =
      Boolean(arrayFieldMatch?.[2]) ||
      /(أكثر من صفر|مش فاضي|غير فارغ|non[- ]?empty|at least one|>\s*0)/i.test(prompt);
    const detectedArrayPath = arrayFieldMatch
      ? arrayFieldMatch[1].startsWith('$.')
        ? arrayFieldMatch[1]
        : `$.${arrayFieldMatch[1]}`
      : null;

    if (detectedArrayPath) {
      pushFieldType(detectedArrayPath, 'array', wantsNonEmpty);
      if (wantsNonEmpty && !expressions.some((e) => e.expression === `len(${detectedArrayPath}) > 0`)) {
        expressions.push({
          expression: `len(${detectedArrayPath}) > 0`,
          description: `Verify ${detectedArrayPath} is not empty`,
        });
      }
    } else if (wantsNonEmpty) {
      const arrField = responseFields.find((f) => f.expectedType === 'array');
      if (arrField) {
        expressions.push({
          expression: `len(${arrField.path}) > 0`,
          description: `Verify ${arrField.label} is not empty`,
        });
      }
    }

    // Extract "with <field1> and <field2>" / "containing <field1>, <field2>" hints
    const withMatch = prompt.match(/\b(?:with|containing|contains|has|having)\s+([a-zA-Z_][\w\s,]*(?:\band\s+[a-zA-Z_]\w*)?)/i);
    if (withMatch && withMatch[1]) {
      const stopWords = new Set(['a', 'an', 'the', 'field', 'fields', 'property', 'properties', 'key', 'keys', 'value', 'values', 'not', 'empty', 'array', 'list', 'object', 'status', 'http', 'valid']);
      const extractedNames = withMatch[1]
        .split(/\s*(?:,|\band\b)\s*/i)
        .map((s) => s.trim().split(/\s+/)[0])
        .filter((s) => s && /^[a-zA-Z_]\w*$/.test(s) && !stopWords.has(s.toLowerCase()));
      const basePrefix = detectedArrayPath ? `${detectedArrayPath}[0]` : '$';
      for (const name of extractedNames) {
        const lowerName = name.toLowerCase();
        const inferredType =
          lowerName === 'id' || lowerName.endsWith('id')
            ? 'string'
            : /count|total|age|price|amount|score/.test(lowerName)
              ? 'number'
              : /^(is|has)[A-Z_]/.test(name)
                ? 'boolean'
                : 'string';
        pushFieldType(`${basePrefix}.${name}`, inferredType);
      }
    }

    // Fallback: if nothing matched, add basic type checks for top 3 response fields
    if (fieldTypes.length === 0 && expressions.length === 0 && responseFields.length > 0) {
      for (const f of responseFields.slice(0, 3)) {
        fieldTypes.push({
          path: f.path,
          expectedType: f.expectedType,
          nonEmpty: f.nonEmpty,
        });
      }
    }

    return {
      summary: 'Generated assertions using heuristic matching (AI provider offline or returned invalid JSON).',
      statusInput,
      fieldTypes,
      expressions,
      businessAssertions: [],
    };
  }

  private heuristicInferFields(
    endpoint: Partial<BlueprintEndpoint> & { method: string; path: string }
  ): z.infer<typeof AiInferredFieldsSchema> {
    const p = endpoint.path.toLowerCase();
    const m = endpoint.method.toUpperCase();
    if (/login|signin|token|auth/.test(p)) {
      return {
        fields: [
          { path: '$.success', expectedType: 'boolean', sample: true },
          { path: '$.data.token', expectedType: 'string', nonEmpty: true },
          { path: '$.data.user.email', expectedType: 'email', nonEmpty: true },
        ],
      };
    }
    if (m === 'GET' && !/\{[^}]+\}/.test(p)) {
      return {
        fields: [
          { path: '$.success', expectedType: 'boolean', sample: true },
          { path: '$.data', expectedType: 'array', nonEmpty: true },
          { path: '$.data[0].id', expectedType: 'string', nonEmpty: true },
          { path: '$.total', expectedType: 'integer', sample: 1 },
        ],
      };
    }
    return {
      fields: [
        { path: '$.success', expectedType: 'boolean', sample: true },
        { path: '$.data', expectedType: 'object', nonEmpty: true },
        { path: '$.data.id', expectedType: 'string', nonEmpty: true },
      ],
    };
  }
}
