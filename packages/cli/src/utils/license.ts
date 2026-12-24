import chalk from 'chalk';
import {
  buildCommunityLicenseStatus,
  buildSignedLicenseStatus,
} from '@qawire/core';
import type { LicenseStatus } from '@qawire/shared';

export function getCliLicenseStatus(): LicenseStatus {
  const envKey = (process.env.QAWIRE_LICENSE_KEY || process.env.ARGUS_LICENSE_KEY || '').trim();
  if (envKey) {
    return buildSignedLicenseStatus(envKey, 'env', false);
  }
  return buildCommunityLicenseStatus(true);
}

export function assertCliLoadLimits(requestedVus: number, requestedRps = 0): void {
  const status = getCliLicenseStatus();
  if (status.features.load_high_concurrency) return;

  const overVus = requestedVus > status.limits.maxVus;
  const overRps = requestedRps > status.limits.maxRps;

  if (overVus || overRps) {
    console.error(
      chalk.red(
        `\n✗ Qawire Community Edition supports up to ${status.limits.maxVus} VUs and ${status.limits.maxRps} RPS.\n`
      ) +
        chalk.yellow(
          `  To unlock high-concurrency load testing (up to 500 VUs / 10,000 RPS), set QAWIRE_LICENSE_KEY=QAWIRE1....\n` +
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
    chalk.red(`\n✗ CI/CD JUnit XML export requires Qawire Pro, Team, or Enterprise.\n`) +
      chalk.yellow(
        `  Use --report html, --report markdown, or --report json for free,\n` +
          `  or set QAWIRE_LICENSE_KEY=QAWIRE1.... to unlock JUnit XML CI gates.\n`
      )
  );
  process.exit(1);
}
