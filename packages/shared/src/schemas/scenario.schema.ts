import { z } from 'zod';
import { HttpMethodSchema, AuthConfigSchema } from './project.schema.js';
import { ContentTypeSchema } from './endpoint.schema.js';

export const ScenarioCategorySchema = z.enum([
  'happy',
  'validation',
  'edge',
  'security',
  'auth',
  'business',
  'performance',
  'idempotency',
  'pagination',
  'filtering',
  'error_handling',
]);

export const ScenarioPrioritySchema = z.enum(['critical', 'high', 'medium', 'low']);

export const ScenarioRequestSchema = z.object({
  method: HttpMethodSchema,
  path: z.string(),
  headers: z.record(z.string()).optional(),
  query: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
  pathParams: z.record(z.string()).optional(),
  body: z.any().optional(),
  contentType: ContentTypeSchema.optional(),
  authOverride: AuthConfigSchema.optional(),
  persona: z.string().optional(),
});

export const FieldTypeAssertionSchema = z.object({
  path: z.string().min(1),
  expectedType: z.enum([
    'string',
    'number',
    'integer',
    'boolean',
    'array',
    'object',
    'null',
    'uuid',
    'email',
    'iso_date',
    'url',
  ]),
  nullable: z.boolean().optional(),
  nonEmpty: z.boolean().optional(),
  enumValues: z.array(z.any()).optional(),
  description: z.string().optional(),
});

export const ExpressionAssertionSchema = z.object({
  expression: z.string().min(1),
  description: z.string().optional(),
  tolerance: z.number().nonnegative().optional(),
});

export const ScenarioExpectationSchema = z.object({
  statusCode: z.number().int(),
  statusCodes: z.array(z.number().int()).nullable().optional(),
  statusCodeRange: z.tuple([z.number().int(), z.number().int()]).nullable().optional(),
  bodySchema: z.any().nullable().optional(),
  fieldTypes: z.array(FieldTypeAssertionSchema).nullable().optional(),
  expressions: z.array(ExpressionAssertionSchema).nullable().optional(),
  bodyContains: z.record(z.any()).nullable().optional(),
  bodyNotContains: z.array(z.string()).nullable().optional(),
  bodyExactMatch: z.any().nullable().optional(),
  headers: z.record(z.string()).nullable().optional(),
  maxDuration: z.number().positive().nullable().optional(),
  businessAssertions: z.array(z.any()).nullable().optional(),
});

export const CreateScenarioSchema = z.object({
  endpointId: z.string(),
  flowId: z.string().nullable().optional(),
  flowStepId: z.string().nullable().optional(),
  category: ScenarioCategorySchema,
  subcategory: z.string().nullable().optional(),
  priority: ScenarioPrioritySchema.default('medium'),
  tags: z.array(z.string()).default([]),
  name: z.string().min(1),
  description: z.string(),
  request: ScenarioRequestSchema,
  expected: ScenarioExpectationSchema,
  dependsOn: z.array(z.string()).default([]),
  requiresState: z.record(z.boolean()).default({}),
  producesState: z.record(z.string()).default({}),
  generatedBy: z.enum(['ai_generated', 'spec_derived', 'flow_derived', 'security_scan', 'manual']).default('ai_generated'),
  enabled: z.boolean().default(true),
});

