import { z } from 'zod';

export const LicensePlanSchema = z.enum(['community', 'lifetime', 'trial', 'pro', 'team', 'enterprise']);

export const LicenseBillingCycleSchema = z.enum(['free', 'trial', 'perpetual', 'monthly', 'annual']);

export const LicenseFeatureSchema = z.enum([
  'protocols_studio',
  'unlimited_flows',
  'load_standard',
  'load_high_concurrency',
  'frontend_guide',
  'multi_persona_security',
  'executive_audit_report',
  'ci_junit_gate',
  'custom_branding',
  'team_on_premise',
]);

export const LicensePayloadSchema = z.object({
  v: z.literal(1),
  id: z.string().min(1),
  plan: LicensePlanSchema,
  billingCycle: LicenseBillingCycleSchema.optional(),
  licensedTo: z.string().min(1).max(200),
  email: z.string().email().optional(),
  seats: z.number().int().positive().max(100000).optional(),
  issuedAt: z.string().min(1),
  expiresAt: z.string().nullable(),
  features: z.array(LicenseFeatureSchema).optional(),
});

export const ActivateLicenseRequestSchema = z.object({
  key: z.string().trim().min(20, 'License key is required'),
});

export const StartTrialRequestSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address'),
  organization: z.string().trim().max(120).optional(),
});
