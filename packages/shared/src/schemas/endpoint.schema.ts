import { z } from 'zod';
import { HttpMethodSchema } from './project.schema.js';

export const ContentTypeSchema = z.enum([
  'application/json',
  'application/x-www-form-urlencoded',
  'multipart/form-data',
  'text/plain',
  'none',
]);

export const CreateEndpointSchema = z.object({
  path: z.string().startsWith('/', 'Path must start with /'),
  method: HttpMethodSchema,
  summary: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  tags: z.array(z.string()).default([]),
  deprecated: z.boolean().default(false),
  authRequired: z.boolean().default(false),
  authType: z.enum(['none', 'bearer', 'api_key', 'basic', 'oauth2', 'login_endpoint']).nullable().optional(),
  contentType: ContentTypeSchema.default('application/json'),
  successStatusCode: z.number().int().default(200),
  responseSchema: z.any().nullable().optional(),
  dependsOn: z.array(z.string()).default([]),
});

