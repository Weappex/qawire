import { z } from 'zod';

export const FrontendTargetStackSchema = z.enum(['agnostic', 'nextjs', 'flutter', 'vue']);
export const FrontendGuideLanguageSchema = z.enum(['en', 'ar', 'bilingual']);
export const FrontendGuideExportFormatSchema = z.enum(['html', 'markdown', 'json']);

export const GenerateFrontendGuideSchema = z.object({
  runId: z.string().min(1).optional(),
  targetStack: FrontendTargetStackSchema.default('agnostic'),
  useAi: z.boolean().default(false),
  language: FrontendGuideLanguageSchema.default('bilingual'),
  controllerFilter: z.array(z.string().min(1)).optional(),
});

export type GenerateFrontendGuideInput = z.infer<typeof GenerateFrontendGuideSchema>;

export const FrontendGuideExportQuerySchema = z.object({
  format: FrontendGuideExportFormatSchema.default('html'),
  stack: FrontendTargetStackSchema.optional(),
});

export type FrontendGuideExportQuery = z.infer<typeof FrontendGuideExportQuerySchema>;

export const AiScreenEnrichmentItemSchema = z.object({
  screenId: z.string().min(1),
  title: z.string().min(1).max(120).optional(),
  titleAr: z.string().min(1).max(120).optional(),
  description: z.string().min(1).max(500).optional(),
  uxPattern: z
    .enum(['table', 'cards', 'master-detail', 'form', 'modal-form', 'wizard', 'auth-card', 'kanban'])
    .optional(),
  emptyState: z.string().min(1).max(300).optional(),
  uxNotes: z.array(z.string().min(1).max(300)).max(6).optional(),
  actionLabels: z
    .array(
      z.object({
        actionId: z.string().min(1),
        label: z.string().min(1).max(80).optional(),
        labelAr: z.string().min(1).max(80).optional(),
      })
    )
    .max(20)
    .optional(),
});

export const AiScreenEnrichmentSchema = z.object({
  screens: z.array(AiScreenEnrichmentItemSchema).max(25),
});

export type AiScreenEnrichmentPayload = z.infer<typeof AiScreenEnrichmentSchema>;
