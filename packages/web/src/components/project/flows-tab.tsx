'use client';

import { Workflow, Play, CheckCircle2, XCircle, Plus, Sparkles, Pencil, Trash2, User } from 'lucide-react';
import { formatStatusExpectationInput } from '@qawire/shared';

export interface FlowsTabProps {
  flows: any[];
  runningFlowId: string | null;
  onRunFlow: (flow: any) => void;
  onAddFlow: (initialMode?: 'manual' | 'ai' | 'import') => void;
  onEditFlow: (flow: any) => void;
  onDeleteFlow: (flow: any) => void;
}

export function FlowsTab({
  flows,
  runningFlowId,
  onRunFlow,
  onAddFlow,
  onEditFlow,
  onDeleteFlow,
}: FlowsTabProps) {
  return (
    <div className="panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-800/80">
        <div>
          <h2 className="text-sm font-semibold text-slate-100">Business Flows</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Multi-step, multi-persona journeys chained in dependency order.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onAddFlow('ai')}
            className="btn btn-secondary text-xs"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#38BDF8]" />
            AI Compose Flow
          </button>
          <button
            type="button"
            onClick={() => onAddFlow('manual')}
            className="btn btn-primary text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            New Flow
          </button>
        </div>
      </div>

      {flows.length === 0 ? (
        <div className="p-10 text-center text-slate-400 text-xs space-y-3">
          <Workflow className="h-8 w-8 text-slate-500 mx-auto opacity-60" />
          <p>No business flows yet. Build one manually, describe a journey with AI, or import from Manual Console history.</p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button type="button" onClick={() => onAddFlow('manual')} className="btn btn-secondary text-xs">
              <Plus className="h-3.5 w-3.5" />
              Manual Builder
            </button>
            <button type="button" onClick={() => onAddFlow('ai')} className="btn btn-primary text-xs">
              <Sparkles className="h-3.5 w-3.5" />
              Describe with AI
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {flows.map((flow) => (
            <div key={flow.id} className="p-4 rounded-lg bg-[#0F172A]/85 border border-slate-800/80">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-semibold text-slate-100">{flow.name}</h3>
                  <span className="text-[11px] px-2 py-0.5 rounded font-mono bg-[#131E35]/90 text-slate-400 border border-slate-700/70 capitalize">
                    {flow.domain || 'custom'}
                  </span>
                  {flow.lastRunPassed !== null && flow.lastRunPassed !== undefined && (
                    <span
                      className={`text-[11px] font-mono px-2 py-0.5 rounded border inline-flex items-center gap-1 ${
                        flow.lastRunPassed
                          ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                          : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                      }`}
                    >
                      {flow.lastRunPassed ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <XCircle className="h-3 w-3" />
                      )}
                      {flow.lastRunPassed ? 'Passed' : 'Failed'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onEditFlow(flow)}
                    className="btn btn-secondary text-xs py-1 px-2.5"
                    title="Edit Flow Steps"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteFlow(flow)}
                    className="p-1.5 rounded text-slate-500 hover:text-rose-400 hover:bg-[#131E35]/90"
                    title="Delete Flow"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunFlow(flow)}
                    disabled={runningFlowId === flow.id}
                    className="btn btn-primary text-xs py-1 px-3 disabled:opacity-50"
                  >
                    <Play
                      className={`h-3 w-3 fill-current ${runningFlowId === flow.id ? 'animate-spin' : ''}`}
                    />
                    {runningFlowId === flow.id ? 'Running...' : 'Run Flow'}
                  </button>
                </div>
              </div>

              {flow.description && (
                <p className="text-xs text-slate-400 mb-3">{flow.description}</p>
              )}

              <div className="space-y-1.5">
                {flow.steps?.map((step: any, sIdx: number) => {
                  const expText = formatStatusExpectationInput(
                    step.expectedConfig || { statusCode: step.expectedStatus || 200 }
                  );
                  const exprCount = step.expectedConfig?.expressions?.length || 0;
                  const typeCount = step.expectedConfig?.fieldTypes?.length || 0;
                  return (
                    <div
                      key={step.id || sIdx}
                      className="flex items-center gap-2.5 text-xs bg-[#0B1221]/95 px-3 py-2 rounded border border-slate-800/80 flex-wrap"
                    >
                      <span className="h-5 w-5 rounded bg-[#131E35]/90 border border-slate-700/70 text-slate-300 font-mono font-semibold flex items-center justify-center shrink-0 text-[11px]">
                        {step.stepOrder || sIdx + 1}
                      </span>
                      {step.method && (
                        <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#131E35]/90 text-slate-300 border border-slate-700/70">
                          {step.method}
                        </span>
                      )}
                      <span className="font-medium text-slate-200">{step.action}</span>
                      {step.path && (
                        <span className="font-mono text-[11px] text-slate-500 truncate max-w-[240px]">
                          {step.path}
                        </span>
                      )}
                      {step.persona && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono bg-sky-500/10 text-sky-300 border border-sky-500/20">
                          <User className="h-2.5 w-2.5" />
                          {step.persona}
                        </span>
                      )}
                      {(exprCount > 0 || typeCount > 0) && (
                        <span className="text-[10px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded">
                          +{exprCount + typeCount} checks
                        </span>
                      )}
                      <span className="text-slate-500 font-mono ml-auto text-[11px]">
                        HTTP {expText}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
