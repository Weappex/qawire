'use client';

import { useMemo, useState } from 'react';
import {
  Sparkles,
  Wand2,
  Plus,
  X,
  CheckCircle2,
  XCircle,
  Play,
  Pencil,
  Trash2,
  Search,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  ArrowRight,
  Link2,
  Copy,
  Check,
  Power,
} from 'lucide-react';
import { buildScenarioHierarchy } from '@qawire/shared';
import {
  getCategoryBadgeClass,
  getMethodBadgeClass,
  getPrecedenceBadgeClass,
} from '@/components/ui/badges';
import { buildCurlCommand } from '@/lib/curl';

export interface ScenariosTabProps {
  scenarios: any[];
  endpoints?: any[];
  baseUrl?: string;
  isRefining: boolean;
  refineFeedback: string | null;
  runningSingleScenarioId: string | null;
  onDismissRefineFeedback: () => void;
  onAutoRefine: () => void;
  onAddScenario: () => void;
  onEditScenario: (sc: any) => void;
  onDeleteScenario: (sc: any) => void;
  onToggleScenario?: (sc: any) => void;
  onRunSingleScenario: (sc: any) => void;
}

export function ScenariosTab({
  scenarios,
  endpoints = [],
  baseUrl = '',
  isRefining,
  refineFeedback,
  runningSingleScenarioId,
  onDismissRefineFeedback,
  onAutoRefine,
  onAddScenario,
  onEditScenario,
  onDeleteScenario,
  onToggleScenario,
  onRunSingleScenario,
}: ScenariosTabProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'passed' | 'failed'>('all');
  const [collapsedControllers, setCollapsedControllers] = useState<Record<string, boolean>>({});
  const [collapsedEndpoints, setCollapsedEndpoints] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyCurl = (sc: any) => {
    const cmd = buildCurlCommand({
      method: sc.request?.method || 'GET',
      baseUrl,
      path: sc.request?.path || '/',
      headers: sc.request?.headers,
      query: sc.request?.query,
      body: sc.request?.body,
    });
    navigator.clipboard.writeText(cmd);
    setCopiedId(sc.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const hierarchy = useMemo(
    () => buildScenarioHierarchy(endpoints, scenarios),
    [endpoints, scenarios]
  );

  const filteredControllers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hierarchy
      .map((ctrl) => {
        const filteredEndpoints = ctrl.endpoints
          .map((ep) => {
            const matchedOps = ep.operations.filter((op) => {
              if (categoryFilter !== 'all' && op.category !== categoryFilter) return false;
              if (statusFilter !== 'all' && op.lastStatus !== statusFilter) return false;
              if (!q) return true;
              return (
                ctrl.name.toLowerCase().includes(q) ||
                ep.path.toLowerCase().includes(q) ||
                op.name.toLowerCase().includes(q) ||
                String(op.description || '').toLowerCase().includes(q)
              );
            });
            return { ...ep, operations: matchedOps };
          })
          .filter((ep) => ep.operations.length > 0);

        const totalOps = filteredEndpoints.reduce((acc, e) => acc + e.operations.length, 0);
        return { ...ctrl, endpoints: filteredEndpoints, filteredOpsCount: totalOps };
      })
      .filter((ctrl) => ctrl.endpoints.length > 0);
  }, [hierarchy, search, categoryFilter, statusFilter]);

  const setAllCollapsed = (collapsed: boolean) => {
    const nextCtrl: Record<string, boolean> = {};
    for (const c of hierarchy) nextCtrl[c.name] = collapsed;
    setCollapsedControllers(nextCtrl);
  };

  return (
    <div className="panel p-5">
      <div className="mb-4 pb-4 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <span>Operations &amp; Scenarios</span>
            <span className="text-[11px] font-mono text-slate-500 font-normal">
              {hierarchy.filter((c) => c.totalOperations > 0).length} controllers &middot; {scenarios.length} ops
            </span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Grouped by controller precedence, endpoint, and execution dependency order.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {scenarios.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setAllCollapsed(false)}
                className="btn btn-secondary text-xs py-1 px-2.5"
              >
                <ChevronsUpDown className="h-3 w-3" /> Expand All
              </button>
              <button
                type="button"
                onClick={() => setAllCollapsed(true)}
                className="btn btn-secondary text-xs py-1 px-2.5"
              >
                Collapse All
              </button>
            </>
          )}
          <button
            onClick={onAutoRefine}
            disabled={isRefining}
            title="Inspect failures from the last run and refine scenario payloads"
            className="btn btn-secondary text-xs py-1 px-3 disabled:opacity-50"
          >
            <Wand2 className={`h-3.5 w-3.5 text-slate-400 ${isRefining ? 'animate-spin' : ''}`} />
            {isRefining ? 'Refining...' : 'Auto-Refine'}
          </button>
          <button onClick={onAddScenario} className="btn btn-primary text-xs py-1 px-3">
            <Plus className="h-3.5 w-3.5" />
            New Operation
          </button>
        </div>
      </div>

      {refineFeedback && (
        <div className="mb-4 p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs font-mono text-sky-200 flex items-center justify-between">
          <span>{refineFeedback}</span>
          <button onClick={onDismissRefineFeedback} className="text-slate-400 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {scenarios.length > 0 && (
        <div className="space-y-3 mb-5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by controller, endpoint path, or operation name..."
                className="input-field pl-9 py-2 text-xs font-mono"
              />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {['all', 'happy', 'validation', 'security', 'edge', 'business'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`filter-pill font-mono uppercase ${
                    categoryFilter === cat ? 'filter-pill-active' : 'filter-pill-inactive'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-slate-500 font-semibold font-mono uppercase mr-1">Last Status:</span>
            {(['all', 'passed', 'failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`filter-pill font-mono uppercase ${
                  statusFilter === st ? 'filter-pill-active' : 'filter-pill-inactive'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      )}

      {scenarios.length === 0 ? (
        <div className="p-12 text-center text-slate-400 text-sm">
          <Sparkles className="h-8 w-8 text-indigo-400 mx-auto mb-2 opacity-50" />
          No operations generated yet. Click &quot;AI Generate&quot; or &quot;New Operation&quot; above to get started!
        </div>
      ) : filteredControllers.length === 0 ? (
        <div className="p-8 text-center text-slate-400 text-xs">
          No operations match your current filter.
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredControllers.map((ctrl) => {
            const isCtrlCollapsed = Boolean(collapsedControllers[ctrl.name]);
            return (
              <div
                key={ctrl.name}
                className="rounded-xl border border-border bg-background/40 overflow-hidden"
              >
                {/* Level 1: Controller Header */}
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedControllers((prev) => ({ ...prev, [ctrl.name]: !prev[ctrl.name] }))
                  }
                  className="w-full px-4 py-3 bg-surface-hover/50 hover:bg-surface-hover/80 flex flex-wrap items-center justify-between gap-2 text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5 flex-wrap">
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
                  </div>

                  <div className="flex items-center gap-2 text-[11px] font-mono">
                    <span className="px-2 py-0.5 rounded bg-background border border-border text-slate-300">
                      {ctrl.endpoints.length} endpoints
                    </span>
                    <span className="px-2 py-0.5 rounded bg-indigo-500/10 border border-indigo-500/20 text-indigo-300">
                      {ctrl.filteredOpsCount} ops
                    </span>
                    {ctrl.passedCount > 0 && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                        {ctrl.passedCount} ✓
                      </span>
                    )}
                    {ctrl.failedCount > 0 && (
                      <span className="px-2 py-0.5 rounded bg-rose-500/10 border border-rose-500/20 text-rose-400">
                        {ctrl.failedCount} ✗
                      </span>
                    )}
                  </div>
                </button>

                {/* Level 2: Endpoints inside Controller */}
                {!isCtrlCollapsed && (
                  <div className="p-3 space-y-2.5">
                    {ctrl.endpoints.map((ep) => {
                      const isEpCollapsed = Boolean(collapsedEndpoints[ep.endpointId]);
                      return (
                        <div
                          key={ep.endpointId}
                          className="rounded-xl border border-border/70 bg-surface/60 overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setCollapsedEndpoints((prev) => ({
                                ...prev,
                                [ep.endpointId]: !prev[ep.endpointId],
                              }))
                            }
                            className="w-full px-3.5 py-2.5 bg-background/40 hover:bg-surface-hover/40 flex flex-wrap items-center justify-between gap-2 text-left transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {isEpCollapsed ? (
                                <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                              )}
                              <span
                                className={`px-2 py-0.5 rounded text-[11px] font-bold font-mono border shrink-0 ${getMethodBadgeClass(ep.method)}`}
                              >
                                {ep.method}
                              </span>
                              <span className="text-xs font-mono font-semibold text-white truncate">
                                {ep.path}
                              </span>
                              {ep.authRequired ? (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
                                  Auth
                                </span>
                              ) : (
                                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                                  Public
                                </span>
                              )}
                            </div>
                            <span className="text-[11px] font-mono text-slate-400">
                              {ep.operations.length} operation(s)
                            </span>
                          </button>

                          {/* Level 3: Precedence-ordered Operations inside Endpoint */}
                          {!isEpCollapsed && (
                            <div className="divide-y divide-border/50">
                              {ep.operations.map((op) => {
                                const sc = op.raw;
                                const prodKeys = Object.keys(op.producesState || {});
                                return (
                                  <div
                                    key={op.id}
                                    className={`px-4 py-3 hover:bg-surface-hover/20 transition-colors ${
                                      sc.enabled === false ? 'opacity-50' : ''
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                                        <span className="px-1.5 py-0.5 rounded bg-background border border-border text-[10px] font-mono font-bold text-slate-300 shrink-0">
                                          #{op.executionOrder}
                                        </span>
                                        <span
                                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono border shrink-0 ${getCategoryBadgeClass(op.category)}`}
                                        >
                                          {op.category}
                                        </span>
                                        <span className="text-[10px] font-mono text-slate-400 bg-background/80 px-1.5 py-0.5 rounded border border-border/60 shrink-0">
                                          {op.precedenceLabel}
                                        </span>
                                        <span className="text-xs font-bold text-white truncate">
                                          {op.name}
                                        </span>
                                      </div>

                                      <div className="flex items-center gap-2 shrink-0">
                                        {op.lastStatus && (
                                          <span
                                            className={`text-[10px] font-mono px-1.5 py-0.5 rounded border uppercase font-bold flex items-center gap-1 ${
                                              op.lastStatus === 'passed'
                                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                                : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                            }`}
                                          >
                                            {op.lastStatus === 'passed' ? (
                                              <CheckCircle2 className="h-2.5 w-2.5" />
                                            ) : (
                                              <XCircle className="h-2.5 w-2.5" />
                                            )}
                                            {op.lastStatus}
                                          </span>
                                        )}
                                        <span className="text-[11px] font-mono text-slate-400 bg-white/[0.03] px-2 py-0.5 rounded border border-white/[0.06]">
                                          Expect {sc.expected?.statusCode || sc.expected?.statusCodeRange?.join('-') || 200}
                                        </span>
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => handleCopyCurl(sc)}
                                            title="Copy as cURL"
                                            className="p-1.5 rounded bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-slate-400 hover:text-slate-100 transition-colors"
                                          >
                                            {copiedId === sc.id ? (
                                              <Check className="h-3 w-3 text-emerald-400" />
                                            ) : (
                                              <Copy className="h-3 w-3" />
                                            )}
                                          </button>
                                          {onToggleScenario && (
                                            <button
                                              type="button"
                                              onClick={() => onToggleScenario(sc)}
                                              title={sc.enabled === false ? 'Enable Operation' : 'Disable Operation'}
                                              className={`p-1.5 rounded border transition-colors ${
                                                sc.enabled === false
                                                  ? 'bg-slate-900 border-slate-800 text-slate-600 hover:text-slate-300'
                                                  : 'bg-white/[0.03] hover:bg-white/[0.08] border-white/[0.07] text-emerald-400/80'
                                              }`}
                                            >
                                              <Power className="h-3 w-3" />
                                            </button>
                                          )}
                                          <button
                                            onClick={() => onRunSingleScenario(sc)}
                                            disabled={runningSingleScenarioId === sc.id}
                                            title="Run Single Operation"
                                            className="p-1.5 rounded bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-emerald-300/90 transition-colors disabled:opacity-50"
                                          >
                                            <Play
                                              className={`h-3 w-3 fill-current ${runningSingleScenarioId === sc.id ? 'animate-spin' : ''}`}
                                            />
                                          </button>
                                          <button
                                            onClick={() => onEditScenario(sc)}
                                            title="Edit Operation"
                                            className="p-1.5 rounded bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-slate-300 hover:text-white transition-colors"
                                          >
                                            <Pencil className="h-3 w-3" />
                                          </button>
                                          <button
                                            onClick={() => onDeleteScenario(sc)}
                                            title="Delete Operation"
                                            className="p-1.5 rounded bg-white/[0.03] hover:bg-rose-500/15 border border-white/[0.07] hover:border-rose-500/20 text-slate-400 hover:text-rose-300 transition-colors"
                                          >
                                            <Trash2 className="h-3 w-3" />
                                          </button>
                                        </div>
                                      </div>
                                    </div>

                                    {(op.description || op.dependsOn.length > 0 || prodKeys.length > 0) && (
                                      <div className="mt-1.5 flex items-center gap-2 flex-wrap text-[11px] text-slate-400">
                                        {op.description && (
                                          <span className="truncate max-w-2xl">{op.description}</span>
                                        )}
                                        {op.dependsOn.length > 0 && (
                                          <span className="inline-flex items-center gap-1 font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/[0.03] text-slate-300 border border-white/[0.07]">
                                            <Link2 className="h-2.5 w-2.5 text-slate-400" /> Depends on {op.dependsOn.length}
                                          </span>
                                        )}
                                        {prodKeys.length > 0 && (
                                          <span className="inline-flex items-center gap-1 font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/[0.03] text-slate-300 border border-white/[0.07]">
                                            <ArrowRight className="h-2.5 w-2.5 text-emerald-400/80" /> Produces: {prodKeys.join(', ')}
                                          </span>
                                        )}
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
          })}
        </div>
      )}
    </div>
  );
}
