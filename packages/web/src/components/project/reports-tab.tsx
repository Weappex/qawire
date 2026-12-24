'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  FileText,
  Download,
  GitCompare,
  TrendingUp,
  TrendingDown,
  Minus,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Search,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  FolderTree,
  Table2,
  ChevronsUpDown,
  Copy,
  Check,
  Award,
  Lock,
} from 'lucide-react';
import type { ReportControllerGroup } from '@qawire/shared';
import { api } from '@/lib/api';
import {
  getCategoryBadgeClass,
  getMethodBadgeClass,
  getPrecedenceBadgeClass,
} from '@/components/ui/badges';
import { buildCurlCommand } from '@/lib/curl';

export interface ReportsTabProps {
  projectId: string;
  baseUrl?: string;
  runs: any[];
  reports: any[];
  onOpenCompare: (baseId?: string, targetId?: string) => void;
}

function ReportHierarchyViewer({
  hierarchy,
  baseUrl = '',
}: {
  hierarchy: ReportControllerGroup[];
  baseUrl?: string;
}) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'failed' | 'security'>('all');
  const [collapsedCtrls, setCollapsedCtrls] = useState<Record<string, boolean>>({});
  const [collapsedEps, setCollapsedEps] = useState<Record<string, boolean>>({});
  const [copiedOpId, setCopiedOpId] = useState<string | null>(null);

  const handleCopyCurl = (ep: any, op: any) => {
    const cmd = buildCurlCommand({
      method: op.request?.method || ep.method,
      url: op.request?.url,
      baseUrl,
      path: op.request?.path || ep.path,
      headers: op.request?.headers,
      body: op.request?.body,
    });
    navigator.clipboard.writeText(cmd);
    setCopiedOpId(op.resultId);
    setTimeout(() => setCopiedOpId(null), 1500);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hierarchy
      .map((ctrl) => {
        const eps = ctrl.endpoints
          .map((ep) => {
            const ops = ep.operations.filter((op) => {
              if (filterMode === 'failed' && op.status !== 'failed') return false;
              if (filterMode === 'security' && op.category !== 'security' && !op.hasSecurityLeak) {
                return false;
              }
              if (!q) return true;
              return (
                ctrl.name.toLowerCase().includes(q) ||
                ep.path.toLowerCase().includes(q) ||
                op.name.toLowerCase().includes(q) ||
                op.failedAssertions.some((a) =>
                  String(a.message || a.description || '').toLowerCase().includes(q)
                )
              );
            });
            return { ...ep, operations: ops };
          })
          .filter((ep) => ep.operations.length > 0);
        return { ...ctrl, endpoints: eps };
      })
      .filter((ctrl) => ctrl.endpoints.length > 0);
  }, [hierarchy, search, filterMode]);

  const setAllCollapsed = (collapsed: boolean) => {
    const next: Record<string, boolean> = {};
    for (const c of hierarchy) next[c.name] = collapsed;
    setCollapsedCtrls(next);
  };

  return (
    <div className="space-y-3">
      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-1 flex-wrap">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter report by controller, endpoint, operation, or error..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-background border border-border text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-primary"
            />
          </div>
          {(['all', 'failed', 'security'] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setFilterMode(mode)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold uppercase border transition-colors ${
                filterMode === mode
                  ? 'bg-primary text-white border-primary'
                  : 'bg-background text-slate-400 border-border hover:text-slate-200'
              }`}
            >
              {mode === 'all' ? 'All' : mode === 'failed' ? 'Failed Only' : 'Security & Leaks'}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setAllCollapsed(false)}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-background hover:bg-surface-hover text-[11px] font-semibold text-slate-300 border border-border"
          >
            <ChevronsUpDown className="h-3 w-3" /> Expand All
          </button>
          <button
            type="button"
            onClick={() => setAllCollapsed(true)}
            className="px-2.5 py-1.5 rounded-lg bg-background hover:bg-surface-hover text-[11px] font-semibold text-slate-300 border border-border"
          >
            Collapse All
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-400 rounded-xl bg-background/40 border border-border/60">
          No operations match this filter.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((ctrl) => {
            const isCtrlCollapsed = Boolean(collapsedCtrls[ctrl.name]);
            return (
              <div
                key={ctrl.name}
                className="rounded-xl border border-border bg-background/50 overflow-hidden"
              >
                {/* Level 1: Controller Header */}
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedCtrls((prev) => ({ ...prev, [ctrl.name]: !prev[ctrl.name] }))
                  }
                  className="w-full px-4 py-2.5 bg-surface-hover/50 hover:bg-surface-hover/80 flex flex-wrap items-center justify-between gap-2 text-left transition-colors"
                >
                  <div className="flex items-center gap-2 flex-wrap">
                    {isCtrlCollapsed ? (
                      <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border ${getPrecedenceBadgeClass(ctrl.precedence.rank)}`}
                    >
                      #{ctrl.orderIndex} · {ctrl.precedence.code} {ctrl.precedence.label}
                    </span>
                    <span className="text-sm font-bold text-white">{ctrl.name}</span>
                    <span className="text-[11px] font-mono text-slate-400">
                      ({ctrl.endpoints.length} endpoints)
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-[11px] font-mono">
                    <div className="w-16 h-1.5 rounded-full bg-background border border-border overflow-hidden hidden sm:block">
                      <div
                        className={`h-full ${
                          ctrl.failed === 0
                            ? 'bg-emerald-500'
                            : ctrl.passRate >= 70
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                        }`}
                        style={{ width: `${ctrl.passRate}%` }}
                      />
                    </div>
                    <span className="text-slate-200 font-bold">{ctrl.passRate}%</span>
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      {ctrl.passed} ✓
                    </span>
                    {ctrl.failed > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20">
                        {ctrl.failed} ✗
                      </span>
                    )}
                    {ctrl.securityLeaks > 0 && (
                      <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/40 flex items-center gap-1">
                        <ShieldAlert className="h-3 w-3" /> {ctrl.securityLeaks} leaks
                      </span>
                    )}
                  </div>
                </button>

                {/* Level 2: Endpoints */}
                {!isCtrlCollapsed && (
                  <div className="p-2.5 space-y-2">
                    {ctrl.endpoints.map((ep) => {
                      const epKey = `${ctrl.name}:${ep.endpointId}`;
                      const isEpCollapsed = Boolean(collapsedEps[epKey]);
                      return (
                        <div
                          key={epKey}
                          className="rounded-lg border border-border/70 bg-surface/60 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedEps((prev) => ({ ...prev, [epKey]: !prev[epKey] }))
                            }
                            className="w-full px-3 py-2 bg-background/40 hover:bg-surface-hover/40 flex flex-wrap items-center justify-between gap-2 text-left transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {isEpCollapsed ? (
                                <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              )}
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono border shrink-0 ${getMethodBadgeClass(ep.method)}`}
                              >
                                {ep.method}
                              </span>
                              <span className="text-xs font-mono font-semibold text-white truncate">
                                {ep.path}
                              </span>
                              {ep.authRequired && (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
                                  Auth
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
                              <span className="text-emerald-400">{ep.passed} ✓</span>
                              {ep.failed > 0 && <span className="text-rose-400">{ep.failed} ✗</span>}
                              {ep.securityLeaks > 0 && (
                                <span className="text-red-300 bg-red-500/20 px-1.5 py-0.5 rounded">
                                  {ep.securityLeaks} leak
                                </span>
                              )}
                              <span className="text-slate-500">{ep.avgDurationMs}ms</span>
                            </div>
                          </button>

                          {/* Level 3: Operations */}
                          {!isEpCollapsed && (
                            <div className="divide-y divide-border/40">
                              {ep.operations.map((op) => (
                                <div key={op.resultId} className="px-3.5 py-2.5 text-xs space-y-1.5">
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                      <span className="font-mono text-[10px] text-slate-500 font-bold">
                                        #{op.executionOrder}
                                      </span>
                                      {op.status === 'passed' ? (
                                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                      ) : (
                                        <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                                      )}
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase font-mono border shrink-0 ${getCategoryBadgeClass(op.category)}`}
                                      >
                                        {op.category}
                                      </span>
                                      <span className="text-slate-100 font-semibold truncate">
                                        {op.name}
                                      </span>
                                      {op.hasSecurityLeak && (
                                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-red-500/20 text-red-300 border border-red-500/40">
                                          SECURITY LEAK
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2.5 font-mono text-[11px] shrink-0">
                                      <span
                                        className={`px-1.5 py-0.5 rounded ${
                                          op.statusCode && op.statusCode >= 500
                                            ? 'bg-rose-500/20 text-rose-300 font-bold'
                                            : op.statusCode && op.statusCode >= 400
                                              ? 'bg-amber-500/15 text-amber-300'
                                              : 'bg-emerald-500/10 text-emerald-300'
                                        }`}
                                      >
                                        HTTP {op.statusCode ?? 'ERR'}
                                      </span>
                                      <span className="text-slate-400">{op.durationMs}ms</span>
                                      <span className="text-slate-500">
                                        {op.assertionsPassed}/{op.assertionsPassed + op.assertionsFailed}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleCopyCurl(ep, op)}
                                        title="Copy as cURL"
                                        className="p-1 rounded bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-slate-400 hover:text-slate-100 transition-colors"
                                      >
                                        {copiedOpId === op.resultId ? (
                                          <Check className="h-3 w-3 text-emerald-400" />
                                        ) : (
                                          <Copy className="h-3 w-3" />
                                        )}
                                      </button>
                                    </div>
                                  </div>

                                  {op.failedAssertions.length > 0 && (
                                    <div className="pl-6 space-y-1">
                                      {op.failedAssertions.map((fa, idx) => (
                                        <div
                                          key={idx}
                                          className={`text-[11px] font-mono px-2.5 py-1.5 rounded-lg border ${
                                            fa.type === 'security'
                                              ? 'bg-red-500/10 border-red-500/30 text-red-300'
                                              : 'bg-rose-500/10 border-rose-500/20 text-rose-300'
                                          }`}
                                        >
                                          ✗ [{fa.type}] {fa.message || fa.description}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ReportsTab({ projectId, baseUrl = '', runs, reports, onOpenCompare }: ReportsTabProps) {
  const reportByRunId = useMemo(
    () => new Map<string, any>(reports.map((rep) => [rep.runId, rep])),
    [reports]
  );

  // Auto-expand the latest report so the Controller -> Endpoint -> Operations report is visible immediately
  const latestReportId = runs.length > 0 ? reportByRunId.get(runs[0].id)?.id || null : null;
  const [expandedReportId, setExpandedReportId] = useState<string | null>(latestReportId);
  const [viewMode, setViewMode] = useState<'hierarchy' | 'matrix'>('hierarchy');
  const [clientName, setClientName] = useState('');
  const [auditorName, setAuditorName] = useState('');
  const [canExportExecutive, setCanExportExecutive] = useState<boolean | null>(null);
  const [canExportJunit, setCanExportJunit] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    api
      .getLicense()
      .then((lic) => {
        if (!mounted) return;
        setCanExportExecutive(Boolean(lic?.features?.executive_audit_report));
        setCanExportJunit(Boolean(lic?.features?.ci_junit_gate));
      })
      .catch(() => {
        if (!mounted) return;
        setCanExportExecutive(false);
        setCanExportJunit(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const executiveUrl = api.getExecutiveAuditUrl(projectId, {
    clientName: clientName || undefined,
    auditorName: auditorName || undefined,
  });

  return (
    <div className="panel p-5">
      {/* Executive HTML/PDF Audit Report Card */}
      <div className="mb-5 p-4 rounded-xl border border-sky-500/25 bg-sky-500/[0.05] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-sky-400" />
            <h3 className="text-xs font-bold text-slate-100 uppercase tracking-wider">
              Executive Release Audit Report (HTML / Print-PDF)
            </h3>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
              PRO
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Unified client-ready audit combining REST Health, Security Findings, gRPC/SignalR verification, and Load P50/P95/P99 benchmarks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Client name (optional)"
            className="px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-primary w-40"
          />
          <input
            type="text"
            value={auditorName}
            onChange={(e) => setAuditorName(e.target.value)}
            placeholder="Auditor / team"
            className="px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-primary w-36"
          />
          {canExportExecutive ? (
            <a
              href={executiveUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary text-xs py-1.5 px-3"
            >
              <Download className="h-3.5 w-3.5" />
              Open Audit Report
            </a>
          ) : (
            <Link
              href="/settings#license"
              className="btn btn-secondary text-xs py-1.5 px-3"
              title="Start a free 14-day Pro Trial or activate a license key"
            >
              <Lock className="h-3.5 w-3.5 text-amber-400" />
              Unlock with 14-Day Trial
            </Link>
          )}
        </div>
      </div>

      <div className="mb-5 pb-4 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Reports &amp; Exports</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Categorized execution reports with HTML, Markdown, JUnit XML, and JSON export.
          </p>
        </div>
        {runs.length >= 2 && (
          <button
            onClick={() => onOpenCompare()}
            className="btn btn-secondary text-xs py-1 px-3 self-start sm:self-auto"
          >
            <GitCompare className="h-3.5 w-3.5 text-slate-400" />
            Compare Runs
          </button>
        )}
      </div>

      {runs.length === 0 ? (
        <div className="p-12 text-center text-slate-400 text-sm">
          <FileText className="h-8 w-8 text-slate-500 mx-auto mb-2 opacity-50" />
          No test reports generated yet. Run automated tests to generate your first audit report!
        </div>
      ) : (
        <div className="space-y-4">
          {runs.map((r, idx) => {
            const prevRun = idx < runs.length - 1 ? runs[idx + 1] : null;
            const scoreDiff =
              prevRun && r.healthScore !== null && prevRun.healthScore !== null
                ? r.healthScore - prevRun.healthScore
                : null;
            const persisted = reportByRunId.get(r.id);
            const isExpanded = persisted && expandedReportId === persisted.id;
            const hierarchy: ReportControllerGroup[] = persisted?.coverage?.hierarchy || [];
            const exportBase = persisted
              ? `/api/projects/${projectId}/reports/${persisted.id}/export`
              : `/api/runs/${r.id}/report`;

            return (
              <div
                key={r.id}
                className="p-5 rounded-xl bg-surface-hover/20 border border-border hover:border-slate-600 transition-all space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div
                      className={`h-12 w-12 rounded-xl border flex flex-col items-center justify-center shrink-0 ${
                        (r.healthScore || 0) >= 90
                          ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                          : (r.healthScore || 0) >= 75
                            ? 'bg-amber-500/10 border-amber-500/20 text-amber-400'
                            : 'bg-rose-500/10 border-rose-500/20 text-rose-400'
                      }`}
                    >
                      <span className="text-sm font-bold font-mono">
                        {persisted?.grade || (r.healthScore !== null ? `${r.healthScore}%` : '—')}
                      </span>
                      <span className="text-[9px] uppercase font-bold tracking-wider">
                        {persisted?.grade ? `${r.healthScore ?? 0}%` : 'Score'}
                      </span>
                    </div>

                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <span className="text-sm font-bold font-mono text-white">{r.id}</span>
                        <span
                          className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                            r.status === 'completed'
                              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                              : r.status === 'running'
                                ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                          }`}
                        >
                          {r.status}
                        </span>
                        {hierarchy.length > 0 && (
                          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-indigo-500/10 text-indigo-300 border border-indigo-500/20">
                            {hierarchy.length} controllers
                          </span>
                        )}
                        {scoreDiff !== null && (
                          <span
                            className={`text-[11px] font-mono px-2 py-0.5 rounded flex items-center gap-1 ${
                              scoreDiff > 0
                                ? 'text-emerald-400 bg-emerald-500/10'
                                : scoreDiff < 0
                                  ? 'text-rose-400 bg-rose-500/10'
                                  : 'text-slate-400 bg-slate-800'
                            }`}
                          >
                            {scoreDiff > 0 ? (
                              <TrendingUp className="h-3 w-3" />
                            ) : scoreDiff < 0 ? (
                              <TrendingDown className="h-3 w-3" />
                            ) : (
                              <Minus className="h-3 w-3" />
                            )}
                            {scoreDiff > 0 ? `+${scoreDiff}%` : `${scoreDiff}%`} vs prev
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span>{new Date(r.startedAt).toLocaleString()}</span>
                        {r.duration && <span>{r.duration}ms</span>}
                        <span>
                          {r.passed || 0}/{r.totalScenarios || 0} Passed
                        </span>
                        {(r.failed || 0) > 0 && (
                          <span className="text-rose-400 font-semibold">{r.failed} Failed</span>
                        )}
                      </div>
                      {persisted?.summary && (
                        <p className="text-[11px] text-slate-400 mt-1.5">{persisted.summary}</p>
                      )}
                    </div>
                  </div>

                  {/* Export & Expand Actions */}
                  <div className="flex items-center gap-2 flex-wrap pt-2 md:pt-0 border-t md:border-t-0 border-border/60">
                    {persisted && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedReportId(isExpanded ? null : persisted.id)
                        }
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 text-xs font-semibold transition-colors"
                      >
                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        {isExpanded ? 'Hide Details' : 'By Category'}
                      </button>
                    )}
                    <a
                      href={`${exportBase}?format=html`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/20 hover:bg-primary/30 text-primary border border-primary/30 text-xs font-semibold transition-colors"
                    >
                      <FileText className="h-3.5 w-3.5" /> HTML
                    </a>
                    <a
                      href={`${exportBase}?format=markdown`}
                      download={`qawire-report-${r.id}.md`}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-hover hover:bg-slate-700 text-slate-300 border border-border text-xs font-semibold transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" /> Markdown
                    </a>
                    {canExportJunit ? (
                      <a
                        href={`${exportBase}?format=junit`}
                        download={`qawire-junit-${r.id}.xml`}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-hover hover:bg-slate-700 text-slate-300 border border-border text-xs font-semibold transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" /> JUnit XML
                      </a>
                    ) : (
                      <Link
                        href="/settings#license"
                        title="JUnit XML CI Gate requires Pro / 14-day Trial"
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-hover hover:bg-slate-700 text-slate-400 border border-border text-xs font-semibold transition-colors"
                      >
                        <Lock className="h-3.5 w-3.5 text-amber-400" /> JUnit XML (PRO)
                      </Link>
                    )}
                    <a
                      href={`${exportBase}?format=json`}
                      download={`qawire-data-${r.id}.json`}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-hover hover:bg-slate-700 text-slate-300 border border-border text-xs font-semibold transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" /> JSON
                    </a>
                  </div>
                </div>

                {/* Expandable Categorized Report / Matrix */}
                {isExpanded && persisted && (
                  <div className="pt-4 border-t border-border/60 space-y-4">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewMode('hierarchy')}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            viewMode === 'hierarchy'
                              ? 'bg-primary text-white border-primary'
                              : 'bg-background text-slate-400 border-border hover:text-slate-200'
                          }`}
                        >
                          <FolderTree className="h-3.5 w-3.5" /> By Controller &amp; Precedence
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewMode('matrix')}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            viewMode === 'matrix'
                              ? 'bg-primary text-white border-primary'
                              : 'bg-background text-slate-400 border-border hover:text-slate-200'
                          }`}
                        >
                          <Table2 className="h-3.5 w-3.5" /> Coverage Matrix
                        </button>
                      </div>

                      {Array.isArray(persisted.recommendations) && persisted.recommendations.length > 0 && (
                        <div className="text-[11px] font-mono text-amber-300">
                          {persisted.recommendations[0]}
                        </div>
                      )}
                    </div>

                    {viewMode === 'hierarchy' && hierarchy.length > 0 ? (
                      <ReportHierarchyViewer hierarchy={hierarchy} baseUrl={baseUrl} />
                    ) : persisted.coverage?.matrix ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs font-mono">
                          <thead>
                            <tr className="text-slate-400 border-b border-border/60">
                              <th className="py-1.5 pr-3">Endpoint</th>
                              <th className="py-1.5 px-2">Happy</th>
                              <th className="py-1.5 px-2">Validation</th>
                              <th className="py-1.5 px-2">Security</th>
                              <th className="py-1.5 px-2">Edge</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/40">
                            {persisted.coverage.matrix.map((row: any, rIdx: number) => (
                              <tr key={rIdx}>
                                <td className="py-1.5 pr-3 text-slate-200">{row.endpoint}</td>
                                {['happy', 'validation', 'security', 'edge'].map((col) => {
                                  const st = row[col] || 'untested';
                                  const cls =
                                    st === 'passed'
                                      ? 'text-emerald-400'
                                      : st === 'failed'
                                        ? 'text-rose-400'
                                        : st === 'partial'
                                          ? 'text-amber-400'
                                          : 'text-slate-600';
                                  return (
                                    <td key={col} className={`py-1.5 px-2 uppercase text-[10px] font-bold ${cls}`}>
                                      {st}
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
