import { z } from 'zod';

export const UpdateSettingsSchema = z.object({
  llm: z.object({
    provider: z.enum(['gemini', 'openai', 'claude', 'ollama', 'groq', 'custom']),
    model: z.string().min(1),
    apiKey: z.string(),
    baseUrl: z.string().nullable().optional(),
    temperature: z.number().min(0).max(2).optional(),
    maxTokens: z.number().positive().optional(),
  }).partial().optional(),
  testing: z.object({
    timeout: z.number().positive().optional(),
    retries: z.number().min(0).optional(),
    rateLimit: z.number().positive().optional(),
    parallelism: z.number().positive().optional(),
    cleanupAfterRun: z.boolean().optional(),
    securityEnabled: z.boolean().optional(),
    locale: z.string().optional(),
  }).partial().optional(),
  reporting: z.object({
    defaultFormat: z.enum(['html', 'markdown', 'json', 'pdf', 'junit']).optional(),
    includeRequestBodies: z.boolean().optional(),
    includeResponseBodies: z.boolean().optional(),
  }).partial().optional(),
  ui: z.object({
    theme: z.enum(['light', 'dark', 'system']).optional(),
    accent: z.enum(['mono', 'cobalt', 'emerald']).optional(),
    language: z.enum(['en', 'ar']).optional(),
    showRequestBodies: z.boolean().optional(),
    showResponseBodies: z.boolean().optional(),
  }).partial().optional(),
});

