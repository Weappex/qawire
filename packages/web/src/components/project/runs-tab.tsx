'use client';

import { useMemo, useState } from 'react';
import {
  Activity,
  GitCompare,
  Clock,
  CheckCircle2,
  XCircle,
  FileText,
  Download,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  ShieldAlert,
} from 'lucide-react';
import { buildReportHierarchy, type ReportControllerGroup } from '@qawire/shared';
import { api } from '@/lib/api';
import { getCategoryBadgeClass, getMethodBadgeClass } from '@/components/ui/badges';
import {
  ExecutionDetailsModal,
  type ExecutionDetailsModalData,
} from './execution-details-modal';

export interface RunsTabProps {
  projectId: string;
  baseUrl?: string;
  runs: any[];
  endpoints?: any[];
  scenarios?: any[];
  onOpenCompare: (baseId?: string, targetId?: string) => void;
}

export function RunsTab({
  projectId,
  baseUrl = '',
  runs,
  endpoints = [],
  scenarios = [],
  onOpenCompare,
}: RunsTabProps) {
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [loadingRunId, setLoadingRunId] = useState<string | null>(null);
  const [runHierarchies, setRunHierarchies] = useState<Record<string, ReportControllerGroup[]>>({});
  const [runResultsById, setRunResultsById] = useState<Record<string, Record<string, any>>>({});
  const [collapsedCtrls, setCollapsedCtrls] = useState<Record<string, boolean>>({});
  const [detailsModalData, setDetailsModalData] = useState<ExecutionDetailsModalData | null>(null);

  const scenarioById = useMemo(() => {
    const map = new Map<string, any>();
    for (const sc of scenarios) {
      map.set(sc.id, sc);
    }
    return map;
  }, [scenarios]);

  const handleToggleInspect = async (runId: string) => {
    if (expandedRunId === runId) {
      setExpandedRunId(null);
      return;
    }
    setExpandedRunId(runId);
    if (runHierarchies[runId]) return;

    setLoadingRunId(runId);
    try {
      const results = await api.getRunResults(projectId, runId);
      const list = Array.isArray(results) ? results : [];
      const rawMap: Record<string, any> = {};
      for (const item of list) {
        if (item.id) rawMap[item.id] = item;
      }
      setRunResultsById((prev) => ({ ...prev, [runId]: rawMap }));

      const tree = buildReportHierarchy({
        endpoints,
        scenarios,
        results: list,
        includePayloads: true,
      });
      setRunHierarchies((prev) => ({ ...prev, [runId]: tree }));
    } catch {
      setRunHierarchies((prev) => ({ ...prev, [runId]: [] }));
    } finally {
      setLoadingRunId(null);
    }
  };

  const handleOpenOpDetails = (
    runId: string,
    ep: { method: string; path: string },
    op: any
  ) => {
    const rawRes = runResultsById[runId]?.[op.resultId];
    const sc = scenarioById.get(op.scenarioId);
    setDetailsModalData({
      id: op.scenarioId || op.resultId,
      runId,
      name: op.name,
      description: sc?.description ?? null,
      category: op.category,
      method: ep.method,
      path: ep.path,
      baseUrl,
      executionOrder: op.executionOrder,
      persona: sc?.request?.persona ?? null,
      status: op.status,
      durationMs: rawRes?.duration ?? op.durationMs,
      timestamp: rawRes?.createdAt ?? null,
      dependsOn: sc?.dependsOn ?? op.dependsOn ?? [],
      producesState: sc?.producesState ?? op.producesState ?? {},
      reqData: rawRes?.requestData || rawRes?.request || op.request || sc?.request || {},
      respData: rawRes?.responseData || rawRes?.response || op.response || null,
      expected: sc?.expected ?? null,
      assertions: rawRes?.assertionsData || rawRes?.assertions || op.assertions || [],
      assertionsPassed: rawRes?.assertionsPassed ?? op.assertionsPassed,
      assertionsFailed: rawRes?.assertionsFailed ?? op.assertionsFailed,
      errorMessage: rawRes?.errorData?.message ?? null,
    });
  };

  return (
    <div className="panel p-5">
      <div className="mb-5 pb-4 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Test Execution History</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Inspect runs grouped by controller, endpoint, and operation order.
          </p>
        </div>
        {runs.length >= 2 && (
          <button
            onClick={() => onOpenCompare()}
            className="btn btn-secondary text-xs py-1 px-3"
          >
            <GitCompare className="h-3.5 w-3.5 text-slate-400" /> Compare Runs
          </button>
        )}
      </div>

      {runs.length === 0 ? (
        <div className="p-12 text-center text-slate-400 text-sm">
          <Activity className="h-8 w-8 text-slate-600 mx-auto mb-2" />
          No test runs executed yet. Click &quot;Run Tests&quot; above to execute tests against your live API!
        </div>
      ) : (
        <div className="space-y-3">
          {runs.map((r, index) => {
            const isExpanded = expandedRunId === r.id;
            const hierarchy = runHierarchies[r.id] || [];

            return (
              <div
                key={r.id}
                className="p-4 rounded-xl bg-background/40 border border-border/80 hover:border-slate-600 transition-all space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5 mb-1 flex-wrap">
                      <span className="font-mono text-xs font-bold text-slate-200">{r.id}</span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full font-bold uppercase ${
                          r.status === 'completed'
                            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                            : r.status === 'cancelled'
                              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                              : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                        }`}
                      >
                        {r.status}
                      </span>
                      {r.scope && r.scope !== 'full' && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 uppercase">
                          {r.scope}
                        </span>
                      )}
                      <span className="text-xs text-slate-500 font-mono flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {r.duration ? `${r.duration}ms` : '—'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 flex items-center gap-3 flex-wrap">
                      <span className="flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" /> {r.passed} passed
                      </span>
                      <span className="flex items-center gap-1 text-rose-400">
                        <XCircle className="h-3.5 w-3.5" /> {r.failed} failed
                      </span>
                      {r.skipped > 0 && <span className="text-amber-400">• {r.skipped} skipped</span>}
                      <span className="text-slate-500">• Total: {r.totalScenarios} operations</span>
                    </div>

                    <div className="flex items-center flex-wrap gap-2 mt-2.5">
                      <button
                        type="button"
                        onClick={() => handleToggleInspect(r.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-[11px] font-semibold text-sky-300 border border-sky-500/30 transition-colors"
                      >
                        <Eye className="h-3 w-3" />
                        {isExpanded ? 'Hide Details' : 'Details'}
                      </button>
                      <a
                        href={`/api/runs/${r.id}/report?format=html`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-hover hover:bg-slate-700 text-[11px] font-semibold text-slate-300 border border-border transition-colors"
                      >
                        <FileText className="h-3 w-3 text-primary" /> HTML Report
                      </a>
                      <a
                        href={`/api/runs/${r.id}/report?format=markdown`}
                        download
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-hover hover:bg-slate-700 text-[11px] font-semibold text-slate-300 border border-border transition-colors"
                      >
                        <Download className="h-3 w-3 text-emerald-400" /> Markdown
                      </a>
                      <a
                        href={`/api/runs/${r.id}/report?format=junit`}
                        download
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-hover hover:bg-slate-700 text-[11px] font-semibold text-slate-300 border border-border transition-colors"
                      >
                        <Download className="h-3 w-3 text-indigo-400" /> JUnit XML
                      </a>
                      {index < runs.length - 1 && (
                        <button
                          type="button"
                          onClick={() => onOpenCompare(runs[index + 1].id, r.id)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-[11px] font-semibold text-primary border border-primary/20 transition-colors"
                        >
                          <GitCompare className="h-3 w-3" /> Diff vs Prev
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="text-lg font-bold font-mono text-primary">
                      {r.healthScore !== null ? `${r.healthScore}%` : 'N/A'}
                    </div>
                    <div className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">
                      Health Score
                    </div>
                  </div>
                </div>

                {/* Expandable Categorized Run Results */}
                {isExpanded && (
                  <div className="pt-3 border-t border-border/60 space-y-2">
                    {loadingRunId === r.id ? (
                      <div className="p-4 text-center text-xs text-slate-400">
                        Loading categorized results...
                      </div>
                    ) : hierarchy.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No detailed operation results recorded for this run.
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between px-1 pb-1">
                          <span className="text-[11px] font-mono text-slate-400">
                            {hierarchy.length} Controllers · Click any operation or &quot;Details&quot; for Request / Response / Assertions
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const allCollapsed = hierarchy.every((c) => Boolean(collapsedCtrls[`${r.id}:${c.name}`]));
                              const next: Record<string, boolean> = { ...collapsedCtrls };
                              for (const c of hierarchy) {
                                next[`${r.id}:${c.name}`] = !allCollapsed;
                              }
                              setCollapsedCtrls(next);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] text-[10px] font-mono text-slate-300"
                          >
                            {hierarchy.every((c) => Boolean(collapsedCtrls[`${r.id}:${c.name}`])) ? (
                              <>
                                <ChevronsUpDown className="h-3 w-3" /> Expand All
                              </>
                            ) : (
                              <>
                                <ChevronsDownUp className="h-3 w-3" /> Collapse All
                              </>
                            )}
                          </button>
                        </div>
                        {hierarchy.map((ctrl) => {
                          const cKey = `${r.id}:${ctrl.name}`;
                          const collapsed = Boolean(collapsedCtrls[cKey]);
                          return (
                            <div
                              key={cKey}
                              className="rounded-lg border border-border/70 bg-surface/50 overflow-hidden"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setCollapsedCtrls((prev) => ({ ...prev, [cKey]: !prev[cKey] }))
                                }
                                className="w-full px-3 py-2 bg-surface-hover/40 flex flex-wrap items-center justify-between gap-2 text-left text-xs"
                              >
                                <div className="flex items-center gap-2">
                                  {collapsed ? (
                                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                                  )}
                                  <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-primary/15 text-primary border border-primary/30 font-bold">
                                    #{ctrl.orderIndex} · {ctrl.precedence.code}
                                  </span>
                                  <span className="font-bold text-white">{ctrl.name}</span>
                                  <span className="text-slate-400 font-mono text-[11px]">
                                    ({ctrl.totalEndpoints} endpoints · {ctrl.totalOperations} ops)
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 font-mono text-[11px]">
                                  <span className="text-emerald-400">{ctrl.passed} ✓</span>
                                  {ctrl.failed > 0 && <span className="text-rose-400">{ctrl.failed} ✗</span>}
                                  {ctrl.securityLeaks > 0 && (
                                    <span className="text-red-300 flex items-center gap-1">
                                      <ShieldAlert className="h-3 w-3" /> {ctrl.securityLeaks}
                                    </span>
                                  )}
                                </div>
                              </button>

                              {!collapsed && (
                                <div className="p-2.5 space-y-2">
                                  {ctrl.endpoints.map((ep) => (
                                    <div
                                      key={ep.endpointId}
                                      className="rounded-lg border border-border/50 bg-background/50 overflow-hidden"
                                    >
                                      <div className="px-3 py-1.5 flex items-center justify-between gap-2 border-b border-border/40 text-xs">
                                        <div className="flex items-center gap-2 min-w-0">
                                          <span
                                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold font-mono border shrink-0 ${getMethodBadgeClass(ep.method)}`}
                                          >
                                            {ep.method}
                                          </span>
                                          <span className="font-mono text-slate-200 truncate">{ep.path}</span>
                                        </div>
                                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                                          {ep.passed}/{ep.totalOperations} passed · {ep.avgDurationMs}ms
                                        </span>
                                      </div>
                                      <div className="divide-y divide-border/30">
                                        {ep.operations.map((op) => (
                                          <div
                                            key={op.resultId}
                                            onClick={() => handleOpenOpDetails(r.id, ep, op)}
                                            className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] hover:bg-white/[0.04] cursor-pointer transition-colors"
                                          >
                                            <div className="flex items-center gap-2 min-w-0">
                                              <span className="font-mono text-[10px] text-slate-500">
                                                #{op.executionOrder}
                                              </span>
                                              {op.status === 'passed' ? (
                                                <CheckCircle2 className="h-3 w-3 text-emerald-400 shrink-0" />
                                              ) : (
                                                <XCircle className="h-3 w-3 text-rose-400 shrink-0" />
                                              )}
                                              <span
                                                className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase font-mono border shrink-0 ${getCategoryBadgeClass(op.category)}`}
                                              >
                                                {op.category}
                                              </span>
                                              <span className="text-slate-200 truncate">{op.name}</span>
                                            </div>
                                            <div className="flex items-center gap-2 font-mono text-[10px] shrink-0">
                                              <span
                                                className={
                                                  op.statusCode && op.statusCode >= 500
                                                    ? 'text-rose-400 font-bold'
                                                    : 'text-slate-400'
                                                }
                                              >
                                                HTTP {op.statusCode ?? 'ERR'}
                                              </span>
                                              <span className="text-slate-500">{op.durationMs}ms</span>
                                              <button
                                                type="button"
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  handleOpenOpDetails(r.id, ep, op);
                                                }}
                                                className="px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-200 inline-flex items-center gap-1"
                                              >
                                                <Eye className="h-2.5 w-2.5" />
                                                Details
                                              </button>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ExecutionDetailsModal
        data={detailsModalData}
        onClose={() => setDetailsModalData(null)}
      />
    </div>
  );
}
