export type LicensePlan = 'community' | 'trial' | 'pro' | 'team' | 'enterprise';

export type LicenseFeature =
  | 'load_high_concurrency'
  | 'executive_audit_report'
  | 'ci_junit_gate'
  | 'custom_branding'
  | 'team_on_premise';

export const COMMUNITY_LIMITS = {
  maxVus: 15,
  maxRps: 50,
} as const;

export const PRO_LIMITS = {
  maxVus: 500,
  maxRps: 10000,
} as const;

export interface LicensePayload {
  v: 1;
  id: string;
  plan: LicensePlan;
  licensedTo: string;
  email?: string;
  seats?: number;
  issuedAt: string;
  expiresAt: string | null;
  features?: LicenseFeature[];
}

export interface LicenseStatus {
  plan: LicensePlan;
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
  limits: {
    maxVus: number;
    maxRps: number;
  };
  error?: string;
}

export interface ExecutiveAuditReportOptions {
  clientName?: string;
  auditorName?: string;
  reportTitle?: string;
  accentColor?: string;
}
