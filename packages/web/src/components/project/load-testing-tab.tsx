'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import {
  Activity,
  Gauge,
  Play,
  Square,
  Save,
  Plus,
  Trash2,
  CheckCircle2,
  XCircle,
  Pause,
  RotateCw,
  Table as TableIcon,
  Zap,
  AlertTriangle,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { ToastType } from '@/components/ui/toast';

interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => void;
}

interface LoadTestingTabProps {
  projectId: string;
  baseUrl: string;
  endpoints: any[];
  toast: (type: ToastType, title: string, description?: string) => void;
  requestConfirm: (req: ConfirmRequest) => void;
}

interface StageDraft {
  durationSec: number;
  target: number;
  name?: string;
}

interface HttpTargetDraft {
  method: string;
  url: string;
  weight: number;
  bodyText?: string;
}

const PRESETS: Record<
  string,
  { label: string; mode: 'staged_vus' | 'constant_rps'; stages: StageDraft[]; maxVus: number }
> = {
  smoke: {
    label: 'Smoke (5 VUs · 10s)',
    mode: 'staged_vus',
    stages: [{ durationSec: 10, target: 5, name: 'Steady Smoke' }],
    maxVus: 10,
  },
  load: {
    label: 'Load (Ramp → 30 VUs · 30s)',
    mode: 'staged_vus',
    stages: [
      { durationSec: 5, target: 10, name: 'Warmup' },
      { durationSec: 20, target: 30, name: 'Sustain' },
      { durationSec: 5, target: 5, name: 'Cooldown' },
    ],
    maxVus: 50,
  },
  stress: {
    label: 'Stress (100 VUs · 45s)',
    mode: 'staged_vus',
    stages: [
      { durationSec: 10, target: 30, name: 'Ramp' },
      { durationSec: 25, target: 100, name: 'Peak Stress' },
      { durationSec: 10, target: 10, name: 'Recovery' },
    ],
    maxVus: 120,
  },
  spike: {
    label: 'Spike (10 → 120 → 10 VUs)',
    mode: 'staged_vus',
    stages: [
      { durationSec: 5, target: 10, name: 'Baseline' },
      { durationSec: 10, target: 120, name: 'Spike' },
      { durationSec: 10, target: 10, name: 'Recover' },
    ],
    maxVus: 150,
  },
};

export function LoadTestingTab({
  projectId,
  baseUrl,
  endpoints,
  toast,
  requestConfirm,
}: LoadTestingTabProps) {
  const [profiles, setProfiles] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);

  // Builder state
  const [profileName, setProfileName] = useState('API Load Profile');
  const [mode, setMode] = useState<'staged_vus' | 'constant_rps'>('staged_vus');
  const [stages, setStages] = useState<StageDraft[]>(PRESETS.smoke.stages);
  const [maxVus, setMaxVus] = useState(10);
  const [thinkTimeMs, setThinkTimeMs] = useState(0);
  const [licenseLimits, setLicenseLimits] = useState<{ plan: string; maxVus: number; maxRps: number; isPro: boolean }>({
    plan: 'community',
    maxVus: 15,
    maxRps: 50,
    isPro: false,
  });

  useEffect(() => {
    let mounted = true;
    api
      .getLicense()
      .then((lic) => {
        if (!mounted || !lic) return;
        setLicenseLimits({
          plan: String(lic.plan || 'community'),
          maxVus: Number(lic.limits?.maxVus ?? 15),
          maxRps: Number(lic.limits?.maxRps ?? 50),
          isPro: Boolean(lic.features?.load_high_concurrency),
        });
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);
  const peakStageTarget = Math.max(1, ...stages.map((s) => Number(s.target) || 0));
  const [targets, setTargets] = useState<HttpTargetDraft[]>(() => {
    const cleanGet = endpoints.find(
      (e) => e.method === 'GET' && !String(e.path || '').includes('{id}') && !String(e.path || '').includes('Id}')
    );
    const firstGet = cleanGet || endpoints.find((e) => e.method === 'GET') || endpoints[0];
    return [
      {
        method: firstGet?.method || 'GET',
        url: firstGet?.path || '/',
        weight: 1,
      },
    ];
  });
  const [maxP95Ms, setMaxP95Ms] = useState<string>('1500');
  const [maxP99Ms, setMaxP99Ms] = useState<string>('3000');
  const [maxErrorRatePct, setMaxErrorRatePct] = useState<string>('1');
  const [minRps, setMinRps] = useState<string>('');

  // Live telemetry state
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [runStatus, setRunStatus] = useState<'idle' | 'running' | 'completed' | 'cancelled' | 'failed'>('idle');
  const [ticks, setTicks] = useState<any[]>([]);
  const [summary, setSummary] = useState<any | null>(null);
  const [activeRunTargets, setActiveRunTargets] = useState<Array<{ method: string; url: string }>>([]);
  const [pausedVisual, setPausedVisual] = useState(false);
  const [showDataTable, setShowDataTable] = useState(false);
  const [saving, setSaving] = useState(false);

  const esRef = useRef<EventSource | null>(null);
  const pausedRef = useRef(false);
  pausedRef.current = pausedVisual;

  const loadData = useCallback(async () => {
    try {
      const [profs, runList] = await Promise.all([
        api.getLoadProfiles(projectId),
        api.getLoadRuns(projectId),
      ]);
      setProfiles(profs || []);
      setRuns(runList || []);
    } catch (err: any) {
      toast('error', 'Failed to load performance profiles', err?.message);
    }
  }, [projectId, toast]);

  useEffect(() => {
    loadData();
    return () => {
      esRef.current?.close();
    };
  }, [loadData]);

  const buildRunPayload = () => {
    const validTargets = targets
      .filter((t) => t.url.trim())
      .map((t, idx) => {
        let parsedBody: any = undefined;
        if (['POST', 'PUT', 'PATCH'].includes(t.method.toUpperCase()) && t.bodyText?.trim()) {
          try {
            parsedBody = JSON.parse(t.bodyText);
          } catch {
            throw new Error(`Target #${idx + 1} JSON body is invalid`);
          }
        }
        return {
          protocol: 'http' as const,
          method: t.method,
          url: t.url.trim(),
          weight: Number(t.weight) || 1,
          ...(parsedBody !== undefined ? { body: parsedBody } : {}),
        };
      });
    if (validTargets.length === 0) {
      throw new Error('At least one target URL or endpoint path is required');
    }

    const thresholds: Record<string, number> = {};
    if (maxP95Ms.trim()) thresholds.maxP95Ms = Number(maxP95Ms);
    if (maxP99Ms.trim()) thresholds.maxP99Ms = Number(maxP99Ms);
    if (maxErrorRatePct.trim()) thresholds.maxErrorRatePct = Number(maxErrorRatePct);
    if (minRps.trim()) thresholds.minRps = Number(minRps);

    const normalizedStages = stages.map((s) => ({
      durationSec: Math.max(1, Number(s.durationSec) || 5),
      target: Math.max(0, Number(s.target) || 1),
      ...(s.name ? { name: s.name } : {}),
    }));
    const effectiveMaxVus =
      mode === 'staged_vus'
        ? Math.min(500, Math.max(1, Number(maxVus) || 20, ...normalizedStages.map((s) => s.target)))
        : Math.min(500, Math.max(1, Number(maxVus) || 20));

    return {
      config: {
        mode,
        targetProtocol: 'http' as const,
        stages: normalizedStages,
        maxVus: effectiveMaxVus,
        thinkTimeMs: Math.max(0, Number(thinkTimeMs) || 0),
        targets: validTargets,
      },
      thresholds: Object.keys(thresholds).length > 0 ? thresholds : undefined,
    };
  };

  const connectStream = (runId: string) => {
    esRef.current?.close();
    const url = api.getLoadRunStreamUrl(projectId, runId);
    const es = new EventSource(url);
    esRef.current = es;

    es.addEventListener('tick', (e) => {
      try {
        const tick = JSON.parse((e as MessageEvent).data);
        if (!pausedRef.current) {
          setTicks((prev) => [...prev.slice(-599), tick]);
        }
      } catch {
        // Ignore parse error
      }
    });

    const onTerminal = (terminalStatus: 'completed' | 'cancelled' | 'failed') => async (e: Event) => {
      try {
        const payload = JSON.parse((e as MessageEvent).data);
        setRunStatus(terminalStatus);
        if (payload.summary) setSummary(payload.summary);
      } catch {
        setRunStatus(terminalStatus);
      }
      es.close();
      try {
        const fullRun = await api.getLoadRun(projectId, runId);
        if (fullRun?.configSnapshot?.targets) {
          setActiveRunTargets(
            fullRun.configSnapshot.targets.map((t: any) => ({
              method: t.method || 'GET',
              url: t.url || '',
            }))
          );
        }
      } catch {
        // Ignore if run fetch fails
      }
      await loadData();
    };

    es.addEventListener('completed', onTerminal('completed'));
    es.addEventListener('cancelled', onTerminal('cancelled'));
    es.addEventListener('failed', onTerminal('failed'));
    es.onerror = () => {
      es.close();
    };
  };

  const handleStartLoad = async () => {
    try {
      const payload = buildRunPayload();
      setTicks([]);
      setSummary(null);
      setActiveRunTargets([]);
      setRunStatus('running');
      const res = await api.startLoadRun(projectId, payload);
      setActiveRunId(res.runId);
      try {
        const startedRun = await api.getLoadRun(projectId, res.runId);
        if (startedRun?.configSnapshot?.targets) {
          setActiveRunTargets(
            startedRun.configSnapshot.targets.map((t: any) => ({
              method: t.method || 'GET',
              url: t.url || '',
            }))
          );
        }
      } catch {
        // Ignore non-critical snapshot fetch
      }
      connectStream(res.runId);
      toast('info', 'Load Test Started', `Streaming 1Hz telemetry for ${res.runId}`);
    } catch (err: any) {
      setRunStatus('idle');
      if (err?.status === 402 || err?.code === 'LICENSE_REQUIRED') {
        toast(
          'warning',
          'Pro Feature — High-Concurrency Load',
          `${err.message} Open Settings → License & Plan to start a free 14-day Pro Trial.`
        );
      } else {
        toast('error', 'Failed to launch load test', err?.message);
      }
    }
  };

  const handleStopLoad = async () => {
    if (!activeRunId) return;
    try {
      await api.cancelLoadRun(projectId, activeRunId);
      toast('warning', 'Cancellation requested', 'Draining active VUs cleanly...');
    } catch (err: any) {
      toast('error', 'Failed to stop load test', err?.message);
    }
  };

  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      const payload = buildRunPayload();
      if (selectedProfileId) {
        await api.updateLoadProfile(projectId, selectedProfileId, {
          name: profileName.trim() || 'Load Profile',
          ...payload,
        });
        toast('success', 'Load profile updated');
      } else {
        const created = await api.createLoadProfile(projectId, {
          name: profileName.trim() || 'Load Profile',
          targetProtocol: 'http',
          ...payload,
        });
        setSelectedProfileId(created.id);
        toast('success', 'Load profile saved');
      }
      await loadData();
    } catch (err: any) {
      toast('error', 'Failed to save load profile', err?.message);
    } finally {
      setSaving(false);
    }
  };

  const handleInspectPastRun = async (runId: string) => {
    try {
      const r = await api.getLoadRun(projectId, runId);
      setActiveRunId(r.id);
      setRunStatus(r.status);
      setSummary(r.summary || null);
      setTicks(r.timeseries || []);
      setActiveRunTargets(
        (r.configSnapshot?.targets || []).map((t: any) => ({
          method: t.method || 'GET',
          url: t.url || '',
        }))
      );
    } catch (err: any) {
      toast('error', 'Failed to load run details', err?.message);
    }
  };

  const handleDeleteProfile = (prof: any) => {
    requestConfirm({
      title: 'Delete Load Profile',
      message: `Delete saved load profile "${prof.name}"?`,
      confirmLabel: 'Delete',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await api.deleteLoadProfile(projectId, prof.id);
          if (selectedProfileId === prof.id) setSelectedProfileId(null);
          await loadData();
          toast('success', 'Profile deleted');
        } catch (err: any) {
          toast('error', 'Failed to delete profile', err?.message);
        }
      },
    });
  };

  const latestTick = ticks.length > 0 ? ticks[ticks.length - 1] : null;
  const kpiRps = runStatus === 'running' ? latestTick?.rps ?? 0 : summary?.avgRps ?? latestTick?.rps ?? 0;
  const kpiP95 = runStatus === 'running' ? latestTick?.p95Ms ?? 0 : summary?.latency?.p95Ms ?? latestTick?.p95Ms ?? 0;
  const kpiErrorPct =
    runStatus === 'running' ? latestTick?.errorRatePct ?? 0 : summary?.errorRatePct ?? latestTick?.errorRatePct ?? 0;
  const kpiVus = runStatus === 'running' ? latestTick?.activeVus ?? 0 : summary?.peakVus ?? latestTick?.activeVus ?? 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Profile & Stage Builder */}
        <div className="lg:col-span-5 space-y-4">
          <div className="glass-panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                <Gauge className="h-4 w-4 text-sky-400" />
                Load Profile Composer
              </h3>
              <div className="flex flex-wrap gap-1">
                {Object.entries(PRESETS).map(([k, p]) => {
                  const needsPro = !licenseLimits.isPro && p.maxVus > licenseLimits.maxVus;
                  return (
                    <button
                      key={k}
                      onClick={() => {
                        setMode(p.mode);
                        setStages(p.stages.map((s) => ({ ...s })));
                        setMaxVus(p.maxVus);
                      }}
                      title={needsPro ? `Requires Pro / 14-day Trial (>${licenseLimits.maxVus} VUs)` : p.label}
                      className="px-2 py-0.5 rounded bg-slate-800/80 hover:bg-sky-500/20 text-[10px] font-mono text-slate-300 hover:text-sky-300 border border-white/10 inline-flex items-center gap-1"
                    >
                      <span>{k.toUpperCase()}</span>
                      {needsPro && <span className="text-[8px] text-amber-400 font-bold">PRO</span>}
                    </button>
                  );
                })}
              </div>
            </div>

            {profiles.length > 0 && (
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {profiles.map((prof) => (
                  <div
                    key={prof.id}
                    onClick={() => {
                      const loadedMode = prof.config?.mode || 'staged_vus';
                      const loadedStages = prof.config?.stages || PRESETS.smoke.stages;
                      const loadedPeak = Math.max(1, ...loadedStages.map((s: any) => Number(s.target) || 1));
                      setSelectedProfileId(prof.id);
                      setProfileName(prof.name);
                      setMode(loadedMode);
                      setStages(loadedStages);
                      setMaxVus(
                        Math.min(500, Math.max(prof.config?.maxVus || 20, loadedMode === 'staged_vus' ? loadedPeak : 0))
                      );
                      setTargets(
                        (prof.config?.targets || []).map((t: any) => ({
                          method: t.method || 'GET',
                          url: t.url || '/',
                          weight: t.weight || 1,
                          bodyText: t.body !== undefined ? JSON.stringify(t.body, null, 2) : undefined,
                        }))
                      );
                      setMaxP95Ms(prof.thresholds?.maxP95Ms !== undefined ? String(prof.thresholds.maxP95Ms) : '');
                      setMaxP99Ms(prof.thresholds?.maxP99Ms !== undefined ? String(prof.thresholds.maxP99Ms) : '');
                      setMaxErrorRatePct(
                        prof.thresholds?.maxErrorRatePct !== undefined ? String(prof.thresholds.maxErrorRatePct) : ''
                      );
                      setMinRps(prof.thresholds?.minRps !== undefined ? String(prof.thresholds.minRps) : '');
                    }}
                    className={`flex items-center justify-between px-2.5 py-1.5 rounded border text-xs cursor-pointer ${
                      selectedProfileId === prof.id
                        ? 'bg-sky-500/10 border-sky-400/40 text-white'
                        : 'bg-slate-900/50 border-white/5 text-slate-300'
                    }`}
                  >
                    <span className="truncate">{prof.name}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteProfile(prof);
                      }}
                      className="text-slate-500 hover:text-rose-400 p-0.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Profile Name</label>
                <input
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-slate-950/70 border border-white/10 text-xs text-slate-100"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Execution Mode</label>
                <select
                  value={mode}
                  onChange={(e) => {
                    const nextMode = e.target.value as 'staged_vus' | 'constant_rps';
                    setMode(nextMode);
                    if (nextMode === 'staged_vus') {
                      setMaxVus((m) => Math.min(500, Math.max(m, peakStageTarget)));
                    }
                  }}
                  className="w-full px-2.5 py-1.5 rounded bg-slate-950/70 border border-white/10 text-xs font-mono text-sky-300"
                >
                  <option value="staged_vus">Staged Virtual Users</option>
                  <option value="constant_rps">Target Arrival Rate (RPS)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {mode === 'staged_vus' ? 'Max VUs Ceiling (auto-fits stages)' : 'Max VUs Cap (1..500)'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={maxVus}
                  onChange={(e) => setMaxVus(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded bg-slate-950/70 border border-white/10 text-xs font-mono text-slate-100"
                />
                {mode === 'staged_vus' && maxVus < peakStageTarget && (
                  <p className="mt-1 text-[10px] text-amber-300">
                    Auto-raises to {Math.min(500, peakStageTarget)} VUs to match your highest stage.
                  </p>
                )}
                {!licenseLimits.isPro && (
                  <p className="mt-1 text-[10px] text-slate-400">
                    {licenseLimits.plan === 'lifetime' ? 'Lifetime' : 'Community'} limit:{' '}
                    <span className="font-mono text-slate-300">
                      {licenseLimits.maxVus} VUs / {licenseLimits.maxRps.toLocaleString()} RPS
                    </span>{' '}
                    ·{' '}
                    <a href="/settings#license" className="text-sky-400 hover:underline">
                      {licenseLimits.plan === 'lifetime'
                        ? 'Upgrade to Pro Monthly/Annual for 500 VUs'
                        : 'Unlock 100–500 VUs'}
                    </a>
                  </p>
                )}
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Think Time (ms)</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={thinkTimeMs}
                  onChange={(e) => setThinkTimeMs(Number(e.target.value))}
                  className="w-full px-2.5 py-1.5 rounded bg-slate-950/70 border border-white/10 text-xs font-mono text-slate-100"
                />
              </div>
            </div>

            {/* Stages */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-300">
                  Stages ({mode === 'staged_vus' ? 'Target VUs' : 'Target RPS'})
                </span>
                <button
                  onClick={() => setStages((prev) => [...prev, { durationSec: 10, target: 10 }])}
                  className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-0.5"
                >
                  <Plus className="h-3 w-3" /> Add Stage
                </button>
              </div>
              {stages.map((st, idx) => (
                <div key={idx} className="flex items-center gap-2 text-xs">
                  <input
                    value={st.name || `Stage ${idx + 1}`}
                    onChange={(e) =>
                      setStages((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                    }
                    className="flex-1 px-2 py-1 rounded bg-slate-950 border border-white/10 text-xs"
                  />
                  <label className="flex items-center gap-1 font-mono text-[11px] text-slate-400">
                    Sec
                    <input
                      type="number"
                      min={1}
                      max={600}
                      value={st.durationSec}
                      onChange={(e) =>
                        setStages((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, durationSec: Number(e.target.value) } : x))
                        )
                      }
                      className="w-14 px-1.5 py-1 rounded bg-slate-950 border border-white/10 text-slate-100"
                    />
                  </label>
                  <label className="flex items-center gap-1 font-mono text-[11px] text-slate-400">
                    {mode === 'staged_vus' ? 'VUs' : 'RPS'}
                    <input
                      type="number"
                      min={0}
                      max={mode === 'staged_vus' ? 500 : 5000}
                      value={st.target}
                      onChange={(e) => {
                        const nextVal = Math.max(0, Number(e.target.value));
                        setStages((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, target: nextVal } : x))
                        );
                        if (mode === 'staged_vus') {
                          setMaxVus((m) => Math.min(500, Math.max(m, nextVal)));
                        }
                      }}
                      className="w-16 px-1.5 py-1 rounded bg-slate-950 border border-white/10 text-sky-300"
                    />
                  </label>
                  {stages.length > 1 && (
                    <button
                      onClick={() => setStages((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Targets */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-slate-300">
                  Target Mix (Base: <code className="text-sky-300">{baseUrl}</code>)
                </span>
                <button
                  onClick={() => setTargets((prev) => [...prev, { method: 'GET', url: '/', weight: 1 }])}
                  className="text-[11px] text-sky-400 hover:text-sky-300 flex items-center gap-0.5"
                >
                  <Plus className="h-3 w-3" /> Add Target
                </button>
              </div>
              {targets.map((t, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <select
                      value={t.method}
                      onChange={(e) =>
                        setTargets((prev) => prev.map((x, i) => (i === idx ? { ...x, method: e.target.value } : x)))
                      }
                      className="px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-emerald-300"
                    >
                      {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <input
                      value={t.url}
                      onChange={(e) =>
                        setTargets((prev) => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))
                      }
                      placeholder="/api/items or https://..."
                      className="flex-1 px-2 py-1 rounded bg-slate-950 border border-white/10 text-xs font-mono text-slate-200"
                    />
                    <input
                      type="number"
                      min={1}
                      value={t.weight}
                      onChange={(e) =>
                        setTargets((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, weight: Number(e.target.value) } : x))
                        )
                      }
                      title="Relative Weight"
                      className="w-12 px-1.5 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-center"
                    />
                    {targets.length > 1 && (
                      <button
                        onClick={() => setTargets((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  {['POST', 'PUT', 'PATCH'].includes(t.method.toUpperCase()) && (
                    <textarea
                      rows={2}
                      value={t.bodyText ?? ''}
                      onChange={(e) =>
                        setTargets((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, bodyText: e.target.value } : x))
                        )
                      }
                      placeholder='Optional JSON request body (defaults to "{}")'
                      className="w-full px-2.5 py-1 rounded bg-slate-950/90 border border-white/10 text-[11px] font-mono text-emerald-200"
                    />
                  )}
                </div>
              ))}
              {endpoints.length > 0 && (
                <select
                  value=""
                  onChange={(e) => {
                    const ep = endpoints.find((x) => x.id === e.target.value);
                    if (ep) {
                      setTargets((prev) => [...prev, { method: ep.method, url: ep.path, weight: 1 }]);
                    }
                  }}
                  className="w-full px-2.5 py-1 rounded bg-slate-900 border border-white/10 text-[11px] text-slate-300"
                >
                  <option value="">+ Quick-add from Project Endpoints...</option>
                  {endpoints.slice(0, 60).map((ep) => (
                    <option key={ep.id} value={ep.id}>
                      {ep.method} {ep.path}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Threshold Budgets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Max P95 (ms)</label>
                <input
                  value={maxP95Ms}
                  onChange={(e) => setMaxP95Ms(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-white/10 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Max P99 (ms)</label>
                <input
                  value={maxP99Ms}
                  onChange={(e) => setMaxP99Ms(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-white/10 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Max Error %</label>
                <input
                  value={maxErrorRatePct}
                  onChange={(e) => setMaxErrorRatePct(e.target.value)}
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-white/10 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">Min RPS</label>
                <input
                  value={minRps}
                  onChange={(e) => setMinRps(e.target.value)}
                  placeholder="optional"
                  className="w-full px-2 py-1 rounded bg-slate-950 border border-white/10 text-xs font-mono"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                onClick={handleSaveProfile}
                disabled={saving}
                className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5"
              >
                <Save className="h-3.5 w-3.5" />
                Save Profile
              </button>
              {runStatus === 'running' ? (
                <button
                  onClick={handleStopLoad}
                  className="px-4 py-2 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop Load Test
                </button>
              ) : (
                <button
                  onClick={handleStartLoad}
                  className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                >
                  <Play className="h-3.5 w-3.5" />
                  Launch Load Test
                </button>
              )}
            </div>
          </div>

          {/* Past Load Runs */}
          <div className="glass-panel p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold text-slate-200">Recent Load Runs</h4>
              <button onClick={loadData} className="text-[11px] text-slate-400 hover:text-sky-300 flex items-center gap-1">
                <RotateCw className="h-3 w-3" /> Refresh
              </button>
            </div>
            {runs.length === 0 ? (
              <p className="text-xs text-slate-400">No load runs recorded yet.</p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {runs.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => handleInspectPastRun(r.id)}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-xs text-left transition ${
                      activeRunId === r.id
                        ? 'bg-sky-500/10 border-sky-400/40'
                        : 'bg-slate-900/50 border-white/5 hover:border-white/15'
                    }`}
                  >
                    <div>
                      <div className="font-mono text-slate-200">{r.id}</div>
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {r.summary ? `${r.summary.avgRps} RPS · P95 ${r.summary.latency?.p95Ms}ms · ${r.summary.totalRequests} reqs` : r.status}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                        r.status === 'completed' && r.passedThresholds !== false
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : r.status === 'running'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {r.passedThresholds === false ? 'BREACH' : r.status}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right: 1Hz Telemetry Dashboard */}
        <div className="lg:col-span-7 space-y-4">
          <div className="glass-panel p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-100">Live Performance Telemetry</h3>
                {runStatus !== 'idle' && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-bold uppercase ${
                      runStatus === 'running'
                        ? 'bg-sky-500/20 text-sky-300 animate-pulse'
                        : runStatus === 'completed' && summary?.passedThresholds !== false
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {runStatus === 'completed' && summary?.passedThresholds === false ? 'THRESHOLD BREACHED' : runStatus}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPausedVisual((p) => !p)}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 flex items-center gap-1"
                >
                  <Pause className="h-3 w-3" />
                  {pausedVisual ? 'Resume Chart' : 'Pause Chart'}
                </button>
                <button
                  onClick={() => setShowDataTable((s) => !s)}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 flex items-center gap-1"
                >
                  <TableIcon className="h-3 w-3" />
                  {showDataTable ? 'Hide Table' : 'A11y Data Table'}
                </button>
              </div>
            </div>

            {/* 4 KPI Cards */}
            {activeRunTargets.length > 0 && (
              <div className="px-3 py-2 rounded-lg bg-slate-950/70 border border-white/10 flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="text-slate-400">Resolved Target:</span>
                {activeRunTargets.map((t, i) => (
                  <span key={i} className="text-sky-300 truncate max-w-full">
                    <strong className="text-emerald-300">{t.method}</strong> {t.url}
                  </span>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
                <div className="text-[11px] text-slate-400">Throughput (RPS)</div>
                <div className="text-xl font-mono font-bold text-sky-300 tabular-nums">{kpiRps}</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
                <div className="text-[11px] text-slate-400">P95 Latency</div>
                <div className="text-xl font-mono font-bold text-emerald-300 tabular-nums">{kpiP95} ms</div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
                <div className="text-[11px] text-slate-400">Error Rate</div>
                <div
                  className={`text-xl font-mono font-bold tabular-nums ${
                    kpiErrorPct > 0 ? 'text-rose-400' : 'text-slate-100'
                  }`}
                >
                  {kpiErrorPct}%
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10">
                <div className="text-[11px] text-slate-400">{runStatus === 'running' ? 'Active VUs' : 'Peak VUs'}</div>
                <div className="text-xl font-mono font-bold text-indigo-300 tabular-nums">{kpiVus}</div>
              </div>
            </div>

            {/* Pure-SVG Streaming Area/Line Chart */}
            <TelemetrySvgChart ticks={ticks} />

            {/* Latency Percentile Distribution Bar */}
            {summary?.latency && (
              <div className="p-3.5 rounded-xl bg-slate-950/70 border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-amber-400" />
                    Latency Percentiles & Distribution
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    Total: {summary.totalRequests} reqs · {Math.round((summary.bytesPerSec || 0) / 1024)} KB/s
                  </span>
                </div>
                <div className="grid grid-cols-3 sm:grid-cols-7 gap-2 text-center">
                  {[
                    ['Min', summary.latency.minMs],
                    ['Avg', summary.latency.avgMs],
                    ['P50', summary.latency.p50Ms],
                    ['P90', summary.latency.p90Ms],
                    ['P95', summary.latency.p95Ms],
                    ['P99', summary.latency.p99Ms],
                    ['Max', summary.latency.maxMs],
                  ].map(([label, val]) => (
                    <div key={String(label)} className="p-2 rounded bg-slate-900/80 border border-white/5">
                      <div className="text-[10px] text-slate-400">{label}</div>
                      <div className="text-xs font-mono font-bold text-slate-100 tabular-nums">{val}ms</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Threshold Verdicts */}
            {summary?.thresholds?.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">Threshold Verdicts</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {summary.thresholds.map((t: any, idx: number) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-lg border flex items-center justify-between text-xs ${
                        t.passed
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 font-medium">
                        {t.passed ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <XCircle className="h-4 w-4 text-rose-400" />}
                        {t.metric}
                      </span>
                      <span className="font-mono tabular-nums">
                        {t.actual}
                        {t.unit} ({t.passed ? 'PASS' : 'FAIL'} · target {t.threshold}
                        {t.unit})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Status Codes & Error Buckets */}
            {summary && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-slate-950/60 border border-white/10">
                  <div className="text-[11px] font-semibold text-slate-300 mb-2">Status Code Breakdown</div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(summary.statusCodes || {}).map(([code, count]) => (
                      <span
                        key={code}
                        className="px-2 py-0.5 rounded bg-slate-900 border border-white/10 text-[11px] font-mono text-slate-200 tabular-nums"
                      >
                        {code}: <strong>{String(count)}</strong>
                      </span>
                    ))}
                  </div>
                </div>
                {summary.errorBuckets?.length > 0 && (
                  <div className="p-3 rounded-lg bg-rose-950/20 border border-rose-500/20">
                    <div className="text-[11px] font-semibold text-rose-300 mb-2 flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5" /> Error Buckets
                    </div>
                    <div className="space-y-1 text-[11px] font-mono text-rose-200">
                      {summary.errorBuckets.map((b: any, i: number) => (
                        <div key={i} className="flex justify-between gap-2">
                          <span className="truncate">{b.error}</span>
                          <span>×{b.count}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* WCAG 2.2 AA Accessible Tabular Telemetry Fallback */}
            {showDataTable && (
              <div className="overflow-x-auto border border-white/10 rounded-lg max-h-60">
                <table className="w-full text-left text-[11px] font-mono tabular-nums">
                  <thead className="bg-slate-900 text-slate-400 sticky top-0">
                    <tr>
                      <th className="px-2.5 py-1.5">Sec</th>
                      <th className="px-2.5 py-1.5">VUs</th>
                      <th className="px-2.5 py-1.5">RPS</th>
                      <th className="px-2.5 py-1.5">P50 (ms)</th>
                      <th className="px-2.5 py-1.5">P95 (ms)</th>
                      <th className="px-2.5 py-1.5">P99 (ms)</th>
                      <th className="px-2.5 py-1.5">Err %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 text-slate-200">
                    {ticks.map((tk) => (
                      <tr key={tk.second}>
                        <td className="px-2.5 py-1">{tk.second}s</td>
                        <td className="px-2.5 py-1">{tk.activeVus}</td>
                        <td className="px-2.5 py-1 text-sky-300">{tk.rps}</td>
                        <td className="px-2.5 py-1">{tk.p50Ms}</td>
                        <td className="px-2.5 py-1 text-emerald-300">{tk.p95Ms}</td>
                        <td className="px-2.5 py-1 text-amber-300">{tk.p99Ms}</td>
                        <td className="px-2.5 py-1">{tk.errorRatePct}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function TelemetrySvgChart({ ticks }: { ticks: any[] }) {
  if (ticks.length === 0) {
    return (
      <div className="h-44 rounded-xl border border-dashed border-white/10 flex items-center justify-center text-xs text-slate-400">
        Launch a load test or select a historical run to view RPS & latency curves.
      </div>
    );
  }

  const width = 640;
  const height = 180;
  const pad = 16;
  const maxRps = Math.max(10, ...ticks.map((t) => t.rps || 0));
  const maxLat = Math.max(10, ...ticks.map((t) => t.p99Ms || t.p95Ms || 0));

  const toPoints = (getter: (t: any) => number, maxVal: number) =>
    ticks
      .map((t, idx) => {
        const x =
          ticks.length === 1
            ? width / 2
            : pad + (idx / Math.max(1, ticks.length - 1)) * (width - pad * 2);
        const y = height - pad - (Math.min(maxVal, getter(t)) / maxVal) * (height - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const rpsPoints = toPoints((t) => t.rps || 0, maxRps);
  const p95Points = toPoints((t) => t.p95Ms || 0, maxLat);
  const p50Points = toPoints((t) => t.p50Ms || 0, maxLat);

  return (
    <div className="rounded-xl bg-slate-950/90 border border-white/10 p-3 space-y-2">
      <div className="flex items-center justify-between text-[11px] text-slate-400">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-sky-400 inline-block" /> RPS (max {maxRps})
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-amber-400 inline-block" /> P95 (max {maxLat}ms)
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-0.5 bg-emerald-400 inline-block" /> P50
          </span>
        </div>
        <span className="font-mono">{ticks.length}s window</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-40 overflow-visible"
        role="img"
        aria-label="Real-time throughput and latency percentile chart"
      >
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="currentColor" className="text-slate-200 dark:text-white/10" />
        <line x1={pad} y1={height / 2} x2={width - pad} y2={height / 2} stroke="currentColor" className="text-slate-200/70 dark:text-white/5" strokeDasharray="4 4" />
        {ticks.length > 1 && (
          <>
            <polyline fill="none" stroke="#38bdf8" strokeWidth="2.2" points={rpsPoints} />
            <polyline fill="none" stroke="#f59e0b" strokeWidth="1.8" strokeDasharray="5 3" points={p95Points} />
            <polyline fill="none" stroke="#10b981" strokeWidth="1.6" points={p50Points} />
          </>
        )}
      </svg>
    </div>
  );
}
