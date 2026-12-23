'use client';

import { useState, useEffect, use } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { buildCurlCommand, parseCurlCommand } from '@/lib/curl';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { 
  ArrowLeft, 
  Send, 
  Clock, 
  Database, 
  CheckCircle2, 
  AlertTriangle, 
  XCircle, 
  Copy, 
  Check, 
  History,
  Code2, 
  Trash2, 
  Sparkles,
  Terminal
} from 'lucide-react';

interface HistoryItem {
  id: string;
  method: string;
  url: string;
  status: number;
  duration: number;
  timestamp: string;
}

export default function ManualTesterPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const projectId = resolvedParams.id;
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const searchParams = useSearchParams();

  const [project, setProject] = useState<any>(null);
  const [method, setMethod] = useState(searchParams.get('method') || 'GET');
  const [url, setUrl] = useState('');
  const [activeTab, setActiveTab] = useState<'body' | 'headers' | 'params' | 'auth'>('body');
  
  // Request States
  const [headers, setHeaders] = useState<{ key: string; value: string; active: boolean }[]>([
    { key: 'Content-Type', value: 'application/json', active: true },
    { key: 'Accept', value: 'application/json', active: true },
  ]);
  const [queryParams, setQueryParams] = useState<{ key: string; value: string; active: boolean }[]>([
    { key: '', value: '', active: true },
  ]);
  const [body, setBody] = useState('{\n  \n}');
  const [bearerToken, setBearerToken] = useState('');
  const [variables, setVariables] = useState<Record<string, any>>({});
  const [variableCopied, setVariableCopied] = useState<string | null>(null);

  // Response States
  const [response, setResponse] = useState<any>(null);
  const [responseHeaders, setResponseHeaders] = useState<Record<string, string>>({});
  const [statusCode, setStatusCode] = useState<number | null>(null);
  const [statusText, setStatusText] = useState<string>('');
  const [duration, setDuration] = useState<number | null>(null);
  const [bodySize, setBodySize] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [respTab, setRespTab] = useState<'pretty' | 'raw' | 'headers'>('pretty');
  const [copied, setCopied] = useState(false);

  // History & cURL State
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showImportCurl, setShowImportCurl] = useState(false);
  const [curlInput, setCurlInput] = useState('');
  const [copiedCurl, setCopiedCurl] = useState(false);

  useEffect(() => {
    api.getProject(projectId).then((proj) => {
      setProject(proj);
      const queryPath = searchParams.get('path');
      if (queryPath) {
        const cleanBase = proj.baseUrl.endsWith('/') ? proj.baseUrl.slice(0, -1) : proj.baseUrl;
        const cleanPath = queryPath.startsWith('/') ? queryPath : `/${queryPath}`;
        setUrl(`${cleanBase}${cleanPath}`);
      } else {
        setUrl(proj.baseUrl);
      }
      const queryMethod = searchParams.get('method');
      if (queryMethod) {
        setMethod(queryMethod.toUpperCase());
      }
      const queryBody = searchParams.get('body');
      if (queryBody) {
        setBody(queryBody);
        setActiveTab('body');
      }
      if (proj.config?.variables) {
        setVariables(proj.config.variables);
      }
      const varTok = proj.config?.variables?.AUTH_TOKEN;
      const authTok = proj.authConfig?.token;
      if (typeof varTok === 'string' && varTok.trim() && !varTok.startsWith('••••')) {
        setBearerToken(varTok);
      } else if (typeof authTok === 'string' && authTok.trim() && !authTok.startsWith('••••')) {
        setBearerToken(authTok);
      }
    }).catch(console.error);

    // Fetch persistent manual request history
    api.getManualHistory(projectId).then((items) => {
      if (Array.isArray(items)) {
        const mapped = items.map((i: any) => ({
          id: i.id,
          method: i.method,
          url: i.url,
          status: i.responseData?.statusCode || 200,
          duration: i.responseData?.duration || 0,
          timestamp: new Date(i.sentAt).toLocaleTimeString(),
          body: i.body,
          headers: i.headers,
        }));
        setHistory(mapped);
      }
    }).catch(console.error);
  }, [projectId, searchParams]);

  const handleSend = async () => {
    if (!url.trim()) return;

    try {
      setLoading(true);
      setError(null);
      setResponse(null);
      setStatusCode(null);

      // Build Query String
      const activeQueries = queryParams.filter(q => q.active && q.key.trim());
      let finalUrl = url;
      if (activeQueries.length > 0) {
        const search = new URLSearchParams();
        activeQueries.forEach(q => search.append(q.key.trim(), q.value.trim()));
        finalUrl += (finalUrl.includes('?') ? '&' : '?') + search.toString();
      }

      // Build Headers
      const finalHeaders: Record<string, string> = {};
      headers.filter(h => h.active && h.key.trim()).forEach(h => {
        finalHeaders[h.key.trim()] = h.value.trim();
      });

      if (bearerToken.trim() && !bearerToken.trim().startsWith('••••')) {
        finalHeaders['Authorization'] = `Bearer ${bearerToken.trim()}`;
      }

      const proxyResult = await api.sendManualRequest({
        projectId,
        method,
        url: finalUrl,
        headers: finalHeaders,
        body: ['GET', 'HEAD'].includes(method) ? undefined : body,
      });

      if (proxyResult.variables) {
        setVariables(proxyResult.variables);
        if (
          proxyResult.variables.AUTH_TOKEN &&
          typeof proxyResult.variables.AUTH_TOKEN === 'string' &&
          !proxyResult.variables.AUTH_TOKEN.startsWith('••••') &&
          !bearerToken
        ) {
          setBearerToken(proxyResult.variables.AUTH_TOKEN);
        }
      }

      setDuration(proxyResult.duration);
      setStatusCode(proxyResult.statusCode);
      setStatusText(proxyResult.statusText);
      setResponseHeaders(proxyResult.headers || {});
      setResponse(proxyResult.body);
      setBodySize(
        proxyResult.bodySize ||
        (typeof proxyResult.body === 'string'
          ? proxyResult.body.length
          : JSON.stringify(proxyResult.body || '').length)
      );

      // Add to history
      const newHistoryItem: HistoryItem = {
        id: Math.random().toString(36).substring(7),
        method,
        url: finalUrl,
        status: proxyResult.statusCode,
        duration: proxyResult.duration,
        timestamp: new Date().toLocaleTimeString(),
      };
      setHistory(prev => [newHistoryItem, ...prev.slice(0, 19)]);

    } catch (err: any) {
      setError(err.message || 'Request failed (CORS or network error)');
    } finally {
      setLoading(false);
    }
  };

  const getStatusColor = (status: number) => {
    if (status >= 200 && status < 300) return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
    if (status >= 300 && status < 400) return 'bg-blue-500/10 text-blue-400 border-blue-500/20';
    if (status >= 400 && status < 500) return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
    return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
  };

  const copyToClipboard = () => {
    if (!response) return;
    navigator.clipboard.writeText(typeof response === 'object' ? JSON.stringify(response, null, 2) : String(response));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCopyAsCurl = () => {
    const hdrs: Record<string, string> = {};
    headers.filter((h) => h.active && h.key.trim()).forEach((h) => {
      hdrs[h.key.trim()] = h.value.trim();
    });
    if (bearerToken.trim() && !hdrs['Authorization']) {
      hdrs['Authorization'] = `Bearer ${bearerToken.trim()}`;
    }
    const cmd = buildCurlCommand({
      method,
      url,
      headers: hdrs,
      body: ['GET', 'HEAD'].includes(method) ? undefined : body,
    });
    navigator.clipboard.writeText(cmd);
    setCopiedCurl(true);
    setTimeout(() => setCopiedCurl(false), 1800);
  };

  const handleImportCurl = () => {
    const parsed = parseCurlCommand(curlInput);
    if (!parsed) {
      setError('Could not parse cURL command. Make sure it starts with "curl" and includes a URL.');
      return;
    }
    setMethod(parsed.method);
    setUrl(parsed.url);
    setHeaders(parsed.headers);
    setBody(parsed.body);
    setShowImportCurl(false);
    setCurlInput('');
    setError(null);
  };

  return (
    <div className="flex flex-col h-[calc(100vh-3rem)] overflow-hidden bg-[#040711]">
      {/* Top Bar Navigation */}
      <div className="h-11 border-b border-slate-800/80 bg-[#060B17] px-5 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-3">
          <Link
            href={`/projects/${projectId}`}
            className="text-slate-500 hover:text-slate-200 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="h-4 w-px bg-[#222228]" />
          <span className="font-medium text-xs text-slate-100 flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 text-slate-400" />
            Manual HTTP Console
          </span>
          {project && (
            <span className="text-xs text-slate-500 font-mono">
              {project.name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowImportCurl((v) => !v)}
            className="btn btn-secondary text-xs py-1 px-2.5"
          >
            <Code2 className="h-3.5 w-3.5 text-slate-400" />
            Import cURL
          </button>
          <button
            type="button"
            onClick={handleCopyAsCurl}
            className="btn btn-secondary text-xs py-1 px-2.5"
          >
            {copiedCurl ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5 text-slate-400" />}
            {copiedCurl ? 'Copied cURL' : 'Copy cURL'}
          </button>
        </div>
      </div>

      {showImportCurl && (
        <div className="border-b border-slate-800/80 bg-[#0B1221]/95 px-5 py-3 flex items-center gap-2 shrink-0">
          <input
            type="text"
            value={curlInput}
            onChange={(e) => setCurlInput(e.target.value)}
            placeholder="Paste bash cURL command (e.g. curl -X POST https://... -H 'Authorization: Bearer ...' -d '{...}')"
            className="input-field font-mono text-xs flex-1"
            autoFocus
          />
          <button type="button" onClick={handleImportCurl} className="btn btn-primary text-xs shrink-0">
            Load Request
          </button>
          <button type="button" onClick={() => setShowImportCurl(false)} className="btn btn-secondary text-xs shrink-0">
            Cancel
          </button>
        </div>
      )}

      {/* Main Workspace (Split View) */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left Side: Request Editor */}
        <div className="flex-1 flex flex-col border-r border-border overflow-hidden">
          {/* Active State Variables Toolbar */}
          {Object.keys(variables).length > 0 && (
            <div className="px-4 py-2 bg-primary/5 border-b border-border/80 flex items-center gap-2 overflow-x-auto text-xs shrink-0">
              <span className="text-[11px] font-bold text-primary flex items-center gap-1 shrink-0 font-mono">
                <Sparkles className="h-3 w-3" /> State:
              </span>
              {Object.entries(variables).map(([k, v]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(`{{state:${k}}}`);
                    setVariableCopied(k);
                    setTimeout(() => setVariableCopied(null), 1500);
                  }}
                  title={`Value: ${String(v)}\nClick to copy {{state:${k}}}`}
                  className="px-2 py-0.5 rounded bg-surface hover:bg-surface-hover border border-border text-slate-300 hover:text-white font-mono text-[11px] shrink-0 transition-colors flex items-center gap-1.5"
                >
                  <span className="text-primary font-semibold">{`{{${k}}}`}</span>
                  <span className="text-slate-400 text-[10px]">({String(v).slice(0, 8)}...)</span>
                  {variableCopied === k && <Check className="h-3 w-3 text-emerald-400" />}
                </button>
              ))}
            </div>
          )}

          {/* URL & Method Bar */}
          <div className="p-4 border-b border-border bg-surface/30">
            <div className="flex items-center gap-2">
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="h-10 px-3 bg-surface border border-border rounded-xl text-xs font-bold font-mono text-primary focus:outline-none focus:border-primary shrink-0"
              >
                {['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>

              <input
                type="text"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://api.example.com/endpoint"
                className="flex-1 h-10 px-3.5 bg-surface border border-border rounded-xl text-sm font-mono text-white placeholder-slate-500 focus:outline-none focus:border-primary"
              />

              <button
                onClick={handleSend}
                disabled={loading}
                className="h-10 px-5 bg-primary hover:bg-primary-hover text-white text-xs font-semibold rounded-xl flex items-center gap-2 shadow-lg shadow-primary/20 transition-all active:scale-95 disabled:opacity-50 shrink-0"
              >
                <Send className="h-3.5 w-3.5" />
                {loading ? 'Sending...' : 'Send'}
              </button>
            </div>
          </div>

          {/* Request Sub-tabs */}
          <div className="border-b border-border bg-surface/20 px-4 flex items-center gap-4 text-xs font-medium">
            {[
              { id: 'body', label: 'Body (JSON)' },
              { id: 'headers', label: `Headers (${headers.filter(h => h.active).length})` },
              { id: 'params', label: `Params (${queryParams.filter(q => q.active && q.key).length})` },
              { id: 'auth', label: 'Auth' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`py-3 border-b-2 font-medium transition-colors ${
                  activeTab === tab.id
                    ? 'border-primary text-primary font-semibold'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Request Tab Contents */}
          <div className="flex-1 p-4 overflow-y-auto">
            {activeTab === 'body' && (
              <div className="h-full flex flex-col">
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Enter JSON payload..."
                  className="flex-1 w-full p-4 bg-surface/50 border border-border rounded-xl text-xs font-mono text-slate-200 resize-none focus:outline-none focus:border-primary"
                  rows={15}
                />
              </div>
            )}

            {activeTab === 'headers' && (
              <div className="space-y-2">
                {headers.map((h, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={h.active}
                      onChange={(e) => {
                        const next = [...headers];
                        next[i].active = e.target.checked;
                        setHeaders(next);
                      }}
                      className="rounded bg-surface border-border text-primary focus:ring-0"
                    />
                    <input
                      type="text"
                      value={h.key}
                      onChange={(e) => {
                        const next = [...headers];
                        next[i].key = e.target.value;
                        setHeaders(next);
                      }}
                      placeholder="Header Key"
                      className="flex-1 h-9 px-3 bg-surface border border-border rounded-lg text-xs font-mono text-white focus:outline-none"
                    />
                    <input
                      type="text"
                      value={h.value}
                      onChange={(e) => {
                        const next = [...headers];
                        next[i].value = e.target.value;
                        setHeaders(next);
                      }}
                      placeholder="Header Value"
                      className="flex-1 h-9 px-3 bg-surface border border-border rounded-lg text-xs font-mono text-white focus:outline-none"
                    />
                    <button
                      onClick={() => setHeaders(headers.filter((_, idx) => idx !== i))}
                      className="p-2 text-slate-500 hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                <button
                  onClick={() => setHeaders([...headers, { key: '', value: '', active: true }])}
                  className="text-xs text-primary hover:underline font-medium"
                >
                  + Add Header
                </button>
              </div>
            )}

            {activeTab === 'params' && (
              <div className="space-y-2">
                {queryParams.map((q, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={q.active}
                      onChange={(e) => {
                        const next = [...queryParams];
                        next[i].active = e.target.checked;
                        setQueryParams(next);
                      }}
                      className="rounded bg-surface border-border text-primary focus:ring-0"
                    />
                    <input
                      type="text"
                      value={q.key}
                      onChange={(e) => {
                        const next = [...queryParams];
                        next[i].key = e.target.value;
                        setQueryParams(next);
                      }}
                      placeholder="Param Key"
                      className="flex-1 h-9 px-3 bg-surface border border-border rounded-lg text-xs font-mono text-white focus:outline-none"
                    />
                    <input
                      type="text"
                      value={q.value}
                      onChange={(e) => {
                        const next = [...queryParams];
                        next[i].value = e.target.value;
                        setQueryParams(next);
                      }}
                      placeholder="Param Value"
                      className="flex-1 h-9 px-3 bg-surface border border-border rounded-lg text-xs font-mono text-white focus:outline-none"
                    />
                    <button
                      onClick={() => setQueryParams(queryParams.filter((_, idx) => idx !== i))}
                      className="p-2 text-slate-500 hover:text-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                <button
                  onClick={() => setQueryParams([...queryParams, { key: '', value: '', active: true }])}
                  className="text-xs text-primary hover:underline font-medium"
                >
                  + Add Query Param
                </button>
              </div>
            )}

            {activeTab === 'auth' && (
              <div className="space-y-4 max-w-md">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Bearer Token</label>
                  <input
                    type="password"
                    value={bearerToken}
                    onChange={(e) => setBearerToken(e.target.value)}
                    placeholder="eyJhbGciOi..."
                    className="w-full h-9 px-3 bg-surface border border-border rounded-lg text-xs font-mono text-white focus:outline-none"
                  />
                  <span className="text-[10px] text-slate-500 mt-1 block">
                    Automatically added as Authorization: Bearer &lt;token&gt;
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Response Inspector */}
        <div className="flex-1 flex flex-col overflow-hidden bg-surface/20">
          {/* Response Metrics Header */}
          <div className="h-14 border-b border-border px-5 flex items-center justify-between shrink-0 bg-surface/40">
            <div className="flex items-center gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">Response</span>
              {statusCode !== null && (
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-bold border ${getStatusColor(statusCode)}`}>
                  {statusCode} {statusText}
                </span>
              )}
            </div>

            {duration !== null && (
              <div className="flex items-center gap-4 text-xs font-mono text-slate-400">
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  {duration}ms
                </span>
                {bodySize !== null && (
                  <span className="flex items-center gap-1">
                    <Database className="h-3.5 w-3.5 text-slate-500" />
                    {bodySize} B
                  </span>
                )}
                {response && (
                  <button
                    onClick={copyToClipboard}
                    className="flex items-center gap-1 text-slate-400 hover:text-white transition-colors"
                    title="Copy Response Body"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Response Body Tabs */}
          <div className="border-b border-border bg-surface/10 px-4 flex items-center gap-4 text-xs font-medium">
            {['pretty', 'raw', 'headers'].map((tab) => (
              <button
                key={tab}
                onClick={() => setRespTab(tab as any)}
                className={`py-2 border-b-2 capitalize transition-colors ${
                  respTab === tab
                    ? 'border-primary text-primary font-semibold'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          {/* Response Content */}
          <div className="flex-1 p-4 overflow-auto">
            {loading ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-500">
                <div className="h-6 w-6 border-2 border-primary border-t-transparent rounded-full animate-spin mb-2" />
                <span className="text-xs font-mono">Executing HTTP request...</span>
              </div>
            ) : error ? (
              <div className="p-4 rounded-xl bg-danger/10 border border-danger/20 text-danger text-xs font-mono">
                {error}
              </div>
            ) : response !== null ? (
              respTab === 'pretty' ? (
                <pre className="text-xs font-mono text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {typeof response === 'object' ? JSON.stringify(response, null, 2) : String(response)}
                </pre>
              ) : respTab === 'raw' ? (
                <pre className="text-xs font-mono text-slate-300 whitespace-pre-wrap">
                  {typeof response === 'object' ? JSON.stringify(response) : String(response)}
                </pre>
              ) : (
                <div className="space-y-1 font-mono text-xs">
                  {Object.entries(responseHeaders).map(([k, v]) => (
                    <div key={k} className="flex gap-2 text-slate-300">
                      <span className="text-primary font-semibold">{k}:</span>
                      <span className="text-slate-400 break-all">{v}</span>
                    </div>
                  ))}
                </div>
              )
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-xs">
                <Send className="h-6 w-6 text-slate-600 mb-2" />
                Enter URL and click "Send" to inspect live response.
              </div>
            )}
          </div>
        </div>

        {/* History Panel (Right Sidebar) */}
        {history.length > 0 && (
          <div className="w-64 border-l border-border bg-surface/30 p-3 overflow-y-auto shrink-0 hidden lg:block">
            <div className="flex items-center justify-between mb-2">
              <div className="text-[11px] font-semibold text-slate-400 uppercase font-mono flex items-center gap-1.5">
                <History className="h-3 w-3" />
                History ({history.length})
              </div>
              <button
                onClick={() => setConfirmClearHistory(true)}
                title="Clear History"
                className="text-[10px] text-slate-500 hover:text-rose-400 p-1 transition-colors"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
            <div className="space-y-1.5">
              {history.map((item: any) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setMethod(item.method);
                    setUrl(item.url);
                    if (item.body) {
                      setBody(item.body);
                      setActiveTab('body');
                    }
                    if (item.headers && typeof item.headers === 'object') {
                      const mapped = Object.entries(item.headers).map(([k, v]) => ({
                        key: k,
                        value: String(v),
                        active: true,
                      }));
                      setHeaders(mapped);
                    }
                  }}
                  className="w-full text-left p-2 rounded-lg bg-surface/60 hover:bg-surface border border-border text-xs transition-colors group"
                >
                  <div className="flex items-center justify-between mb-0.5">
                    <span className="font-mono font-bold text-[10px] text-primary">{item.method}</span>
                    <span className={`text-[10px] px-1.5 rounded font-mono ${getStatusColor(item.status)}`}>
                      {item.status}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-300 truncate">{item.url}</div>
                  <div className="text-[10px] text-slate-500 mt-1 flex justify-between">
                    <span>{item.duration}ms</span>
                    <span>{item.timestamp}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmClearHistory}
        title="Clear Request History?"
        message="This will permanently clear all saved manual request history for this project."
        confirmLabel="Clear History"
        variant="danger"
        onConfirm={async () => {
          setConfirmClearHistory(false);
          await api.clearManualHistory(projectId);
          setHistory([]);
        }}
        onCancel={() => setConfirmClearHistory(false)}
      />
    </div>
  );
}

