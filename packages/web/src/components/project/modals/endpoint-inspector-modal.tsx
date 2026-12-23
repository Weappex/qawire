'use client';

import Link from 'next/link';
import { X, Zap, Layers, Sparkles, Radar, Play } from 'lucide-react';
import { getMethodBadgeClass, getCategoryBadgeClass } from '@/components/ui/badges';

export interface EndpointInspectorModalProps {
  projectId: string;
  baseUrl: string;
  selectedEndpoint: any | null;
  detailedEndpoint: any | null;
  loading: boolean;
  scenarios: any[];
  isProbing: boolean;
  isTesting: boolean;
  onProbe: (ep: any) => void;
  onTest: (ep: any) => void;
  onClose: () => void;
}

export function EndpointInspectorModal({
  projectId,
  baseUrl,
  selectedEndpoint,
  detailedEndpoint,
  loading,
  scenarios,
  isProbing,
  isTesting,
  onProbe,
  onTest,
  onClose,
}: EndpointInspectorModalProps) {
  if (!selectedEndpoint) return null;

  const fields = detailedEndpoint?.fields || [];
  const sampleBody: Record<string, any> = {};
  fields.forEach((f: any) => {
    if (f.location === 'body') {
      const nameLower = String(f.name || '').toLowerCase();
      if (f.type === 'number' || f.type === 'integer') sampleBody[f.name] = 1;
      else if (f.type === 'boolean') sampleBody[f.name] = true;
      else if (nameLower.includes('email')) sampleBody[f.name] = 'user@example.com';
      else if (nameLower.includes('pass')) sampleBody[f.name] = 'SecurePass123!';
      else if (f.format === 'date-time' || f.format === 'date' || nameLower.includes('date')) {
        sampleBody[f.name] = nameLower.includes('end') ? '2027-06-30T00:00:00Z' : '2026-09-01T00:00:00Z';
      } else if (f.format === 'uuid') {
        sampleBody[f.name] = '00000000-0000-0000-0000-000000000000';
      } else {
        sampleBody[f.name] = `Sample ${f.name}`;
      }
    }
  });
  const hasBody = Object.keys(sampleBody).length > 0;
  const manualUrl = `/projects/${projectId}/manual?method=${selectedEndpoint.method}&path=${encodeURIComponent(selectedEndpoint.path)}${hasBody ? '&body=' + encodeURIComponent(JSON.stringify(sampleBody, null, 2)) : ''}`;

  const epScenarios = scenarios.filter((s) => s.endpointId === selectedEndpoint.id);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030712]/80 backdrop-blur-md backdrop-blur-md p-4">
      <div className="w-full max-w-3xl bg-surface border border-border rounded-2xl p-6 shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-start justify-between pb-4 border-b border-border/80">
          <div className="flex items-start gap-3">
            <span
              className={`px-2.5 py-1 rounded-md text-xs font-bold font-mono border mt-0.5 ${getMethodBadgeClass(selectedEndpoint.method)}`}
            >
              {selectedEndpoint.method}
            </span>
            <div>
              <h3 className="text-base font-bold text-white font-mono flex items-center gap-2 flex-wrap">
                {selectedEndpoint.path}
                {selectedEndpoint.authRequired ? (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 font-normal">
                    Auth Required
                  </span>
                ) : (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-normal">
                    Public
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-400 mt-1">{selectedEndpoint.summary || 'No summary provided'}</p>
              <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                {baseUrl}
                {selectedEndpoint.path}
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

        {/* Action Strip */}
        <div className="py-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onProbe(selectedEndpoint)}
              disabled={isProbing}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 border border-indigo-500/30 text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Radar className={`h-3.5 w-3.5 ${isProbing ? 'animate-spin' : ''}`} />
              {isProbing ? 'Probing...' : 'Live Probe Validations'}
            </button>
            <button
              type="button"
              onClick={() => onTest(selectedEndpoint)}
              disabled={isTesting}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold transition-colors disabled:opacity-50"
            >
              <Play className={`h-3.5 w-3.5 fill-current ${isTesting ? 'animate-spin' : ''}`} />
              {isTesting ? 'Testing...' : 'Test Endpoint'}
            </button>
          </div>

          <Link
            href={manualUrl}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold shadow-md shadow-primary/20 transition-all active:scale-95"
          >
            <Zap className="h-3.5 w-3.5" />
            Launch Manual Console
          </Link>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto space-y-6 pr-1">
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 font-mono flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-primary" />
                Field Schemas & Validation Rules
              </h4>
              <span className="text-[11px] font-mono text-slate-500">{fields.length} fields discovered</span>
            </div>

            {loading ? (
              <div className="p-8 text-center text-slate-400 text-xs">
                <div className="inline-block h-4 w-4 animate-spin rounded-full border border-primary border-t-transparent mr-2" />
                Inspecting schema & validation rules...
              </div>
            ) : fields.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 bg-background/50 rounded-xl border border-border/50">
                This endpoint does not accept body or query parameters (parameterless).
              </div>
            ) : (
              <div className="space-y-2">
                {fields.map((f: any) => (
                  <div key={f.id} className="p-3 rounded-xl bg-background border border-border/70 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-white">{f.name}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-300 uppercase">
                          {f.location}
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/20">
                          {f.type}
                        </span>
                      </div>
                      {f.required ? (
                        <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20">
                          REQUIRED
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                          OPTIONAL
                        </span>
                      )}
                    </div>

                    {f.validations && f.validations.length > 0 && (
                      <div className="pt-2 border-t border-border/40 flex flex-wrap gap-1.5 items-center">
                        <span className="text-[10px] text-slate-500 font-mono">Validations:</span>
                        {f.validations.map((val: any) => (
                          <span
                            key={val.id}
                            title={val.errorMessage || val.params?.rule}
                            className={`text-[10px] font-mono px-2 py-0.5 rounded border ${
                              val.verified
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : 'bg-slate-800/80 text-slate-300 border-border'
                            }`}
                          >
                            {val.verified ? '✓ ' : ''}
                            {val.params?.rule || val.type}
                            {val.errorMessage && ` (${val.errorMessage})`}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 font-mono flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-indigo-400" />
                Targeted AI Test Scenarios
              </h4>
              <span className="text-[11px] font-mono text-slate-500">{epScenarios.length} scenarios</span>
            </div>

            {epScenarios.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 bg-background/50 rounded-xl border border-border/50">
                No scenarios generated for this endpoint yet. Click &quot;AI Generate&quot; to build tests.
              </div>
            ) : (
              <div className="space-y-2">
                {epScenarios.map((sc: any) => (
                  <div key={sc.id} className="p-3 rounded-xl bg-background border border-border/70 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono border shrink-0 ${getCategoryBadgeClass(sc.category)}`}>
                        {sc.category}
                      </span>
                      <span className="text-xs font-semibold text-white truncate">{sc.name}</span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-400 shrink-0">
                      HTTP {sc.expected?.statusCode || 200}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

