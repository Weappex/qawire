import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildLocalTrialStatus,
  buildSignedLicenseStatus,
  getPlanEntitlements,
  inferBillingCycle,
  signLicensePayload,
  verifyLicenseKey,
} from './licensing/index.js';
import { ExecutiveAuditReportWriter } from './reporting/executive-audit-report.js';

describe('@qawire/core Licensing & Executive Audit Report', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  it('signs and verifies a valid Ed25519 license key and rejects tampering/expiration', () => {
    const validToken = signLicensePayload(
      {
        v: 1,
        id: 'lic_test_01',
        plan: 'pro',
        billingCycle: 'annual',
        licensedTo: 'Acme Corp',
        email: 'cto@acme.com',
        seats: 5,
        issuedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: '2027-01-01T00:00:00.000Z',
      },
      privateKey
    );

    const ok = verifyLicenseKey(validToken, {
      publicKeyPem: publicKey,
      now: new Date('2026-06-01T00:00:00.000Z'),
    });
    expect(ok.valid).toBe(true);
    expect(ok.expired).toBe(false);
    expect(ok.payload?.plan).toBe('pro');
    expect(ok.payload?.billingCycle).toBe('annual');
    expect(ok.daysRemaining).toBeGreaterThan(200);

    // Tamper payload character
    const parts = validToken.split('.');
    const tampered = `${parts[0]}.${parts[1].slice(0, -1)}${parts[1].endsWith('A') ? 'B' : 'A'}.${parts[2]}`;
    const bad = verifyLicenseKey(tampered, { publicKeyPem: publicKey });
    expect(bad.valid).toBe(false);

    // Expired license check
    const expired = verifyLicenseKey(validToken, {
      publicKeyPem: publicKey,
      now: new Date('2028-01-01T00:00:00.000Z'),
    });
    expect(expired.valid).toBe(false);
    expect(expired.expired).toBe(true);
    expect(expired.daysRemaining).toBe(0);
  });

  it('computes Community vs Lifetime vs Pro (Monthly/Annual) vs Team/Enterprise entitlements and backwards compatibility', () => {
    // 1. Community
    const comm = getPlanEntitlements('community');
    expect(comm.limits).toEqual({ maxVus: 15, maxRps: 50, maxFlows: 2, maxPersonas: 1 });
    expect(Object.values(comm.features).every((v) => v === false)).toBe(true);

    // 2. Lifetime (one-time perpetual, core unlocked)
    const life = getPlanEntitlements('lifetime');
    expect(life.limits).toEqual({ maxVus: 100, maxRps: 1000, maxFlows: null, maxPersonas: 1 });
    expect(life.features.protocols_studio).toBe(true);
    expect(life.features.unlimited_flows).toBe(true);
    expect(life.features.load_standard).toBe(true);
    expect(life.features.load_high_concurrency).toBe(false);
    expect(life.features.frontend_guide).toBe(false);
    expect(life.features.multi_persona_security).toBe(false);
    expect(life.features.executive_audit_report).toBe(false);
    expect(life.features.ci_junit_gate).toBe(false);
    expect(life.features.custom_branding).toBe(false);
    expect(life.features.team_on_premise).toBe(false);

    // 3. Pro (monthly / annual all-access except team_on_premise)
    const pro = getPlanEntitlements('pro');
    expect(pro.limits).toEqual({ maxVus: 500, maxRps: 10000, maxFlows: null, maxPersonas: null });
    expect(pro.features.protocols_studio).toBe(true);
    expect(pro.features.unlimited_flows).toBe(true);
    expect(pro.features.load_standard).toBe(true);
    expect(pro.features.load_high_concurrency).toBe(true);
    expect(pro.features.frontend_guide).toBe(true);
    expect(pro.features.multi_persona_security).toBe(true);
    expect(pro.features.executive_audit_report).toBe(true);
    expect(pro.features.ci_junit_gate).toBe(true);
    expect(pro.features.custom_branding).toBe(true);
    expect(pro.features.team_on_premise).toBe(false);

    const monthlyProToken = signLicensePayload(
      {
        v: 1,
        id: 'lic_pro_m',
        plan: 'pro',
        billingCycle: 'monthly',
        licensedTo: 'Monthly User',
        issuedAt: '2026-06-01T00:00:00.000Z',
        expiresAt: '2026-07-01T00:00:00.000Z',
      },
      privateKey
    );
    const monthlyStatus = buildSignedLicenseStatus(monthlyProToken, 'env', false, {
      publicKeyPem: publicKey,
      now: new Date('2026-06-10T00:00:00.000Z'),
    });
    expect(monthlyStatus.plan).toBe('pro');
    expect(monthlyStatus.billingCycle).toBe('monthly');
    expect(monthlyStatus.features.frontend_guide).toBe(true);

    // 4. Team & Enterprise (all 10 features)
    for (const plan of ['team', 'enterprise'] as const) {
      const ent = getPlanEntitlements(plan);
      expect(ent.limits).toEqual({ maxVus: 500, maxRps: 10000, maxFlows: null, maxPersonas: null });
      expect(Object.values(ent.features).every((v) => v === true)).toBe(true);
    }

    // 5. Legacy backwards compatibility: perpetual enterprise key with NO billingCycle
    const legacyToken = signLicensePayload(
      {
        v: 1,
        id: 'lic_legacy_ent',
        plan: 'enterprise',
        licensedTo: 'Legacy Customer',
        seats: 50,
        issuedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: null,
      },
      privateKey
    );
    const legacyStatus = buildSignedLicenseStatus(legacyToken, 'stored_key', false, {
      publicKeyPem: publicKey,
      now: new Date('2026-06-10T00:00:00.000Z'),
    });
    expect(legacyStatus.valid).toBe(true);
    expect(legacyStatus.plan).toBe('enterprise');
    expect(legacyStatus.billingCycle).toBe('perpetual');
    expect(legacyStatus.features.team_on_premise).toBe(true);

    // Infer monthly vs annual when billingCycle omitted
    expect(
      inferBillingCycle({
        v: 1,
        id: 'x',
        plan: 'pro',
        licensedTo: 'A',
        issuedAt: '2026-06-01T00:00:00.000Z',
        expiresAt: '2026-07-01T00:00:00.000Z',
      })
    ).toBe('monthly');
    expect(
      inferBillingCycle({
        v: 1,
        id: 'y',
        plan: 'pro',
        licensedTo: 'A',
        issuedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: '2027-01-01T00:00:00.000Z',
      })
    ).toBe('annual');

    // 6. Custom features array derives limits properly
    const custom = getPlanEntitlements('pro', ['protocols_studio', 'load_standard']);
    expect(custom.features.protocols_studio).toBe(true);
    expect(custom.features.load_high_concurrency).toBe(false);
    expect(custom.limits).toEqual({ maxVus: 100, maxRps: 1000, maxFlows: 2, maxPersonas: 1 });

    // 7. Local trial active & expired
    const activeTrial = buildLocalTrialStatus(
      {
        email: 'dev@acme.com',
        organization: 'Acme',
        startedAt: '2026-06-01T00:00:00.000Z',
        expiresAt: '2026-06-15T00:00:00.000Z',
      },
      new Date('2026-06-05T00:00:00.000Z')
    );
    expect(activeTrial.plan).toBe('trial');
    expect(activeTrial.billingCycle).toBe('trial');
    expect(activeTrial.daysRemaining).toBe(10);
    expect(activeTrial.features.executive_audit_report).toBe(true);
    expect(activeTrial.features.frontend_guide).toBe(true);

    const expiredTrial = buildLocalTrialStatus(
      {
        email: 'dev@acme.com',
        startedAt: '2026-06-01T00:00:00.000Z',
        expiresAt: '2026-06-15T00:00:00.000Z',
      },
      new Date('2026-06-20T00:00:00.000Z')
    );
    expect(expiredTrial.plan).toBe('community');
    expect(expiredTrial.billingCycle).toBe('trial');
    expect(expiredTrial.expired).toBe(true);
    expect(expiredTrial.trialAvailable).toBe(false);
  });

  it('generates XSS-safe Executive Audit Report HTML with REST, gRPC, SignalR, and Load metrics', () => {
    const html = ExecutiveAuditReportWriter.generateHtml({
      project: {
        id: 'prj_123',
        name: 'Acme <Script> API',
        baseUrl: 'https://api.acme.example',
        endpointCount: 24,
        scenarioCount: 68,
        grpcServiceCount: 3,
        wsHubCount: 1,
      },
      options: {
        clientName: 'Acme Corp <b>Holdings</b>',
        auditorName: 'Qawire Audit',
        accentColor: '#0284c7',
      },
      rest: {
        runId: 'run_1',
        generatedAt: '2026-06-01T10:00:00.000Z',
        healthScore: 91,
        grade: 'A',
        totalScenarios: 68,
        passed: 65,
        failed: 3,
        passRate: 95.6,
        avgResponseTimeMs: 142,
        securityIssues: 0,
        summaryText: 'Strong baseline.',
        recommendations: ['Add pagination index on /orders'],
        findings: [
          {
            severity: 'medium',
            category: 'validation',
            title: 'Unvalidated field <img src=x onerror=alert(1)>',
            endpoint: 'POST /orders',
          },
        ],
      },
      protocolRuns: [
        {
          id: 'prun_1',
          protocol: 'grpc',
          status: 'passed',
          durationMs: 42,
          assertionsPassed: 1,
          assertionsFailed: 0,
          target: 'api.orders.v1.OrderService/GetPage',
          createdAt: '2026-06-01T10:05:00.000Z',
        },
        {
          id: 'prun_2',
          protocol: 'websocket',
          status: 'passed',
          durationMs: 12,
          assertionsPassed: 2,
          assertionsFailed: 0,
          target: 'wss://api.acme.example/hubs/chat',
          createdAt: '2026-06-01T10:06:00.000Z',
        },
      ],
      loadRuns: [
        {
          id: 'lrun_1',
          status: 'completed',
          targetProtocol: 'http',
          totalRequests: 8500,
          rpsAvg: 212.5,
          rpsPeak: 358,
          errorRatePct: 0.2,
          p50Ms: 95,
          p90Ms: 240,
          p95Ms: 310,
          p99Ms: 520,
          maxVus: 100,
          durationMs: 40000,
          passedThresholds: true,
          startedAt: '2026-06-01T10:10:00.000Z',
        },
      ],
    });

    expect(html).toContain('CONDITIONAL');
    expect(html).toContain('api.orders.v1.OrderService/GetPage');
    expect(html).toContain('wss://api.acme.example/hubs/chat');
    expect(html).toContain('358');
    expect(html).toContain('Print / Save as PDF');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('Acme <Script> API');
  });
});
