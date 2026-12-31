import { z } from 'zod';

export const HttpMethodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);

export const AuthConfigSchema = z.object({
  type: z.enum(['none', 'bearer', 'api_key', 'basic', 'oauth2', 'login_endpoint']),
  token: z.string().optional(),
  apiKey: z.string().optional(),
  apiKeyHeader: z.string().optional(),
  apiKeyLocation: z.enum(['header', 'query']).optional(),
  username: z.string().optional(),
  password: z.string().optional(),
  oauth2: z.object({
    tokenUrl: z.string(),
    clientId: z.string(),
    clientSecret: z.string(),
    scope: z.string().optional(),
    grantType: z.enum(['client_credentials', 'password']),
    username: z.string().optional(),
    password: z.string().optional(),
  }).optional(),
  loginEndpoint: z.object({
    path: z.string(),
    method: HttpMethodSchema,
    body: z.record(z.any()),
    tokenPath: z.string(),
    tokenHeader: z.string().optional(),
    tokenPrefix: z.string().optional(),
    headers: z.record(z.string()).optional(),
  }).optional(),
}).nullable();

export const EnvironmentProfileSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  baseUrl: z.string().url('Environment baseUrl must be a valid URL'),
  authConfig: AuthConfigSchema.optional(),
  customHeaders: z.record(z.string()).optional(),
  variables: z.record(z.any()).optional(),
});

export const WebhookTargetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  url: z.string().url('Webhook URL must be a valid URL'),
  provider: z.enum(['slack', 'discord', 'generic']).default('generic'),
  events: z
    .array(z.enum(['run_completed', 'run_failed', 'drift_detected', 'slo_breached']))
    .default(['run_failed', 'drift_detected']),
  enabled: z.boolean().default(true),
});

export const SloConfigSchema = z.object({
  defaultMaxDurationMs: z.number().positive().optional(),
  p95MaxDurationMs: z.number().positive().optional(),
  validateResponseSchema: z.boolean().optional(),
});

export const ProjectPersonaSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  name: z.string().min(1),
  description: z.string().optional(),
  authConfig: AuthConfigSchema.optional().nullable(),
  customHeaders: z.record(z.string()).optional(),
});

export const ProjectConfigSchema = z.object({
  codebasePath: z.string().nullable().optional(),
  timeout: z.number().positive().optional(),
  retries: z.number().min(0).optional(),
  rateLimit: z.number().positive().optional(),
  parallelism: z.number().positive().optional(),
  cleanupAfterRun: z.boolean().optional(),
  customHeaders: z.record(z.string()).optional(),
  variables: z.record(z.any()).optional(),
  locale: z.string().optional(),
  executionProfile: z.enum(['safe_validation', 'full_live']).optional(),
  dataSignaturePrefix: z.string().optional(),
  activeEnvironment: z.string().nullable().optional(),
  environments: z.array(EnvironmentProfileSchema).optional(),
  personas: z.array(ProjectPersonaSchema).optional(),
  secondaryAuthConfig: AuthConfigSchema.optional(),
  slo: SloConfigSchema.optional(),
  webhooks: z.array(WebhookTargetSchema).optional(),
}).nullable();

export const CreateProjectSchema = z.object({
  name: z.string().min(1, 'Project name is required'),
  description: z.string().nullable().optional(),
  baseUrl: z.string().url('Base URL must be a valid URL'),
  sourceType: z.enum(['url', 'openapi', 'postman', 'graphql', 'code', 'blueprint', 'natural_language']).default('url'),
  sourceValue: z.string().nullable().optional(),
  codebasePath: z.string().nullable().optional(),
  authConfig: AuthConfigSchema.optional(),
  domain: z.enum(['ecommerce', 'saas', 'social', 'banking', 'healthcare', 'cms', 'education', 'logistics', 'custom']).nullable().optional(),
  config: ProjectConfigSchema.optional(),
});

export const UpdateProjectSchema = CreateProjectSchema.partial();

