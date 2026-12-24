'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  Copy,
  Database,
  Eye,
  Layers,
  Link2,
  Pencil,
  Play,
  Plus,
  Power,
  Radar,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { buildScenarioHierarchy } from '@qawire/shared';
import { api } from '@/lib/api';
import { buildCurlCommand } from '@/lib/curl';
import {
  getCategoryBadgeClass,
  getMethodBadgeClass,
  getPrecedenceBadgeClass,
} from '@/components/ui/badges';
import {
  ExecutionDetailsModal,
  RequestResponseInspector,
  type ReqInspectorTab,
  type RespInspectorTab,
} from './execution-details-modal';

export interface EndpointsTabProps {
  projectId: string;
  baseUrl?: string;
  endpoints: any[];
  scenarios?: any[];
  runs?: any[];
  isRefining?: boolean;
  refineFeedback?: string | null;
  probingEndpointId: string | null;
  testingEndpointId: string | null;
  runningSingleScenarioId?: string | null;
  onDismissRefineFeedback?: () => void;
  onAutoRefine?: () => void;
  onSelectEndpoint: (ep: any) => void;
  onProbeEndpoint: (ep: any) => void;
  onTestEndpoint: (ep: any) => void;
  onDeleteEndpoint?: (ep: any) => void;
  onAddScenario?: (endpoint?: any) => void;
  onEditScenario?: (sc: any) => void;
  onDeleteScenario?: (sc: any) => void;
  onToggleScenario?: (sc: any) => void;
  onRunSingleScenario?: (sc: any) => void;
  onOpenAddModal: () => void;
}

export function EndpointsTab({
  projectId,
  baseUrl = '',
  endpoints,
  scenarios = [],
  runs = [],
  isRefining = false,
  refineFeedback = null,
  probingEndpointId,
  testingEndpointId,
  runningSingleScenarioId,
  onDismissRefineFeedback,
  onAutoRefine,
  onProbeEndpoint,
  onTestEndpoint,
  onDeleteEndpoint,
  onAddScenario,
  onEditScenario,
  onDeleteScenario,
  onToggleScenario,
  onRunSingleScenario,
  onOpenAddModal,
}: EndpointsTabProps) {
  // Master-Detail Selection
  const [selectedEndpointId, setSelectedEndpointId] = useState<string | null>(null);
  const [detailSubTab, setDetailSubTab] = useState<'scenarios' | 'schema'>('scenarios');

  // Sidebar & Overview Filters
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [sidebarMethod, setSidebarMethod] = useState('ALL');
  const [collapsedControllers, setCollapsedControllers] = useState<Record<string, boolean>>({});
  const [tierFilter, setTierFilter] = useState<number | 'ALL'>('ALL');
  const [overviewPage, setOverviewPage] = useState(1);
  const [overviewPageSize, setOverviewPageSize] = useState(10);

  // Selected Endpoint Scenario Filters & Pagination
  const [scSearch, setScSearch] = useState('');
  const [scStatusFilter, setScStatusFilter] = useState<'all' | 'failed' | 'passed' | 'untested'>('all');
  const [scCategoryFilter, setScCategoryFilter] = useState('all');
  const [scPage, setScPage] = useState(1);
  const [scPageSize, setScPageSize] = useState(10);
  const [expandedTreeEndpoints, setExpandedTreeEndpoints] = useState<Record<string, boolean>>({});
  const [expandedScenarioId, setExpandedScenarioId] = useState<string | null>(null);
  const [detailsModalContext, setDetailsModalContext] = useState<{
    op: any;
    endpointGroup: any;
    attempt?: any;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [reqTabByScenario, setReqTabByScenario] = useState<Record<string, ReqInspectorTab>>({});
  const [respTabByScenario, setRespTabByScenario] = useState<Record<string, RespInspectorTab>>({});

  // Lazy-Loaded Execution Results & Endpoint Schema
  const [endpointResultsMap, setEndpointResultsMap] = useState<Record<string, any>>({});
  const [scenarioHistoryMap, setScenarioHistoryMap] = useState<Record<string, any[]>>({});
  const [loadingResults, setLoadingResults] = useState(false);
  const [endpointFields, setEndpointFields] = useState<any[]>([]);
  const [endpointValidations, setEndpointValidations] = useState<any[]>([]);
  const [loadingSchema, setLoadingSchema] = useState(false);

  const hierarchy = useMemo(
    () => buildScenarioHierarchy(endpoints, scenarios),
    [endpoints, scenarios]
  );

  const latestRun = useMemo(() => {
    if (!runs || runs.length === 0) return null;
    return runs.find((r) => r.status === 'completed') || runs[0];
  }, [runs]);

  const flatEndpoints = useMemo(() => {
    return hierarchy.flatMap((ctrl) =>
      ctrl.endpoints.map((ep) => ({
        ...ep,
        controllerName: ctrl.name,
        precedenceInfo: ctrl.precedence,
        orderIndex: ctrl.orderIndex,
      }))
    );
  }, [hierarchy]);

  const selectedEndpointGroup = useMemo(() => {
    if (!selectedEndpointId) return null;
    return flatEndpoints.find((ep) => ep.endpointId === selectedEndpointId) || null;
  }, [flatEndpoints, selectedEndpointId]);

  // Clear stale selection if endpoint was deleted
  useEffect(() => {
    if (selectedEndpointId && !selectedEndpointGroup) {
      setSelectedEndpointId(null);
    }
  }, [selectedEndpointId, selectedEndpointGroup]);

  // Fetch latest run execution results for the selected endpoint
  useEffect(() => {
    if (!selectedEndpointId || !latestRun?.id) {
      setEndpointResultsMap({});
      return;
    }
    let active = true;
    setLoadingResults(true);
    api
      .getRunResults(projectId, latestRun.id, { endpointId: selectedEndpointId })
      .then((rows) => {
        if (!active) return;
        const map: Record<string, any> = {};
        for (const r of Array.isArray(rows) ? rows : []) {
          if (r.scenarioId) map[r.scenarioId] = r;
        }
        setEndpointResultsMap(map);
      })
      .catch(() => {
        if (active) setEndpointResultsMap({});
      })
      .finally(() => {
        if (active) setLoadingResults(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, selectedEndpointId, latestRun?.id, scenarios]);

  // Fetch execution attempts history whenever a scenario drawer is expanded (or scenarios refresh)
  useEffect(() => {
    if (!expandedScenarioId) return;
    let active = true;
    api
      .getScenarioResults(projectId, expandedScenarioId)
      .then((rows) => {
        if (!active) return;
        setScenarioHistoryMap((prev) => ({
          ...prev,
          [expandedScenarioId]: Array.isArray(rows) ? rows : [],
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [projectId, expandedScenarioId, scenarios]);

  // Fetch fields & validation rules when viewing selected endpoint schema or header count
  useEffect(() => {
    if (!selectedEndpointId) {
      setEndpointFields([]);
      setEndpointValidations([]);
      return;
    }
    let active = true;
    setLoadingSchema(true);
    Promise.all([
      api.getEndpointFields(projectId, selectedEndpointId).catch(() => []),
      api.getEndpointValidations(projectId, selectedEndpointId).catch(() => []),
    ])
      .then(([flds, vals]) => {
        if (!active) return;
        setEndpointFields(Array.isArray(flds) ? flds : []);
        setEndpointValidations(Array.isArray(vals) ? vals : []);
      })
      .finally(() => {
        if (active) setLoadingSchema(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, selectedEndpointId]);

  const handleSelectEndpointRow = (epId: string) => {
    setSelectedEndpointId(epId);
    setDetailSubTab('scenarios');
    setScSearch('');
    setScStatusFilter('all');
    setScCategoryFilter('all');
    setScPage(1);
    setExpandedScenarioId(null);
    setExpandedTreeEndpoints((prev) => ({ ...prev, [epId]: true }));
  };

  const handleSelectSidebarScenario = (ep: any, opId: string) => {
    setSelectedEndpointId(ep.endpointId);
    setDetailSubTab('scenarios');
    setScSearch('');
    setScStatusFilter('all');
    setScCategoryFilter('all');
    const idx = Array.isArray(ep.operations)
      ? ep.operations.findIndex((item: any) => item.id === opId)
      : -1;
    setScPage(idx >= 0 ? Math.floor(idx / scPageSize) + 1 : 1);
    setExpandedScenarioId(opId);
    setExpandedTreeEndpoints((prev) => ({ ...prev, [ep.endpointId]: true }));
  };

  const handleCopyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  // Filtered Sidebar Controllers
  const filteredControllers = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    return hierarchy
      .filter((ctrl) => tierFilter === 'ALL' || ctrl.precedence.rank === tierFilter)
      .map((ctrl) => {
        const matched = ctrl.endpoints.filter((ep) => {
          if (sidebarMethod !== 'ALL' && ep.method !== sidebarMethod) return false;
          if (!q) return true;
          return (
            ctrl.name.toLowerCase().includes(q) ||
            ep.path.toLowerCase().includes(q) ||
            ep.summary.toLowerCase().includes(q) ||
            ep.operations.some((op) => op.name.toLowerCase().includes(q))
          );
        });
        return { ...ctrl, endpoints: matched };
      })
      .filter((ctrl) => ctrl.endpoints.length > 0);
  }, [hierarchy, sidebarSearch, sidebarMethod, tierFilter]);

  // Overview Table Filtered + Paginated
  const filteredOverviewEndpoints = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    return flatEndpoints.filter((ep) => {
      if (tierFilter !== 'ALL' && ep.precedenceInfo.rank !== tierFilter) return false;
      if (sidebarMethod !== 'ALL' && ep.method !== sidebarMethod) return false;
      if (!q) return true;
      return (
        ep.controllerName.toLowerCase().includes(q) ||
        ep.path.toLowerCase().includes(q) ||
        ep.summary.toLowerCase().includes(q)
      );
    });
  }, [flatEndpoints, tierFilter, sidebarMethod, sidebarSearch]);

  const overviewTotalPages = Math.max(1, Math.ceil(filteredOverviewEndpoints.length / overviewPageSize));
  const pagedOverviewEndpoints = useMemo(() => {
    const start = (overviewPage - 1) * overviewPageSize;
    return filteredOverviewEndpoints.slice(start, start + overviewPageSize);
  }, [filteredOverviewEndpoints, overviewPage, overviewPageSize]);

  // Detail Scenarios Filtered + Paginated
  const filteredScenarios = useMemo(() => {
    if (!selectedEndpointGroup) return [];
    const q = scSearch.trim().toLowerCase();
    return selectedEndpointGroup.operations.filter((op) => {
      const liveRes = endpointResultsMap[op.id];
      const effectiveStatus = liveRes?.status || op.lastStatus || null;
      if (scStatusFilter === 'passed' && effectiveStatus !== 'passed') return false;
      if (scStatusFilter === 'failed' && effectiveStatus !== 'failed') return false;
      if (scStatusFilter === 'untested' && effectiveStatus !== null) return false;
      if (scCategoryFilter !== 'all' && op.category !== scCategoryFilter) return false;
      if (!q) return true;
      return (
        op.name.toLowerCase().includes(q) ||
        String(op.description || '').toLowerCase().includes(q) ||
        op.category.toLowerCase().includes(q) ||
        op.id.toLowerCase().includes(q)
      );
    });
  }, [selectedEndpointGroup, endpointResultsMap, scStatusFilter, scCategoryFilter, scSearch]);

  const scTotalPages = Math.max(1, Math.ceil(filteredScenarios.length / scPageSize));
  const pagedScenarios = useMemo(() => {
    const start = (scPage - 1) * scPageSize;
    return filteredScenarios.slice(start, start + scPageSize);
  }, [filteredScenarios, scPage, scPageSize]);

  // Overall coverage counts
  const totalPassedOps = scenarios.filter((s) => s.lastStatus === 'passed').length;
  const totalFailedOps = scenarios.filter((s) => s.lastStatus === 'failed').length;

  return (
    <div className="flex flex-col lg:flex-row gap-4 items-start">
      {/* ── LEFT SIDEBAR RAIL (Master Navigation) ── */}
      <aside className="w-full lg:w-[275px] xl:w-[300px] shrink-0 space-y-3 lg:sticky lg:top-4">
        {/* Card 1: Endpoint Overview */}
        <div className="panel p-2.5 space-y-1.5">
          <div className="px-2 py-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
            Endpoint Overview
          </div>
          <button
            type="button"
            onClick={() => setSelectedEndpointId(null)}
            className={`w-full px-3 py-2.5 rounded-lg flex items-center justify-between gap-2 text-xs transition-colors border ${
              selectedEndpointId === null
                ? 'bg-sky-500/12 border-sky-500/35 text-sky-200 font-semibold border-l-2 border-l-sky-400'
                : 'bg-transparent border-transparent text-slate-300 hover:bg-white/[0.04]'
            }`}
          >
            <span className="flex items-center gap-2">
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              <span>All Endpoints Overview</span>
            </span>
            <span className="text-[11px] font-mono text-slate-400">
              {endpoints.length}
            </span>
          </button>
        </div>

        {/* Card 2: Controllers & Endpoints Tree */}
        <div className="panel p-2.5 space-y-2.5">
          <div className="px-2 pt-0.5 flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 truncate">
              Controllers ({filteredControllers.length})
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {filteredControllers.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const allCollapsed = filteredControllers.every((c) =>
                      Boolean(collapsedControllers[c.name])
                    );
                    if (allCollapsed) {
                      setCollapsedControllers({});
                    } else {
                      const next: Record<string, boolean> = {};
                      for (const c of hierarchy) {
                        next[c.name] = true;
                      }
                      setCollapsedControllers(next);
                      setExpandedTreeEndpoints({});
                    }
                  }}
                  title="Collapse or expand all controllers"
                  className="text-[10px] font-mono text-slate-400 hover:text-sky-300 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06]"
                >
                  {filteredControllers.every((c) => Boolean(collapsedControllers[c.name])) ? (
                    <>
                      <ChevronsUpDown className="h-3 w-3" /> Expand All
                    </>
                  ) : (
                    <>
                      <ChevronsDownUp className="h-3 w-3" /> Collapse All
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenAddModal}
                className="text-[11px] text-sky-400 hover:text-sky-300 font-medium inline-flex items-center gap-1"
              >
                <Plus className="h-3 w-3" /> Add
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={sidebarSearch}
              onChange={(e) => {
                setSidebarSearch(e.target.value);
                setOverviewPage(1);
              }}
              placeholder="Filter endpoints..."
              className="input-field pl-8 py-1.5 text-xs font-mono"
            />
          </div>

          <div className="flex items-center gap-1 flex-wrap">
            {['ALL', 'GET', 'POST', 'PUT', 'DELETE'].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setSidebarMethod(m);
                  setOverviewPage(1);
                }}
                className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                  sidebarMethod === m
                    ? 'bg-sky-500/20 border-sky-500/40 text-sky-200'
                    : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:text-slate-200'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="space-y-1.5 max-h-[calc(100vh-280px)] min-h-[380px] overflow-y-auto pr-0.5">
            {filteredControllers.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                No matching endpoints.
              </div>
            ) : (
              filteredControllers.map((ctrl) => {
                const isCollapsed = Boolean(collapsedControllers[ctrl.name]);
                return (
                  <div key={ctrl.name} className="rounded-lg border border-white/[0.06] bg-black/20 overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedControllers((prev) => ({ ...prev, [ctrl.name]: !prev[ctrl.name] }))
                      }
                      className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                        )}
                        <span className="text-xs font-semibold text-slate-200 truncate">
                          {ctrl.name}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {ctrl.endpoints.length}
                      </span>
                    </button>

                    {!isCollapsed && (
                      <div className="divide-y divide-white/[0.04] border-t border-white/[0.05]">
                        {ctrl.endpoints.map((ep) => {
                          const isSelected = selectedEndpointId === ep.endpointId;
                          const isTreeExpanded = Boolean(expandedTreeEndpoints[ep.endpointId]);
                          const hasOps = Array.isArray(ep.operations) && ep.operations.length > 0;
                          return (
                            <div key={ep.endpointId}>
                              <div
                                className={`flex items-stretch transition-colors ${
                                  isSelected
                                    ? 'bg-sky-500/12 border-l-2 border-l-sky-400'
                                    : 'hover:bg-white/[0.03]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (hasOps) {
                                      setExpandedTreeEndpoints((prev) => ({
                                        ...prev,
                                        [ep.endpointId]: !prev[ep.endpointId],
                                      }));
                                    }
                                  }}
                                  disabled={!hasOps}
                                  title={
                                    hasOps
                                      ? isTreeExpanded
                                        ? 'Collapse scenarios'
                                        : `Expand ${ep.operations.length} scenarios`
                                      : 'No scenarios'
                                  }
                                  className="pl-2 pr-1 py-2 text-slate-500 hover:text-sky-300 disabled:opacity-25 flex items-start pt-2.5 shrink-0"
                                >
                                  {isTreeExpanded ? (
                                    <ChevronDown className="h-3 w-3 text-sky-400" />
                                  ) : (
                                    <ChevronRight className="h-3 w-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSelectEndpointRow(ep.endpointId)}
                                  className="flex-1 min-w-0 pr-2.5 py-2 text-left flex flex-col gap-1"
                                >
                                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono border shrink-0 ${getMethodBadgeClass(ep.method)}`}
                                      >
                                        {ep.method}
                                      </span>
                                      <span className="text-[11px] font-mono text-slate-200 truncate">
                                        {ep.path}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-500">
                                    <span className="truncate">{ep.summary || ctrl.name}</span>
                                    <div className="flex items-center gap-1 shrink-0">
                                      {ep.passedCount > 0 && (
                                        <span className="px-1 rounded bg-emerald-500/15 text-emerald-300">
                                          {ep.passedCount}✓
                                        </span>
                                      )}
                                      {ep.failedCount > 0 && (
                                        <span className="px-1 rounded bg-rose-500/15 text-rose-300">
                                          {ep.failedCount}✗
                                        </span>
                                      )}
                                      {ep.passedCount === 0 && ep.failedCount === 0 && (
                                        <span className="px-1 rounded bg-slate-800 text-slate-400">
                                          {ep.totalOperations} ops
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </button>
                              </div>

                              {/* Level 3: Nested Scenarios under Endpoint */}
                              {isTreeExpanded && hasOps && (
                                <div className="ml-3.5 pl-2 pr-1.5 py-1 border-l border-slate-700/70 bg-black/25 space-y-0.5">
                                  {ep.operations.map((op) => {
                                    const opSelected = isSelected && expandedScenarioId === op.id;
                                    const opStatus =
                                      (isSelected ? endpointResultsMap[op.id]?.status : null) ||
                                      op.lastStatus ||
                                      null;
                                    const epFullGroup = {
                                      ...ep,
                                      controllerName: ctrl.name,
                                      precedenceInfo: ctrl.precedence,
                                      orderIndex: ctrl.orderIndex,
                                    };
                                    return (
                                      <div
                                        key={op.id}
                                        className={`group flex items-center justify-between gap-1 px-1.5 py-1 rounded text-[11px] transition-colors ${
                                          opSelected
                                            ? 'bg-sky-500/18 text-sky-200'
                                            : 'text-slate-300 hover:bg-white/[0.04]'
                                        }`}
                                      >
                                        <button
                                          type="button"
                                          onClick={() => handleSelectSidebarScenario(ep, op.id)}
                                          className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                                        >
                                          <span
                                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                              opStatus === 'passed'
                                                ? 'bg-emerald-400'
                                                : opStatus === 'failed'
                                                  ? 'bg-rose-400'
                                                  : 'bg-slate-500'
                                            }`}
                                          />
                                          <span className="text-[9px] font-mono uppercase text-slate-500 shrink-0">
                                            {op.category.slice(0, 3)}
                                          </span>
                                          <span className="truncate">{op.name}</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleSelectSidebarScenario(ep, op.id);
                                            setDetailsModalContext({ op, endpointGroup: epFullGroup });
                                          }}
                                          title="Open Details Popup"
                                          className="opacity-60 group-hover:opacity-100 p-0.5 rounded hover:bg-sky-500/20 text-slate-400 hover:text-sky-300 shrink-0"
                                        >
                                          <Eye className="h-3 w-3" />
                                        </button>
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
              })
            )}
          </div>
        </div>
      </aside>

      {/* ── RIGHT MAIN PANE ── */}
      <div className="flex-1 w-full min-w-0 space-y-4">
        {refineFeedback && (
          <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/25 text-xs font-mono text-sky-200 flex items-center justify-between gap-2">
            <span>{refineFeedback}</span>
            {onDismissRefineFeedback && (
              <button onClick={onDismissRefineFeedback} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {/* ── VIEW A: OVERVIEW MODE (No Endpoint Selected) ── */}
        {!selectedEndpointGroup ? (
          <>
            {/* 3-Column Overview Summary Card */}
            <div className="panel p-5 grid grid-cols-1 md:grid-cols-3 gap-4 divide-y md:divide-y-0 md:divide-x divide-slate-800/80">
              <div className="space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Controllers &amp; Endpoints
                </div>
                <div className="text-lg font-bold text-white flex items-center gap-2">
                  <Layers className="h-4 w-4 text-sky-400" />
                  <span>{hierarchy.length} Controllers · {endpoints.length} Endpoints</span>
                </div>
                <div className="text-xs text-slate-400">
                  Select any endpoint on the left or below to inspect &amp; run its scenarios.
                </div>
              </div>

              <div className="pt-3 md:pt-0 md:pl-5 space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Scenarios Coverage
                </div>
                <div className="text-lg font-bold font-mono text-white flex flex-wrap items-center gap-2">
                  <span className="whitespace-nowrap">{scenarios.length} ops</span>
                  {totalPassedOps > 0 && (
                    <span className="text-xs px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 whitespace-nowrap">
                      {totalPassedOps} passed
                    </span>
                  )}
                  {totalFailedOps > 0 && (
                    <span className="text-xs px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/25 whitespace-nowrap">
                      {totalFailedOps} failed
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-400">
                  {latestRun ? `Latest Run: ${latestRun.status} (${latestRun.passed}/${latestRun.totalScenarios})` : 'No runs executed yet'}
                </div>
              </div>

              <div className="pt-3 md:pt-0 md:pl-5 flex flex-col justify-between gap-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                  Quick Actions
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onAutoRefine && (
                    <button
                      type="button"
                      onClick={onAutoRefine}
                      disabled={isRefining}
                      className="btn btn-secondary text-xs py-1.5 px-3 disabled:opacity-50"
                    >
                      <Wand2 className={`h-3.5 w-3.5 ${isRefining ? 'animate-spin' : ''}`} />
                      {isRefining ? 'Refining...' : 'Auto-Refine'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenAddModal}
                    className="btn btn-secondary text-xs py-1.5 px-3"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Endpoint
                  </button>
                  {onAddScenario && (
                    <button
                      type="button"
                      onClick={() => onAddScenario(undefined)}
                      className="btn btn-primary text-xs py-1.5 px-3"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Scenario
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Endpoints Directory Table Card */}
            <div className="panel overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-semibold text-slate-200 uppercase tracking-wider font-mono">
                  Endpoints Directory ({filteredOverviewEndpoints.length})
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { val: 'ALL' as const, label: 'All Tiers' },
                    { val: 1 as const, label: 'P1 Auth' },
                    { val: 2 as const, label: 'P2 Config' },
                    { val: 3 as const, label: 'P3 Master' },
                    { val: 4 as const, label: 'P4 Ops' },
                    { val: 5 as const, label: 'P5 Audit' },
                  ].map((t) => (
                    <button
                      key={String(t.val)}
                      type="button"
                      onClick={() => {
                        setTierFilter(t.val);
                        setOverviewPage(1);
                      }}
                      className={`filter-pill font-mono ${
                        tierFilter === t.val ? 'filter-pill-active' : 'filter-pill-inactive'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {filteredOverviewEndpoints.length === 0 ? (
                <div className="p-12 text-center text-xs text-slate-400">
                  {endpoints.length === 0
                    ? 'No endpoints registered yet. Click "Auto-Scan" in the header or "Add Endpoint".'
                    : 'No endpoints match your current filters.'}
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-black/30 text-[11px] font-mono uppercase text-slate-400 border-b border-slate-800/80">
                        <tr>
                          <th className="text-left px-3 py-2.5">Controller</th>
                          <th className="text-left px-3 py-2.5">Endpoint</th>
                          <th className="text-left px-3 py-2.5">Access</th>
                          <th className="text-left px-3 py-2.5">Scenarios &amp; Status</th>
                          <th className="text-right px-3 py-2.5">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {pagedOverviewEndpoints.map((ep) => (
                          <tr
                            key={ep.endpointId}
                            onClick={() => handleSelectEndpointRow(ep.endpointId)}
                            className="hover:bg-white/[0.03] transition-colors cursor-pointer"
                          >
                            <td className="px-3 py-3 whitespace-nowrap">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border mr-1.5 ${getPrecedenceBadgeClass(ep.precedenceInfo.rank)}`}
                              >
                                {ep.precedenceInfo.code}
                              </span>
                              <span className="text-slate-200 font-medium">{ep.controllerName}</span>
                            </td>
                            <td className="px-3 py-3 min-w-[180px] max-w-[260px]">
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono border shrink-0 ${getMethodBadgeClass(ep.method)}`}
                                >
                                  {ep.method}
                                </span>
                                <code className="font-mono text-slate-100 truncate">{ep.path}</code>
                              </div>
                              {ep.summary && (
                                <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[240px]">
                                  {ep.summary}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap">
                              {ep.authRequired ? (
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                                  Auth
                                </span>
                              ) : (
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                                  Public
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-3 whitespace-nowrap font-mono">
                              <div className="flex items-center gap-1">
                                <span className="px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.07] text-slate-200 text-[11px]">
                                  {ep.totalOperations} ops
                                </span>
                                {ep.passedCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px]">
                                    {ep.passedCount}✓
                                  </span>
                                )}
                                {ep.failedCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 text-[11px]">
                                    {ep.failedCount}✗
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              className="px-3 py-3 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => onTestEndpoint(ep.raw)}
                                  disabled={testingEndpointId === ep.endpointId}
                                  title="Run all scenarios for this endpoint"
                                  className="p-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-emerald-300 disabled:opacity-50"
                                >
                                  <Play className={`h-3.5 w-3.5 fill-current ${testingEndpointId === ep.endpointId ? 'animate-spin' : ''}`} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onProbeEndpoint(ep.raw)}
                                  disabled={probingEndpointId === ep.endpointId}
                                  title="Probe endpoint validations"
                                  className="p-1.5 rounded-lg bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-slate-300 disabled:opacity-50"
                                >
                                  <Radar className={`h-3.5 w-3.5 ${probingEndpointId === ep.endpointId ? 'animate-spin text-sky-400' : ''}`} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSelectEndpointRow(ep.endpointId)}
                                  title="Open Scenarios & Audit Trail"
                                  className="px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-200 text-[11px] font-medium inline-flex items-center gap-1"
                                >
                                  <span>Scenarios</span>
                                  <span className="font-mono text-[10px] px-1 rounded bg-sky-500/25">{ep.totalOperations}</span>
                                </button>
                                {onDeleteEndpoint && (
                                  <button
                                    type="button"
                                    onClick={() => onDeleteEndpoint(ep.raw)}
                                    title="Delete endpoint"
                                    className="p-1.5 rounded-lg hover:bg-rose-500/15 text-slate-500 hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination Footer */}
                  <div className="px-4 py-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <span>
                      Showing {(overviewPage - 1) * overviewPageSize + 1}–
                      {Math.min(overviewPage * overviewPageSize, filteredOverviewEndpoints.length)} of{' '}
                      {filteredOverviewEndpoints.length}
                    </span>
                    <div className="flex items-center gap-2">
                      <select
                        value={overviewPageSize}
                        onChange={(e) => {
                          setOverviewPageSize(Number(e.target.value));
                          setOverviewPage(1);
                        }}
                        className="bg-[#0B1221] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
                      >
                        <option value={10}>10</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                      </select>
                      <button
                        type="button"
                        disabled={overviewPage <= 1}
                        onClick={() => setOverviewPage((p) => Math.max(1, p - 1))}
                        className="p-1.5 rounded border border-slate-700 hover:bg-slate-800 disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span className="font-mono px-2">
                        {overviewPage} / {overviewTotalPages}
                      </span>
                      <button
                        type="button"
                        disabled={overviewPage >= overviewTotalPages}
                        onClick={() => setOverviewPage((p) => Math.min(overviewTotalPages, p + 1))}
                        className="p-1.5 rounded border border-slate-700 hover:bg-slate-800 disabled:opacity-40"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        ) : (
          /* ── VIEW B: SELECTED ENDPOINT SCENARIOS & EXECUTION AUDIT TRAIL ── */
          <div className="space-y-4">
            {/* Endpoint Detail Header */}
            <div className="panel p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 text-slate-400 font-mono flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSelectedEndpointId(null)}
                    className="hover:text-sky-300 transition-colors"
                  >
                    Endpoints Overview
                  </button>
                  <span>&rsaquo;</span>
                  <span>{selectedEndpointGroup.controllerName}</span>
                  <span>&rsaquo;</span>
                  <span className="text-slate-200 font-semibold">
                    {selectedEndpointGroup.method} {selectedEndpointGroup.path}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEndpointId(null)}
                  className="btn btn-secondary text-xs py-1 px-2.5"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Overview
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2.5 py-0.5 rounded-md text-xs font-bold font-mono border ${getMethodBadgeClass(selectedEndpointGroup.method)}`}
                    >
                      {selectedEndpointGroup.method}
                    </span>
                    <code className="text-sm font-bold font-mono text-white break-all">
                      {selectedEndpointGroup.path}
                    </code>
                    {selectedEndpointGroup.authRequired ? (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/20">
                        Auth Required
                      </span>
                    ) : (
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                        Public
                      </span>
                    )}
                  </div>
                  {selectedEndpointGroup.summary && (
                    <p className="text-xs text-slate-400">{selectedEndpointGroup.summary}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onTestEndpoint(selectedEndpointGroup.raw)}
                    disabled={testingEndpointId === selectedEndpointGroup.endpointId}
                    className="btn btn-primary text-xs py-1.5 px-3 disabled:opacity-50"
                  >
                    <Play
                      className={`h-3.5 w-3.5 fill-current ${
                        testingEndpointId === selectedEndpointGroup.endpointId ? 'animate-spin' : ''
                      }`}
                    />
                    Run All ({selectedEndpointGroup.totalOperations})
                  </button>
                  <button
                    type="button"
                    onClick={() => onProbeEndpoint(selectedEndpointGroup.raw)}
                    disabled={probingEndpointId === selectedEndpointGroup.endpointId}
                    className="btn btn-secondary text-xs py-1.5 px-3 disabled:opacity-50"
                  >
                    <Radar
                      className={`h-3.5 w-3.5 ${
                        probingEndpointId === selectedEndpointGroup.endpointId ? 'animate-spin text-sky-400' : ''
                      }`}
                    />
                    Probe
                  </button>
                  {onAutoRefine && (
                    <button
                      type="button"
                      onClick={onAutoRefine}
                      disabled={isRefining}
                      className="btn btn-secondary text-xs py-1.5 px-3 disabled:opacity-50"
                    >
                      <Wand2 className={`h-3.5 w-3.5 ${isRefining ? 'animate-spin' : ''}`} />
                      Auto-Refine
                    </button>
                  )}
                  {onAddScenario && (
                    <button
                      type="button"
                      onClick={() => onAddScenario(selectedEndpointGroup.raw)}
                      className="btn btn-secondary text-xs py-1.5 px-3"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Scenario
                    </button>
                  )}
                  {onDeleteEndpoint && (
                    <button
                      type="button"
                      onClick={() => onDeleteEndpoint(selectedEndpointGroup.raw)}
                      title="Delete endpoint"
                      className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Detail Sub-Tabs */}
              <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setDetailSubTab('scenarios')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    detailSubTab === 'scenarios'
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                      : 'bg-white/[0.02] text-slate-400 border border-white/[0.06] hover:text-slate-200'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Scenarios &amp; Audit Trail ({selectedEndpointGroup.totalOperations})
                </button>
                <button
                  type="button"
                  onClick={() => setDetailSubTab('schema')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                    detailSubTab === 'schema'
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                      : 'bg-white/[0.02] text-slate-400 border border-white/[0.06] hover:text-slate-200'
                  }`}
                >
                  <Database className="h-3.5 w-3.5" />
                  Fields &amp; Validations ({endpointFields.length || selectedEndpointGroup.fieldCount})
                </button>
              </div>
            </div>

            {detailSubTab === 'scenarios' ? (
              <>
                {/* Segmented Filter Bar (Nawras-style compact bar) */}
                <div className="panel px-4 py-3 flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-mono text-slate-400">Status:</span>
                    <div className="inline-flex rounded-lg border border-slate-700/80 bg-black/30 p-0.5">
                      {[
                        { id: 'all', label: 'All' },
                        { id: 'failed', label: 'Failures' },
                        { id: 'passed', label: 'Success' },
                        { id: 'untested', label: 'Untested' },
                      ].map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            setScStatusFilter(st.id as any);
                            setScPage(1);
                          }}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                            scStatusFilter === st.id
                              ? 'bg-sky-500/25 text-sky-200'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-mono text-slate-400">Category:</span>
                    <div className="inline-flex rounded-lg border border-slate-700/80 bg-black/30 p-0.5 flex-wrap">
                      {['all', 'happy', 'validation', 'security', 'edge', 'business'].map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setScCategoryFilter(cat);
                            setScPage(1);
                          }}
                          className={`px-2 py-1 rounded-md text-[11px] font-mono uppercase transition-colors ${
                            scCategoryFilter === cat
                              ? 'bg-sky-500/25 text-sky-200'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={scSearch}
                      onChange={(e) => {
                        setScSearch(e.target.value);
                        setScPage(1);
                      }}
                      placeholder="Search scenarios..."
                      className="input-field pl-8 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>

                {/* Scenarios Audit Trail Table */}
                <div className="panel overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-mono font-semibold uppercase tracking-wider text-slate-300">
                      <Database className="h-3.5 w-3.5 text-sky-400" />
                      Scenarios Execution Trail ({filteredScenarios.length})
                    </div>
                    {loadingResults && (
                      <span className="text-[11px] font-mono text-slate-400">Loading latest attempts...</span>
                    )}
                  </div>

                  {filteredScenarios.length === 0 ? (
                    <div className="p-10 text-center text-xs text-slate-400 space-y-2">
                      <p>No scenarios match your current filters for this endpoint.</p>
                      {onAddScenario && (
                        <button
                          type="button"
                          onClick={() => onAddScenario(selectedEndpointGroup.raw)}
                          className="btn btn-primary text-xs mx-auto"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add Scenario
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <div className="divide-y divide-slate-800/70">
                        <div className="hidden sm:grid grid-cols-12 gap-2 px-4 py-2 bg-black/30 text-[10px] font-mono uppercase text-slate-400">
                          <div className="col-span-5">Scenario</div>
                          <div className="col-span-2">State</div>
                          <div className="col-span-3">Last Attempt</div>
                          <div className="col-span-2 text-right">Actions</div>
                        </div>

                        {pagedScenarios.map((op) => {
                          const sc = op.raw;
                          const liveRes = endpointResultsMap[op.id];
                          const effectiveStatus = liveRes?.status || op.lastStatus || null;
                          const isExpanded = expandedScenarioId === op.id;
                          const reqData = liveRes?.requestData || liveRes?.request || sc.request;
                          const respData = liveRes?.responseData || liveRes?.response || null;
                          const assertions = Array.isArray(liveRes?.assertionsData || liveRes?.assertions)
                            ? liveRes?.assertionsData || liveRes?.assertions
                            : [];
                          const statusCode = respData?.statusCode;
                          const durationMs = liveRes?.duration;
                          const prodKeys = Object.keys(op.producesState || {});

                          return (
                            <div
                              key={op.id}
                              className={sc.enabled === false ? 'opacity-55' : ''}
                            >
                              {/* Row Header */}
                              <div
                                onClick={() =>
                                  setExpandedScenarioId((prev) => (prev === op.id ? null : op.id))
                                }
                                className="px-4 py-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center hover:bg-white/[0.03] cursor-pointer transition-colors"
                              >
                                {/* Col 1: Scenario Name + Metadata */}
                                <div className="sm:col-span-5 flex items-start gap-2.5 min-w-0">
                                  <span className="mt-0.5 text-slate-400 shrink-0">
                                    {isExpanded ? (
                                      <ChevronDown className="h-4 w-4 text-sky-400" />
                                    ) : (
                                      <ChevronRight className="h-4 w-4" />
                                    )}
                                  </span>
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span
                                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono border shrink-0 ${getCategoryBadgeClass(op.category)}`}
                                      >
                                        {op.category}
                                      </span>
                                      <span className="text-xs font-semibold text-white truncate">
                                        {op.name}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 text-[10px] font-mono text-slate-500 flex-wrap">
                                      <span>#{op.executionOrder} · {op.id.slice(0, 12)}</span>
                                      {sc.request?.persona && sc.request.persona !== 'default' && (
                                        <span className="px-1.5 py-0.2 rounded bg-indigo-500/15 text-indigo-300">
                                          {sc.request.persona}
                                        </span>
                                      )}
                                      {op.dependsOn.length > 0 && (
                                        <span className="inline-flex items-center gap-0.5 text-slate-400">
                                          <Link2 className="h-2.5 w-2.5" /> {op.dependsOn.length} dep
                                        </span>
                                      )}
                                      {prodKeys.length > 0 && (
                                        <span className="inline-flex items-center gap-0.5 text-emerald-400/80">
                                          <ArrowRight className="h-2.5 w-2.5" /> {prodKeys.join(', ')}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Col 2: State */}
                                <div className="sm:col-span-2 flex items-center">
                                  {sc.enabled === false ? (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-400 border border-slate-700">
                                      Disabled
                                    </span>
                                  ) : effectiveStatus === 'passed' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                                      <CheckCircle2 className="h-3 w-3" /> Passed
                                    </span>
                                  ) : effectiveStatus === 'failed' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-500/15 text-rose-300 border border-rose-500/25">
                                      <XCircle className="h-3 w-3" /> Failed
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800/80 text-slate-400 border border-slate-700/70">
                                      Untested
                                    </span>
                                  )}
                                </div>

                                {/* Col 3: Last Attempt */}
                                <div className="sm:col-span-3 text-[11px] font-mono text-slate-400 space-y-0.5">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    {statusCode ? (
                                      <span
                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                          statusCode >= 200 && statusCode < 300
                                            ? 'bg-emerald-500/15 text-emerald-300'
                                            : statusCode >= 500
                                              ? 'bg-rose-500/15 text-rose-300'
                                              : 'bg-amber-500/15 text-amber-300'
                                        }`}
                                      >
                                        HTTP {statusCode}
                                      </span>
                                    ) : (
                                      <span className="text-slate-500">
                                        Expect {sc.expected?.statusCode || sc.expected?.statusCodeRange?.join('-') || 200}
                                      </span>
                                    )}
                                    {durationMs !== undefined && (
                                      <span className="inline-flex items-center gap-0.5 text-slate-300">
                                        <Clock className="h-3 w-3 text-slate-500" /> {durationMs}ms
                                      </span>
                                    )}
                                  </div>
                                  {liveRes?.createdAt && (
                                    <div className="text-[10px] text-slate-500">
                                      {new Date(liveRes.createdAt).toLocaleString()}
                                    </div>
                                  )}
                                </div>

                                {/* Col 4: Row Actions */}
                                <div
                                  className="sm:col-span-2 flex items-center justify-end gap-1 flex-wrap"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {onRunSingleScenario && (
                                    <button
                                      type="button"
                                      onClick={() => onRunSingleScenario(sc)}
                                      disabled={runningSingleScenarioId === sc.id}
                                      title="Run Single Scenario"
                                      className="p-1.5 rounded bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-emerald-300 disabled:opacity-50"
                                    >
                                      <Play
                                        className={`h-3 w-3 fill-current ${
                                          runningSingleScenarioId === sc.id ? 'animate-spin' : ''
                                        }`}
                                      />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDetailsModalContext({
                                        op,
                                        endpointGroup: selectedEndpointGroup,
                                      })
                                    }
                                    title="Open Details Popup (Request, Response & Assertions)"
                                    className="px-2 py-1 rounded bg-sky-500/12 hover:bg-sky-500/22 border border-sky-500/30 text-sky-200 text-[10px] font-mono font-semibold inline-flex items-center gap-1"
                                  >
                                    <Eye className="h-3 w-3" />
                                    <span>Details</span>
                                  </button>
                                  {onEditScenario && (
                                    <button
                                      type="button"
                                      onClick={() => onEditScenario(sc)}
                                      title="Edit Scenario"
                                      className="p-1.5 rounded bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-slate-300"
                                    >
                                      <Pencil className="h-3 w-3" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyText(
                                        `curl_${sc.id}`,
                                        buildCurlCommand({
                                          method: sc.request?.method || selectedEndpointGroup.method,
                                          baseUrl,
                                          path: sc.request?.path || selectedEndpointGroup.path,
                                          headers: sc.request?.headers,
                                          query: sc.request?.query,
                                          body: sc.request?.body,
                                        })
                                      )
                                    }
                                    title="Copy cURL"
                                    className="p-1.5 rounded bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.07] text-slate-400 hover:text-white"
                                  >
                                    {copiedKey === `curl_${sc.id}` ? (
                                      <Check className="h-3 w-3 text-emerald-400" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                  </button>
                                  {onToggleScenario && (
                                    <button
                                      type="button"
                                      onClick={() => onToggleScenario(sc)}
                                      title={sc.enabled === false ? 'Enable Scenario' : 'Disable Scenario'}
                                      className={`p-1.5 rounded border ${
                                        sc.enabled === false
                                          ? 'bg-slate-900 border-slate-800 text-slate-600'
                                          : 'bg-white/[0.03] border-white/[0.07] text-emerald-400/80'
                                      }`}
                                    >
                                      <Power className="h-3 w-3" />
                                    </button>
                                  )}
                                  {onDeleteScenario && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteScenario(sc)}
                                      title="Delete Scenario"
                                      className="p-1.5 rounded bg-white/[0.03] hover:bg-rose-500/15 border border-white/[0.07] text-slate-400 hover:text-rose-300"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* ── EXPANDED DRAWER: Attempts History (Split JSON + Assertions Breakdown) ── */}
                              {isExpanded && (
                                <div className="px-4 pb-4 pt-2 bg-black/35 border-t border-slate-800/70 space-y-3">
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                                      <Clock className="h-3.5 w-3.5 text-sky-400" />
                                      Attempt Details &amp; Payloads
                                    </span>
                                    {op.description && (
                                      <span className="text-[11px] text-slate-400 truncate max-w-xl">
                                        {op.description}
                                      </span>
                                    )}
                                  </div>

                                  {/* Side-by-Side Tabbed Request & Response Inspectors */}
                                  <RequestResponseInspector
                                    itemKey={op.id}
                                    method={selectedEndpointGroup.method}
                                    path={selectedEndpointGroup.path}
                                    baseUrl={baseUrl}
                                    reqData={reqData}
                                    respData={respData}
                                    expected={sc.expected}
                                    reqTab={reqTabByScenario[op.id]}
                                    respTab={respTabByScenario[op.id]}
                                    onReqTabChange={(tab) =>
                                      setReqTabByScenario((prev) => ({ ...prev, [op.id]: tab }))
                                    }
                                    onRespTabChange={(tab) =>
                                      setRespTabByScenario((prev) => ({ ...prev, [op.id]: tab }))
                                    }
                                    copiedKey={copiedKey}
                                    onCopy={handleCopyText}
                                    onRunScenario={
                                      onRunSingleScenario ? () => onRunSingleScenario(sc) : undefined
                                    }
                                    isRunning={runningSingleScenarioId === sc.id}
                                  />

                                  {/* Last Attempt & Assertions Breakdown Card */}
                                  {(() => {
                                    const historyAttempts =
                                      scenarioHistoryMap[op.id]?.length > 0
                                        ? scenarioHistoryMap[op.id]
                                        : liveRes
                                          ? [liveRes]
                                          : [];
                                    const latestAttempt = historyAttempts[0] || liveRes || null;
                                    const attemptStatus = latestAttempt?.status || effectiveStatus;
                                    const attemptAssertions = Array.isArray(
                                      latestAttempt?.assertionsData || latestAttempt?.assertions
                                    )
                                      ? latestAttempt?.assertionsData || latestAttempt?.assertions
                                      : assertions;
                                    const attemptReqData =
                                      latestAttempt?.requestData || latestAttempt?.request || reqData;
                                    const attemptRespData =
                                      latestAttempt?.responseData || latestAttempt?.response || respData;
                                    const attemptStatusCode = attemptRespData?.statusCode ?? statusCode;
                                    const previousAttempts = historyAttempts.slice(1);

                                    return (
                                      <div className="rounded-lg border border-slate-800 bg-[#090E1A] p-3 space-y-2.5">
                                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                          <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-semibold text-slate-100">
                                              {latestAttempt
                                                ? 'Latest Run Attempt'
                                                : 'Configured Assertions (Not Executed Yet)'}
                                            </span>
                                            {attemptStatus && (
                                              <span
                                                className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                                                  attemptStatus === 'passed'
                                                    ? 'bg-emerald-500/15 text-emerald-300'
                                                    : 'bg-rose-500/15 text-rose-300'
                                                }`}
                                              >
                                                {attemptStatus}
                                              </span>
                                            )}
                                            {attemptStatusCode && (
                                              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-200">
                                                HTTP {attemptStatusCode}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-3 flex-wrap">
                                            {latestAttempt && (
                                              <span className="text-[11px] font-mono text-slate-400">
                                                Duration: {latestAttempt.duration ?? 0}ms · Assertions:{' '}
                                                {latestAttempt.assertionsPassed ?? 0} passed /{' '}
                                                {latestAttempt.assertionsFailed ?? 0} failed
                                              </span>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() =>
                                                setDetailsModalContext({
                                                  op,
                                                  endpointGroup: selectedEndpointGroup,
                                                  attempt: latestAttempt
                                                    ? {
                                                        ...latestAttempt,
                                                        requestData: attemptReqData,
                                                        responseData: attemptRespData,
                                                      }
                                                    : undefined,
                                                })
                                              }
                                              className="px-2.5 py-1 rounded-md bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-[11px] font-mono font-semibold inline-flex items-center gap-1.5 transition-colors"
                                            >
                                              <Eye className="h-3.5 w-3.5" />
                                              Details
                                            </button>
                                          </div>
                                        </div>

                                        {latestAttempt?.errorData?.message && (
                                          <div className="p-2 rounded bg-rose-500/10 border border-rose-500/25 text-xs font-mono text-rose-200">
                                            {latestAttempt.errorData.message}
                                          </div>
                                        )}

                                        {attemptAssertions.length > 0 ? (
                                          <div className="overflow-x-auto rounded border border-slate-800">
                                            <table className="w-full text-[11px]">
                                              <thead className="bg-black/40 text-slate-400 font-mono uppercase text-[10px]">
                                                <tr>
                                                  <th className="text-left px-3 py-1.5">Type</th>
                                                  <th className="text-left px-3 py-1.5">Description</th>
                                                  <th className="text-left px-3 py-1.5">Expected</th>
                                                  <th className="text-left px-3 py-1.5">Actual</th>
                                                  <th className="text-right px-3 py-1.5">Status</th>
                                                </tr>
                                              </thead>
                                              <tbody className="divide-y divide-slate-800/60">
                                                {attemptAssertions.map((a: any, idx: number) => (
                                                  <tr key={idx}>
                                                    <td className="px-3 py-1.5 font-mono text-sky-300">{a.type}</td>
                                                    <td className="px-3 py-1.5 text-slate-200">
                                                      {a.description || a.message || '—'}
                                                    </td>
                                                    <td className="px-3 py-1.5 font-mono text-slate-300">
                                                      {a.expected !== undefined ? String(a.expected) : '—'}
                                                    </td>
                                                    <td className="px-3 py-1.5 font-mono text-slate-300">
                                                      {a.actual !== undefined ? String(a.actual) : '—'}
                                                    </td>
                                                    <td className="px-3 py-1.5 text-right">
                                                      <span
                                                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                                                          a.passed
                                                            ? 'bg-emerald-500/15 text-emerald-300'
                                                            : 'bg-rose-500/15 text-rose-300'
                                                        }`}
                                                      >
                                                        {a.passed ? 'PASS' : 'FAIL'}
                                                      </span>
                                                    </td>
                                                  </tr>
                                                ))}
                                              </tbody>
                                            </table>
                                          </div>
                                        ) : (
                                          <div className="text-[11px] font-mono text-slate-400">
                                            Expected HTTP:{' '}
                                            {sc.expected?.statusCode ||
                                              sc.expected?.statusCodes?.join(', ') ||
                                              sc.expected?.statusCodeRange?.join('-') ||
                                              200}
                                            {Array.isArray(sc.expected?.fieldTypes) && sc.expected.fieldTypes.length > 0
                                              ? ` · ${sc.expected.fieldTypes.length} fieldType checks`
                                              : ''}
                                            {Array.isArray(sc.expected?.expressions) && sc.expected.expressions.length > 0
                                              ? ` · ${sc.expected.expressions.length} expression rules`
                                              : ''}
                                          </div>
                                        )}

                                        {/* Previous Execution Attempts History */}
                                        {previousAttempts.length > 0 && (
                                          <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
                                            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                                              Previous Attempts ({previousAttempts.length})
                                            </div>
                                            <div className="divide-y divide-slate-800/60 rounded border border-slate-800/80 bg-black/25">
                                              {previousAttempts.map((pastRes: any, pIdx: number) => {
                                                const pastCode = pastRes?.responseData?.statusCode;
                                                const attemptNo = previousAttempts.length - pIdx;
                                                return (
                                                  <div
                                                    key={pastRes.id || pIdx}
                                                    className="px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono hover:bg-white/[0.02]"
                                                  >
                                                    <div className="flex items-center gap-2 flex-wrap">
                                                      <span className="text-slate-500">#{attemptNo}</span>
                                                      <span
                                                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                          pastRes.status === 'passed'
                                                            ? 'bg-emerald-500/15 text-emerald-300'
                                                            : 'bg-rose-500/15 text-rose-300'
                                                        }`}
                                                      >
                                                        {pastRes.status}
                                                      </span>
                                                      {pastCode && (
                                                        <span className="text-slate-300">HTTP {pastCode}</span>
                                                      )}
                                                      <span className="text-slate-400">{pastRes.duration ?? 0}ms</span>
                                                      <span className="text-slate-500">
                                                        {pastRes.assertionsPassed ?? 0}✓ / {pastRes.assertionsFailed ?? 0}✗
                                                      </span>
                                                      {pastRes.createdAt && (
                                                        <span className="text-[10px] text-slate-500">
                                                          {new Date(pastRes.createdAt).toLocaleString()}
                                                        </span>
                                                      )}
                                                    </div>
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setDetailsModalContext({
                                                          op,
                                                          endpointGroup: selectedEndpointGroup,
                                                          attempt: pastRes,
                                                        })
                                                      }
                                                      className="px-2 py-0.5 rounded bg-sky-500/12 hover:bg-sky-500/25 border border-sky-500/30 text-sky-200 text-[10px] inline-flex items-center gap-1"
                                                    >
                                                      <Eye className="h-3 w-3" />
                                                      Details
                                                    </button>
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Scenarios Pagination Footer */}
                      <div className="px-4 py-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                        <span>
                          Showing {(scPage - 1) * scPageSize + 1}–
                          {Math.min(scPage * scPageSize, filteredScenarios.length)} of {filteredScenarios.length}
                        </span>
                        <div className="flex items-center gap-2">
                          <select
                            value={scPageSize}
                            onChange={(e) => {
                              setScPageSize(Number(e.target.value));
                              setScPage(1);
                            }}
                            className="bg-[#0B1221] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
                          >
                            <option value={10}>10</option>
                            <option value={25}>25</option>
                            <option value={50}>50</option>
                          </select>
                          <button
                            type="button"
                            disabled={scPage <= 1}
                            onClick={() => setScPage((p) => Math.max(1, p - 1))}
                            className="p-1.5 rounded border border-slate-700 hover:bg-slate-800 disabled:opacity-40"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                          <span className="font-mono px-2">
                            {scPage} / {scTotalPages}
                          </span>
                          <button
                            type="button"
                            disabled={scPage >= scTotalPages}
                            onClick={() => setScPage((p) => Math.min(scTotalPages, p + 1))}
                            className="p-1.5 rounded border border-slate-700 hover:bg-slate-800 disabled:opacity-40"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </>
            ) : (
              /* ── FIELDS & VALIDATIONS SUB-VIEW ── */
              <div className="space-y-4">
                <div className="panel overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
                    <span className="text-xs font-mono font-semibold uppercase text-slate-300">
                      Discovered Parameters &amp; Body Fields ({endpointFields.length})
                    </span>
                    {loadingSchema && <span className="text-[11px] font-mono text-slate-400">Loading...</span>}
                  </div>
                  {endpointFields.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                      No fields registered for this endpoint yet. Click &ldquo;Probe&rdquo; or re-scan.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-black/30 text-[11px] font-mono uppercase text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="text-left px-4 py-2">Location</th>
                            <th className="text-left px-4 py-2">Name</th>
                            <th className="text-left px-4 py-2">Type</th>
                            <th className="text-left px-4 py-2">Required</th>
                            <th className="text-left px-4 py-2">Constraints</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {endpointFields.map((f, idx) => (
                            <tr key={f.id || idx}>
                              <td className="px-4 py-2 font-mono text-slate-400">{f.location}</td>
                              <td className="px-4 py-2 font-mono text-slate-100">{f.name}</td>
                              <td className="px-4 py-2 font-mono text-sky-300">
                                {f.type}{f.format ? ` (${f.format})` : ''}
                              </td>
                              <td className="px-4 py-2">{f.required ? 'Yes' : 'No'}</td>
                              <td className="px-4 py-2 font-mono text-[11px] text-slate-400">
                                {[
                                  f.minLength != null ? `minLen:${f.minLength}` : null,
                                  f.maxLength != null ? `maxLen:${f.maxLength}` : null,
                                  f.minimum != null ? `min:${f.minimum}` : null,
                                  f.maximum != null ? `max:${f.maximum}` : null,
                                  f.pattern ? `regex` : null,
                                  Array.isArray(f.enumValues) && f.enumValues.length ? `enum(${f.enumValues.length})` : null,
                                ]
                                  .filter(Boolean)
                                  .join(', ') || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="panel overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-800/80 text-xs font-mono font-semibold uppercase text-slate-300">
                    Mined Validation Rules ({endpointValidations.length})
                  </div>
                  {endpointValidations.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-400">
                      No explicit validation rules recorded yet. Click &ldquo;Probe&rdquo; to test boundaries live.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-black/30 text-[11px] font-mono uppercase text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="text-left px-4 py-2">Rule Type</th>
                            <th className="text-left px-4 py-2">HTTP Status</th>
                            <th className="text-left px-4 py-2">Error Message</th>
                            <th className="text-left px-4 py-2">Verified</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {endpointValidations.map((v, idx) => (
                            <tr key={v.id || idx}>
                              <td className="px-4 py-2 font-mono text-sky-300">{v.type}</td>
                              <td className="px-4 py-2 font-mono text-amber-300">{v.errorHttpStatus ?? '—'}</td>
                              <td className="px-4 py-2 text-slate-200">{v.errorMessage || v.description || '—'}</td>
                              <td className="px-4 py-2">{v.verified ? '✅ Verified' : 'Spec/Inferred'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Scenario Execution Details Popup Modal */}
      {detailsModalContext && (() => {
        const { op, endpointGroup, attempt } = detailsModalContext;
        const sc = op.raw;
        const liveRes = attempt ?? scenarioHistoryMap[op.id]?.[0] ?? endpointResultsMap[op.id] ?? null;
        const reqData = liveRes?.requestData || liveRes?.request || sc.request;
        const respData = liveRes?.responseData || liveRes?.response || null;
        const assertions = Array.isArray(liveRes?.assertionsData || liveRes?.assertions)
          ? liveRes?.assertionsData || liveRes?.assertions
          : [];
        return (
          <ExecutionDetailsModal
            data={{
              id: op.id,
              runId: liveRes?.runId ?? latestRun?.id ?? null,
              name: op.name,
              description: op.description ?? sc.description ?? null,
              category: op.category,
              method: sc.request?.method || endpointGroup.method,
              path: sc.request?.path || endpointGroup.path,
              baseUrl,
              executionOrder: op.executionOrder,
              persona: sc.request?.persona ?? null,
              status: liveRes?.status || op.lastStatus || null,
              durationMs: liveRes?.duration ?? null,
              timestamp: liveRes?.createdAt ?? null,
              dependsOn: op.dependsOn,
              producesState: op.producesState,
              reqData,
              respData,
              expected: sc.expected,
              assertions,
              assertionsPassed: liveRes?.assertionsPassed,
              assertionsFailed: liveRes?.assertionsFailed,
              errorMessage: liveRes?.errorData?.message ?? null,
            }}
            onClose={() => setDetailsModalContext(null)}
            onRunScenario={onRunSingleScenario ? () => onRunSingleScenario(sc) : undefined}
            isRunning={runningSingleScenarioId === sc.id}
          />
        );
      })()}
    </div>
  );
}
