import crypto from 'node:crypto';
import {
  COMMUNITY_LIMITS,
  LIFETIME_LIMITS,
  PRO_LIMITS,
  LicensePayloadSchema,
  type LicenseBillingCycle,
  type LicenseFeature,
  type LicenseLimits,
  type LicensePayload,
  type LicensePlan,
  type LicenseStatus,
} from '@qawire/shared';

export const DEFAULT_QAWIRE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAU3gLu/igSdEA/BtLWvvS1N2bcmxrgk4wvGkPBfAsQGM=
-----END PUBLIC KEY-----`;

export const ALL_LICENSE_FEATURES: LicenseFeature[] = [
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
];

function toBase64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, 'base64');
}

function getEffectivePublicKey(override?: string): string {
  const envKey = process.env.QAWIRE_LICENSE_PUBLIC_KEY;
  if (override && override.trim()) return override.trim();
  if (envKey && envKey.trim()) return envKey.replace(/\\n/g, '\n').trim();
  return DEFAULT_QAWIRE_PUBLIC_KEY_PEM;
}

export function inferBillingCycle(payload: LicensePayload): LicenseBillingCycle {
  if (payload.billingCycle) return payload.billingCycle;
  if (payload.plan === 'community') return 'free';
  if (payload.plan === 'trial') return 'trial';
  if (payload.plan === 'lifetime' || payload.expiresAt === null) return 'perpetual';

  const issuedMs = new Date(payload.issuedAt).getTime();
  const expiresMs = new Date(payload.expiresAt).getTime();
  if (Number.isFinite(issuedMs) && Number.isFinite(expiresMs)) {
    const durationDays = (expiresMs - issuedMs) / (24 * 60 * 60 * 1000);
    if (durationDays <= 45) return 'monthly';
  }
  return 'annual';
}

export function getPlanEntitlements(
  plan: LicensePlan,
  customFeatures?: LicenseFeature[]
): { features: Record<LicenseFeature, boolean>; limits: LicenseLimits } {
  const allFalse: Record<LicenseFeature, boolean> = {
    protocols_studio: false,
    unlimited_flows: false,
    load_standard: false,
    load_high_concurrency: false,
    frontend_guide: false,
    multi_persona_security: false,
    executive_audit_report: false,
    ci_junit_gate: false,
    custom_branding: false,
    team_on_premise: false,
  };

  let features: Record<LicenseFeature, boolean>;
  let limits: LicenseLimits;

  if (plan === 'community') {
    features = { ...allFalse };
    limits = { ...COMMUNITY_LIMITS };
  } else if (plan === 'lifetime') {
    features = {
      ...allFalse,
      protocols_studio: true,
      unlimited_flows: true,
      load_standard: true,
    };
    limits = { ...LIFETIME_LIMITS };
  } else if (plan === 'trial' || plan === 'pro') {
    features = {
      protocols_studio: true,
      unlimited_flows: true,
      load_standard: true,
      load_high_concurrency: true,
      frontend_guide: true,
      multi_persona_security: true,
      executive_audit_report: true,
      ci_junit_gate: true,
      custom_branding: true,
      team_on_premise: false,
    };
    limits = { ...PRO_LIMITS };
  } else {
    // team | enterprise
    features = {
      protocols_studio: true,
      unlimited_flows: true,
      load_standard: true,
      load_high_concurrency: true,
      frontend_guide: true,
      multi_persona_security: true,
      executive_audit_report: true,
      ci_junit_gate: true,
      custom_branding: true,
      team_on_premise: true,
    };
    limits = { ...PRO_LIMITS };
  }

  if (Array.isArray(customFeatures) && customFeatures.length > 0) {
    for (const key of ALL_LICENSE_FEATURES) {
      features[key] = customFeatures.includes(key);
    }
    const loadBase = features.load_high_concurrency
      ? PRO_LIMITS
      : features.load_standard
        ? LIFETIME_LIMITS
        : COMMUNITY_LIMITS;
    limits = {
      maxVus: loadBase.maxVus,
      maxRps: loadBase.maxRps,
      maxFlows: features.unlimited_flows ? null : COMMUNITY_LIMITS.maxFlows,
      maxPersonas: features.multi_persona_security ? null : COMMUNITY_LIMITS.maxPersonas,
    };
  }

  return { features, limits };
}

export function signLicensePayload(payload: LicensePayload, privateKeyPem: string): string {
  const validated = LicensePayloadSchema.parse(payload);
  const encodedPayload = toBase64Url(Buffer.from(JSON.stringify(validated), 'utf8'));
  const signingInput = `QAWIRE1.${encodedPayload}`;
  const sig = crypto.sign(null, Buffer.from(signingInput, 'utf8'), privateKeyPem);
  return `${signingInput}.${toBase64Url(sig)}`;
}

export function verifyLicenseKey(
  token: string,
  options?: { publicKeyPem?: string; now?: Date }
): {
  valid: boolean;
  expired: boolean;
  payload?: LicensePayload;
  daysRemaining: number | null;
  error?: string;
} {
  const trimmed = (token || '').trim();
  const parts = trimmed.split('.');
  const prefix = parts[0];
  if (parts.length !== 3 || prefix !== 'QAWIRE1') {
    return {
      valid: false,
      expired: false,
      daysRemaining: null,
      error: 'Invalid license key format (expected QAWIRE1.<payload>.<signature>).',
    };
  }

  const [, encodedPayload, encodedSig] = parts;
  const signingInput = `${prefix}.${encodedPayload}`;
  const publicKeyPem = getEffectivePublicKey(options?.publicKeyPem);

  try {
    const sigBuf = fromBase64Url(encodedSig);
    const sigOk = crypto.verify(null, Buffer.from(signingInput, 'utf8'), publicKeyPem, sigBuf);
    if (!sigOk) {
      return {
        valid: false,
        expired: false,
        daysRemaining: null,
        error: 'License signature verification failed.',
      };
    }

    const rawJson = JSON.parse(fromBase64Url(encodedPayload).toString('utf8'));
    const parsed = LicensePayloadSchema.safeParse(rawJson);
    if (!parsed.success) {
      return {
        valid: false,
        expired: false,
        daysRemaining: null,
        error: 'License payload schema is invalid.',
      };
    }

    const payload = parsed.data;
    const now = options?.now || new Date();
    let expired = false;
    let daysRemaining: number | null = null;

    if (payload.expiresAt) {
      const expMs = new Date(payload.expiresAt).getTime();
      if (!Number.isFinite(expMs)) {
        return {
          valid: false,
          expired: false,
          daysRemaining: null,
          error: 'License expiration timestamp is invalid.',
        };
      }
      const diffMs = expMs - now.getTime();
      daysRemaining = Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000)));
      expired = diffMs <= 0;
    }

    return {
      valid: !expired,
      expired,
      payload,
      daysRemaining,
      ...(expired ? { error: `License expired on ${payload.expiresAt}.` } : {}),
    };
  } catch (err: any) {
    return {
      valid: false,
      expired: false,
      daysRemaining: null,
      error: err?.message || 'Failed to parse license key.',
    };
  }
}

export function buildCommunityLicenseStatus(trialAvailable: boolean, error?: string): LicenseStatus {
  const ent = getPlanEntitlements('community');
  return {
    plan: 'community',
    billingCycle: 'free',
    valid: true,
    source: 'community',
    licensedTo: null,
    email: null,
    seats: null,
    licenseId: null,
    issuedAt: null,
    expiresAt: null,
    daysRemaining: null,
    expired: false,
    trialAvailable,
    features: ent.features,
    limits: ent.limits,
    ...(error ? { error } : {}),
  };
}

export function buildLocalTrialStatus(
  trial: { email: string; organization?: string | null; startedAt: string; expiresAt: string },
  now = new Date()
): LicenseStatus {
  const expMs = new Date(trial.expiresAt).getTime();
  const diffMs = expMs - now.getTime();
  const expired = !Number.isFinite(expMs) || diffMs <= 0;
  const daysRemaining = Number.isFinite(expMs) ? Math.max(0, Math.ceil(diffMs / (24 * 60 * 60 * 1000))) : 0;

  if (expired) {
    return {
      ...buildCommunityLicenseStatus(false, 'Your 14-day Pro Trial has expired.'),
      billingCycle: 'trial',
      email: trial.email,
      licensedTo: trial.organization || trial.email,
      issuedAt: trial.startedAt,
      expiresAt: trial.expiresAt,
      daysRemaining: 0,
      expired: true,
    };
  }

  const ent = getPlanEntitlements('trial');
  return {
    plan: 'trial',
    billingCycle: 'trial',
    valid: true,
    source: 'local_trial',
    licensedTo: trial.organization || trial.email,
    email: trial.email,
    seats: 1,
    licenseId: 'local_trial',
    issuedAt: trial.startedAt,
    expiresAt: trial.expiresAt,
    daysRemaining,
    expired: false,
    trialAvailable: false,
    features: ent.features,
    limits: ent.limits,
  };
}

export function buildSignedLicenseStatus(
  token: string,
  source: 'env' | 'stored_key',
  trialAvailable: boolean,
  options?: { publicKeyPem?: string; now?: Date }
): LicenseStatus {
  const verified = verifyLicenseKey(token, options);
  if (!verified.payload) {
    return buildCommunityLicenseStatus(trialAvailable, verified.error);
  }

  const { payload, expired, daysRemaining } = verified;
  const billingCycle = inferBillingCycle(payload);
  if (expired) {
    const fallback = getPlanEntitlements('community');
    return {
      plan: 'community',
      billingCycle,
      valid: false,
      source,
      licensedTo: payload.licensedTo,
      email: payload.email ?? null,
      seats: payload.seats ?? null,
      licenseId: payload.id,
      issuedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
      daysRemaining: 0,
      expired: true,
      trialAvailable,
      features: fallback.features,
      limits: fallback.limits,
      error: verified.error,
    };
  }

  const ent = getPlanEntitlements(payload.plan, payload.features);
  return {
    plan: payload.plan,
    billingCycle,
    valid: true,
    source,
    licensedTo: payload.licensedTo,
    email: payload.email ?? null,
    seats: payload.seats ?? null,
    licenseId: payload.id,
    issuedAt: payload.issuedAt,
    expiresAt: payload.expiresAt,
    daysRemaining,
    expired: false,
    trialAvailable: false,
    features: ent.features,
    limits: ent.limits,
  };
}
