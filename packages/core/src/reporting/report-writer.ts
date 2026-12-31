import {
  TestResult,
  BlueprintEndpoint,
  ReportControllerGroup,
  buildReportHierarchy,
} from '@qawire/shared';
import { HealthScoreBreakdown } from './health-score.js';

export interface ReportData {
  title: string;
  baseUrl: string;
  runId: string;
  timestamp: string;
  durationMs: number;
  total: number;
  passed: number;
  failed: number;
  health: HealthScoreBreakdown;
  results: TestResult[];
  endpoints?: BlueprintEndpoint[];
  scenarios?: any[];
  hierarchy?: ReportControllerGroup[];
}

export class ReportWriter {
  private static resolveHierarchy(data: ReportData): ReportControllerGroup[] {
    if (data.hierarchy && data.hierarchy.length > 0) {
      return data.hierarchy;
    }
    return buildReportHierarchy({
      endpoints: data.endpoints || [],
      scenarios: data.scenarios || [],
      results: data.results || [],
      includePayloads: true,
    });
  }

  /**
   * Generates a self-contained, interactive dark-themed HTML report grouped by:
   * Precedence Tier -> Controller/Category -> Endpoint -> Operations (in execution order).
   */
  static generateHtml(data: ReportData): string {
    const hierarchy = this.resolveHierarchy(data);
    const passRate = data.total > 0 ? Math.round((data.passed / data.total) * 100) : 0;
    const scoreColor =
      data.health.score >= 90 ? '#4ade80' : data.health.score >= 70 ? '#e5a93b' : '#e05252';
    const totalEndpoints = hierarchy.reduce((acc, c) => acc + c.totalEndpoints, 0);
    const totalSecLeaks = hierarchy.reduce((acc, c) => acc + c.securityLeaks, 0);

    let detailCounter = 0;

    const controllerNavHtml = hierarchy
      .map((ctrl) => {
        const hasFail = ctrl.failed > 0;
        const pillClass = hasFail ? 'nav-pill nav-pill-fail' : 'nav-pill nav-pill-pass';
        return `<a href="#ctrl-${ctrl.orderIndex}" class="${pillClass}">
          <span class="pill-rank">#${ctrl.orderIndex} ${escapeHtml(ctrl.precedence.code)}</span>
          <span>${escapeHtml(ctrl.name)}</span>
          <span class="pill-count">${ctrl.passed}/${ctrl.totalOperations}</span>
        </a>`;
      })
      .join('\n');

    const controllersHtml = hierarchy
      .map((ctrl) => {
        const ctrlStatusClass = ctrl.failed === 0 ? 'ctrl-pass' : 'ctrl-fail';
        const endpointsHtml = ctrl.endpoints
          .map((ep, epIdx) => {
            const epKey = `ep-${ctrl.orderIndex}-${epIdx}`;
            const methodClass = `method-${ep.method.toLowerCase()}`;
            const epHasFail = ep.failed > 0;

            const opsRowsHtml = ep.operations
              .map((op) => {
                const rowId = `details-${detailCounter++}`;
                const statusBadge =
                  op.status === 'passed'
                    ? '<span class="badge badge-pass">PASS</span>'
                    : op.status === 'skipped'
                      ? '<span class="badge badge-skip">SKIP</span>'
                      : '<span class="badge badge-fail">FAIL</span>';

                const assertions = op.assertions || [];
                const assertionsHtml =
                  assertions.length > 0
                    ? assertions
                        .map(
                          (a: any) => `
                        <div class="assertion-item ${a.passed ? 'ast-pass' : 'ast-fail'}">
                          <span class="ast-icon">${a.passed ? '✓' : '✗'}</span>
                          <span class="ast-desc">${escapeHtml(a.description || a.type)}</span>
                          ${a.message ? `<div class="ast-msg">${escapeHtml(a.message)}</div>` : ''}
                        </div>`
                        )
                        .join('')
                    : op.failedAssertions
                        .map(
                          (a) => `
                        <div class="assertion-item ast-fail">
                          <span class="ast-icon">✗</span>
                          <span class="ast-desc">${escapeHtml(a.description || a.type)}</span>
                          ${a.message ? `<div class="ast-msg">${escapeHtml(a.message)}</div>` : ''}
                        </div>`
                        )
                        .join('');

                const reqBody = op.request?.body ? JSON.stringify(op.request.body, null, 2) : null;
                const curlTargetUrl =
                  op.request?.url ||
                  `${(data.baseUrl || '').replace(/\/+$/, '')}${ep.path.startsWith('/') ? '' : '/'}${ep.path}`;
                const curlParts = [`curl -X ${ep.method} '${String(curlTargetUrl).replace(/'/g, `'\\''`)}'`];
                for (const [hk, hv] of Object.entries((op.request?.headers || {}) as Record<string, string>)) {
                  if (hv) curlParts.push(`-H '${hk}: ${String(hv).replace(/'/g, `'\\''`)}'`);
                }
                if (reqBody && reqBody.trim() && reqBody.trim() !== '{}') {
                  curlParts.push(`-d '${reqBody.replace(/'/g, `'\\''`)}'`);
                }
                const curlCommand = curlParts.join(' \\\n  ');
                const respBody = op.response?.body
                  ? typeof op.response.body === 'object'
                    ? JSON.stringify(op.response.body, null, 2)
                    : String(op.response.body)
                  : null;

                const leakTag = op.hasSecurityLeak
                  ? '<span class="badge badge-leak">LEAK</span>'
                  : '';
                const depTag =
                  op.dependsOn.length > 0
                    ? `<span class="meta-chip">Deps: ${op.dependsOn.length}</span>`
                    : '';
                const prodKeys = Object.keys(op.producesState || {});
                const prodTag =
                  prodKeys.length > 0
                    ? `<span class="meta-chip meta-chip-prod">Produces: ${escapeHtml(prodKeys.join(', '))}</span>`
                    : '';

                return `
                  <tr class="result-row" data-status="${escapeHtml(op.status)}" data-security="${op.category === 'security' || op.hasSecurityLeak ? '1' : '0'}" data-search="${escapeHtml(`${ctrl.name} ${ep.method} ${ep.path} ${op.name} ${op.category}`.toLowerCase())}" onclick="toggleDetails('${rowId}')">
                    <td class="order-cell">#${op.executionOrder}</td>
                    <td>${statusBadge} ${leakTag}</td>
                    <td><span class="cat-badge cat-${escapeHtml(op.category)}">${escapeHtml(op.category)}</span></td>
                    <td class="scenario-name">
                      <strong>${escapeHtml(op.name)}</strong>
                      <div class="op-meta">
                        <span class="meta-chip">${escapeHtml(op.precedenceLabel)}</span>
                        ${depTag}
                        ${prodTag}
                      </div>
                    </td>
                    <td><code>${op.statusCode ?? '-'}</code></td>
                    <td>${op.durationMs}ms</td>
                    <td>${op.assertionsPassed}/${op.assertionsPassed + op.assertionsFailed}</td>
                  </tr>
                  <tr id="${rowId}" class="details-row" style="display: none;">
                    <td colspan="7">
                      <div class="details-container">
                        <div class="assertions-section">
                          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                            <h4 style="margin:0;">Assertions (${op.assertionsPassed} passed, ${op.assertionsFailed} failed)</h4>
                            <button type="button" class="btn" data-curl="${escapeHtml(curlCommand)}" onclick="copyCurlBtn(this)">Copy as cURL</button>
                          </div>
                          ${assertionsHtml || '<p class="dim">All assertions passed cleanly.</p>'}
                        </div>
                        <div class="payloads-grid">
                          ${
                            reqBody
                              ? `<div class="payload-box"><h5>Request Payload (${escapeHtml(ep.method)})</h5><pre><code>${escapeHtml(reqBody)}</code></pre></div>`
                              : ''
                          }
                          ${
                            respBody
                              ? `<div class="payload-box"><h5>Response Body (HTTP ${op.statusCode ?? '-'})</h5><pre><code>${escapeHtml(respBody.slice(0, 4000))}</code></pre></div>`
                              : ''
                          }
                        </div>
                      </div>
                    </td>
                  </tr>`;
              })
              .join('\n');

            return `
              <div class="endpoint-card" data-has-fail="${epHasFail ? '1' : '0'}" data-has-sec="${ep.securityLeaks > 0 ? '1' : '0'}">
                <div class="endpoint-header" onclick="toggleBlock('${epKey}')">
                  <div class="endpoint-left">
                    <span class="chevron" id="chev-${epKey}">▾</span>
                    <span class="method ${methodClass}">${escapeHtml(ep.method)}</span>
                    <span class="endpoint-path">${escapeHtml(ep.path)}</span>
                    ${
                      ep.authRequired
                        ? '<span class="auth-pill auth-req">Auth</span>'
                        : '<span class="auth-pill auth-pub">Public</span>'
                    }
                  </div>
                  <div class="endpoint-right">
                    <span class="ep-stat ep-stat-pass">${ep.passed} passed</span>
                    ${ep.failed > 0 ? `<span class="ep-stat ep-stat-fail">${ep.failed} failed</span>` : ''}
                    ${ep.securityLeaks > 0 ? `<span class="ep-stat ep-stat-leak">${ep.securityLeaks} leaks</span>` : ''}
                    <span class="ep-stat ep-stat-time">${ep.avgDurationMs}ms avg</span>
                  </div>
                </div>
                <div class="endpoint-body" id="${epKey}">
                  <table>
                    <thead>
                      <tr>
                        <th style="width: 60px;">Order</th>
                        <th style="width: 110px;">Status</th>
                        <th style="width: 100px;">Type</th>
                        <th>Operation / Scenario</th>
                        <th style="width: 75px;">HTTP</th>
                        <th style="width: 80px;">Time</th>
                        <th style="width: 90px;">Checks</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${opsRowsHtml}
                    </tbody>
                  </table>
                </div>
              </div>`;
          })
          .join('\n');

        return `
          <section id="ctrl-${ctrl.orderIndex}" class="controller-section ${ctrlStatusClass}" data-has-fail="${ctrl.failed > 0 ? '1' : '0'}" data-has-sec="${ctrl.securityLeaks > 0 ? '1' : '0'}">
            <div class="controller-header" onclick="toggleBlock('ctrl-body-${ctrl.orderIndex}')">
              <div class="controller-left">
                <span class="chevron" id="chev-ctrl-body-${ctrl.orderIndex}">▾</span>
                <span class="prec-badge prec-${ctrl.precedence.rank}">#${ctrl.orderIndex} · ${escapeHtml(ctrl.precedence.code)} ${escapeHtml(ctrl.precedence.label)}</span>
                <h2>${escapeHtml(ctrl.name)}</h2>
                <span class="ctrl-sub">${ctrl.totalEndpoints} endpoints · ${ctrl.totalOperations} operations</span>
              </div>
              <div class="controller-right">
                <div class="progress-wrap">
                  <div class="progress-bar" style="width: ${ctrl.passRate}%; background: ${ctrl.failed === 0 ? 'var(--pass)' : ctrl.passRate >= 70 ? 'var(--warn)' : 'var(--fail)'};"></div>
                </div>
                <span class="ctrl-rate">${ctrl.passRate}%</span>
                <span class="badge badge-pass">${ctrl.passed} ✓</span>
                ${ctrl.failed > 0 ? `<span class="badge badge-fail">${ctrl.failed} ✗</span>` : ''}
                ${ctrl.securityLeaks > 0 ? `<span class="badge badge-leak">${ctrl.securityLeaks} Leaks</span>` : ''}
              </div>
            </div>
            <div class="controller-body" id="ctrl-body-${ctrl.orderIndex}">
              ${endpointsHtml}
            </div>
          </section>`;
      })
      .join('\n');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Qawire Categorized Test Report — ${escapeHtml(data.title)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #09090b;
      --surface: #111114;
      --surface-2: #0d0d10;
      --surface-hover: #18181d;
      --border: #1e1e24;
      --border-strong: #2c2c35;
      --text: #f4f4f5;
      --text-dim: #8e8e98;
      --primary: #f4f4f5;
      --pass: #22c55e;
      --fail: #ef4444;
      --warn: #eab308;
      --purple: #a78bfa;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      background-color: var(--bg);
      color: var(--text);
      font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 28px 20px 64px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    .container { max-width: 1280px; margin: 0 auto; }
    header {
      border-bottom: 1px solid var(--border);
      padding-bottom: 18px;
      margin-bottom: 20px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      flex-wrap: wrap;
      gap: 16px;
    }
    h1 { font-size: 20px; font-weight: 600; color: #f4f4f5; display: flex; align-items: center; gap: 10px; letter-spacing: -0.02em; }
    .badge-tag { font-size: 11px; padding: 2px 8px; border-radius: 5px; background: #18181d; color: #a1a1aa; border: 1px solid var(--border-strong); font-weight: 500; font-family: "JetBrains Mono", monospace; }
    .meta-url { color: var(--text-dim); font-size: 12px; font-family: "JetBrains Mono", monospace; margin-top: 4px; }

    .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); background: var(--surface); border: 1px solid var(--border); border-radius: 8px; margin-bottom: 20px; overflow: hidden; }
    .stat-card { padding: 16px 18px; border-right: 1px solid var(--border); }
    .stat-card:last-child { border-right: none; }
    .stat-label { font-size: 11px; font-weight: 500; color: var(--text-dim); }
    .stat-val { font-size: 22px; font-weight: 600; margin-top: 4px; font-family: "JetBrains Mono", monospace; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
    .stat-sub { font-size: 11px; color: var(--text-dim); margin-top: 2px; }
    .health-gauge { display: flex; align-items: center; gap: 12px; margin-top: 6px; }
    .health-circle { width: 46px; height: 46px; border-radius: 50%; border: 2px solid ${scoreColor}; display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 600; font-family: "JetBrains Mono", monospace; color: ${scoreColor}; }

    .nav-strip { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 14px 16px; margin-bottom: 18px; }
    .nav-title { font-size: 11px; font-weight: 500; color: var(--text-dim); margin-bottom: 10px; }
    .nav-pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .nav-pill { display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 6px; font-size: 12px; text-decoration: none; font-weight: 500; border: 1px solid var(--border); background: var(--surface-2); color: var(--text); transition: border-color 0.12s; }
    .nav-pill:hover { border-color: var(--border-strong); background: var(--surface-hover); }
    .nav-pill-pass { border-color: rgba(34, 197, 94, 0.25); }
    .nav-pill-fail { border-color: rgba(239, 68, 68, 0.25); }
    .pill-rank { font-family: "JetBrains Mono", monospace; font-size: 10px; color: #a1a1aa; background: #18181d; padding: 1px 5px; border-radius: 4px; }
    .pill-count { font-family: "JetBrains Mono", monospace; font-size: 11px; color: var(--text-dim); }

    .toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin-bottom: 16px; }
    .toolbar-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .search-input { background: var(--surface-2); border: 1px solid var(--border-strong); color: var(--text); border-radius: 6px; padding: 7px 11px; font-size: 12px; min-width: 280px; outline: none; font-family: "JetBrains Mono", monospace; }
    .search-input:focus { border-color: #52525b; }
    .btn { background: transparent; border: 1px solid var(--border-strong); color: var(--text-dim); border-radius: 6px; padding: 6px 11px; font-size: 12px; font-weight: 500; cursor: pointer; transition: background-color 0.12s, color 0.12s; }
    .btn:hover { background: var(--surface-hover); color: #f4f4f5; }
    .btn.active { background: #23232b; border-color: #3a3a46; color: #f4f4f5; }

    .controller-section { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; margin-bottom: 12px; overflow: hidden; }
    .controller-header { padding: 11px 16px; background: #0e0e12; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; cursor: pointer; border-bottom: 1px solid var(--border); transition: background-color 0.12s; }
    .controller-header:hover { background: var(--surface-hover); }
    .controller-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .controller-left h2 { font-size: 14px; font-weight: 600; color: #f4f4f5; }
    .ctrl-sub { font-size: 11px; color: var(--text-dim); font-family: "JetBrains Mono", monospace; }
    .controller-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .controller-body { padding: 10px; display: flex; flex-direction: column; gap: 8px; }

    .prec-badge { font-family: "JetBrains Mono", monospace; font-size: 10px; font-weight: 500; padding: 2px 7px; border-radius: 4px; border: 1px solid var(--border-strong); background: #18181d; color: #a1a1aa; }
    .prec-1 { color: #e4e4e7; }
    .prec-2 { color: #a1a1aa; }
    .prec-3 { color: #a1a1aa; }
    .prec-4 { color: #8e8e98; }
    .prec-5 { color: #fca5a5; border-color: rgba(239, 68, 68, 0.25); }

    .progress-wrap { width: 68px; height: 4px; background: #1d1d24; border-radius: 999px; overflow: hidden; }
    .progress-bar { height: 100%; border-radius: 999px; }
    .ctrl-rate { font-family: "JetBrains Mono", monospace; font-size: 12px; font-weight: 500; color: var(--text); min-width: 36px; text-align: right; font-variant-numeric: tabular-nums; }

    .endpoint-card { background: var(--surface-2); border: 1px solid var(--border); border-radius: 6px; overflow: hidden; }
    .endpoint-header { padding: 9px 12px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; cursor: pointer; transition: background-color 0.12s; }
    .endpoint-header:hover { background: var(--surface-hover); }
    .endpoint-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .endpoint-path { font-family: "JetBrains Mono", monospace; font-size: 12px; font-weight: 500; color: #e4e4e7; }
    .endpoint-right { display: flex; align-items: center; gap: 8px; font-size: 11px; font-family: "JetBrains Mono", monospace; }
    .ep-stat { padding: 1px 6px; border-radius: 4px; }
    .ep-stat-pass { color: #4ade80; }
    .ep-stat-fail { color: #f87171; }
    .ep-stat-leak { color: #fca5a5; background: rgba(239,68,68,0.14); }
    .ep-stat-time { color: var(--text-dim); }
    .auth-pill { font-size: 10px; font-family: "JetBrains Mono", monospace; padding: 1px 6px; border-radius: 4px; }
    .auth-req { color: #a1a1aa; background: #18181d; border: 1px solid var(--border-strong); }
    .auth-pub { color: #71717a; }
    .chevron { color: var(--text-dim); font-size: 12px; display: inline-block; width: 14px; }

    table { width: 100%; border-collapse: collapse; font-size: 12px; border-top: 1px solid var(--border); }
    th { background: #0c0c0f; text-align: left; padding: 8px 12px; font-weight: 500; color: var(--text-dim); border-bottom: 1px solid var(--border); font-size: 11px; }
    td { padding: 8px 12px; border-bottom: 1px solid #18181e; vertical-align: middle; }
    .order-cell { font-family: "JetBrains Mono", monospace; color: var(--text-dim); font-variant-numeric: tabular-nums; }
    .result-row { cursor: pointer; transition: background-color 0.1s; }
    .result-row:hover { background: var(--surface-hover); }

    .badge { display: inline-block; padding: 2px 7px; border-radius: 4px; font-size: 10.5px; font-weight: 500; font-family: "JetBrains Mono", monospace; }
    .badge-pass { background: rgba(34, 197, 94, 0.1); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.22); }
    .badge-skip { background: rgba(234, 179, 8, 0.1); color: #facc15; border: 1px solid rgba(234, 179, 8, 0.25); }
    .badge-fail { background: rgba(239, 68, 68, 0.1); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.22); }
    .badge-leak { background: rgba(239, 68, 68, 0.16); color: #fecaca; border: 1px solid rgba(239, 68, 68, 0.35); }

    .cat-badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 500; text-transform: uppercase; font-family: "JetBrains Mono", monospace; background: #18181d; color: #a1a1aa; border: 1px solid var(--border-strong); }
    .cat-happy { background: rgba(34,197,94,0.08); color: #4ade80; border-color: rgba(34,197,94,0.2); }
    .cat-validation { background: #18181d; color: #d4d4d8; }
    .cat-security { background: rgba(239,68,68,0.08); color: #fca5a5; border-color: rgba(239,68,68,0.2); }
    .cat-business { background: #18181d; color: #e4e4e7; }

    .method { font-weight: 600; font-family: "JetBrains Mono", monospace; font-size: 10.5px; padding: 2px 6px; border-radius: 4px; border: 1px solid transparent; }
    .method-get { color: #38bdf8; background: rgba(56, 189, 248, 0.08); border-color: rgba(56, 189, 248, 0.2); }
    .method-post { color: #4ade80; background: rgba(34, 197, 94, 0.08); border-color: rgba(34, 197, 94, 0.2); }
    .method-put { color: #facc15; background: rgba(234, 179, 8, 0.08); border-color: rgba(234, 179, 8, 0.2); }
    .method-patch { color: #c4b5fd; background: rgba(167, 139, 250, 0.08); border-color: rgba(167, 139, 250, 0.2); }
    .method-delete { color: #f87171; background: rgba(239, 68, 68, 0.08); border-color: rgba(239, 68, 68, 0.2); }

    .scenario-name strong { display: block; color: #f4f4f5; font-size: 12px; font-weight: 500; }
    .op-meta { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 3px; }
    .meta-chip { font-size: 10px; font-family: "JetBrains Mono", monospace; color: var(--text-dim); background: #18181d; padding: 1px 5px; border-radius: 4px; }
    .meta-chip-prod { color: #4ade80; background: rgba(34,197,94,0.08); }

    .details-row td { padding: 0; background: #09090b; }
    .details-container { padding: 14px 16px; border-bottom: 1px solid var(--border); }
    .assertions-section h4 { font-size: 11px; color: var(--text-dim); margin-bottom: 8px; font-weight: 500; }
    .assertion-item { font-size: 12px; margin-bottom: 5px; }
    .ast-pass { color: var(--pass); }
    .ast-fail { color: var(--fail); }
    .ast-msg { color: #fca5a5; font-family: "JetBrains Mono", monospace; font-size: 11px; margin-left: 16px; margin-top: 2px; word-break: break-word; }
    .payloads-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; margin-top: 12px; }
    .payload-box h5 { font-size: 11px; color: var(--text-dim); margin-bottom: 6px; font-weight: 500; }
    pre { background: #0d0d10; border: 1px solid var(--border); border-radius: 6px; padding: 10px; overflow-x: auto; font-family: "JetBrains Mono", monospace; font-size: 11px; color: #d4d4d8; max-height: 240px; }
    .dim { color: var(--text-dim); font-size: 12px; }
    footer { text-align: center; margin-top: 36px; font-size: 11px; color: var(--text-dim); font-family: "JetBrains Mono", monospace; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1>Qawire Categorized Test Report <span class="badge-tag">Controller → Endpoint → Operations</span></h1>
        <div class="meta-url">${escapeHtml(data.title)} · ${escapeHtml(data.baseUrl)}</div>
      </div>
      <div style="text-align: right;">
        <div style="font-size: 11px; color: var(--text-dim);">Executed at ${escapeHtml(data.timestamp)}</div>
        <div style="font-size: 11px; font-family: monospace; color: var(--text-dim);">Run ID: ${escapeHtml(data.runId)}</div>
      </div>
    </header>

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">Health Score</div>
        <div class="health-gauge">
          <div class="health-circle">${data.health.score}%</div>
          <div>
            <div style="font-weight: 700; color: ${scoreColor}; font-size: 14px;">
              ${data.health.score >= 90 ? 'EXCELLENT' : data.health.score >= 70 ? 'WARNING' : 'CRITICAL'}
            </div>
            <div class="stat-sub">Validation: ${data.health.validationScore}% · Perf: ${data.health.performanceScore}%</div>
          </div>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Pass Rate</div>
        <div class="stat-val" style="color: ${passRate >= 90 ? 'var(--pass)' : 'var(--fail)'};">${passRate}%</div>
        <div class="stat-sub">${data.passed} passed / ${data.failed} failed of ${data.total}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Coverage Structure</div>
        <div class="stat-val" style="color: var(--primary);">${hierarchy.length} <span style="font-size: 14px;">Controllers</span></div>
        <div class="stat-sub">${totalEndpoints} endpoints · ${Math.round(data.durationMs)}ms total</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Security Posture</div>
        <div class="stat-val" style="color: ${data.health.securityScore >= 85 ? 'var(--pass)' : 'var(--fail)'};">${data.health.securityScore}%</div>
        <div class="stat-sub">${totalSecLeaks} data/stack exposure leak(s)</div>
      </div>
    </div>

    <div class="nav-strip">
      <div class="nav-title">Controllers by Execution Precedence (P1 Auth → P5 Audit)</div>
      <div class="nav-pills">${controllerNavHtml}</div>
    </div>

    <div class="toolbar">
      <div class="toolbar-group">
        <input id="searchBox" class="search-input" type="text" placeholder="Filter by controller, endpoint, or operation..." oninput="applyFilters()" />
        <button class="btn active" id="flt-all" onclick="setFilter('all')">All (${data.total})</button>
        <button class="btn" id="flt-failed" onclick="setFilter('failed')">Failed Only (${data.failed})</button>
        <button class="btn" id="flt-security" onclick="setFilter('security')">Security & Leaks</button>
      </div>
      <div class="toolbar-group">
        <button class="btn" onclick="setAllExpanded(true)">Expand All</button>
        <button class="btn" onclick="setAllExpanded(false)">Collapse All</button>
      </div>
    </div>

    <div id="reportRoot">
      ${controllersHtml}
    </div>

    <footer>Generated autonomously by Qawire — Precedence-Ordered Controller → Endpoint → Operations Report</footer>
  </div>

  <script>
    let currentFilter = 'all';
    function toggleBlock(id) {
      const el = document.getElementById(id);
      const chev = document.getElementById('chev-' + id);
      if (!el) return;
      const hidden = el.style.display === 'none';
      el.style.display = hidden ? '' : 'none';
      if (chev) chev.textContent = hidden ? '▾' : '▸';
    }
    function toggleDetails(id) {
      const el = document.getElementById(id);
      if (el) el.style.display = el.style.display === 'none' ? 'table-row' : 'none';
    }
    function setAllExpanded(open) {
      document.querySelectorAll('.controller-body, .endpoint-body').forEach(el => {
        el.style.display = open ? '' : 'none';
        const chev = document.getElementById('chev-' + el.id);
        if (chev) chev.textContent = open ? '▾' : '▸';
      });
    }
    function setFilter(mode) {
      currentFilter = mode;
      ['all', 'failed', 'security'].forEach(m => {
        const b = document.getElementById('flt-' + m);
        if (b) b.classList.toggle('active', m === mode);
      });
      applyFilters();
    }
    function applyFilters() {
      const q = (document.getElementById('searchBox').value || '').toLowerCase().trim();
      document.querySelectorAll('.controller-section').forEach(ctrl => {
        let ctrlVisible = 0;
        ctrl.querySelectorAll('.endpoint-card').forEach(ep => {
          let epVisible = 0;
          ep.querySelectorAll('tr.result-row').forEach(row => {
            const st = row.getAttribute('data-status');
            const sec = row.getAttribute('data-security');
            const hay = row.getAttribute('data-search') || '';
            const matchFilter =
              currentFilter === 'all' ||
              (currentFilter === 'failed' && st === 'failed') ||
              (currentFilter === 'security' && sec === '1');
            const matchSearch = !q || hay.includes(q);
            const show = matchFilter && matchSearch;
            row.style.display = show ? '' : 'none';
            const next = row.nextElementSibling;
            if (!show && next && next.classList.contains('details-row')) {
              next.style.display = 'none';
            }
            if (show) epVisible++;
          });
          ep.style.display = epVisible > 0 ? '' : 'none';
          if (epVisible > 0) ctrlVisible++;
        });
        ctrl.style.display = ctrlVisible > 0 ? '' : 'none';
      });
    }

    function copyCurlBtn(btn) {
      const cmd = btn.getAttribute('data-curl') || '';
      navigator.clipboard.writeText(cmd).then(() => {
        const prev = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = prev; }, 1500);
      });
    }
  </script>
</body>
</html>`;
  }

  /**
   * Generates a GitHub-flavored Markdown report organized by Controller -> Endpoint -> Operations.
   */
  static generateMarkdown(data: ReportData): string {
    const hierarchy = this.resolveHierarchy(data);
    const passRate = data.total > 0 ? Math.round((data.passed / data.total) * 100) : 0;
    const scoreEmoji = data.health.score >= 90 ? '🟢' : data.health.score >= 70 ? '🟡' : '🔴';

    const lines: string[] = [
      `# ${scoreEmoji} Qawire Categorized Test Report — ${data.title}`,
      `**Target API:** \`${data.baseUrl}\`  `,
      `**Run ID:** \`${data.runId}\` | **Date:** \`${data.timestamp}\` | **Duration:** \`${Math.round(data.durationMs)}ms\`  `,
      '',
      '## 📊 Executive Summary',
      '| Metric | Score / Result |',
      '| :--- | :--- |',
      `| **Overall Health Score** | **${data.health.score}/100** |`,
      `| **Pass Rate** | **${passRate}%** (${data.passed}/${data.total}) |`,
      `| **Validation Quality** | ${data.health.validationScore}/100 |`,
      `| **Security Score** | ${data.health.securityScore}/100 |`,
      `| **Performance Score** | ${data.health.performanceScore}/100 |`,
      `| **Controllers Covered** | ${hierarchy.length} |`,
      '',
      '## 🧭 Controllers by Execution Precedence',
      '| # | Tier | Controller | Endpoints | Operations | Passed | Failed | Pass Rate |',
      '| :---: | :--- | :--- | :---: | :---: | :---: | :---: | :---: |',
    ];

    for (const ctrl of hierarchy) {
      lines.push(
        `| #${ctrl.orderIndex} | ${ctrl.precedence.code} · ${ctrl.precedence.label} | **${ctrl.name}** | ${ctrl.totalEndpoints} | ${ctrl.totalOperations} | ${ctrl.passed} | ${ctrl.failed} | ${ctrl.passRate}% |`
      );
    }

    lines.push('', '---');

    for (const ctrl of hierarchy) {
      lines.push(
        '',
        `## #${ctrl.orderIndex} [${ctrl.precedence.code} · ${ctrl.precedence.label}] ${ctrl.name}`,
        `> **Endpoints:** ${ctrl.totalEndpoints} | **Operations:** ${ctrl.totalOperations} | **Passed:** ${ctrl.passed} | **Failed:** ${ctrl.failed} (${ctrl.passRate}%)`
      );

      for (const ep of ctrl.endpoints) {
        lines.push(
          '',
          `### \`${ep.method}\` \`${ep.path}\` (${ep.passed}/${ep.totalOperations} passed · ${ep.authRequired ? 'Auth' : 'Public'})`,
          '| Order | Status | Type | Operation | HTTP | Time | Failure / Notes |',
          '| :---: | :---: | :---: | :--- | :---: | :---: | :--- |'
        );

        for (const op of ep.operations) {
          const icon =
            op.status === 'passed'
              ? '✅ PASS'
              : op.status === 'skipped'
                ? '⏭️ SKIP'
                : '❌ FAIL';
          const rawNote =
            op.failedAssertions.length > 0
              ? Array.from(
                  new Set(op.failedAssertions.map((a) => a.message || a.description))
                )
                  .join('; ')
                  .replace(/\|/g, '\\|')
              : op.status === 'skipped'
                ? 'Skipped'
                : '—';
          const note = rawNote.length > 280 ? `${rawNote.slice(0, 277)}...` : rawNote;
          lines.push(
            `| #${op.executionOrder} | ${icon} | \`${op.category}\` | ${op.name.replace(/\|/g, '\\|')} | \`${op.statusCode ?? '-'}\` | ${op.durationMs}ms | ${note} |`
          );
        }
      }
    }

    lines.push('', '---', '_Generated by Qawire — Autonomous AI API Testing_');
    return lines.join('\n');
  }

  /**
   * Generates standard JUnit XML output grouped into one <testsuite> per Controller.
   */
  static generateJUnitXml(data: ReportData): string {
    const hierarchy = this.resolveHierarchy(data);
    const durationSec = (data.durationMs / 1000).toFixed(3);
    let totalSkipped = 0;

    const suitesXml = hierarchy
      .map((ctrl) => {
        const ctrlDurSec = (
          ctrl.endpoints.reduce(
            (acc, e) => acc + e.operations.reduce((s, o) => s + o.durationMs, 0),
            0
          ) / 1000
        ).toFixed(3);

        const ctrlSkipped = ctrl.endpoints.reduce(
          (acc, e) => acc + e.operations.filter((o) => o.status === 'skipped').length,
          0
        );
        totalSkipped += ctrlSkipped;

        const casesXml = ctrl.endpoints
          .flatMap((ep) =>
            ep.operations.map((op) => {
              const tcDuration = (op.durationMs / 1000).toFixed(3);
              const classname = escapeXml(`${ctrl.precedence.code}.${ctrl.name} :: ${ep.method} ${ep.path}`);
              const tcName = escapeXml(`#${op.executionOrder} ${op.name}`);

              if (op.status === 'failed') {
                const failureMsg = escapeXml(
                  op.failedAssertions.map((a) => a.message || a.type).join('; ') ||
                    'Test scenario assertions failed'
                );
                return `    <testcase classname="${classname}" name="${tcName}" time="${tcDuration}">
      <failure message="${failureMsg}" type="AssertionFailure">${failureMsg}</failure>
    </testcase>`;
              }
              if (op.status === 'skipped') {
                const skipMsg = escapeXml(
                  op.failedAssertions.map((a) => a.message || a.description || a.type).join('; ') ||
                    'Scenario skipped'
                );
                return `    <testcase classname="${classname}" name="${tcName}" time="${tcDuration}">
      <skipped message="${skipMsg}" />
    </testcase>`;
              }
              return `    <testcase classname="${classname}" name="${tcName}" time="${tcDuration}" />`;
            })
          )
          .join('\n');

        return `  <testsuite name="${escapeXml(`#${ctrl.orderIndex} [${ctrl.precedence.code}] ${ctrl.name}`)}" tests="${ctrl.totalOperations}" failures="${ctrl.failed}" skipped="${ctrlSkipped}" errors="0" time="${ctrlDurSec}" timestamp="${data.timestamp}">
${casesXml}
  </testsuite>`;
      })
      .join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites name="${escapeXml(data.title)}" tests="${data.total}" failures="${data.failed}" skipped="${totalSkipped}" errors="0" time="${durationSec}">
${suitesXml}
</testsuites>`;
  }
}

function escapeHtml(str: string): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeXml(str: string): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
