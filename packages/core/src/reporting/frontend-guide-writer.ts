import fs from 'fs';
import path from 'path';
import type { FrontendGuide, FrontendScreen } from '@qawire/shared';

function escapeHtml(str: string): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function readinessBadgeHtml(readiness: string): string {
  const map: Record<string, { bg: string; label: string }> = {
    verified: { bg: 'badge-pass', label: 'VERIFIED' },
    auth_verified: { bg: 'badge-muted', label: 'AUTH VERIFIED' },
    degraded: { bg: 'badge-warn', label: 'DEGRADED' },
    blocked: { bg: 'badge-fail', label: 'BLOCKED' },
    untested: { bg: 'badge-muted', label: 'UNTESTED' },
  };
  const cfg = map[readiness] || map.untested;
  return `<span class="badge ${cfg.bg}">${cfg.label}</span>`;
}

/**
 * Multi-format writer for Frontend Implementation Guides (HTML, Markdown, JSON).
 * All HTML output escapes dynamic strings against XSS.
 */
export class FrontendGuideWriter {
  static renderJson(guide: FrontendGuide): string {
    return JSON.stringify(guide, null, 2);
  }

  static renderMarkdown(guide: FrontendGuide): string {
    const lines: string[] = [
      `# Frontend Implementation Guide — ${guide.projectName}`,
      '',
      `> **Base URL:** \`${guide.baseUrl}\` | **Stack:** \`${guide.targetStack}\` | **Mode:** \`${guide.generationMode}\` | **Generated:** ${guide.generatedAt}`,
      '',
      '## 1. Readiness Summary',
      '| Metric | Value |',
      '| :--- | :---: |',
      `| Total Screens | ${guide.summary.totalScreens} |`,
      `| Verified Endpoints (2xx) | ${guide.summary.verifiedEndpoints} / ${guide.summary.totalEndpoints} |`,
      ...(guide.summary.authVerifiedEndpoints
        ? [`| Auth-Only Verified (401/403) | ${guide.summary.authVerifiedEndpoints} |`]
        : []),
      `| Degraded / Slow Endpoints | ${guide.summary.degradedEndpoints} |`,
      `| Blocked Backend APIs | ${guide.summary.blockedEndpoints} |`,
      `| Action Buttons | ${guide.summary.totalActions} |`,
      `| Forms | ${guide.summary.totalForms} |`,
      `| User Flows | ${guide.summary.totalFlows} |`,
      '',
      '## 2. Authentication & Persona Access',
      `- **Auth Type:** \`${guide.authArchitecture.type}\``,
      `- **Token Strategy:** ${guide.authArchitecture.tokenStorageHint}`,
    ];

    if (guide.authArchitecture.loginEndpoint) {
      lines.push(`- **Login Endpoint:** \`${guide.authArchitecture.loginEndpoint.method} ${guide.authArchitecture.loginEndpoint.path}\``);
    }
    if (guide.authArchitecture.personas.length > 0) {
      lines.push('', '| Persona | Accessible Endpoints | Denied (401/403) |', '| :--- | :---: | :---: |');
      for (const p of guide.authArchitecture.personas) {
        lines.push(`| \`${p.name}\` | ${p.accessibleEndpoints} | ${p.deniedEndpoints} |`);
      }
    }

    let sectionNum = 3;
    if (guide.blockedEndpoints.length > 0) {
      lines.push('', `## ${sectionNum++}. Blocked Backend APIs (Do Not Wire Yet)`);
      lines.push('| Method | Path | Controller | Status | Reason |');
      lines.push('| :--- | :--- | :--- | :---: | :--- |');
      for (const b of guide.blockedEndpoints) {
        lines.push(`| \`${b.method}\` | \`${b.path}\` | ${b.controller} | \`${b.statusCode ?? '-'}\` | ${b.reason.replace(/\|/g, '\\|')} |`);
      }
    }

    lines.push('', `## ${sectionNum++}. Screens & UI Blueprints`);
    for (const screen of guide.screens) {
      lines.push(
        '',
        `### ${screen.title}${screen.titleAr ? ` (${screen.titleAr})` : ''}`,
        `- **Route:** \`${screen.routePath}\` | **Type:** \`${screen.screenType}\` | **UX Pattern:** \`${screen.uxPattern}\` | **Status:** \`${screen.readiness.toUpperCase()}\``,
        `- **Description:** ${screen.description}`
      );

      if (screen.blockers.length > 0) {
        lines.push('', '> **Warning — Backend Blockers on this screen:**');
        for (const blk of screen.blockers) {
          lines.push(`> - \`${blk.method} ${blk.path}\` (${blk.statusCode ?? 'ERR'}): ${blk.reason}`);
        }
      }

      if (screen.loadEndpoints.length > 0) {
        lines.push('', '**Load Endpoints:**');
        for (const le of screen.loadEndpoints) {
          lines.push(`- \`${le.method} ${le.path}\` [${le.readiness}]${le.p95Ms !== undefined ? ` (P95: ${le.p95Ms}ms)` : ''}`);
        }
      }

      for (const sec of screen.uiSections) {
        lines.push('', `**UI Section (${sec.layout}): ${sec.title}**`);
        lines.push('| UI Label | Widget | JSONPath | Type |');
        lines.push('| :--- | :--- | :--- | :--- |');
        for (const b of sec.bindings) {
          lines.push(`| ${b.label} | \`${b.displayWidget}\` | \`${b.jsonPath}\` | \`${b.type}\` |`);
        }
      }

      if (screen.actions.length > 0) {
        lines.push('', '**Buttons & Actions Matrix:**');
        lines.push('| Button | Intent | Endpoint | Confirm? | Post-Action | Personas | Status |');
        lines.push('| :--- | :--- | :--- | :---: | :--- | :--- | :---: |');
        for (const a of screen.actions) {
          lines.push(
            `| ${a.label}${a.labelAr && a.labelAr !== a.label ? ` / ${a.labelAr}` : ''} | \`${a.intent}\` | \`${a.method} ${a.path}\` | ${a.requiresConfirm ? 'Yes' : 'No'} | \`${a.postAction}\` | ${a.allowedPersonas.join(', ') || 'auth'} | \`${a.readiness}\` |`
          );
        }
      }

      for (const frm of screen.forms) {
        lines.push('', `**Form: ${frm.title} (\`${frm.method} ${frm.path}\`)**`);
        if (frm.fields.length > 0) {
          lines.push('| Field | Input | Required | Lookup | Validations |');
          lines.push('| :--- | :--- | :---: | :--- | :--- |');
          for (const f of frm.fields) {
            const lookup = f.lookupEndpoint ? `\`${f.lookupEndpoint.method} ${f.lookupEndpoint.path}\`` : '—';
            const vals = f.validations.map((v) => v.type).join(', ') || '—';
            lines.push(`| \`${f.name}\` | \`${f.inputType}\` | ${f.required ? 'Yes' : 'No'} | ${lookup} | ${vals} |`);
          }
        }
      }

      if (screen.performanceHints.length > 0) {
        lines.push('', '**Performance & UX Hints:**');
        for (const h of screen.performanceHints) lines.push(`- ${h}`);
      }

      if (screen.uxNotes && screen.uxNotes.length > 0) {
        lines.push('', '**AI UX Architect Notes:**');
        for (const n of screen.uxNotes) lines.push(`- ${n}`);
      }

      if (screen.stackSnippet) {
        lines.push(
          '',
          `**Code Snippet (\`${screen.stackSnippet.filename}\`):**`,
          `\`\`\`${screen.stackSnippet.language}`,
          screen.stackSnippet.code,
          '```'
        );
      }
    }

    if (guide.userFlows.length > 0) {
      lines.push('', `## ${sectionNum++}. User Flows`);
      for (const flow of guide.userFlows) {
        lines.push('', `### ${flow.name}`, '```mermaid', flow.mermaidDiagram, '```');
      }
    }

    lines.push('', `## ${sectionNum++}. Copyable AI Coding Agent Prompt`, '```markdown', guide.aiCodingPrompt, '```');
    return lines.join('\n');
  }

  static renderHtml(guide: FrontendGuide): string {
    const navHtml = guide.navigation
      .map(
        (grp) => `
      <div class="nav-group">
        <div class="nav-group-title">${escapeHtml(grp.controller)}</div>
        ${grp.screens
          .map(
            (s) => `
          <a href="#${escapeHtml(s.id)}" class="nav-item">
            <span class="dot dot-${escapeHtml(s.readiness)}"></span>
            <span class="nav-label">${escapeHtml(s.title)}</span>
          </a>`
          )
          .join('')}
      </div>`
      )
      .join('');

    const blockersHtml =
      guide.blockedEndpoints.length > 0
        ? `
      <section class="card blocker-panel" id="blocked-apis">
        <h2>Blocked Backend APIs (${guide.blockedEndpoints.length})</h2>
        <p class="muted">Do not wire these endpoints in the frontend until backend fixes land:</p>
        <table>
          <thead><tr><th>Method</th><th>Path</th><th>Status</th><th>Reason</th></tr></thead>
          <tbody>
            ${guide.blockedEndpoints
              .map(
                (b) => `<tr>
                <td><span class="method">${escapeHtml(b.method)}</span></td>
                <td><code>${escapeHtml(b.path)}</code></td>
                <td><span class="badge badge-fail">${escapeHtml(String(b.statusCode ?? 'ERR'))}</span></td>
                <td>${escapeHtml(b.reason)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </section>`
        : '';

    const screensHtml = guide.screens
      .map((s: FrontendScreen) => {
        const snippetCode = s.stackSnippet?.code || '';
        const sectionsHtml = s.uiSections
          .map(
            (sec) => `
          <div class="sub-block">
            <h4>${escapeHtml(sec.title)} <span class="tag">${escapeHtml(sec.layout)}</span></h4>
            <table>
              <thead><tr><th>Label</th><th>Widget</th><th>JSONPath</th><th>Type</th></tr></thead>
              <tbody>
                ${sec.bindings
                  .map(
                    (b) => `<tr>
                    <td>${escapeHtml(b.label)}</td>
                    <td><span class="tag">${escapeHtml(b.displayWidget)}</span></td>
                    <td><code>${escapeHtml(b.jsonPath)}</code></td>
                    <td><code>${escapeHtml(b.type)}</code></td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>`
          )
          .join('');

        const actionsHtml =
          s.actions.length > 0
            ? `
          <div class="sub-block">
            <h4>Buttons &amp; Actions Matrix</h4>
            <table>
              <thead><tr><th>Button</th><th>Endpoint</th><th>Confirm</th><th>Post Action</th><th>Status</th></tr></thead>
              <tbody>
                ${s.actions
                  .map(
                    (a) => `<tr>
                    <td><strong>${escapeHtml(a.label)}</strong>${a.labelAr && a.labelAr !== a.label ? ` <span class="muted">(${escapeHtml(a.labelAr)})</span>` : ''}</td>
                    <td><span class="method">${escapeHtml(a.method)}</span> <code>${escapeHtml(a.path)}</code></td>
                    <td>${a.requiresConfirm ? 'Yes' : 'No'}</td>
                    <td><code>${escapeHtml(a.postAction)}</code></td>
                    <td>${readinessBadgeHtml(a.readiness)}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>`
            : '';

        const formsHtml = s.forms
          .map(
            (frm) => `
          <div class="sub-block">
            <h4>Form: ${escapeHtml(frm.title)} <span class="method">${escapeHtml(frm.method)}</span> <code>${escapeHtml(frm.path)}</code></h4>
            ${
              frm.fields.length > 0
                ? `<table>
              <thead><tr><th>Field</th><th>Input</th><th>Required</th><th>Lookup</th><th>Validations</th></tr></thead>
              <tbody>
                ${frm.fields
                  .map(
                    (f) => `<tr>
                    <td><code>${escapeHtml(f.name)}</code></td>
                    <td><span class="tag">${escapeHtml(f.inputType)}</span></td>
                    <td>${f.required ? 'Yes' : 'No'}</td>
                    <td>${f.lookupEndpoint ? `<code>${escapeHtml(f.lookupEndpoint.method)} ${escapeHtml(f.lookupEndpoint.path)}</code>` : '—'}</td>
                    <td>${escapeHtml(f.validations.map((v) => v.type).join(', ') || '—')}</td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>`
                : '<p class="muted">No request body fields detected.</p>'
            }
          </div>`
          )
          .join('');

        const wireframeButtons = s.actions
          .slice(0, 5)
          .map(
            (a) =>
              `<span class="wf-btn wf-btn-${escapeHtml(a.intent)}">${escapeHtml(a.label)}${
                a.readiness === 'blocked' ? ' 🔴' : ''
              }</span>`
          )
          .join('');
        const wireframeCols = s.uiSections
          .flatMap((sec) => sec.bindings)
          .slice(0, 5)
          .map((b) => `<span class="wf-col">${escapeHtml(b.label)}</span>`)
          .join('');
        const stepsHtml =
          s.buildSteps && s.buildSteps.length > 0
            ? `<div class="steps-grid">${s.buildSteps
                .map(
                  (st) =>
                    `<div class="step-box"><div class="step-title"><span class="step-num">${st.step}</span> ${escapeHtml(st.title)}</div><div class="muted">${escapeHtml(st.detail)}</div></div>`
                )
                .join('')}</div>`
            : '';

        return `
        <article class="card screen-card" id="${escapeHtml(s.id)}" data-readiness="${escapeHtml(s.readiness)}">
          <div class="screen-header">
            <div>
              <h3>${escapeHtml(s.title)}${s.titleAr ? ` <span class="ar-title">${escapeHtml(s.titleAr)}</span>` : ''}</h3>
              <div class="meta-row">
                <code>${escapeHtml(s.routePath)}</code>
                <span class="tag">${escapeHtml(s.screenType)}</span>
                <span class="tag">${escapeHtml(s.uxPattern)}</span>
              </div>
            </div>
            <div>${readinessBadgeHtml(s.readiness)}</div>
          </div>
          <p class="muted">${escapeHtml(s.description)}</p>
          <div class="wireframe-box">
            <div class="wireframe-bar">
              <span>${escapeHtml(s.routePath)}</span>
              <span class="muted">${escapeHtml(s.uxPattern)}</span>
            </div>
            <div class="wireframe-body">
              <div class="wf-header">
                <strong>${escapeHtml(s.title)}</strong>
                <div class="wf-actions">${wireframeButtons || '<span class="muted">Read-only view</span>'}</div>
              </div>
              ${wireframeCols ? `<div class="wf-cols">${wireframeCols}</div>` : ''}
            </div>
          </div>
          ${stepsHtml}
          ${
            s.blockers.length > 0
              ? `<div class="inline-alert">${s.blockers
                  .map((b) => `<div><strong>Blocked:</strong> <code>${escapeHtml(b.method)} ${escapeHtml(b.path)}</code> — ${escapeHtml(b.reason)}</div>`)
                  .join('')}</div>`
              : ''
          }
          <details class="details-block">
            <summary>Technical Details: APIs, Fields, Buttons &amp; Forms (${s.actions.length} actions, ${s.forms.length} forms)</summary>
            ${sectionsHtml}
            ${actionsHtml}
            ${formsHtml}
          </details>
          ${
            snippetCode
              ? `<details class="details-block">
                  <summary>Ready Code Snippet: ${escapeHtml(s.stackSnippet?.filename || '')}</summary>
                  <div class="sub-block">
                    <div class="code-head">
                      <span>${escapeHtml(s.stackSnippet?.filename || '')}</span>
                      <button type="button" class="copy-btn" onclick="copyText(this)">Copy Code</button>
                    </div>
                    <pre><code>${escapeHtml(snippetCode)}</code></pre>
                  </div>
                </details>`
              : ''
          }
        </article>`;
      })
      .join('');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Qawire Frontend Guide — ${escapeHtml(guide.projectName)}</title>
  <style>
    :root { --bg:#090d16; --panel:#0f172a; --border:#1e293b; --text:#e2e8f0; --muted:#94a3b8; --accent:#38bdf8; --pass:#34d399; --warn:#fbbf24; --fail:#fb7185; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:Inter,system-ui,-apple-system,sans-serif; background:var(--bg); color:var(--text); display:flex; min-height:100vh; }
    aside { width:270px; background:var(--panel); border-right:1px solid var(--border); padding:20px 14px; position:sticky; top:0; height:100vh; overflow-y:auto; flex-shrink:0; }
    main { flex:1; padding:28px 34px; max-width:1180px; }
    h1 { margin:0 0 6px; font-size:24px; }
    h2 { margin:0 0 12px; font-size:18px; }
    h3 { margin:0 0 6px; font-size:16px; }
    h4 { margin:14px 0 8px; font-size:13px; color:#cbd5e1; text-transform:uppercase; letter-spacing:0.04em; }
    code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; background:#1e293b; padding:2px 6px; border-radius:4px; color:#bae6fd; }
    pre { background:#020617; border:1px solid var(--border); border-radius:8px; padding:12px; overflow-x:auto; margin:0; }
    pre code { background:none; padding:0; color:#e2e8f0; }
    .muted { color:var(--muted); font-size:13px; }
    .brand { font-weight:700; font-size:14px; color:var(--accent); margin-bottom:14px; }
    .nav-group { margin-bottom:14px; }
    .nav-group-title { font-size:11px; font-weight:700; text-transform:uppercase; color:var(--muted); margin:0 6px 6px; }
    .nav-item { display:flex; align-items:center; gap:8px; padding:6px 8px; border-radius:6px; color:var(--text); text-decoration:none; font-size:13px; }
    .nav-item:hover { background:#1e293b; }
    .dot { width:8px; height:8px; border-radius:50%; flex-shrink:0; }
    .dot-verified { background:var(--pass); } .dot-degraded { background:var(--warn); } .dot-blocked { background:var(--fail); } .dot-untested { background:#64748b; }
    .kpi-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; margin:18px 0 24px; }
    .kpi { background:var(--panel); border:1px solid var(--border); border-radius:10px; padding:14px; }
    .kpi .val { font-size:22px; font-weight:700; margin-top:4px; }
    .card { background:var(--panel); border:1px solid var(--border); border-radius:12px; padding:18px 20px; margin-bottom:18px; }
    .screen-header { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; }
    .meta-row { display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-top:4px; }
    .ar-title { color:var(--muted); font-weight:500; font-size:14px; }
    .tag { font-size:11px; padding:2px 8px; border-radius:999px; background:#1e293b; color:#cbd5e1; }
    .badge { font-size:11px; font-weight:700; padding:3px 8px; border-radius:6px; }
    .badge-pass { background:rgba(52,211,153,.15); color:var(--pass); }
    .badge-warn { background:rgba(251,191,36,.15); color:var(--warn); }
    .badge-fail { background:rgba(251,113,133,.15); color:var(--fail); }
    .badge-muted { background:#1e293b; color:var(--muted); }
    .method { font-family:monospace; font-weight:700; font-size:11px; color:var(--accent); }
    table { width:100%; border-collapse:collapse; font-size:13px; margin-top:6px; }
    th, td { text-align:left; padding:8px 10px; border-bottom:1px solid var(--border); }
    th { font-size:11px; text-transform:uppercase; color:var(--muted); }
    .inline-alert { background:rgba(251,113,133,.1); border:1px solid rgba(251,113,133,.35); border-radius:8px; padding:10px 12px; margin:10px 0; font-size:13px; color:#fecdd3; }
    .code-head { display:flex; justify-content:space-between; align-items:center; background:#1e293b; padding:6px 12px; border-radius:8px 8px 0 0; font-size:12px; }
    .code-head + pre { border-top-left-radius:0; border-top-right-radius:0; }
    .copy-btn { background:#0284c7; color:#fff; border:0; border-radius:5px; padding:4px 10px; font-size:11px; cursor:pointer; }
    .search-box { width:100%; padding:7px 10px; border-radius:6px; border:1px solid var(--border); background:#020617; color:var(--text); margin-bottom:10px; font-size:12px; }
    .filter-pills { display:flex; gap:6px; margin-bottom:14px; }
    .filter-pill { flex:1; background:#020617; color:var(--muted); border:1px solid var(--border); border-radius:6px; padding:5px 6px; font-size:11px; cursor:pointer; }
    .filter-pill.active { background:rgba(56,189,248,.18); border-color:rgba(56,189,248,.45); color:#bae6fd; }
    .wireframe-box { border:1px solid #1e293b; border-radius:10px; background:#020617; overflow:hidden; margin:12px 0; }
    .wireframe-bar { display:flex; justify-content:space-between; padding:6px 12px; background:#0b1221; border-bottom:1px solid #1e293b; font-size:11px; font-family:monospace; color:#7dd3fc; }
    .wireframe-body { padding:12px; }
    .wf-header { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; }
    .wf-actions { display:flex; flex-wrap:wrap; gap:6px; }
    .wf-btn { font-size:11px; padding:4px 9px; border-radius:6px; background:#1e293b; color:#e2e8f0; border:1px solid #334155; }
    .wf-btn-primary { background:rgba(56,189,248,.2); border-color:rgba(56,189,248,.45); color:#bae6fd; }
    .wf-btn-danger { background:rgba(251,113,133,.18); border-color:rgba(251,113,133,.4); color:#fecdd3; }
    .wf-cols { display:flex; flex-wrap:wrap; gap:6px; margin-top:10px; padding-top:10px; border-top:1px dashed #1e293b; }
    .wf-col { font-size:11px; padding:3px 8px; border-radius:5px; background:#0f172a; border:1px solid #1e293b; color:#cbd5e1; }
    .steps-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:8px; margin:10px 0; }
    .step-box { background:#0b1221; border:1px solid #1e293b; border-radius:8px; padding:10px; font-size:12px; }
    .step-title { font-weight:600; margin-bottom:4px; display:flex; align-items:center; gap:6px; }
    .step-num { display:inline-flex; width:18px; height:18px; border-radius:50%; background:rgba(56,189,248,.2); color:#7dd3fc; align-items:center; justify-content:center; font-size:11px; }
    .details-block { margin-top:10px; border:1px solid #1e293b; border-radius:8px; padding:8px 12px; background:#0b1221; }
    .details-block summary { cursor:pointer; font-size:12px; font-weight:600; color:#bae6fd; }
    @media (max-width: 900px) { body{flex-direction:column;} aside{width:100%;height:auto;position:relative;} }
  </style>
</head>
<body>
  <aside>
    <div class="brand">QAWIRE FRONTEND GUIDE</div>
    <input class="search-box" type="search" placeholder="Filter screens..." oninput="filterScreens(this.value)" />
    <div class="filter-pills">
      <button type="button" class="filter-pill active" onclick="setReadinessFilter('all', this)">All</button>
      <button type="button" class="filter-pill" onclick="setReadinessFilter('ready', this)">Ready</button>
      <button type="button" class="filter-pill" onclick="setReadinessFilter('blocked', this)">Blocked</button>
    </div>
    ${navHtml}
  </aside>
  <main>
    <h1>${escapeHtml(guide.projectName)} — Frontend Blueprint</h1>
    <p class="muted">Base URL: <code>${escapeHtml(guide.baseUrl)}</code> &middot; Stack: <code>${escapeHtml(guide.targetStack)}</code> &middot; Mode: <code>${escapeHtml(guide.generationMode)}</code></p>
    <div class="kpi-grid">
      <div class="kpi"><div class="muted">Screens</div><div class="val">${guide.summary.totalScreens}</div></div>
      <div class="kpi"><div class="muted">Verified APIs</div><div class="val" style="color:var(--pass)">${guide.summary.verifiedEndpoints}/${guide.summary.totalEndpoints}</div></div>
      <div class="kpi"><div class="muted">Blocked APIs</div><div class="val" style="color:var(--fail)">${guide.summary.blockedEndpoints}</div></div>
      <div class="kpi"><div class="muted">Action Buttons</div><div class="val">${guide.summary.totalActions}</div></div>
      <div class="kpi"><div class="muted">Forms</div><div class="val">${guide.summary.totalForms}</div></div>
    </div>
    ${blockersHtml}
    ${screensHtml}
    <section class="card" id="ai-prompt">
      <div class="code-head">
        <span>Copyable AI Coding Agent Prompt</span>
        <button type="button" class="copy-btn" onclick="copyText(this)">Copy Prompt</button>
      </div>
      <pre><code>${escapeHtml(guide.aiCodingPrompt)}</code></pre>
    </section>
  </main>
  <script>
    var activeFilter = 'all';
    var activeTerm = '';
    function applyScreenFilters() {
      document.querySelectorAll('.screen-card').forEach(function(el) {
        var r = el.getAttribute('data-readiness') || '';
        var matchFilter = activeFilter === 'all' || (activeFilter === 'ready' && (r === 'verified' || r === 'degraded')) || (activeFilter === 'blocked' && r === 'blocked');
        var matchText = !activeTerm || el.textContent.toLowerCase().indexOf(activeTerm) !== -1;
        el.style.display = (matchFilter && matchText) ? '' : 'none';
      });
    }
    function filterScreens(q) {
      activeTerm = (q || '').toLowerCase();
      applyScreenFilters();
    }
    function setReadinessFilter(f, btn) {
      activeFilter = f;
      document.querySelectorAll('.filter-pill').forEach(function(p){ p.classList.remove('active'); });
      if (btn) btn.classList.add('active');
      applyScreenFilters();
    }
    function copyText(btn) {
      var pre = btn.parentElement.nextElementSibling;
      if (pre && navigator.clipboard) {
        navigator.clipboard.writeText(pre.textContent || '');
        var prev = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(function(){ btn.textContent = prev; }, 1400);
      }
    }
  </script>
</body>
</html>`;
  }

  static saveGuide(
    guide: FrontendGuide,
    outputPath: string,
    format: 'html' | 'markdown' | 'json' = 'html'
  ): string {
    const abs = path.resolve(outputPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const content =
      format === 'json'
        ? this.renderJson(guide)
        : format === 'markdown'
          ? this.renderMarkdown(guide)
          : this.renderHtml(guide);
    fs.writeFileSync(abs, content, 'utf-8');
    return abs;
  }
}
