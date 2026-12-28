import { z } from 'zod';
import { HttpMethodSchema } from './project.schema.js';

export const BlueprintFieldSchema = z.object({
  name: z.string(),
  location: z.enum(['body', 'query', 'path', 'header', 'cookie', 'response']),
  type: z.enum(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null', 'file']),
  format: z.string().optional(),
  required: z.boolean(),
  validations: z.array(z.object({
    type: z.string(),
    value: z.any().optional(),
    regex: z.string().optional(),
    format: z.string().optional(),
    values: z.array(z.string()).optional(),
    errorMessage: z.string().optional(),
    errorCode: z.string().optional(),
    errorHttpStatus: z.number().optional(),
  })).default([]),
  description: z.string().optional(),
  example: z.any().optional(),
});

export const BlueprintEndpointSchema = z.object({
  path: z.string(),
  method: HttpMethodSchema,
  summary: z.string().default(''),
  tags: z.array(z.string()).default([]),
  authRequired: z.boolean().default(false),
  contentType: z.string().default('application/json'),
  successStatusCode: z.number().default(200),
  fields: z.array(BlueprintFieldSchema).default([]),
  responseSchema: z.any().optional(),
});

export const QawireBlueprintSchema = z.object({
  qawireVersion: z.literal('1.0'),
  generatedBy: z.string(),
  generatedAt: z.string(),
  project: z.object({
    name: z.string(),
    description: z.string().optional(),
    framework: z.string().optional(),
    language: z.string().optional(),
    baseUrl: z.string(),
  }),
  auth: z.object({
    type: z.enum(['none', 'bearer', 'api_key', 'basic', 'oauth2', 'login_endpoint']),
    loginEndpoint: z.object({
      path: z.string(),
      method: HttpMethodSchema,
      bodyFields: z.array(z.string()),
      tokenResponsePath: z.string(),
      tokenHeader: z.string().optional(),
      tokenPrefix: z.string().optional(),
    }).optional(),
    apiKeyHeader: z.string().optional(),
    apiKeyValue: z.string().optional(),
  }),
  endpoints: z.array(BlueprintEndpointSchema),
  businessFlows: z.array(z.object({
    name: z.string(),
    description: z.string().optional(),
    steps: z.array(z.object({
      method: HttpMethodSchema,
      path: z.string(),
      action: z.string().optional(),
    })),
  })).optional(),
});

