'use client';

import {
  X,
  Radio,
  CheckCircle2,
  XCircle,
  FileText,
  Download,
  Square,
} from 'lucide-react';

export interface LiveScenarioEvent {
  scenarioId: string;
  method?: string;
  url?: string;
  status: 'passed' | 'failed';
  durationMs: number;
  statusCode?: number;
  index: number;
  total: number;
  failureMessage?: string;
}

export interface LiveExecutionModalProps {
  open: boolean;
  liveStatus: 'idle' | 'running' | 'completed' | 'cancelled' | 'error';
  liveRunId: string | null;
  liveProgress: number;
  liveTotal: number;
  livePassed: number;
  liveFailed: number;
  liveHealthScore: number | null;
  liveErrorMessage: string | null;
  liveEvents: LiveScenarioEvent[];
  isCancelling: boolean;
  onCancelRun: () => void;
  onClose: () => void;
}

export function LiveExecutionModal({
  open,
  liveStatus,
  liveRunId,
  liveProgress,
  liveTotal,
  livePassed,
  liveFailed,
  liveHealthScore,
  liveErrorMessage,
  liveEvents,
  isCancelling,
  onCancelRun,
  onClose,
}: LiveExecutionModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030712]/80 backdrop-blur-md backdrop-blur-md p-4">
      <div className="w-full max-w-2xl bg-surface border border-border rounded-2xl p-6 shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between pb-4 border-b border-border/80">
          <div className="flex items-center gap-3">
            <div
              className={`h-3 w-3 rounded-full ${
                liveStatus === 'running'
                  ? 'bg-emerald-400 animate-ping'
                  : liveStatus === 'completed'
                    ? 'bg-emerald-400'
                    : liveStatus === 'cancelled'
                      ? 'bg-amber-400'
                      : liveStatus === 'error'
                        ? 'bg-rose-500'
                        : 'bg-slate-500'
              }`}
            />
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                Live Autonomous Execution
                {liveRunId && (
                  <span className="text-xs font-mono font-normal text-slate-400">({liveRunId})</span>
                )}
              </h3>
              <p className="text-xs text-slate-400">Real-time Server-Sent Events (SSE) test execution stream</p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-surface-hover transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="py-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-semibold flex items-center gap-1.5">
              <Radio
                className={`h-3.5 w-3.5 ${liveStatus === 'running' ? 'text-primary animate-pulse' : 'text-slate-500'}`}
              />
              {liveStatus === 'running'
                ? 'Executing Scenarios...'
                : liveStatus === 'completed'
                  ? 'Execution Complete!'
                  : liveStatus === 'cancelled'
                    ? 'Execution Cancelled'
                    : liveStatus === 'error'
                      ? 'Execution Halted'
                      : 'Ready'}
            </span>
            <span className="font-mono text-slate-400">
              {livePassed + liveFailed} / {liveTotal || '...'} ({liveProgress}%)
            </span>
          </div>

          <div className="w-full h-2.5 rounded-full bg-background border border-border/60 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                liveStatus === 'cancelled'
                  ? 'bg-amber-500'
                  : 'bg-gradient-to-r from-primary to-emerald-400'
              }`}
              style={{ width: `${liveProgress}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-xs font-medium">
            <div className="flex items-center gap-4">
              <span className="text-emerald-400 flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" /> {livePassed} Passed
              </span>
              <span className="text-rose-400 flex items-center gap-1">
                <XCircle className="h-3.5 w-3.5" /> {liveFailed} Failed
              </span>
            </div>

            {(liveStatus === 'completed' || liveStatus === 'cancelled') && liveHealthScore !== null && (
              <div
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold font-mono border ${
                  liveHealthScore >= 90
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                    : liveHealthScore >= 70
                      ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                      : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                }`}
              >
                Health Score: {liveHealthScore}%
              </div>
            )}
          </div>
        </div>

        {(liveStatus === 'completed' || liveStatus === 'cancelled') && liveRunId && (
          <div className="p-3.5 rounded-xl bg-primary/10 border border-primary/20 mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-slate-200 font-medium">
              Test run {liveStatus} with <strong className="text-white">{livePassed}/{liveTotal}</strong> scenarios passed.
            </div>
            <div className="flex items-center gap-2">
              <a
                href={`/api/runs/${liveRunId}/report?format=html`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-md shadow-primary/20 transition-all"
              >
                <FileText className="h-3.5 w-3.5" /> HTML Report
              </a>
              <a
                href={`/api/runs/${liveRunId}/report?format=markdown`}
                download
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-hover hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-border transition-all"
              >
                <Download className="h-3.5 w-3.5 text-emerald-400" /> Markdown
              </a>
            </div>
          </div>
        )}

        {liveStatus === 'error' && (
          <div className="p-3 rounded-xl bg-danger/10 border border-danger/20 text-danger text-xs mb-3">
            {liveErrorMessage || 'Test execution encountered an error'}
          </div>
        )}

        <div className="flex-1 min-h-[200px] max-h-[280px] bg-background border border-border/80 rounded-xl p-3 overflow-y-auto font-mono text-xs space-y-1.5">
          {liveEvents.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-500 text-xs">
              <span className="inline-block h-3 w-3 animate-spin rounded-full border border-primary border-t-transparent mr-2" />
              Connecting to real-time execution pipeline...
            </div>
          ) : (
            liveEvents.map((evt, idx) => (
              <div key={idx} className="flex flex-col gap-0.5 border-b border-border/40 pb-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-slate-600 text-[10px]">#{evt.index}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        evt.status === 'passed'
                          ? 'bg-emerald-500/15 text-emerald-400'
                          : 'bg-rose-500/15 text-rose-400'
                      }`}
                    >
                      {evt.status === 'passed' ? 'PASS' : 'FAIL'}
                    </span>
                    <span className="text-[10px] font-bold text-blue-400">{evt.method}</span>
                    <span className="text-slate-300 truncate text-[11px]">{evt.scenarioId}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[11px]">
                    {evt.statusCode && <span className="text-slate-400">{evt.statusCode}</span>}
                    <span className="text-slate-500">{evt.durationMs}ms</span>
                  </div>
                </div>
                {evt.failureMessage && (
                  <div className="text-[10px] text-rose-400 pl-8">↳ ✗ {evt.failureMessage}</div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="pt-4 mt-4 border-t border-border/80 flex items-center justify-between gap-3">
          {liveStatus === 'running' && liveRunId ? (
            <button
              type="button"
              onClick={onCancelRun}
              disabled={isCancelling}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/30 text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Square className="h-3 w-3 fill-current" />
              {isCancelling ? 'Stopping...' : 'Cancel Run'}
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-surface-hover hover:bg-slate-700 text-slate-300 text-xs font-semibold transition-colors"
          >
            {liveStatus === 'completed' || liveStatus === 'cancelled' ? 'Done & View History' : 'Dismiss'}
          </button>
        </div>
      </div>
    </div>
  );
}

