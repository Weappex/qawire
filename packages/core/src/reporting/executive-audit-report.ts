import type { ExecutiveAuditReportOptions } from '@qawire/shared';

export interface ExecutiveRestSummary {
  runId: string;
  generatedAt: string;
  healthScore: number;
  grade: string;
  totalScenarios: number;
  passed: number;
  failed: number;
  passRate: number;
  avgResponseTimeMs: number;
  securityIssues: number;
  summaryText: string;
  recommendations: string[];
  findings: Array<{
    severity: string;
    category: string;
    title: string;
    endpoint?: string;
    detail?: string;
  }>;
}

export interface ExecutiveProtocolRunSummary {
  id: string;
  protocol: 'grpc' | 'websocket';
  status: string;
  durationMs: number;
  assertionsPassed: number;
  assertionsFailed: number;
  target: string;
  errorMessage?: string | null;
  createdAt: string;
}

export interface ExecutiveLoadRunSummary {
  id: string;
  status: string;
  targetProtocol: string;
  totalRequests: number;
  rpsAvg: number;
  rpsPeak: number;
  errorRatePct: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxVus: number;
  durationMs: number;
  passedThresholds: boolean | null;
  startedAt: string;
}

export interface ExecutiveAuditInput {
  project: {
    id: string;
    name: string;
    baseUrl: string;
    endpointCount: number;
    scenarioCount: number;
    grpcServiceCount: number;
    wsHubCount: number;
  };
  options?: ExecutiveAuditReportOptions;
  generatedAt?: string;
  rest?: ExecutiveRestSummary | null;
  protocolRuns: ExecutiveProtocolRunSummary[];
  loadRuns: ExecutiveLoadRunSummary[];
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeAccentColor(raw?: string): string {
  if (!raw) return '#0284c7';
  return /^#[0-9a-fA-F]{6}$/.test(raw.trim()) ? raw.trim() : '#0284c7';
}

function computeVerdict(input: ExecutiveAuditInput): {
  label: 'READY' | 'CONDITIONAL' | 'NOT READY' | 'BASELINE PENDING';
  color: string;
  bg: string;
  reason: string;
} {
  const hasRest = Boolean(input.rest);
  const hasProto = input.protocolRuns.length > 0;
  const hasLoad = input.loadRuns.length > 0;

  if (!hasRest && !hasProto && !hasLoad) {
    return {
      label: 'BASELINE PENDING',
      color: '#475569',
      bg: '#f1f5f9',
      reason: 'No REST, protocol, or load test executions have been recorded yet.',
    };
  }

  const protoPassed = input.protocolRuns.filter((r) => r.status === 'passed').length;
  const protoRate = hasProto ? (protoPassed / input.protocolRuns.length) * 100 : 100;
  const failedThreshold = input.loadRuns.some((r) => r.passedThresholds === false);
  const highLoadError = input.loadRuns.some((r) => r.errorRatePct > 1);
  const securityFails = input.rest?.securityIssues ?? 0;
  const healthScore = input.rest?.healthScore ?? 100;

  if ((hasRest && healthScore < 60) || securityFails > 0 || failedThreshold || (hasProto && protoRate < 80)) {
    return {
      label: 'NOT READY',
      color: '#be123c',
      bg: '#fff1f2',
      reason: 'Critical quality, security, protocol, or load threshold blockers detected.',
    };
  }

  if ((hasRest && (healthScore < 85 || (input.rest?.failed ?? 0) > 0)) || highLoadError || (hasProto && protoRate < 100)) {
    return {
      label: 'CONDITIONAL',
      color: '#b45309',
      bg: '#fffbeb',
      reason: 'Core APIs operate cleanly, but non-critical failures or elevated load error rates require review.',
    };
  }

  return {
    label: 'READY',
    color: '#047857',
    bg: '#ecfdf5',
    reason: 'All recorded REST, protocol, security, and load benchmark gates passed cleanly.',
  };
}

function fmtNum(n: number, suffix = ''): string {
  if (!Number.isFinite(n)) return '—';
  return `${Math.round(n * 100) / 100}${suffix}`;
}

export class ExecutiveAuditReportWriter {
  static generateHtml(input: ExecutiveAuditInput): string {
    const accent = safeAccentColor(input.options?.accentColor);
    const title = input.options?.reportTitle?.trim() || 'API Release Readiness & Security Audit';
    const clientName = input.options?.clientName?.trim() || input.project.name;
    const auditorName = input.options?.auditorName?.trim() || 'Qawire Quality Engineering';
    const generatedAt = input.generatedAt || new Date().toISOString();
    const verdict = computeVerdict(input);

    const rest = input.rest || null;
    const grpcRuns = input.protocolRuns.filter((r) => r.protocol === 'grpc');
    const wsRuns = input.protocolRuns.filter((r) => r.protocol === 'websocket');
    const bestLoad = input.loadRuns[0] || null;

    const findingsRows = (rest?.findings || []).slice(0, 20).map(
      (f) => `
      <tr>
        <td><span class="pill sev-${escapeHtml(String(f.severity || 'medium').toLowerCase())}">${escapeHtml(String(f.severity || 'medium').toUpperCase())}</span></td>
        <td>${escapeHtml(f.category || 'general')}</td>
        <td><strong>${escapeHtml(f.title)}</strong>${f.detail ? `<div class="muted small">${escapeHtml(f.detail)}</div>` : ''}</td>
        <td class="mono small">${escapeHtml(f.endpoint || '—')}</td>
      </tr>`
    ).join('');

    const protoRows = input.protocolRuns.slice(0, 20).map(
      (r) => `
      <tr>
        <td><span class="pill neutral">${escapeHtml(r.protocol.toUpperCase())}</span></td>
        <td class="mono small">${escapeHtml(r.target)}</td>
        <td><span class="pill ${r.status === 'passed' ? 'ok' : 'fail'}">${escapeHtml(r.status.toUpperCase())}</span></td>
        <td class="mono small">${escapeHtml(r.durationMs)} ms</td>
        <td class="mono small">${escapeHtml(r.assertionsPassed)} / ${escapeHtml(r.assertionsPassed + r.assertionsFailed)}</td>
        <td class="small muted">${escapeHtml(r.errorMessage || '—')}</td>
      </tr>`
    ).join('');

    const loadRows = input.loadRuns.slice(0, 12).map(
      (l) => `
      <tr>
        <td class="mono small">${escapeHtml(l.id)}</td>
        <td><span class="pill ${l.passedThresholds === false ? 'fail' : l.passedThresholds === true ? 'ok' : 'neutral'}">${escapeHtml(l.passedThresholds === false ? 'THRESHOLD FAIL' : l.passedThresholds === true ? 'PASS' : l.status.toUpperCase())}</span></td>
        <td class="mono small">${escapeHtml(l.maxVus)} VUs</td>
        <td class="mono small">${escapeHtml(l.totalRequests.toLocaleString())}</td>
        <td class="mono small">${escapeHtml(fmtNum(l.rpsPeak))}</td>
        <td class="mono small">${escapeHtml(fmtNum(l.p50Ms, 'ms'))} / ${escapeHtml(fmtNum(l.p95Ms, 'ms'))} / ${escapeHtml(fmtNum(l.p99Ms, 'ms'))}</td>
        <td class="mono small ${l.errorRatePct > 1 ? 'danger-text' : ''}">${escapeHtml(fmtNum(l.errorRatePct, '%'))}</td>
      </tr>`
    ).join('');

    const recommendationItems = (rest?.recommendations || []).slice(0, 10)
      .map((rec) => `<li>${escapeHtml(rec)}</li>`)
      .join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)} — ${escapeHtml(clientName)}</title>
<style>
  :root {
    --accent: ${accent};
    --ink: #0f172a;
    --muted: #475569;
    --border: #e2e8f0;
    --surface: #f8fafc;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 32px 24px 64px;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
    color: var(--ink);
    background: #f1f5f9;
    line-height: 1.5;
  }
  .page {
    max-width: 1020px;
    margin: 0 auto;
    background: #ffffff;
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 40px;
    box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
  }
  .print-btn {
    position: fixed;
    top: 20px;
    right: 20px;
    background: var(--accent);
    color: #fff;
    border: none;
    border-radius: 10px;
    padding: 10px 16px;
    font-weight: 600;
    font-size: 13px;
    cursor: pointer;
    box-shadow: 0 6px 18px rgba(15, 23, 42, 0.18);
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 24px;
    border-bottom: 2px solid var(--accent);
    padding-bottom: 24px;
    margin-bottom: 28px;
  }
  .eyebrow {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--accent);
    margin-bottom: 6px;
  }
  h1 { margin: 0 0 6px; font-size: 26px; letter-spacing: -0.02em; }
  .meta { font-size: 13px; color: var(--muted); }
  .verdict {
    min-width: 220px;
    padding: 14px 18px;
    border-radius: 12px;
    background: ${verdict.bg};
    border: 1px solid ${verdict.color}33;
    text-align: right;
  }
  .verdict .badge { font-size: 15px; font-weight: 800; color: ${verdict.color}; letter-spacing: 0.04em; }
  .verdict .desc { font-size: 11px; color: var(--muted); margin-top: 4px; }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
    margin-bottom: 30px;
  }
  .kpi {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 16px;
  }
  .kpi .label { font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--muted); letter-spacing: 0.06em; }
  .kpi .val { font-size: 26px; font-weight: 800; margin-top: 6px; color: var(--ink); font-variant-numeric: tabular-nums; }
  .kpi .sub { font-size: 11px; color: var(--muted); margin-top: 4px; }
  section { margin-top: 30px; }
  h2 {
    font-size: 16px;
    margin: 0 0 12px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 span { font-size: 12px; font-weight: 500; color: var(--muted); }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 10px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); background: var(--surface); }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  .small { font-size: 12px; }
  .muted { color: var(--muted); }
  .danger-text { color: #be123c; font-weight: 700; }
  .pill {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  .pill.ok { background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; }
  .pill.fail, .pill.sev-critical, .pill.sev-high { background: #fff1f2; color: #be123c; border: 1px solid #fecdd3; }
  .pill.sev-medium { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }
  .pill.sev-low, .pill.neutral { background: #f1f5f9; color: #334155; border: 1px solid #cbd5e1; }
  .empty { padding: 14px; background: var(--surface); border: 1px dashed #cbd5e1; border-radius: 10px; color: var(--muted); font-size: 13px; }
  ul.recs { margin: 8px 0 0; padding-left: 20px; font-size: 13px; color: #1e293b; }
  ul.recs li { margin-bottom: 6px; }
  footer {
    margin-top: 38px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--muted);
  }
  @media print {
    body { background: #fff; padding: 0; }
    .page { border: none; box-shadow: none; padding: 16px; max-width: none; }
    .print-btn { display: none; }
  }
  @media (max-width: 720px) {
    .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    header { flex-direction: column; }
    .verdict { text-align: left; width: 100%; }
  }
</style>
</head>
<body>
  <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  <div class="page">
    <header>
      <div>
        <div class="eyebrow">Executive Technical Audit &middot; ${escapeHtml(auditorName)}</div>
        <h1>${escapeHtml(title)}</h1>
        <div class="meta">
          <strong>Client / System:</strong> ${escapeHtml(clientName)} &nbsp;&middot;&nbsp;
          <strong>Target:</strong> <span class="mono">${escapeHtml(input.project.baseUrl)}</span><br/>
          <strong>Project:</strong> ${escapeHtml(input.project.name)} &nbsp;&middot;&nbsp;
          <strong>Generated:</strong> ${escapeHtml(new Date(generatedAt).toUTCString())}
        </div>
      </div>
      <div class="verdict">
        <div class="badge">${escapeHtml(verdict.label)}</div>
        <div class="desc">${escapeHtml(verdict.reason)}</div>
      </div>
    </header>

    <div class="kpi-grid">
      <div class="kpi">
        <div class="label">REST Health Score</div>
        <div class="val">${rest ? `${escapeHtml(rest.healthScore)}%` : '—'}</div>
        <div class="sub">${rest ? `Grade ${escapeHtml(rest.grade)} &middot; ${escapeHtml(rest.passed)}/${escapeHtml(rest.totalScenarios)} passed` : `${escapeHtml(input.project.endpointCount)} endpoints discovered`}</div>
      </div>
      <div class="kpi">
        <div class="label">Security Blockers</div>
        <div class="val">${rest ? escapeHtml(rest.securityIssues) : '0'}</div>
        <div class="sub">RBAC / IDOR / Auth probes</div>
      </div>
      <div class="kpi">
        <div class="label">Protocols Verified</div>
        <div class="val">${escapeHtml(input.protocolRuns.length)}</div>
        <div class="sub">${escapeHtml(grpcRuns.length)} gRPC &middot; ${escapeHtml(wsRuns.length)} WS/SignalR runs</div>
      </div>
      <div class="kpi">
        <div class="label">Peak Load / P95</div>
        <div class="val">${bestLoad ? escapeHtml(fmtNum(bestLoad.rpsPeak)) : '—'}</div>
        <div class="sub">${bestLoad ? `RPS &middot; P95 ${escapeHtml(fmtNum(bestLoad.p95Ms, 'ms'))} &middot; ${escapeHtml(bestLoad.maxVus)} VUs` : 'No load test recorded'}</div>
      </div>
    </div>

    <section>
      <h2>1. REST Functional &amp; Security Findings <span>${rest ? `${escapeHtml(rest.avgResponseTimeMs)} ms avg response` : 'Pending scan/run'}</span></h2>
      ${findingsRows ? `
        <table>
          <thead><tr><th>Severity</th><th>Category</th><th>Finding</th><th>Endpoint</th></tr></thead>
          <tbody>${findingsRows}</tbody>
        </table>
      ` : `<div class="empty">${rest ? 'No failed scenarios or security findings detected in the latest REST test run.' : 'Run a REST test suite to populate functional and security findings.'}</div>`}
    </section>

    <section>
      <h2>2. gRPC &amp; WebSocket / SignalR Verification <span>${escapeHtml(input.project.grpcServiceCount)} gRPC services &middot; ${escapeHtml(input.project.wsHubCount)} WS/SignalR hubs discovered</span></h2>
      ${protoRows ? `
        <table>
          <thead><tr><th>Protocol</th><th>Target</th><th>Status</th><th>Latency</th><th>Assertions</th><th>Notes</th></tr></thead>
          <tbody>${protoRows}</tbody>
        </table>
      ` : `<div class="empty">No gRPC or WebSocket/SignalR protocol runs have been executed for this project yet.</div>`}
    </section>

    <section>
      <h2>3. Load &amp; Stress Benchmark Summary <span>Latency percentiles reported as P50 / P95 / P99</span></h2>
      ${loadRows ? `
        <table>
          <thead><tr><th>Run ID</th><th>Gate</th><th>Concurrency</th><th>Requests</th><th>Peak RPS</th><th>P50 / P95 / P99</th><th>Error Rate</th></tr></thead>
          <tbody>${loadRows}</tbody>
        </table>
      ` : `<div class="empty">No load/stress benchmarks recorded yet. Run a staged VUs or constant-RPS test in the Load Testing tab.</div>`}
    </section>

    ${recommendationItems ? `
    <section>
      <h2>4. Priority Remediation Recommendations</h2>
      <ul class="recs">${recommendationItems}</ul>
    </section>` : ''}

    <footer>
      <span>Generated locally by <strong>Qawire</strong> &middot; Zero-Cloud On-Premise API Testing</span>
      <span>Project ID: <span class="mono">${escapeHtml(input.project.id)}</span></span>
    </footer>
  </div>
</body>
</html>`;
  }
}
