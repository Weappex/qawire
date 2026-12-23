'use client';

import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Link2,
  Play,
  ArrowRight,
  X,
  XCircle,
} from 'lucide-react';
import { buildCurlCommand } from '@/lib/curl';
import { getCategoryBadgeClass, getMethodBadgeClass } from '@/components/ui/badges';

export type ReqInspectorTab = 'body' | 'headers' | 'query' | 'curl' | 'raw';
export type RespInspectorTab = 'body' | 'headers' | 'expected';

export function safePrettyJson(val: unknown): string {
  if (val === undefined || val === null) return '{}';
  if (typeof val === 'string') return val;
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return String(val);
  }
}

export function extractHeaderEntries(headers: unknown): Array<[string, string]> {
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return [];
  return Object.entries(headers as Record<string, unknown>).map(([k, v]) => [
    k,
    typeof v === 'string' ? v : JSON.stringify(v),
  ]);
}

export function extractQueryParams(reqData: any, fallbackPath?: string): Array<[string, string]> {
  const result = new Map<string, string>();
  if (reqData?.query && typeof reqData.query === 'object' && !Array.isArray(reqData.query)) {
    for (const [k, v] of Object.entries(reqData.query as Record<string, unknown>)) {
      if (v !== undefined) {
        result.set(k, typeof v === 'string' ? v : JSON.stringify(v));
      }
    }
  }
  const rawUrl = reqData?.url || reqData?.path || fallbackPath;
  if (typeof rawUrl === 'string' && rawUrl.includes('?')) {
    const queryStr = rawUrl.split('?').slice(1).join('?');
    try {
      const sp = new URLSearchParams(queryStr);
      sp.forEach((v, k) => {
        if (!result.has(k)) {
          result.set(k, v);
        }
      });
    } catch {
      // Ignore malformed query string
    }
  }
  return Array.from(result.entries());
}

export function KeyValueTable({
  entries,
  emptyMessage,
  copiedKey,
  copyPrefix,
  onCopy,
}: {
  entries: Array<[string, string]>;
  emptyMessage: string;
  copiedKey: string | null;
  copyPrefix: string;
  onCopy: (key: string, text: string) => void;
}) {
  if (entries.length === 0) {
    return (
      <div className="p-5 text-center text-[11px] font-mono text-slate-500">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="divide-y divide-slate-800/70">
      <div className="grid grid-cols-12 gap-2 px-3 py-1.5 bg-[#080E1C] text-[10px] font-mono uppercase text-slate-500 border-b border-slate-800/80">
        <div className="col-span-4">Key</div>
        <div className="col-span-7">Value</div>
        <div className="col-span-1 text-right">Copy</div>
      </div>
      {entries.map(([k, v]) => {
        const rowCopyId = `${copyPrefix}_${k}`;
        return (
          <div
            key={k}
            className="grid grid-cols-12 gap-2 px-3 py-2 text-[11px] font-mono items-start hover:bg-white/[0.02]"
          >
            <div className="col-span-4 text-sky-300 font-medium break-all">{k}</div>
            <div className="col-span-7 text-slate-200 break-all">{v || '""'}</div>
            <div className="col-span-1 flex justify-end">
              <button
                type="button"
                onClick={() => onCopy(rowCopyId, `${k}: ${v}`)}
                title={`Copy ${k}`}
                className="text-slate-500 hover:text-sky-300 p-0.5"
              >
                {copiedKey === rowCopyId ? (
                  <Check className="h-3 w-3 text-emerald-400" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface RequestResponseInspectorProps {
  itemKey: string;
  method: string;
  path: string;
  baseUrl?: string;
  reqData: any;
  respData: any;
  expected?: any;
  reqTab?: ReqInspectorTab;
  respTab?: RespInspectorTab;
  onReqTabChange?: (tab: ReqInspectorTab) => void;
  onRespTabChange?: (tab: RespInspectorTab) => void;
  copiedKey: string | null;
  onCopy: (key: string, text: string) => void;
  onRunScenario?: () => void;
  isRunning?: boolean;
  maxBodyHeightClass?: string;
}

export function RequestResponseInspector({
  itemKey,
  method,
  path,
  baseUrl = '',
  reqData,
  respData,
  expected,
  reqTab: controlledReqTab,
  respTab: controlledRespTab,
  onReqTabChange,
  onRespTabChange,
  copiedKey,
  onCopy,
  onRunScenario,
  isRunning = false,
  maxBodyHeightClass = 'max-h-72',
}: RequestResponseInspectorProps) {
  const [localReqTab, setLocalReqTab] = useState<ReqInspectorTab>('body');
  const [localRespTab, setLocalRespTab] = useState<RespInspectorTab>(respData ? 'body' : 'expected');

  const activeReqTab = controlledReqTab ?? localReqTab;
  const setActiveReqTab = (t: ReqInspectorTab) => {
    if (onReqTabChange) onReqTabChange(t);
    else setLocalReqTab(t);
  };

  const defaultRespTab: RespInspectorTab = respData ? 'body' : 'expected';
  const activeRespTab = controlledRespTab ?? (respData ? localRespTab : defaultRespTab);
  const setActiveRespTab = (t: RespInspectorTab) => {
    if (onRespTabChange) onRespTabChange(t);
    else setLocalRespTab(t);
  };

  const reqHeaders = extractHeaderEntries(reqData?.headers);
  const reqQuery = extractQueryParams(reqData, path);
  const hasBody =
    reqData?.body !== undefined &&
    reqData?.body !== null &&
    !(typeof reqData.body === 'string' && reqData.body.trim() === '');

  const resolvedMethod = reqData?.method || method || 'GET';
  const resolvedPath = reqData?.path || path || '/';
  const curlText = buildCurlCommand({
    method: resolvedMethod,
    baseUrl,
    path: resolvedPath,
    headers: reqData?.headers,
    query: reqData?.query,
    body: reqData?.body,
  });

  const reqCopyText =
    activeReqTab === 'body'
      ? hasBody
        ? safePrettyJson(reqData?.body)
        : '{}'
      : activeReqTab === 'headers'
        ? safePrettyJson(reqData?.headers ?? {})
        : activeReqTab === 'query'
          ? safePrettyJson(Object.fromEntries(reqQuery))
          : activeReqTab === 'curl'
            ? curlText
            : safePrettyJson(reqData ?? {});

  const respHeaders = extractHeaderEntries(respData?.headers);
  const statusCode = respData?.statusCode;
  const respBodyVal = respData?.body !== undefined ? respData.body : respData;
  const expectedStatusSummary =
    expected?.statusCode ??
    (Array.isArray(expected?.statusCodes)
      ? expected.statusCodes.join(', ')
      : Array.isArray(expected?.statusCodeRange)
        ? expected.statusCodeRange.join('-')
        : '2xx');

  const respCopyText =
    activeRespTab === 'body'
      ? safePrettyJson(respBodyVal)
      : activeRespTab === 'headers'
        ? safePrettyJson(respData?.headers ?? {})
        : safePrettyJson(expected ?? {});

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
      {/* Left Panel: Tabbed Request Inspector */}
      <div className="rounded-lg border border-slate-800 bg-[#050811] overflow-hidden flex flex-col">
        <div className="px-3 py-2 bg-[#0B1221] border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono border shrink-0 ${getMethodBadgeClass(
                resolvedMethod
              )}`}
            >
              {resolvedMethod}
            </span>
            <span className="text-[11px] font-mono text-slate-300 truncate">
              {reqData?.url || resolvedPath}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onCopy(`req_${itemKey}_${activeReqTab}`, reqCopyText)}
            className="text-[10px] font-mono text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 shrink-0"
          >
            {copiedKey === `req_${itemKey}_${activeReqTab}` ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            Copy
          </button>
        </div>

        {/* Request Sub-Tabs */}
        <div className="px-2 pt-1.5 bg-[#080E1B] border-b border-slate-800/90 flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'body' as const, label: 'Body / Payload', dot: hasBody },
              { id: 'headers' as const, label: 'Headers', count: reqHeaders.length },
              { id: 'query' as const, label: 'Query', count: reqQuery.length },
              { id: 'curl' as const, label: 'cURL' },
              { id: 'raw' as const, label: 'Raw' },
            ] as Array<{
              id: ReqInspectorTab;
              label: string;
              dot?: boolean;
              count?: number;
            }>
          ).map((tab) => {
            const selected = activeReqTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveReqTab(tab.id)}
                className={`px-2.5 py-1.5 text-[11px] font-mono border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                  selected
                    ? 'border-sky-400 text-sky-300 bg-sky-500/5 font-semibold'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                {tab.dot && <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />}
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className="px-1 py-0.2 rounded text-[9px] bg-sky-500/15 text-sky-300">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Request Tab Body */}
        <div className={`${maxBodyHeightClass} overflow-auto flex-1`}>
          {activeReqTab === 'body' &&
            (hasBody ? (
              <pre className="p-3 text-[11px] font-mono text-sky-200/90 overflow-x-auto">
                <code>{safePrettyJson(reqData?.body)}</code>
              </pre>
            ) : (
              <div className="p-6 text-center text-[11px] font-mono text-slate-500">
                No request body / payload for this scenario.
              </div>
            ))}

          {activeReqTab === 'headers' && (
            <KeyValueTable
              entries={reqHeaders}
              emptyMessage="No custom headers configured for this scenario."
              copiedKey={copiedKey}
              copyPrefix={`reqh_${itemKey}`}
              onCopy={onCopy}
            />
          )}

          {activeReqTab === 'query' && (
            <KeyValueTable
              entries={reqQuery}
              emptyMessage="No query parameters in this request."
              copiedKey={copiedKey}
              copyPrefix={`reqq_${itemKey}`}
              onCopy={onCopy}
            />
          )}

          {activeReqTab === 'curl' && (
            <pre className="p-3 text-[11px] font-mono text-amber-200/90 overflow-x-auto whitespace-pre-wrap break-all">
              <code>{curlText}</code>
            </pre>
          )}

          {activeReqTab === 'raw' && (
            <pre className="p-3 text-[11px] font-mono text-sky-200/90 overflow-x-auto">
              <code>{safePrettyJson(reqData ?? {})}</code>
            </pre>
          )}
        </div>
      </div>

      {/* Right Panel: Tabbed Response & Expected Inspector */}
      <div className="rounded-lg border border-slate-800 bg-[#050811] overflow-hidden flex flex-col">
        <div className="px-3 py-2 bg-[#0B1221] border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono text-slate-300 font-semibold">Response</span>
            {respData && statusCode ? (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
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
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-400">
                Not Run
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => onCopy(`resp_${itemKey}_${activeRespTab}`, respCopyText)}
            className="text-[10px] font-mono text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 shrink-0"
          >
            {copiedKey === `resp_${itemKey}_${activeRespTab}` ? (
              <Check className="h-3 w-3 text-emerald-400" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            Copy
          </button>
        </div>

        {/* Response Sub-Tabs */}
        <div className="px-2 pt-1.5 bg-[#080E1B] border-b border-slate-800/90 flex items-center gap-1 overflow-x-auto">
          {(
            [
              { id: 'body' as const, label: 'Body' },
              { id: 'headers' as const, label: 'Headers', count: respHeaders.length },
              { id: 'expected' as const, label: 'Expected' },
            ] as Array<{
              id: RespInspectorTab;
              label: string;
              count?: number;
            }>
          ).map((tab) => {
            const selected = activeRespTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveRespTab(tab.id)}
                className={`px-2.5 py-1.5 text-[11px] font-mono border-b-2 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                  selected
                    ? 'border-emerald-400 text-emerald-300 bg-emerald-500/5 font-semibold'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className="px-1 py-0.2 rounded text-[9px] bg-emerald-500/15 text-emerald-300">
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Response Tab Body */}
        <div className={`${maxBodyHeightClass} overflow-auto flex-1`}>
          {activeRespTab === 'body' &&
            (respData ? (
              <pre className="p-3 text-[11px] font-mono text-emerald-200/90 overflow-x-auto">
                <code>{safePrettyJson(respBodyVal)}</code>
              </pre>
            ) : (
              <div className="p-6 text-center space-y-2.5">
                <p className="text-[11px] font-mono text-slate-500">
                  No live response yet — run this scenario to inspect response data.
                </p>
                {onRunScenario && (
                  <button
                    type="button"
                    onClick={onRunScenario}
                    disabled={isRunning}
                    className="btn btn-primary text-[11px] py-1 px-3 mx-auto disabled:opacity-50"
                  >
                    <Play className={`h-3 w-3 fill-current ${isRunning ? 'animate-spin' : ''}`} />
                    Run Scenario
                  </button>
                )}
              </div>
            ))}

          {activeRespTab === 'headers' && (
            <KeyValueTable
              entries={respHeaders}
              emptyMessage="No response headers captured yet."
              copiedKey={copiedKey}
              copyPrefix={`resph_${itemKey}`}
              onCopy={onCopy}
            />
          )}

          {activeRespTab === 'expected' && (
            <div>
              <div className="px-3 py-1.5 bg-[#080E1C] border-b border-slate-800/70 flex items-center gap-3 text-[10px] font-mono text-slate-400">
                <span>
                  Expected Status:{' '}
                  <strong className="text-emerald-300">{String(expectedStatusSummary)}</strong>
                </span>
                {expected?.maxDuration && (
                  <span>
                    Max Duration:{' '}
                    <strong className="text-slate-200">{expected.maxDuration}ms</strong>
                  </span>
                )}
              </div>
              <pre className="p-3 text-[11px] font-mono text-emerald-200/90 overflow-x-auto">
                <code>{safePrettyJson(expected ?? {})}</code>
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export interface ExecutionDetailsModalData {
  id: string;
  runId?: string | null;
  name: string;
  description?: string | null;
  category: string;
  method: string;
  path: string;
  baseUrl?: string;
  executionOrder?: number;
  persona?: string | null;
  status: string | null;
  durationMs?: number | null;
  timestamp?: string | null;
  dependsOn?: string[];
  producesState?: Record<string, any>;
  reqData: any;
  respData: any;
  expected?: any;
  assertions?: any[];
  assertionsPassed?: number;
  assertionsFailed?: number;
  errorMessage?: string | null;
}

export function ExecutionDetailsModal({
  data,
  onClose,
  onRunScenario,
  isRunning = false,
}: {
  data: ExecutionDetailsModalData | null;
  onClose: () => void;
  onRunScenario?: () => void;
  isRunning?: boolean;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [data, onClose]);

  if (!data) return null;

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const assertions = Array.isArray(data.assertions) ? data.assertions : [];
  const statusCode = data.respData?.statusCode ?? null;
  const prodKeys = data.producesState ? Object.keys(data.producesState) : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-700/80 bg-[#0A101F] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-4 bg-[#0D1528] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold font-mono border shrink-0 ${getMethodBadgeClass(
                  data.method
                )}`}
              >
                {data.method}
              </span>
              <code className="text-xs font-mono text-white break-all">{data.path}</code>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase font-mono border shrink-0 ${getCategoryBadgeClass(
                  data.category
                )}`}
              >
                {data.category}
              </span>
              {data.status === 'passed' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                  <CheckCircle2 className="h-3 w-3" /> Passed
                </span>
              ) : data.status === 'failed' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-rose-500/15 text-rose-300 border border-rose-500/25">
                  <XCircle className="h-3 w-3" /> Failed
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-400 border border-slate-700">
                  Untested
                </span>
              )}
              {statusCode !== null && (
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                    statusCode >= 200 && statusCode < 300
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : statusCode >= 500
                        ? 'bg-rose-500/15 text-rose-300'
                        : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  HTTP {statusCode}
                </span>
              )}
              {typeof data.durationMs === 'number' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-300">
                  <Clock className="h-3 w-3 text-slate-500" /> {data.durationMs}ms
                </span>
              )}
            </div>
            <h3 className="text-sm font-semibold text-slate-100">{data.name}</h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onRunScenario && (
              <button
                type="button"
                onClick={onRunScenario}
                disabled={isRunning}
                className="btn btn-primary text-xs py-1.5 px-3 disabled:opacity-50"
              >
                <Play className={`h-3.5 w-3.5 fill-current ${isRunning ? 'animate-spin' : ''}`} />
                {isRunning ? 'Running...' : 'Run Again'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title="Close (Esc)"
              className="p-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Metadata Strip */}
        <div className="px-5 py-2.5 bg-[#080D1A] border-b border-slate-800/80 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px] font-mono text-slate-400 shrink-0">
          <span>
            Scenario: <strong className="text-slate-200">{data.id}</strong>
          </span>
          {data.runId && (
            <span>
              Run: <strong className="text-sky-300">{data.runId}</strong>
            </span>
          )}
          {typeof data.executionOrder === 'number' && (
            <span>
              Order: <strong className="text-slate-200">#{data.executionOrder}</strong>
            </span>
          )}
          {data.persona && data.persona !== 'default' && (
            <span className="px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300">
              Persona: {data.persona}
            </span>
          )}
          {Array.isArray(data.dependsOn) && data.dependsOn.length > 0 && (
            <span className="inline-flex items-center gap-1 text-slate-300">
              <Link2 className="h-3 w-3" /> {data.dependsOn.length} dependencies
            </span>
          )}
          {prodKeys.length > 0 && (
            <span className="inline-flex items-center gap-1 text-emerald-300/90">
              <ArrowRight className="h-3 w-3" /> produces: {prodKeys.join(', ')}
            </span>
          )}
          {data.timestamp && (
            <span>
              Executed: <strong className="text-slate-300">{new Date(data.timestamp).toLocaleString()}</strong>
            </span>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {data.description && (
            <p className="text-xs text-slate-300 bg-black/25 border border-slate-800/80 rounded-lg px-3.5 py-2.5">
              {data.description}
            </p>
          )}

          {/* Tabbed Request & Response Side-by-Side Inspector */}
          <RequestResponseInspector
            itemKey={`modal_${data.id}`}
            method={data.method}
            path={data.path}
            baseUrl={data.baseUrl}
            reqData={data.reqData}
            respData={data.respData}
            expected={data.expected}
            copiedKey={copiedKey}
            onCopy={handleCopy}
            onRunScenario={onRunScenario}
            isRunning={isRunning}
            maxBodyHeightClass="max-h-80"
          />

          {/* Error Banner */}
          {data.errorMessage && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/25 text-xs font-mono text-rose-200">
              {data.errorMessage}
            </div>
          )}

          {/* Assertions Breakdown */}
          <div className="rounded-lg border border-slate-800 bg-[#090E1A] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-100">
                Assertions Breakdown ({assertions.length})
              </span>
              {(typeof data.assertionsPassed === 'number' || typeof data.assertionsFailed === 'number') && (
                <span className="text-[11px] font-mono text-slate-400">
                  {data.assertionsPassed ?? 0} passed · {data.assertionsFailed ?? 0} failed
                </span>
              )}
            </div>

            {assertions.length > 0 ? (
              <div className="overflow-x-auto rounded border border-slate-800">
                <table className="w-full text-[11px]">
                  <thead className="bg-black/40 text-slate-400 font-mono uppercase text-[10px]">
                    <tr>
                      <th className="text-left px-3 py-2">Type</th>
                      <th className="text-left px-3 py-2">Description</th>
                      <th className="text-left px-3 py-2">Expected</th>
                      <th className="text-left px-3 py-2">Actual</th>
                      <th className="text-right px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {assertions.map((a: any, idx: number) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-mono text-sky-300">{a.type}</td>
                        <td className="px-3 py-2 text-slate-200">{a.description || a.message || '—'}</td>
                        <td className="px-3 py-2 font-mono text-slate-300 break-all max-w-xs">
                          {a.expected !== undefined ? String(a.expected) : '—'}
                        </td>
                        <td className="px-3 py-2 font-mono text-slate-300 break-all max-w-xs">
                          {a.actual !== undefined ? String(a.actual) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right">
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
                No execution assertion results recorded yet. Inspect the Expected tab above for configured contract rules.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
