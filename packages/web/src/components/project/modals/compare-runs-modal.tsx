'use client';

import {
  GitCompare,
  X,
  RefreshCw,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Minus,
  XCircle,
  CheckCircle2,
  ShieldAlert,
  Clock,
} from 'lucide-react';

export interface CompareRunsModalProps {
  open: boolean;
  runs: any[];
  baseRunId: string;
  targetRunId: string;
  loading: boolean;
  error: string | null;
  diff: any | null;
  onChangeBase: (id: string) => void;
  onChangeTarget: (id: string) => void;
  onCompare: () => void;
  onClose: () => void;
}

export function CompareRunsModal({
  open,
  runs,
  baseRunId,
  targetRunId,
  loading,
  error,
  diff,
  onChangeBase,
  onChangeTarget,
  onCompare,
  onClose,
}: CompareRunsModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030712]/80 backdrop-blur-md backdrop-blur-md p-4">
      <div className="w-full max-w-3xl bg-surface border border-border rounded-2xl p-6 shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between pb-4 border-b border-border/80">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary border border-primary/20">
              <GitCompare className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Regression & Breaking Changes Analyzer</h3>
              <p className="text-xs text-slate-400">
                Compare contract stability, test regressions, fixes, and latency drift between two test runs
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-hover transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="py-4 px-4 my-4 rounded-xl bg-background border border-border flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex-1 w-full">
            <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 font-mono">
              Base Run (Baseline)
            </label>
            <select
              value={baseRunId}
              onChange={(e) => onChangeBase(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-surface border border-border text-xs text-slate-200 font-mono focus:outline-none focus:border-primary"
            >
              {runs.map((r) => (
                <option key={`base-${r.id}`} value={r.id}>
                  {r.id} ({r.healthScore !== null ? `${r.healthScore}%` : 'N/A'}) - {new Date(r.startedAt).toLocaleTimeString()}
                </option>
              ))}
            </select>
          </div>

          <div className="text-slate-500 font-mono flex items-center justify-center pt-4 md:pt-0">
            <span className="text-xs font-bold px-2 py-1 rounded bg-surface border border-border">VS</span>
          </div>

          <div className="flex-1 w-full">
            <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 font-mono">
              Target Run (Current)
            </label>
            <select
              value={targetRunId}
              onChange={(e) => onChangeTarget(e.target.value)}
              className="w-full px-3 py-1.5 rounded-lg bg-surface border border-border text-xs text-slate-200 font-mono focus:outline-none focus:border-primary"
            >
              {runs.map((r) => (
                <option key={`target-${r.id}`} value={r.id}>
                  {r.id} ({r.healthScore !== null ? `${r.healthScore}%` : 'N/A'}) - {new Date(r.startedAt).toLocaleTimeString()}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full md:w-auto flex items-end">
            <button
              onClick={onCompare}
              disabled={loading || !baseRunId || !targetRunId}
              className="w-full md:w-auto px-4 py-2 rounded-xl bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-sm"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Re-analyze
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto space-y-4 pr-1">
          {loading ? (
            <div className="p-12 text-center text-slate-400 text-sm flex flex-col items-center justify-center">
              <RefreshCw className="h-8 w-8 text-primary animate-spin mb-3" />
              Computing regression diff, breaking contract changes, and latency delta...
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          ) : diff ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-background border border-border flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="text-center">
                    <div className="text-xs text-slate-500 uppercase font-mono">Baseline</div>
                    <div className="text-lg font-bold font-mono text-slate-300">{diff.baseHealthScore}%</div>
                  </div>
                  <span className="text-slate-600 font-bold">➔</span>
                  <div className="text-center">
                    <div className="text-xs text-slate-500 uppercase font-mono">Target</div>
                    <div className="text-lg font-bold font-mono text-white">{diff.targetHealthScore}%</div>
                  </div>
                  <div className="pl-2 border-l border-border">
                    <div
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold font-mono ${
                        diff.scoreDelta > 0
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          : diff.scoreDelta < 0
                            ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                            : 'bg-slate-500/10 text-slate-400 border border-slate-500/20'
                      }`}
                    >
                      {diff.scoreDelta > 0 ? (
                        <>
                          <TrendingUp className="h-3 w-3" /> +{diff.scoreDelta}%
                        </>
                      ) : diff.scoreDelta < 0 ? (
                        <>
                          <TrendingDown className="h-3 w-3" /> {diff.scoreDelta}%
                        </>
                      ) : (
                        <>
                          <Minus className="h-3 w-3" /> 0%
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-xs px-3 py-1 rounded-full font-bold uppercase tracking-wider ${
                    diff.overallStatus === 'improved'
                      ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                      : diff.overallStatus === 'regressed'
                        ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                        : 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                  }`}
                >
                  {diff.overallStatus}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-background border border-border text-center">
                  <div className="text-[10px] uppercase font-mono text-slate-400 font-semibold">New Regressions</div>
                  <div className={`text-xl font-bold font-mono mt-1 ${diff.regressionsCount > 0 ? 'text-rose-400' : 'text-slate-300'}`}>
                    {diff.regressionsCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-background border border-border text-center">
                  <div className="text-[10px] uppercase font-mono text-slate-400 font-semibold">Fixed Issues</div>
                  <div className={`text-xl font-bold font-mono mt-1 ${diff.fixesCount > 0 ? 'text-emerald-400' : 'text-slate-300'}`}>
                    {diff.fixesCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-background border border-border text-center">
                  <div className="text-[10px] uppercase font-mono text-slate-400 font-semibold">Contract Drift</div>
                  <div className={`text-xl font-bold font-mono mt-1 ${diff.breakingChangesCount > 0 ? 'text-amber-400' : 'text-slate-300'}`}>
                    {diff.breakingChangesCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-background border border-border text-center">
                  <div className="text-[10px] uppercase font-mono text-slate-400 font-semibold">Latency Drifts</div>
                  <div className={`text-xl font-bold font-mono mt-1 ${diff.latencyDrift.length > 0 ? 'text-indigo-400' : 'text-slate-300'}`}>
                    {diff.latencyDrift.length}
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-surface border border-border">
                <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-2 flex items-center gap-2">
                  <XCircle className="h-4 w-4 text-rose-400" />
                  New Regressions ({diff.regressions.length})
                </h4>
                {diff.regressions.length === 0 ? (
                  <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/10 text-emerald-400 text-xs flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    Zero regressions detected!
                  </div>
                ) : (
                  <div className="space-y-2 mt-2">
                    {diff.regressions.map((reg: any, idx: number) => (
                      <div key={idx} className="p-3 rounded-lg bg-rose-500/5 border border-rose-500/20 flex flex-col gap-1">
                        <div className="flex items-center gap-2 font-mono text-xs">
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 font-bold text-[10px]">
                            {reg.endpointMethod}
                          </span>
                          <span className="text-slate-300 font-semibold">{reg.endpointPath}</span>
                          <span className="text-slate-500">• {reg.scenarioTitle}</span>
                        </div>
                        <div className="text-xs text-rose-400 mt-1">{reg.reason}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-surface border border-border">
                <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-2 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  Resolved / Fixed Issues ({diff.fixes.length})
                </h4>
                {diff.fixes.length === 0 ? (
                  <div className="p-3 rounded-lg bg-background text-slate-400 text-xs">
                    No newly fixed tests compared to baseline.
                  </div>
                ) : (
                  <div className="space-y-2 mt-2">
                    {diff.fixes.map((fix: any, idx: number) => (
                      <div key={idx} className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/20 flex items-center gap-2 font-mono text-xs">
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">
                          {fix.endpointMethod}
                        </span>
                        <span className="text-slate-300 font-semibold">{fix.endpointPath}</span>
                        <span className="text-slate-400">• {fix.scenarioTitle}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-surface border border-border">
                <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-2 flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-400" />
                  Contract Drift ({diff.contractDrift.length})
                </h4>
                {diff.contractDrift.length === 0 ? (
                  <div className="p-3 rounded-lg bg-background text-slate-400 text-xs flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    No breaking contract changes detected.
                  </div>
                ) : (
                  <div className="space-y-2 mt-2">
                    {diff.contractDrift.map((drift: any, idx: number) => (
                      <div key={idx} className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/20 flex flex-col gap-1">
                        <div className="flex items-center gap-2 font-mono text-xs">
                          <span className="px-1.5 py-0.5 rounded font-bold text-[10px] uppercase bg-amber-500/20 text-amber-300">
                            {drift.severity}
                          </span>
                          <span className="text-slate-300">{drift.endpoint || 'Global API'}</span>
                        </div>
                        <div className="text-xs text-slate-300 mt-1">{drift.description || drift.message}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-xl bg-surface border border-border">
                <h4 className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-2 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-indigo-400" />
                  Latency Degradation ({diff.latencyDrift.length})
                </h4>
                {diff.latencyDrift.length === 0 ? (
                  <div className="p-3 rounded-lg bg-background text-slate-400 text-xs flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    No performance degradation detected.
                  </div>
                ) : (
                  <div className="space-y-2 mt-2">
                    {diff.latencyDrift.map((lat: any, idx: number) => (
                      <div key={idx} className="p-3 rounded-lg bg-indigo-500/5 border border-indigo-500/20 flex items-center justify-between text-xs">
                        <div className="font-mono text-slate-300">{lat.endpointPath || lat.endpoint}</div>
                        <div className="flex items-center gap-3 font-mono">
                          <span className="text-slate-500">{lat.baseLatencyMs ?? lat.baseDurationMs}ms</span>
                          <span className="text-slate-600">➔</span>
                          <span className="text-slate-200 font-bold">{lat.targetLatencyMs ?? lat.targetDurationMs}ms</span>
                          <span className="text-rose-400 font-bold">+{lat.increasePercentage ?? lat.percentChange}%</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex items-center justify-end pt-4 mt-4 border-t border-border/80">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-surface-hover hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors"
          >
            Close Diff Viewer
          </button>
        </div>
      </div>
    </div>
  );
}

