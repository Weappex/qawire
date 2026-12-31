export type LicensePlan = 'community' | 'lifetime' | 'trial' | 'pro' | 'team' | 'enterprise';

export type LicenseBillingCycle = 'free' | 'trial' | 'perpetual' | 'monthly' | 'annual';

export type LicenseFeature =
  | 'protocols_studio'
  | 'unlimited_flows'
  | 'load_standard'
  | 'load_high_concurrency'
  | 'frontend_guide'
  | 'multi_persona_security'
  | 'executive_audit_report'
  | 'ci_junit_gate'
  | 'custom_branding'
  | 'team_on_premise';

export interface LicenseLimits {
  maxVus: number;
  maxRps: number;
  maxFlows: number | null;
  maxPersonas: number | null;
}

export const COMMUNITY_LIMITS = {
  maxVus: 15,
  maxRps: 50,
  maxFlows: 2,
  maxPersonas: 1,
} as const;

export const LIFETIME_LIMITS = {
  maxVus: 100,
  maxRps: 1000,
  maxFlows: null,
  maxPersonas: 1,
} as const;

export const PRO_LIMITS = {
  maxVus: 500,
  maxRps: 10000,
  maxFlows: null,
  maxPersonas: null,
} as const;

export interface LicensePayload {
  v: 1;
  id: string;
  plan: LicensePlan;
  billingCycle?: LicenseBillingCycle;
  licensedTo: string;
  email?: string;
  seats?: number;
  issuedAt: string;
  expiresAt: string | null;
  features?: LicenseFeature[];
}

export interface LicenseStatus {
  plan: LicensePlan;
  billingCycle: LicenseBillingCycle;
  valid: boolean;
  source: 'env' | 'stored_key' | 'local_trial' | 'community';
  licensedTo: string | null;
  email: string | null;
  seats: number | null;
  licenseId: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  daysRemaining: number | null;
  expired: boolean;
  trialAvailable: boolean;
  features: Record<LicenseFeature, boolean>;
  limits: LicenseLimits;
  error?: string;
}

export interface ExecutiveAuditReportOptions {
  clientName?: string;
  auditorName?: string;
  reportTitle?: string;
  accentColor?: string;
}
