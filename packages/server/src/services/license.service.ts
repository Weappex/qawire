import { eq, sql } from 'drizzle-orm';
import {
  buildCommunityLicenseStatus,
  buildLocalTrialStatus,
  buildSignedLicenseStatus,
  verifyLicenseKey,
} from '@qawire/core';
import { LIFETIME_LIMITS, type LicenseFeature, type LicenseLimits, type LicenseStatus } from '@qawire/shared';
import { db } from '../db/index.js';
import { settings } from '../db/schema.js';

const LICENSE_SETTING_KEY = 'license';
const TRIAL_SETTING_KEY = 'license_trial';
const TRIAL_DURATION_DAYS = 14;

interface StoredLicenseRecord {
  token: string;
  activatedAt: string;
}

interface StoredTrialRecord {
  email: string;
  organization?: string | null;
  startedAt: string;
  expiresAt: string;
}

export class LicenseRequiredError extends Error {
  statusCode = 402;
  code = 'LICENSE_REQUIRED';
  feature: LicenseFeature;
  plan: string;
  limits: LicenseLimits;

  constructor(
    message: string,
    feature: LicenseFeature,
    status: LicenseStatus
  ) {
    super(message);
    this.name = 'LicenseRequiredError';
    this.feature = feature;
    this.plan = status.plan;
    this.limits = status.limits;
  }
}

export class LicenseService {
  private async getStoredLicense(): Promise<StoredLicenseRecord | null> {
    const row = await db.query.settings.findFirst({
      where: eq(settings.key, LICENSE_SETTING_KEY),
    });
    const val = row?.value as StoredLicenseRecord | undefined;
    return val?.token ? val : null;
  }

  private async getStoredTrial(): Promise<StoredTrialRecord | null> {
    const row = await db.query.settings.findFirst({
      where: eq(settings.key, TRIAL_SETTING_KEY),
    });
    const val = row?.value as StoredTrialRecord | undefined;
    return val?.email && val?.expiresAt ? val : null;
  }

  async getStatus(): Promise<LicenseStatus> {
    const trial = await this.getStoredTrial();
    const trialAvailable = !trial;

    // 1. Environment variable takes highest precedence (Docker / CI / air-gapped)
    const envKey = (process.env.QAWIRE_LICENSE_KEY || '').trim();
    if (envKey) {
      return buildSignedLicenseStatus(envKey, 'env', trialAvailable);
    }

    // 2. Stored signed license key
    const stored = await this.getStoredLicense();
    if (stored?.token) {
      return buildSignedLicenseStatus(stored.token, 'stored_key', trialAvailable);
    }

    // 3. Local 14-day Pro Trial
    if (trial) {
      return buildLocalTrialStatus(trial);
    }

    // 4. Default Community Edition (AGPL-3.0)
    return buildCommunityLicenseStatus(true);
  }

  async activateKey(token: string): Promise<LicenseStatus> {
    const trimmed = (token || '').trim();
    const verified = verifyLicenseKey(trimmed);
    if (!verified.valid || !verified.payload) {
      const err: any = new Error(verified.error || 'Invalid or expired license key.');
      err.statusCode = 400;
      err.code = 'INVALID_LICENSE_KEY';
      throw err;
    }

    const record: StoredLicenseRecord = {
      token: trimmed,
      activatedAt: new Date().toISOString(),
    };

    await db
      .insert(settings)
      .values({
        key: LICENSE_SETTING_KEY,
        value: record as any,
      })
      .onConflictDoUpdate({
        target: settings.key,
        set: {
          value: record as any,
          updatedAt: sql`(datetime('now'))`,
        },
      });

    return this.getStatus();
  }

  async clearKey(): Promise<LicenseStatus> {
    await db.delete(settings).where(eq(settings.key, LICENSE_SETTING_KEY));
    return this.getStatus();
  }

  async startLocalTrial(email: string, organization?: string): Promise<LicenseStatus> {
    const existing = await this.getStoredTrial();
    if (existing) {
      const err: any = new Error(
        'A local 14-day Pro Trial has already been started on this Qawire instance.'
      );
      err.statusCode = 409;
      err.code = 'TRIAL_ALREADY_USED';
      throw err;
    }

    const now = new Date();
    const expires = new Date(now.getTime() + TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000);
    const record: StoredTrialRecord = {
      email: email.trim(),
      organization: organization?.trim() || null,
      startedAt: now.toISOString(),
      expiresAt: expires.toISOString(),
    };

    await db.insert(settings).values({
      key: TRIAL_SETTING_KEY,
      value: record as any,
    });

    return this.getStatus();
  }

  async assertFeature(feature: LicenseFeature, customMessage?: string): Promise<void> {
    const status = await this.getStatus();
    if (status.features[feature]) return;

    const message =
      customMessage ||
      `Feature "${feature}" requires Qawire Pro Monthly/Annual (All-Access), Team, Enterprise, or an active 14-day Pro Trial. Visit Settings → License & Plan to unlock.`;
    throw new LicenseRequiredError(message, feature, status);
  }

  async assertLoadLimits(requestedVus: number, requestedRps?: number): Promise<void> {
    const status = await this.getStatus();
    if (status.features.load_high_concurrency) return;

    const overVus = requestedVus > status.limits.maxVus;
    const overRps = typeof requestedRps === 'number' && requestedRps > status.limits.maxRps;

    if (overVus || overRps) {
      const requiresHigh =
        requestedVus > LIFETIME_LIMITS.maxVus ||
        (typeof requestedRps === 'number' && requestedRps > LIFETIME_LIMITS.maxRps) ||
        status.plan === 'lifetime';
      const requiredFeature: LicenseFeature = requiresHigh ? 'load_high_concurrency' : 'load_standard';
      const tierLabel = status.plan === 'lifetime' ? 'Lifetime' : 'Community Edition';
      const upgradeHint = requiresHigh
        ? 'Upgrade to Qawire Pro Monthly/Annual (All-Access) or start a free 14-day Trial to unlock up to 500 VUs / 10,000 RPS.'
        : 'Unlock up to 100 VUs / 1,000 RPS with Qawire Lifetime (one-time), or 500 VUs / 10,000 RPS with Pro Monthly/Annual (All-Access).';
      const message =
        `${tierLabel} supports up to ${status.limits.maxVus} VUs and ${status.limits.maxRps} RPS. ` +
        `${upgradeHint} Visit Settings → License & Plan.`;
      throw new LicenseRequiredError(message, requiredFeature, status);
    }
  }

  async assertFlowLimit(existingFlowCount: number): Promise<void> {
    const status = await this.getStatus();
    if (status.features.unlimited_flows || status.limits.maxFlows === null) return;

    if (existingFlowCount >= status.limits.maxFlows) {
      const message =
        `Community Edition supports up to ${status.limits.maxFlows} Business Flows per project. ` +
        `Unlock unlimited flows with Qawire Lifetime (one-time) or Pro Monthly/Annual (All-Access). Visit Settings → License & Plan.`;
      throw new LicenseRequiredError(message, 'unlimited_flows', status);
    }
  }

  async assertMultiPersonaAccess(configuredPersonasCount: number, hasSecondaryAuth = false): Promise<void> {
    const status = await this.getStatus();
    if (status.features.multi_persona_security || status.limits.maxPersonas === null) return;

    if (configuredPersonasCount > status.limits.maxPersonas || hasSecondaryAuth) {
      const message =
        `Multi-Persona RBAC/IDOR security execution (more than ${status.limits.maxPersonas} persona or secondaryAuthConfig) ` +
        `requires Qawire Pro Monthly/Annual (All-Access) or an active 14-day Pro Trial. Visit Settings → License & Plan to unlock.`;
      throw new LicenseRequiredError(message, 'multi_persona_security', status);
    }
  }
}

export const licenseService = new LicenseService();
