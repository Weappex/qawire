import chalk from 'chalk';
import {
  buildCommunityLicenseStatus,
  buildSignedLicenseStatus,
} from '@qawire/core';
import { LIFETIME_LIMITS, type LicenseFeature, type LicenseStatus } from '@qawire/shared';

export function getCliLicenseStatus(): LicenseStatus {
  const envKey = (process.env.QAWIRE_LICENSE_KEY || '').trim();
  if (envKey) {
    return buildSignedLicenseStatus(envKey, 'env', false);
  }
  return buildCommunityLicenseStatus(true);
}

export function assertCliFeature(
  feature: LicenseFeature,
  featureLabel: string,
  tierHint: string
): void {
  const status = getCliLicenseStatus();
  if (status.features[feature]) return;

  console.error(
    chalk.red(`\n✗ ${featureLabel} requires ${tierHint}.\n`) +
      chalk.yellow(
        `  Set QAWIRE_LICENSE_KEY=QAWIRE1.... or start a free 14-day Pro Trial in the Web UI (Settings → License & Plan).\n`
      )
  );
  process.exit(1);
}

export function assertCliLoadLimits(requestedVus: number, requestedRps = 0): void {
  const status = getCliLicenseStatus();
  if (status.features.load_high_concurrency) return;

  const overVus = requestedVus > status.limits.maxVus;
  const overRps = requestedRps > status.limits.maxRps;

  if (overVus || overRps) {
    const requiresHigh =
      requestedVus > LIFETIME_LIMITS.maxVus ||
      requestedRps > LIFETIME_LIMITS.maxRps ||
      status.plan === 'lifetime';
    const tierLabel = status.plan === 'lifetime' ? 'Qawire Lifetime' : 'Qawire Community Edition';
    const upgradeHint = requiresHigh
      ? 'To unlock up to 500 VUs / 10,000 RPS, set a Qawire Pro Monthly/Annual (All-Access) QAWIRE_LICENSE_KEY=QAWIRE1....'
      : 'To unlock up to 100 VUs / 1,000 RPS (Lifetime) or 500 VUs / 10,000 RPS (Pro Monthly/Annual), set QAWIRE_LICENSE_KEY=QAWIRE1....';
    console.error(
      chalk.red(
        `\n✗ ${tierLabel} supports up to ${status.limits.maxVus} VUs and ${status.limits.maxRps} RPS.\n`
      ) +
        chalk.yellow(
          `  ${upgradeHint}\n` +
            `  or start a free 14-day Pro Trial in the Web UI (Settings → License & Plan).\n`
        )
    );
    process.exit(1);
  }
}

export function assertCliJunitGate(): void {
  const status = getCliLicenseStatus();
  if (status.features.ci_junit_gate) return;

  console.error(
    chalk.red(`\n✗ CI/CD JUnit XML export requires Qawire Pro Monthly/Annual (All-Access), Team, or Enterprise.\n`) +
      chalk.yellow(
        `  Use --report html, --report markdown, or --report json for free,\n` +
          `  or set QAWIRE_LICENSE_KEY=QAWIRE1.... to unlock JUnit XML CI gates.\n`
      )
  );
  process.exit(1);
}
