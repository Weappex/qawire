'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Layers,
  LayoutTemplate,
  MousePointerClick,
  Search,
  ShieldAlert,
  Sparkles,
  Workflow,
  RefreshCw,
} from 'lucide-react';
import type {
  EndpointReadiness,
  FrontendActionButton,
  FrontendGuide,
  FrontendGuideLanguage,
  FrontendGuideSummary,
  FrontendScreen,
  FrontendTargetStack,
} from '@qawire/shared';
import { api } from '@/lib/api';
import { getMethodBadgeClass } from '@/components/ui/badges';
import { LiveAppPrototype } from './live-app-prototype';

export interface FrontendGuideTabProps {
  projectId: string;
  runs: any[];
  endpointsCount: number;
  toast?: (type: 'success' | 'error' | 'info' | 'warning', title: string, description?: string) => void;
}

const READINESS_STYLES: Record<EndpointReadiness, { badge: string; dot: string; label: string; labelAr: string }> = {
  verified: {
    badge: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30',
    dot: 'bg-emerald-400',
    label: 'Ready',
    labelAr: 'جاهزة',
  },
  auth_verified: {
    badge: 'bg-sky-500/15 text-sky-300 border border-sky-500/30',
    dot: 'bg-sky-400',
    label: 'Auth Verified',
    labelAr: 'تحقق صلاحية فقط',
  },
  degraded: {
    badge: 'bg-amber-500/15 text-amber-300 border border-amber-500/30',
    dot: 'bg-amber-400',
    label: 'Slow / Partial',
    labelAr: 'بطيئة / جزئية',
  },
  blocked: {
    badge: 'bg-rose-500/15 text-rose-300 border border-rose-500/30',
    dot: 'bg-rose-400',
    label: 'Blocked',
    labelAr: 'متعطلة',
  },
  untested: {
    badge: 'bg-slate-700/60 text-slate-300 border border-slate-600/50',
    dot: 'bg-slate-400',
    label: 'Untested',
    labelAr: 'غير مختبرة',
  },
};

function ScreenWireframePreview({
  screen,
  language,
  selectedActionId,
  onSelectAction,
}: {
  screen: FrontendScreen;
  language: FrontendGuideLanguage;
  selectedActionId: string | null;
  onSelectAction: (action: FrontendActionButton) => void;
}) {
  const showAr = language === 'ar' || language === 'bilingual';
  const primaryBindings = screen.uiSections.flatMap((s) => s.bindings).slice(0, 6);
  const primaryForm = screen.forms[0];
  const sampleObj = (screen.loadEndpoints[0]?.sampleResponse as any) || null;

  const extractSampleCell = (jsonPath: string): string => {
    if (!sampleObj || typeof sampleObj !== 'object') return '—';
    const prop = jsonPath.split('.').pop() || '';
    const candidate =
      Array.isArray(sampleObj)
        ? sampleObj[0]?.[prop]
        : Array.isArray(sampleObj.data)
          ? sampleObj.data[0]?.[prop]
          : sampleObj.data?.[prop] ?? sampleObj.items?.[0]?.[prop] ?? sampleObj[prop];
    if (candidate === undefined || candidate === null) return '—';
    const str = typeof candidate === 'object' ? JSON.stringify(candidate) : String(candidate);
    return str.length > 26 ? `${str.slice(0, 23)}...` : str;
  };

  return (
    <div className="rounded-xl border border-slate-700/80 bg-[#060A13] overflow-hidden shadow-lg">
      {/* Mock Browser / App Window Header */}
      <div className="flex items-center justify-between gap-3 px-3.5 py-2 bg-[#0B1221] border-b border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-2.5 w-2.5 rounded-full bg-rose-500/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70" />
          <code className="ml-2 px-2.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono text-sky-300 truncate">
            {screen.routePath}
          </code>
        </div>
        <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
          Wireframe · {screen.uxPattern}
        </span>
      </div>

      {/* Mock Screen Canvas */}
      <div className="p-4 space-y-4">
        {/* Page Header + Clickable Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
          <div>
            <div className="text-sm font-semibold text-slate-100">
              {language === 'ar' && screen.titleAr ? screen.titleAr : screen.title}
            </div>
            {showAr && screen.titleAr && language === 'bilingual' && (
              <div className="text-xs text-slate-400">{screen.titleAr}</div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {screen.actions.slice(0, 5).map((act) => {
              const isSelected = selectedActionId === act.id;
              const isBlocked = act.readiness === 'blocked';
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => onSelectAction(act)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-all flex items-center gap-1.5 border ${
                    isSelected ? 'ring-2 ring-sky-400 ring-offset-1 ring-offset-[#060A13]' : ''
                  } ${
                    isBlocked
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-300 opacity-75'
                      : act.intent === 'danger'
                        ? 'bg-rose-500/15 border-rose-500/40 text-rose-200 hover:bg-rose-500/25'
                        : act.intent === 'primary'
                          ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 hover:bg-sky-500/30'
                          : 'bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-700/80'
                  }`}
                  title="Click to inspect button API & requirements"
                >
                  <span>{language === 'ar' && act.labelAr ? act.labelAr : act.label}</span>
                  {isBlocked && <span className="text-[10px]">🔴</span>}
                </button>
              );
            })}
            {screen.actions.length > 5 && (
              <span className="text-[11px] font-mono text-slate-400">
                +{screen.actions.length - 5} more
              </span>
            )}
          </div>
        </div>

        {/* Body Wireframe by Screen Type */}
        {screen.screenType === 'list' && (
          <div className="space-y-2.5">
            {screen.loadEndpoints.some((l) => l.queryParams.length > 0) && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex-1 min-w-[180px] rounded border border-slate-800 bg-[#0B1221] px-3 py-1.5 text-[11px] text-slate-500">
                  🔍 Search / Filter ({screen.loadEndpoints[0].queryParams.map((q) => q.name).slice(0, 4).join(', ')})
                </div>
              </div>
            )}
            <div className="rounded-lg border border-slate-800 bg-[#0B1221]/60 overflow-x-auto">
              {primaryBindings.length > 0 ? (
                <table className="w-full text-[11px]">
                  <thead className="bg-[#0B1221] text-slate-400 border-b border-slate-800">
                    <tr>
                      {primaryBindings.map((b, i) => (
                        <th key={i} className="text-left px-3 py-2 font-medium whitespace-nowrap">
                          {b.label}
                        </th>
                      ))}
                      <th className="text-right px-3 py-2 font-medium">Row Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="text-slate-300">
                      {primaryBindings.map((b, i) => (
                        <td key={i} className="px-3 py-2 font-mono whitespace-nowrap">
                          {b.displayWidget === 'badge' ? (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">
                              {extractSampleCell(b.jsonPath)}
                            </span>
                          ) : (
                            extractSampleCell(b.jsonPath)
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 mr-1">View</span>
                        {screen.actions.some((a) => a.method === 'PUT' || a.method === 'PATCH') && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 mr-1">Edit</span>
                        )}
                        {screen.actions.some((a) => a.method === 'DELETE') && (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300">Delete</span>
                        )}
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <div className="p-4 text-center text-xs text-slate-500">
                  Table / Cards Area — Wire to <code className="text-sky-300">{screen.loadEndpoints[0]?.path || screen.routePath}</code>
                </div>
              )}
            </div>
          </div>
        )}

        {screen.screenType === 'detail' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {primaryBindings.length > 0 ? (
              primaryBindings.map((b, i) => (
                <div key={i} className="rounded border border-slate-800 bg-[#0B1221] px-3 py-2">
                  <div className="text-[10px] uppercase text-slate-400">{b.label}</div>
                  <div className="text-xs font-mono text-slate-200 mt-0.5">{extractSampleCell(b.jsonPath)}</div>
                </div>
              ))
            ) : (
              <div className="col-span-2 rounded border border-slate-800 bg-[#0B1221] p-4 text-center text-xs text-slate-500">
                Detail Key-Value Card — Bound to <code className="text-sky-300">{screen.loadEndpoints[0]?.path}</code>
              </div>
            )}
          </div>
        )}

        {(screen.screenType === 'auth' || screen.screenType === 'create_edit') && (
          <div className="max-w-md mx-auto rounded-lg border border-slate-800 bg-[#0B1221] p-4 space-y-2.5">
            <div className="text-xs font-medium text-slate-200">
              {primaryForm?.title || screen.title}
            </div>
            {(primaryForm?.fields || []).slice(0, 5).map((f, i) => (
              <div key={i} className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    {f.label} {f.required && <span className="text-rose-400">*</span>}
                  </span>
                  <span className="font-mono text-[10px] text-sky-400">
                    {f.lookupEndpoint ? `Dropdown ← ${f.lookupEndpoint.path}` : f.inputType}
                  </span>
                </div>
                <div className="h-7 rounded border border-slate-700/80 bg-[#060A13] px-2.5 flex items-center text-[11px] text-slate-500">
                  {f.placeholder || `Enter ${f.label}...`}
                </div>
              </div>
            ))}
            {(!primaryForm || primaryForm.fields.length === 0) && (
              <div className="text-[11px] text-slate-500">Click any button above to inspect its endpoint &amp; request details.</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function FrontendGuideTab({
  projectId,
  runs,
  endpointsCount,
  toast,
}: FrontendGuideTabProps) {
  const [guide, setGuide] = useState<FrontendGuide | null>(null);
  const [history, setHistory] = useState<FrontendGuideSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [canUseFrontendGuide, setCanUseFrontendGuide] = useState<boolean | null>(null);

  const [selectedRunId, setSelectedRunId] = useState<string>('');
  const [targetStack, setTargetStack] = useState<FrontendTargetStack>('nextjs');
  const [language, setLanguage] = useState<FrontendGuideLanguage>('bilingual');
  const [useAi, setUseAi] = useState(false);

  const [subView, setSubView] = useState<'prototype' | 'screens' | 'flows' | 'models' | 'blockers' | 'prompt'>('prototype');
  const [screenTab, setScreenTab] = useState<'overview' | 'actions' | 'api' | 'code'>('overview');
  const [readinessFilter, setReadinessFilter] = useState<'all' | 'ready' | 'blocked'>('all');
  const [selectedScreenId, setSelectedScreenId] = useState<string | null>(null);
  const [selectedAction, setSelectedAction] = useState<FrontendActionButton | null>(null);
  const [screenSearch, setScreenSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [latest, list, lic] = await Promise.all([
          api.getLatestFrontendGuide(projectId),
          api.getFrontendGuides(projectId),
          api.getLicense().catch(() => null),
        ]);
        if (!active) return;
        setCanUseFrontendGuide(lic ? Boolean(lic.features?.frontend_guide) : false);
        setGuide(latest);
        setHistory(Array.isArray(list) ? list : []);
        if (latest?.screens?.length) {
          setSelectedScreenId(latest.screens[0].id);
          setSelectedAction(latest.screens[0].actions[0] || null);
          setTargetStack(latest.targetStack || 'agnostic');
        }
      } catch {
        // Ignore initial load errors cleanly
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [projectId]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const created = await api.generateFrontendGuide(projectId, {
        runId: selectedRunId || undefined,
        targetStack,
        useAi,
        language,
      });
      setGuide(created);
      if (created?.screens?.length) {
        setSelectedScreenId(created.screens[0].id);
        setSelectedAction(created.screens[0].actions[0] || null);
      }
      const list = await api.getFrontendGuides(projectId);
      setHistory(Array.isArray(list) ? list : []);
      toast?.(
        'success',
        'Frontend Guide Generated',
        `${created.summary.totalScreens} screens mapped (${created.summary.verifiedEndpoints} verified, ${created.summary.blockedEndpoints} blocked)`
      );
    } catch (err: any) {
      if (err?.status === 402 || err?.code === 'LICENSE_REQUIRED') {
        toast?.(
          'warning',
          'Pro Monthly/Annual Required',
          `${err.message || 'Frontend Integration Guide requires Qawire Pro Monthly/Annual (All-Access) or a free 14-day Trial.'}`
        );
      } else {
        toast?.('error', 'Guide Generation Failed', err?.message || 'Unexpected error');
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSelectSnapshot = async (gid: string) => {
    try {
      const loaded = await api.getFrontendGuide(projectId, gid);
      setGuide(loaded);
      if (loaded?.screens?.length) {
        setSelectedScreenId(loaded.screens[0].id);
        setSelectedAction(loaded.screens[0].actions[0] || null);
      }
    } catch (err: any) {
      toast?.('error', 'Failed to Load Guide', err?.message);
    }
  };

  const copyToClipboard = (key: string, text: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const screenCounts = useMemo(() => {
    if (!guide) return { all: 0, ready: 0, blocked: 0 };
    const ready = guide.screens.filter((s) => s.readiness === 'verified' || s.readiness === 'degraded').length;
    const blocked = guide.screens.filter((s) => s.readiness === 'blocked').length;
    return { all: guide.screens.length, ready, blocked };
  }, [guide]);

  const filteredNavigation = useMemo(() => {
    if (!guide) return [];
    const q = screenSearch.trim().toLowerCase();
    return guide.navigation
      .map((grp) => ({
        ...grp,
        screens: grp.screens.filter((s) => {
          if (readinessFilter === 'ready' && s.readiness !== 'verified' && s.readiness !== 'degraded') return false;
          if (readinessFilter === 'blocked' && s.readiness !== 'blocked') return false;
          if (!q) return true;
          return (
            s.title.toLowerCase().includes(q) ||
            (s.titleAr || '').toLowerCase().includes(q) ||
            s.routePath.toLowerCase().includes(q) ||
            grp.controller.toLowerCase().includes(q)
          );
        }),
      }))
      .filter((grp) => grp.screens.length > 0);
  }, [guide, screenSearch, readinessFilter]);

  const activeScreen: FrontendScreen | null = useMemo(() => {
    if (!guide || !guide.screens.length) return null;
    return guide.screens.find((s) => s.id === selectedScreenId) || guide.screens[0];
  }, [guide, selectedScreenId]);

  const exportUrl = (format: 'html' | 'markdown' | 'json') => {
    if (!guide) return '#';
    const base = process.env.NEXT_PUBLIC_API_URL || '';
    return `${base}/api/projects/${projectId}/frontend-guide/${guide.id}/export?format=${format}&stack=${targetStack}`;
  };

  if (loading) {
    return (
      <div className="glass-panel p-10 text-center text-sm text-slate-400">
        Loading Frontend Implementation Guide...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {canUseFrontendGuide === false && (
        <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-amber-200">
            <span className="font-semibold">Pro All-Access Feature:</span> Post-Test Frontend Integration Guide &amp; Live Prototype requires Qawire Pro Monthly/Annual (All-Access) or a free 14-day Trial.
          </div>
          <a href="/settings#license" className="btn btn-primary text-xs shrink-0">
            Upgrade / Start Trial
          </a>
        </div>
      )}
      {/* Control Bar */}
      <div className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={selectedRunId}
            onChange={(e) => setSelectedRunId(e.target.value)}
            aria-label="Source Test Run"
            className="bg-[#0F172A] border border-slate-700/80 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
          >
            <option value="">Latest Test Run (Auto)</option>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                Run {r.id.slice(0, 10)} · {r.status} ({r.passed}/{r.totalScenarios})
              </option>
            ))}
          </select>

          <select
            value={targetStack}
            onChange={(e) => setTargetStack(e.target.value as FrontendTargetStack)}
            aria-label="Target Frontend Stack"
            className="bg-[#0F172A] border border-slate-700/80 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
          >
            <option value="agnostic">Framework-Agnostic (TS)</option>
            <option value="nextjs">Next.js / React (TS + Zod)</option>
            <option value="flutter">Flutter (Dart + Dio)</option>
            <option value="vue">Vue 3 (TS + Composable)</option>
          </select>

          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as FrontendGuideLanguage)}
            aria-label="Guide Language"
            className="bg-[#0F172A] border border-slate-700/80 rounded-md px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none"
          >
            <option value="bilingual">Bilingual (EN + AR)</option>
            <option value="en">English Only</option>
            <option value="ar">Arabic Labels</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2.5 py-1.5 rounded-md border border-slate-700/70 bg-[#0F172A]/80 cursor-pointer">
            <input
              type="checkbox"
              checked={useAi}
              onChange={(e) => setUseAi(e.target.checked)}
              className="accent-sky-400"
            />
            <Sparkles className="h-3.5 w-3.5 text-sky-400" />
            <span>AI UX Polish</span>
          </label>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating || endpointsCount === 0}
            className="btn btn-primary text-xs disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${generating ? 'animate-spin' : ''}`} />
            {generating ? 'Building Blueprint...' : guide ? 'Regenerate Guide' : 'Generate Frontend Guide'}
          </button>
        </div>

        {guide && (
          <div className="flex flex-wrap items-center gap-2">
            {history.length > 1 && (
              <select
                value={guide.id}
                onChange={(e) => handleSelectSnapshot(e.target.value)}
                aria-label="Saved Guide Snapshots"
                className="bg-[#0F172A] border border-slate-700/80 rounded-md px-2 py-1.5 text-[11px] font-mono text-slate-300"
              >
                {history.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.targetStack} · {new Date(h.generatedAt).toLocaleString()}
                  </option>
                ))}
              </select>
            )}
            <a
              href={exportUrl('html')}
              target="_blank"
              rel="noreferrer"
              className="btn btn-secondary text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              HTML
            </a>
            <a href={exportUrl('markdown')} download className="btn btn-secondary text-xs">
              <Download className="h-3.5 w-3.5" />
              Markdown
            </a>
            <a href={exportUrl('json')} download className="btn btn-secondary text-xs">
              <Download className="h-3.5 w-3.5" />
              JSON
            </a>
            <button
              type="button"
              onClick={() => copyToClipboard('top-prompt', guide.aiCodingPrompt)}
              className="btn btn-secondary text-xs"
            >
              {copiedKey === 'top-prompt' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedKey === 'top-prompt' ? 'Copied Prompt' : 'Copy AI Prompt'}
            </button>
          </div>
        )}
      </div>

      {!guide ? (
        <div className="glass-panel p-12 text-center space-y-3">
          <Compass className="h-10 w-10 text-sky-400 mx-auto opacity-80" />
          <h3 className="text-base font-semibold text-slate-100">
            No Frontend Implementation Guide Generated Yet
          </h3>
          <p className="text-xs text-slate-400 max-w-xl mx-auto">
            Qawire turns your live test results into visual screen wireframes, clickable button maps,
            validated forms with dropdown lookups, and ready-to-paste {targetStack} code.
          </p>
          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating || endpointsCount === 0}
            className="btn btn-primary text-xs mx-auto disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {endpointsCount === 0 ? 'Scan Endpoints First' : 'Generate Frontend Blueprint Now'}
          </button>
        </div>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="bento-card px-4 py-3">
              <div className="text-[11px] font-mono uppercase text-slate-400">Screens</div>
              <div className="text-xl font-mono font-bold text-slate-100 mt-0.5">{guide.summary.totalScreens}</div>
            </div>
            <div className="bento-card px-4 py-3">
              <div className="text-[11px] font-mono uppercase text-slate-400">Verified APIs</div>
              <div className="text-xl font-mono font-bold text-emerald-400 mt-0.5">
                {guide.summary.verifiedEndpoints}/{guide.summary.totalEndpoints}
              </div>
            </div>
            <div className="bento-card px-4 py-3">
              <div className="text-[11px] font-mono uppercase text-slate-400">Blocked APIs</div>
              <div className="text-xl font-mono font-bold text-rose-400 mt-0.5">{guide.summary.blockedEndpoints}</div>
            </div>
            <div className="bento-card px-4 py-3">
              <div className="text-[11px] font-mono uppercase text-slate-400">Buttons & Actions</div>
              <div className="text-xl font-mono font-bold text-sky-400 mt-0.5">{guide.summary.totalActions}</div>
            </div>
            <div className="bento-card px-4 py-3">
              <div className="text-[11px] font-mono uppercase text-slate-400">User Flows</div>
              <div className="text-xl font-mono font-bold text-indigo-300 mt-0.5">{guide.summary.totalFlows}</div>
            </div>
          </div>

          {/* Sub-View Navigation */}
          <div className="flex flex-wrap items-center gap-1.5 glass-panel p-1.5">
            {[
              { id: 'prototype', label: 'Live App UI Preview', icon: Compass },
              { id: 'screens', label: `Specs & Steps (${guide.screens.length})`, icon: LayoutTemplate },
              { id: 'flows', label: `User Flows (${guide.userFlows.length})`, icon: Workflow },
              { id: 'models', label: `Data Models (${guide.dataModels.length})`, icon: Code2 },
              { id: 'blockers', label: `Blocked APIs (${guide.blockedEndpoints.length})`, icon: ShieldAlert },
              { id: 'prompt', label: 'AI Coding Prompt', icon: FileCode2 },
            ].map((v) => {
              const Icon = v.icon;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setSubView(v.id as any)}
                  className={`cyber-tab ${subView === v.id ? 'active' : ''}`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{v.label}</span>
                </button>
              );
            })}
          </div>

          {/* Sub-view 0: Interactive Live App UI Prototype */}
          {subView === 'prototype' && (
            <LiveAppPrototype
              guide={guide}
              language={language}
              onInspectCode={(screenId) => {
                setSelectedScreenId(screenId);
                setScreenTab('code');
                setSubView('screens');
              }}
            />
          )}

          {/* Sub-view 1: Master-Detail Screens Blueprint */}
          {subView === 'screens' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              {/* Left Navigation Rail */}
              <div className="lg:col-span-4 glass-panel p-3 space-y-3 max-h-[820px] overflow-y-auto">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={screenSearch}
                    onChange={(e) => setScreenSearch(e.target.value)}
                    placeholder="Filter screens or routes..."
                    className="w-full bg-[#0B1221] border border-slate-700/70 rounded-md pl-8 pr-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-sky-500/60"
                  />
                </div>

                {/* Readiness Quick Filters */}
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'all', label: `All (${screenCounts.all})` },
                    { id: 'ready', label: `Ready (${screenCounts.ready})` },
                    { id: 'blocked', label: `Blocked (${screenCounts.blocked})` },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setReadinessFilter(f.id as any)}
                      className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                        readinessFilter === f.id
                          ? 'bg-sky-500/20 border-sky-500/40 text-sky-200'
                          : 'bg-[#0B1221] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {filteredNavigation.map((grp) => (
                  <div key={grp.controller} className="space-y-1">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 px-2 pt-1.5">
                      {grp.controller}
                    </div>
                    {grp.screens.map((s) => {
                      const isSel = activeScreen?.id === s.id;
                      const style = READINESS_STYLES[s.readiness] || READINESS_STYLES.untested;
                      const fullScreen = guide.screens.find((fs) => fs.id === s.id);
                      const actCount = fullScreen?.actions.length ?? 0;
                      const fldCount = fullScreen?.uiSections.reduce((a, x) => a + x.bindings.length, 0) ?? 0;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setSelectedScreenId(s.id);
                            setSelectedAction(fullScreen?.actions[0] || null);
                          }}
                          className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                            isSel
                              ? 'bg-sky-500/10 border-sky-500/40 text-slate-100'
                              : 'bg-[#0F172A]/60 border-transparent hover:border-slate-700/80 text-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium truncate">
                              {language === 'ar' && s.titleAr ? s.titleAr : s.title}
                            </span>
                            <span className={`h-2 w-2 rounded-full shrink-0 ${style.dot}`} title={style.label} />
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-1">
                            <code className="text-[11px] text-sky-300/90 font-mono truncate">{s.routePath}</code>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0">
                              {actCount} btn · {fldCount} fld
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              {/* Right Detail Pane with Progressive Disclosure */}
              <div className="lg:col-span-8 space-y-4">
                {activeScreen ? (
                  <div className="glass-panel p-5 space-y-4">
                    {/* Screen Title Header */}
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3.5">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-semibold text-slate-100">{activeScreen.title}</h3>
                          {activeScreen.titleAr && (
                            <span className="text-xs text-slate-400">({activeScreen.titleAr})</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-1">
                          {language === 'ar' && activeScreen.descriptionAr
                            ? activeScreen.descriptionAr
                            : activeScreen.description}
                        </p>
                      </div>
                      <span className={`px-2.5 py-1 rounded-md text-xs font-medium ${READINESS_STYLES[activeScreen.readiness].badge}`}>
                        {READINESS_STYLES[activeScreen.readiness].label} ({READINESS_STYLES[activeScreen.readiness].labelAr})
                      </span>
                    </div>

                    {/* Inner Screen Sub-Tabs (Progressive Disclosure) */}
                    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-800 pb-3">
                      {[
                        { id: 'overview', label: '1. Visual Wireframe & Steps', icon: LayoutTemplate },
                        { id: 'actions', label: `2. Buttons & Forms (${activeScreen.actions.length})`, icon: MousePointerClick },
                        { id: 'api', label: `3. API & Fields (${activeScreen.loadEndpoints.length})`, icon: Layers },
                        { id: 'code', label: '4. Ready Code', icon: Code2 },
                      ].map((st) => {
                        const Icon = st.icon;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => setScreenTab(st.id as any)}
                            className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors ${
                              screenTab === st.id
                                ? 'bg-sky-500/20 text-sky-200 border border-sky-500/40'
                                : 'bg-[#0B1221] text-slate-400 border border-slate-800 hover:text-slate-200'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            <span>{st.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Screen Tab 1: Interactive Wireframe + Click-to-Inspect Action + Build Steps */}
                    {screenTab === 'overview' && (
                      <div className="space-y-4">
                        <ScreenWireframePreview
                          screen={activeScreen}
                          language={language}
                          selectedActionId={selectedAction?.id || null}
                          onSelectAction={(act) => setSelectedAction(act)}
                        />

                        {/* Click-to-Inspect Selected Action Card */}
                        {selectedAction && (
                          <div className="rounded-lg border border-sky-500/30 bg-sky-500/5 p-3.5 space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <MousePointerClick className="h-4 w-4 text-sky-400" />
                                <span className="font-semibold text-slate-100">
                                  Button Inspector: &ldquo;{selectedAction.label}&rdquo;
                                </span>
                                {selectedAction.labelAr && (
                                  <span className="text-slate-400">({selectedAction.labelAr})</span>
                                )}
                              </div>
                              <span className={`px-2 py-0.5 rounded text-[11px] ${READINESS_STYLES[selectedAction.readiness].badge}`}>
                                {READINESS_STYLES[selectedAction.readiness].label}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-300">
                              <span>
                                API: <span className={getMethodBadgeClass(selectedAction.method)}>{selectedAction.method}</span>{' '}
                                <code className="text-sky-300">{selectedAction.path}</code>
                              </span>
                              <span>Trigger: {selectedAction.triggerType}</span>
                              <span>Confirm: {selectedAction.requiresConfirm ? 'Required ⚠️' : 'Direct'}</span>
                              <span>After Success: {selectedAction.postAction}</span>
                            </div>
                            {selectedAction.blockerReason && (
                              <div className="text-rose-300 font-mono text-[11px]">
                                Blocker: {selectedAction.blockerReason}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Numbered Build Steps */}
                        {activeScreen.buildSteps && activeScreen.buildSteps.length > 0 && (
                          <div className="space-y-2">
                            <h4 className="text-xs font-mono uppercase tracking-wider text-slate-400">
                              How to Build This Screen (خطوات تنفيذ الشاشة)
                            </h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                              {activeScreen.buildSteps.map((bs) => (
                                <div key={bs.step} className="rounded-lg border border-slate-800 bg-[#0B1221] p-3 space-y-1">
                                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                                    <span className="h-5 w-5 rounded-full bg-sky-500/20 text-sky-300 flex items-center justify-center text-[11px] font-mono">
                                      {bs.step}
                                    </span>
                                    <span>{language === 'ar' ? bs.titleAr : bs.title}</span>
                                  </div>
                                  <p className="text-[11px] text-slate-300 pl-7">
                                    {language === 'ar' ? bs.detailAr : bs.detail}
                                  </p>
                                  {language === 'bilingual' && (
                                    <p className="text-[11px] text-slate-400 pl-7">{bs.detailAr}</p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {activeScreen.blockers.length > 0 && (
                          <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-3.5 space-y-1.5 text-xs text-rose-200">
                            <div className="flex items-center gap-2 font-semibold text-rose-300">
                              <AlertTriangle className="h-4 w-4" />
                              Backend Blockers Detected — Do Not Wire These Routes Yet
                            </div>
                            {activeScreen.blockers.map((b, idx) => (
                              <div key={idx} className="font-mono text-[11px]">
                                • {b.method} {b.path} ({b.statusCode ?? 'ERR'}): {b.reason}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Screen Tab 2: Action Cards & Forms */}
                    {screenTab === 'actions' && (
                      <div className="space-y-3">
                        {activeScreen.actions.length === 0 ? (
                          <div className="p-6 text-center text-xs text-slate-400">
                            Read-only screen — no mutation buttons detected.
                          </div>
                        ) : (
                          activeScreen.actions.map((act) => (
                            <div key={act.id} className="rounded-lg border border-slate-800 bg-[#0B1221] p-4 space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2.5 flex-wrap">
                                  <span
                                    className={`px-2.5 py-1 rounded text-xs font-semibold ${
                                      act.intent === 'danger'
                                        ? 'bg-rose-500/20 text-rose-300'
                                        : act.intent === 'primary'
                                          ? 'bg-sky-500/20 text-sky-300'
                                          : 'bg-slate-800 text-slate-200'
                                    }`}
                                  >
                                    {act.label}
                                  </span>
                                  {act.labelAr && act.labelAr !== act.label && (
                                    <span className="text-xs text-slate-400">({act.labelAr})</span>
                                  )}
                                  <span className={getMethodBadgeClass(act.method)}>{act.method}</span>
                                  <code className="text-xs font-mono text-slate-200">{act.path}</code>
                                </div>
                                <span className={`px-2 py-0.5 rounded text-[11px] ${READINESS_STYLES[act.readiness].badge}`}>
                                  {READINESS_STYLES[act.readiness].label}
                                </span>
                              </div>

                              <div className="flex flex-wrap gap-2 text-[11px] text-slate-400">
                                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800">
                                  Trigger: {act.triggerType}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800">
                                  {act.requiresConfirm ? 'Requires Confirmation Dialog' : 'No Confirm Needed'}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800">
                                  Post-Action: {act.postAction}
                                </span>
                                {act.allowedPersonas.length > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-300">
                                    Allowed: {act.allowedPersonas.join(', ')}
                                  </span>
                                )}
                                {act.forbiddenPersonas.length > 0 && (
                                  <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-300">
                                    Denied (403): {act.forbiddenPersonas.join(', ')}
                                  </span>
                                )}
                              </div>

                              {act.formFields && act.formFields.length > 0 && (
                                <div className="overflow-x-auto rounded border border-slate-800/80">
                                  <table className="w-full text-[11px]">
                                    <thead className="bg-[#060A13] text-slate-400 uppercase">
                                      <tr>
                                        <th className="text-left px-2.5 py-1.5">Input Field</th>
                                        <th className="text-left px-2.5 py-1.5">Widget</th>
                                        <th className="text-left px-2.5 py-1.5">Required</th>
                                        <th className="text-left px-2.5 py-1.5">Dropdown Lookup</th>
                                        <th className="text-left px-2.5 py-1.5">Validations</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-800/60">
                                      {act.formFields.map((fld, idx) => (
                                        <tr key={idx}>
                                          <td className="px-2.5 py-1.5 font-mono text-slate-200">{fld.name}</td>
                                          <td className="px-2.5 py-1.5 font-mono text-sky-300">{fld.inputType}</td>
                                          <td className="px-2.5 py-1.5">{fld.required ? 'Required' : 'Optional'}</td>
                                          <td className="px-2.5 py-1.5 font-mono text-emerald-300">
                                            {fld.lookupEndpoint ? `${fld.lookupEndpoint.method} ${fld.lookupEndpoint.path}` : '—'}
                                          </td>
                                          <td className="px-2.5 py-1.5 text-slate-400">
                                            {fld.validations.map((v) => v.type).join(', ') || '—'}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    )}

                    {/* Screen Tab 3: Load APIs, JSONPath Bindings & Error States */}
                    {screenTab === 'api' && (
                      <div className="space-y-4">
                        {activeScreen.loadEndpoints.map((le) => (
                          <div
                            key={le.endpointId}
                            className="rounded-lg border border-slate-800 bg-[#0B1221] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span className={getMethodBadgeClass(le.method)}>{le.method}</span>
                              <code className="font-mono text-slate-200">{le.path}</code>
                            </div>
                            <div className="flex items-center gap-2">
                              {le.p95Ms !== undefined && (
                                <span className="text-[11px] font-mono text-slate-400">P95: {le.p95Ms}ms</span>
                              )}
                              <span className={`px-2 py-0.5 rounded text-[11px] ${READINESS_STYLES[le.readiness].badge}`}>
                                {READINESS_STYLES[le.readiness].label}
                              </span>
                            </div>
                          </div>
                        ))}

                        {activeScreen.uiSections.map((sec, idx) => (
                          <div key={idx} className="overflow-x-auto rounded-lg border border-slate-800">
                            <table className="w-full text-xs">
                              <thead className="bg-[#0B1221] text-slate-400 text-[11px] uppercase">
                                <tr>
                                  <th className="text-left px-3 py-2">UI Label</th>
                                  <th className="text-left px-3 py-2">Widget</th>
                                  <th className="text-left px-3 py-2">Verified JSONPath</th>
                                  <th className="text-left px-3 py-2">Type</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-800/70">
                                {sec.bindings.map((b, bIdx) => (
                                  <tr key={bIdx}>
                                    <td className="px-3 py-2 text-slate-200">{b.label}</td>
                                    <td className="px-3 py-2 font-mono text-sky-300 text-[11px]">{b.displayWidget}</td>
                                    <td className="px-3 py-2 font-mono text-emerald-300 text-[11px]">{b.jsonPath}</td>
                                    <td className="px-3 py-2 font-mono text-slate-400 text-[11px]">{b.type}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ))}

                        {activeScreen.states.errors.length > 0 && (
                          <div className="space-y-2">
                            <h4 className="text-xs font-mono uppercase text-slate-400">Observed Error Handling</h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                              {activeScreen.states.errors.map((err, i) => (
                                <div key={i} className="rounded border border-slate-800 bg-[#0B1221] p-3 text-xs space-y-1">
                                  <div className="font-mono font-semibold text-amber-300">HTTP {err.statusCode}</div>
                                  <div className="text-slate-300">{err.meaning}</div>
                                  <div className="text-[11px] text-slate-400">{err.uiHandling}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Screen Tab 4: Ready Code */}
                    {screenTab === 'code' && activeScreen.stackSnippet && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between bg-[#0B1221] border border-slate-800 rounded-t-lg px-3 py-2">
                          <span className="text-xs font-mono text-slate-300">{activeScreen.stackSnippet.filename}</span>
                          <button
                            type="button"
                            onClick={() => copyToClipboard(activeScreen.id, activeScreen.stackSnippet!.code)}
                            className="btn btn-secondary text-[11px] py-1 px-2.5"
                          >
                            {copiedKey === activeScreen.id ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedKey === activeScreen.id ? 'Copied' : 'Copy Code'}
                          </button>
                        </div>
                        <pre className="bg-[#060A13] border border-t-0 border-slate-800 rounded-b-lg p-3.5 text-xs font-mono text-slate-200 overflow-x-auto max-h-[460px]">
                          <code>{activeScreen.stackSnippet.code}</code>
                        </pre>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="glass-panel p-8 text-center text-xs text-slate-400">
                    Select a screen from the navigation rail.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Sub-view 2: User Flows */}
          {subView === 'flows' && (
            <div className="space-y-3">
              {guide.userFlows.length === 0 ? (
                <div className="glass-panel p-8 text-center text-xs text-slate-400">
                  No multi-step business flows recorded yet. Run AI Analysis or compose flows first.
                </div>
              ) : (
                guide.userFlows.map((flow) => (
                  <div key={flow.id} className="glass-panel p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-100">{flow.name}</h4>
                        {flow.description && <p className="text-xs text-slate-400 mt-0.5">{flow.description}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(flow.id, flow.mermaidDiagram)}
                        className="btn btn-secondary text-[11px]"
                      >
                        {copiedKey === flow.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        Copy Mermaid
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {flow.steps.map((st) => (
                        <div key={st.order} className="flex items-center gap-2 text-xs bg-[#0B1221] px-3 py-2 rounded border border-slate-800">
                          <span className="font-mono text-slate-400">#{st.order}</span>
                          <span className={getMethodBadgeClass(st.method)}>{st.method}</span>
                          <code className="font-mono text-slate-200">{st.path}</code>
                          <span className="text-slate-400">— {st.action}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Sub-view 3: Data Models */}
          {subView === 'models' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {guide.dataModels.map((m) => {
                const snippet =
                  targetStack === 'flutter'
                    ? m.dartClass
                    : `${m.typescriptInterface}\n\n${m.zodSchema}`;
                return (
                  <div key={m.name} className="glass-panel p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold text-slate-100">{m.name}</h4>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(`mdl_${m.name}`, snippet)}
                        className="btn btn-secondary text-[11px]"
                      >
                        {copiedKey === `mdl_${m.name}` ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        Copy Model
                      </button>
                    </div>
                    <pre className="bg-[#060A13] border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-200 overflow-x-auto max-h-72">
                      <code>{snippet}</code>
                    </pre>
                  </div>
                );
              })}
            </div>
          )}

          {/* Sub-view 4: Blocked APIs */}
          {subView === 'blockers' && (
            <div className="glass-panel p-4 space-y-3">
              {guide.blockedEndpoints.length === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-300 flex items-center justify-center gap-2">
                  <CheckCircle2 className="h-4 w-4" />
                  Zero blocked backend endpoints! All tested endpoints passed happy-path verification.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="text-slate-400 text-[11px] uppercase border-b border-slate-800">
                      <tr>
                        <th className="text-left px-3 py-2">Method</th>
                        <th className="text-left px-3 py-2">Path</th>
                        <th className="text-left px-3 py-2">Controller</th>
                        <th className="text-left px-3 py-2">Status</th>
                        <th className="text-left px-3 py-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {guide.blockedEndpoints.map((b) => (
                        <tr key={b.endpointId}>
                          <td className="px-3 py-2"><span className={getMethodBadgeClass(b.method)}>{b.method}</span></td>
                          <td className="px-3 py-2 font-mono text-slate-200">{b.path}</td>
                          <td className="px-3 py-2 text-slate-300">{b.controller}</td>
                          <td className="px-3 py-2 font-mono text-rose-300">{b.statusCode ?? 'ERR'}</td>
                          <td className="px-3 py-2 text-rose-200">{b.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Sub-view 5: AI Coding Prompt */}
          {subView === 'prompt' && (
            <div className="glass-panel p-4 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-400">
                  Paste this verified blueprint prompt into any frontend coding agent to scaffold the UI without hallucinated routes.
                </p>
                <button
                  type="button"
                  onClick={() => copyToClipboard('full-prompt', guide.aiCodingPrompt)}
                  className="btn btn-primary text-xs"
                >
                  {copiedKey === 'full-prompt' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedKey === 'full-prompt' ? 'Copied!' : 'Copy Prompt'}
                </button>
              </div>
              <pre className="bg-[#060A13] border border-slate-800 rounded-lg p-4 text-xs font-mono text-slate-200 overflow-x-auto max-h-[540px]">
                <code>{guide.aiCodingPrompt}</code>
              </pre>
            </div>
          )}
        </>
      )}
    </div>
  );
}
