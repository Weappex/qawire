'use client';

import { useState, useEffect } from 'react';
import { api } from '@/lib/api';
import { useTheme, type ThemePreference, type AccentTheme } from '@/components/theme/theme-provider';
import { 
  Settings as SettingsIcon, 
  Sparkles, 
  ShieldCheck, 
  Clock, 
  Zap, 
  Save, 
  CheckCircle2, 
  XCircle, 
  RefreshCw, 
  Eye, 
  EyeOff, 
  Sliders, 
  FileText, 
  Globe, 
  Info,
  Server,
  Sun,
  Moon,
  Monitor
} from 'lucide-react';

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Settings State
  const [provider, setProvider] = useState<'gemini' | 'openai' | 'claude' | 'ollama' | 'groq' | 'custom'>('gemini');
  const [model, setModel] = useState('gemini-2.5-flash');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [temperature, setTemperature] = useState(0.1);
  const [showApiKey, setShowApiKey] = useState(false);

  // Testing Defaults
  const [timeout, setTimeoutVal] = useState(30000);
  const [rateLimit, setRateLimit] = useState(10);
  const [retries, setRetries] = useState(2);
  const [securityEnabled, setSecurityEnabled] = useState(true);
  const [cleanupAfterRun, setCleanupAfterRun] = useState(true);
  const [locale, setLocale] = useState('en');

  // Reporting
  const [defaultFormat, setDefaultFormat] = useState('html');
  const [includeRequestBodies, setIncludeRequestBodies] = useState(true);
  const [includeResponseBodies, setIncludeResponseBodies] = useState(true);

  // Appearance
  const {
    theme: globalTheme,
    setTheme: setGlobalTheme,
    accent: globalAccent,
    setAccent: setGlobalAccent,
  } = useTheme();
  const [theme, setTheme] = useState<'dark' | 'light' | 'system'>(globalTheme);
  const [accent, setAccent] = useState<AccentTheme>(globalAccent);
  const [language, setLanguage] = useState<'en' | 'ar'>('en');

  useEffect(() => {
    setTheme(globalTheme);
  }, [globalTheme]);

  useEffect(() => {
    setAccent(globalAccent);
  }, [globalAccent]);

  // LLM Test Connection State
  const [testingConnection, setTestingConnection] = useState(false);
  const [testResult, setTestResult] = useState<{
    connected: boolean;
    responseTime?: number;
    message?: string;
  } | null>(null);

  // Open-Core License State
  const [licenseStatus, setLicenseStatus] = useState<any | null>(null);
  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [trialEmail, setTrialEmail] = useState('');
  const [trialOrg, setTrialOrg] = useState('');
  const [licenseBusy, setLicenseBusy] = useState(false);
  const [licenseFeedback, setLicenseFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadLicense = async () => {
    try {
      const status = await api.getLicense();
      setLicenseStatus(status);
    } catch {
      // Ignore if unreachable
    }
  };

  useEffect(() => {
    loadLicense();
  }, []);

  const handleStartTrial = async () => {
    if (!trialEmail.trim()) return;
    setLicenseBusy(true);
    setLicenseFeedback(null);
    try {
      const next = await api.startLicenseTrial({
        email: trialEmail.trim(),
        organization: trialOrg.trim() || undefined,
      });
      setLicenseStatus(next);
      setTrialEmail('');
      setTrialOrg('');
      setLicenseFeedback({ ok: true, msg: '14-day Pro Trial activated! All Pro features are now unlocked.' });
    } catch (err: any) {
      setLicenseFeedback({ ok: false, msg: err.message || 'Failed to start Pro Trial' });
    } finally {
      setLicenseBusy(false);
    }
  };

  const handleActivateLicense = async () => {
    if (!licenseKeyInput.trim()) return;
    setLicenseBusy(true);
    setLicenseFeedback(null);
    try {
      const next = await api.activateLicense(licenseKeyInput.trim());
      setLicenseStatus(next);
      setLicenseKeyInput('');
      setLicenseFeedback({ ok: true, msg: `License activated (${String(next.plan || 'pro').toUpperCase()})!` });
    } catch (err: any) {
      setLicenseFeedback({ ok: false, msg: err.message || 'Invalid license key' });
    } finally {
      setLicenseBusy(false);
    }
  };

  const handleClearLicense = async () => {
    setLicenseBusy(true);
    setLicenseFeedback(null);
    try {
      const next = await api.clearLicense();
      setLicenseStatus(next);
      setLicenseFeedback({ ok: true, msg: 'Stored license key removed.' });
    } catch (err: any) {
      setLicenseFeedback({ ok: false, msg: err.message || 'Failed to remove license key' });
    } finally {
      setLicenseBusy(false);
    }
  };

  useEffect(() => {
    async function loadSettings() {
      try {
        setLoading(true);
        const data = await api.getSettings();
        if (data) {
          if (data.llm) {
            setProvider(data.llm.provider || 'gemini');
            setModel(data.llm.model || 'gemini-2.5-flash');
            setApiKey(data.llm.apiKey || '');
            setBaseUrl(data.llm.baseUrl || '');
            setTemperature(data.llm.temperature ?? 0.1);
          }
          if (data.testing) {
            setTimeoutVal(data.testing.timeout ?? 30000);
            setRateLimit(data.testing.rateLimit ?? 10);
            setRetries(data.testing.retries ?? 2);
            setSecurityEnabled(data.testing.securityEnabled ?? true);
            setCleanupAfterRun(data.testing.cleanupAfterRun ?? true);
            setLocale(data.testing.locale || 'en');
          }
          if (data.reporting) {
            setDefaultFormat(data.reporting.defaultFormat || 'html');
            setIncludeRequestBodies(data.reporting.includeRequestBodies ?? true);
            setIncludeResponseBodies(data.reporting.includeResponseBodies ?? true);
          }
          if (data.ui) {
            if (!window.localStorage.getItem('qawire-theme') && data.ui.theme) {
              setTheme(data.ui.theme);
              setGlobalTheme(data.ui.theme);
            }
            if (!window.localStorage.getItem('qawire-accent') && data.ui.accent) {
              setAccent(data.ui.accent);
              setGlobalAccent(data.ui.accent);
            }
            setLanguage(data.ui.language || 'en');
          }
        }
      } catch (err: any) {
        setError(err.message || 'Failed to load settings');
      } finally {
        setLoading(false);
      }
    }
    loadSettings();
  }, []);

  const handleTestConnection = async () => {
    setTestingConnection(true);
    setTestResult(null);
    try {
      const res = await api.testLLMConnection({
        provider,
        model,
        apiKey,
        baseUrl: baseUrl || undefined,
      });
      setTestResult({
        connected: Boolean(res?.connected ?? true),
        responseTime: res?.responseTime ?? res?.data?.responseTime,
        message: res?.message || res?.data?.message || 'Connection verified successfully',
      });
    } catch (err: any) {
      setTestResult({
        connected: false,
        message: err.message || 'Connection test failed',
      });
    } finally {
      setTestingConnection(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSaveSuccess(false);
    setError(null);
    try {
      await api.updateSettings({
        llm: {
          provider,
          model,
          apiKey,
          baseUrl: baseUrl || null,
          temperature,
        },
        testing: {
          timeout,
          rateLimit,
          retries,
          securityEnabled,
          cleanupAfterRun,
          locale,
        },
        reporting: {
          defaultFormat: defaultFormat as any,
          includeRequestBodies,
          includeResponseBodies,
        },
        ui: {
          theme,
          accent,
          language,
        },
      });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 4000);
    } catch (err: any) {
      setError(err.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 text-slate-400">
        <RefreshCw className="h-6 w-6 animate-spin text-primary mr-3" />
        Loading application settings...
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-8 w-full">
      {/* Header */}
      <div className="flex items-center justify-between pb-5 mb-6 border-b border-slate-800/80">
        <div>
          <h1 className="text-xl font-semibold text-slate-100 tracking-tight">Settings</h1>
          <p className="text-xs text-slate-400 mt-1">
            Configure LLM providers, execution defaults, and report output preferences.
          </p>
        </div>

        <button
          onClick={handleSave}
          disabled={saving}
          className="btn btn-primary text-xs disabled:opacity-50"
        >
          {saving ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>

      {saveSuccess && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm flex items-center gap-2 shadow-sm animate-in fade-in">
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          Settings saved successfully to the database!
        </div>
      )}

      {error && (
        <div className="mb-6 p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-sm flex items-center gap-2 shadow-sm">
          <XCircle className="h-5 w-5 shrink-0" />
          {error}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-8">
        {/* Section 0: Open-Core License & Plan */}
        <div id="license" className="glass-panel p-6 space-y-5 scroll-mt-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/80">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-sky-400" />
              <h2 className="text-base font-bold text-white">License &amp; Plan (Open-Core)</h2>
            </div>
            {licenseStatus && (
              <span
                className={`text-[11px] font-mono font-bold uppercase px-2.5 py-1 rounded-full border self-start sm:self-auto ${
                  licenseStatus.plan === 'community'
                    ? 'bg-slate-800/70 text-slate-300 border-slate-700'
                    : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                }`}
              >
                {licenseStatus.plan}
                {licenseStatus.billingCycle &&
                licenseStatus.plan !== 'community' &&
                licenseStatus.plan !== 'trial' &&
                licenseStatus.billingCycle !== 'free'
                  ? ` · ${licenseStatus.billingCycle}`
                  : ''}
                {typeof licenseStatus.daysRemaining === 'number'
                  ? ` · ${licenseStatus.daysRemaining}d left`
                  : licenseStatus.expiresAt === null && licenseStatus.plan !== 'community' && licenseStatus.billingCycle !== 'perpetual'
                    ? ' · Perpetual'
                    : ''}
              </span>
            )}
          </div>

          {licenseStatus && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-background border border-border">
                <div className="text-[10px] font-mono uppercase text-slate-400">Load Concurrency</div>
                <div className="font-bold text-slate-100 mt-1">
                  Up to {licenseStatus.limits?.maxVus ?? 15} VUs / {licenseStatus.limits?.maxRps ?? 50} RPS
                </div>
              </div>
              <div className="p-3 rounded-xl bg-background border border-border">
                <div className="text-[10px] font-mono uppercase text-slate-400">gRPC &amp; WebSocket/SignalR</div>
                <div className={`font-bold mt-1 ${licenseStatus.features?.protocols_studio ? 'text-emerald-400' : 'text-slate-400'}`}>
                  {licenseStatus.features?.protocols_studio ? 'Unlocked' : 'Lifetime / Pro'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-background border border-border">
                <div className="text-[10px] font-mono uppercase text-slate-400">Business Flows</div>
                <div className={`font-bold mt-1 ${licenseStatus.features?.unlimited_flows ? 'text-emerald-400' : 'text-slate-400'}`}>
                  {licenseStatus.features?.unlimited_flows
                    ? 'Unlimited'
                    : `Up to ${licenseStatus.limits?.maxFlows ?? 2} · Lifetime / Pro`}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-background border border-border">
                <div className="text-[10px] font-mono uppercase text-slate-400">Frontend Guide &amp; Prototype</div>
                <div className={`font-bold mt-1 ${licenseStatus.features?.frontend_guide ? 'text-emerald-400' : 'text-slate-400'}`}>
                  {licenseStatus.features?.frontend_guide ? 'Unlocked' : 'Pro Monthly/Annual'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-background border border-border">
                <div className="text-[10px] font-mono uppercase text-slate-400">Multi-Persona Security</div>
                <div className={`font-bold mt-1 ${licenseStatus.features?.multi_persona_security ? 'text-emerald-400' : 'text-slate-400'}`}>
                  {licenseStatus.features?.multi_persona_security ? 'Unlocked' : 'Pro Monthly/Annual'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-background border border-border">
                <div className="text-[10px] font-mono uppercase text-slate-400">Executive PDF &amp; CI JUnit</div>
                <div
                  className={`font-bold mt-1 ${
                    licenseStatus.features?.executive_audit_report && licenseStatus.features?.ci_junit_gate
                      ? 'text-emerald-400'
                      : 'text-slate-400'
                  }`}
                >
                  {licenseStatus.features?.executive_audit_report && licenseStatus.features?.ci_junit_gate
                    ? 'Unlocked'
                    : 'Pro Monthly/Annual'}
                </div>
              </div>
            </div>
          )}

          {/* Tier Comparison Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px]">
            <div className="p-3 rounded-xl border border-border bg-background/60 space-y-1">
              <div className="font-bold text-slate-200">Community (Free)</div>
              <div className="text-slate-400 leading-relaxed">
                REST discovery &amp; tests, single persona, up to 2 flows, 15 VUs / 50 RPS.
              </div>
            </div>
            <div className="p-3 rounded-xl border border-indigo-500/30 bg-indigo-500/[0.05] space-y-1">
              <div className="font-bold text-indigo-300">Lifetime (One-Time · Core Unlocked)</div>
              <div className="text-slate-300 leading-relaxed">
                Perpetual key: gRPC &amp; WebSocket/SignalR Studio, unlimited flows, 100 VUs / 1,000 RPS.
              </div>
            </div>
            <div className="p-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.05] space-y-1">
              <div className="font-bold text-emerald-300">Pro Monthly/Annual (All-Access)</div>
              <div className="text-slate-300 leading-relaxed">
                Everything unlocked: 500 VUs, Multi-Persona Security, Frontend Guide, Executive PDF &amp; JUnit CI.
              </div>
            </div>
          </div>

          {licenseFeedback && (
            <div
              className={`p-3 rounded-xl text-xs border ${
                licenseFeedback.ok
                  ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/25 text-rose-400'
              }`}
            >
              {licenseFeedback.msg}
            </div>
          )}

          {licenseStatus?.error && !licenseFeedback && (
            <div className="p-3 rounded-xl text-xs border bg-amber-500/10 border-amber-500/25 text-amber-400">
              {licenseStatus.error}
            </div>
          )}

          {licenseStatus?.trialAvailable && licenseStatus?.plan === 'community' && (
            <div className="p-4 rounded-xl border border-sky-500/25 bg-sky-500/[0.05] space-y-3">
              <div className="text-xs font-bold text-slate-100">
                Start Free 14-Day Pro Trial (Offline Local Evaluation)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input
                  type="email"
                  value={trialEmail}
                  onChange={(e) => setTrialEmail(e.target.value)}
                  placeholder="Work email"
                  className="px-3 py-2 rounded-lg bg-background border border-border text-xs text-slate-200 focus:outline-none focus:border-primary"
                />
                <input
                  type="text"
                  value={trialOrg}
                  onChange={(e) => setTrialOrg(e.target.value)}
                  placeholder="Company / team (optional)"
                  className="px-3 py-2 rounded-lg bg-background border border-border text-xs text-slate-200 focus:outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={handleStartTrial}
                  disabled={licenseBusy || !trialEmail.trim()}
                  className="btn btn-primary text-xs disabled:opacity-50"
                >
                  Start 14-Day Trial
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider font-mono">
              Offline Ed25519 License Key (QAWIRE1....)
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                value={licenseKeyInput}
                onChange={(e) => setLicenseKeyInput(e.target.value)}
                placeholder="Paste QAWIRE1.<payload>.<signature>"
                className="flex-1 px-3.5 py-2 rounded-xl bg-background border border-border text-xs font-mono text-slate-200 focus:outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={handleActivateLicense}
                disabled={licenseBusy || !licenseKeyInput.trim()}
                className="btn btn-secondary text-xs disabled:opacity-50"
              >
                Activate Key
              </button>
              {licenseStatus?.source === 'stored_key' && (
                <button
                  type="button"
                  onClick={handleClearLicense}
                  disabled={licenseBusy}
                  className="btn btn-danger text-xs disabled:opacity-50"
                >
                  Remove Key
                </button>
              )}
            </div>
            {licenseStatus?.licensedTo && (
              <p className="text-[11px] text-slate-400">
                Licensed to <span className="font-semibold text-slate-200">{licenseStatus.licensedTo}</span>
                {typeof licenseStatus.seats === 'number' ? ` · ${licenseStatus.seats} seats` : ''}
                {licenseStatus.source === 'env' ? ' (via QAWIRE_LICENSE_KEY env)' : ''}
              </p>
            )}
          </div>
        </div>

        {/* Section 1: LLM Configuration */}
        <div className="glass-panel p-6 space-y-6">
          <div className="flex items-center gap-2 pb-3 border-b border-border/80">
            <Sparkles className="h-5 w-5 text-indigo-400" />
            <h2 className="text-base font-bold text-white">AI Intelligence & LLM Configuration</h2>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 font-mono">
              AI Provider
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                { id: 'gemini', label: 'Google Gemini' },
                { id: 'openai', label: 'OpenAI GPT' },
                { id: 'claude', label: 'Anthropic Claude' },
                { id: 'groq', label: 'Groq (Fast)' },
                { id: 'ollama', label: 'Local Ollama' },
              ].map((p) => (
                <button
                  type="button"
                  key={p.id}
                  onClick={() => {
                    setProvider(p.id as any);
                    if (p.id === 'gemini') setModel('gemini-2.5-flash');
                    else if (p.id === 'openai') setModel('gpt-4o-mini');
                    else if (p.id === 'claude') setModel('claude-sonnet-4-20250514');
                    else if (p.id === 'groq') setModel('llama-3.3-70b-versatile');
                    else if (p.id === 'ollama') setModel('llama3.1');
                  }}
                  className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                    provider === p.id
                      ? 'bg-primary/10 border-primary text-white shadow-sm'
                      : 'bg-background border-border text-slate-400 hover:text-slate-200 hover:bg-surface-hover'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${provider === p.id ? 'bg-primary' : 'bg-slate-600'}`} />
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5 font-mono">
                Model Name
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="e.g. gemini-2.5-flash or gpt-4o-mini"
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-slate-200 text-sm font-mono focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5 font-mono">
                API Key
              </label>
              <div className="relative">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={provider === 'ollama' ? 'Not required for local Ollama' : 'Enter API Key'}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-slate-200 text-sm font-mono focus:outline-none focus:border-primary pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey(!showApiKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          </div>

          {provider === 'ollama' && (
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5 font-mono">
                Ollama Base URL
              </label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="http://localhost:11434"
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-slate-200 text-sm font-mono focus:outline-none focus:border-primary"
              />
            </div>
          )}

          {/* Test Connection Bar */}
          <div className="pt-2 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testingConnection}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-surface-hover hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-border transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${testingConnection ? 'animate-spin' : ''}`} />
              Test LLM Connection
            </button>

            {testResult && (
              <div className={`text-xs flex items-center gap-2 px-3 py-1.5 rounded-lg border ${
                testResult.connected 
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' 
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
              }`}>
                {testResult.connected ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Connected ({testResult.responseTime}ms) — {testResult.message}</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-4 w-4 shrink-0" />
                    <span>Failed — {testResult.message}</span>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Section 2: Testing Defaults */}
        <div className="glass-panel p-6 space-y-6">
          <div className="flex items-center gap-2 pb-3 border-b border-border/80">
            <Zap className="h-5 w-5 text-amber-400" />
            <h2 className="text-base font-bold text-white">Testing Pipeline Defaults</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5 font-mono">
                Timeout (ms)
              </label>
              <input
                type="number"
                value={timeout}
                onChange={(e) => setTimeoutVal(parseInt(e.target.value) || 30000)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-slate-200 text-sm font-mono focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5 font-mono">
                Rate Limit (req/s)
              </label>
              <input
                type="number"
                value={rateLimit}
                onChange={(e) => setRateLimit(parseInt(e.target.value) || 10)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-slate-200 text-sm font-mono focus:outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5 font-mono">
                Retry Attempts
              </label>
              <input
                type="number"
                value={retries}
                onChange={(e) => setRetries(parseInt(e.target.value) || 2)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-slate-200 text-sm font-mono focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <label className="flex items-center gap-3 p-3.5 rounded-xl bg-background border border-border cursor-pointer hover:border-slate-600 transition-colors">
              <input
                type="checkbox"
                checked={securityEnabled}
                onChange={(e) => setSecurityEnabled(e.target.checked)}
                className="h-4 w-4 rounded bg-surface border-border text-primary focus:ring-0 focus:ring-offset-0"
              />
              <div>
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  Security Scanning (OWASP API Top 10)
                </div>
                <div className="text-[11px] text-slate-400">
                  Probe endpoints for BOLA/IDOR, SQLi, and auth bypass vectors
                </div>
              </div>
            </label>

            <label className="flex items-center gap-3 p-3.5 rounded-xl bg-background border border-border cursor-pointer hover:border-slate-600 transition-colors">
              <input
                type="checkbox"
                checked={cleanupAfterRun}
                onChange={(e) => setCleanupAfterRun(e.target.checked)}
                className="h-4 w-4 rounded bg-surface border-border text-primary focus:ring-0 focus:ring-offset-0"
              />
              <div>
                <div className="text-xs font-bold text-white flex items-center gap-1.5">
                  <Clock className="h-4 w-4 text-indigo-400" />
                  Post-Run State Cleanup
                </div>
                <div className="text-[11px] text-slate-400">
                  Delete created records and revert modifications after test runs
                </div>
              </div>
            </label>
          </div>
        </div>

        {/* Section 3: Reporting & UI Preferences */}
        <div className="glass-panel p-6 space-y-6">
          <div className="flex items-center gap-2 pb-3 border-b border-border/80">
            <Sliders className="h-5 w-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">Reporting & Appearance</h2>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2.5 font-mono">
              Interface Theme
            </label>
            <div className="grid grid-cols-3 gap-3">
              {(
                [
                  { id: 'light', label: 'Light (Porcelain)', icon: Sun },
                  { id: 'dark', label: 'Dark (Carbon)', icon: Moon },
                  { id: 'system', label: 'System Auto', icon: Monitor },
                ] as Array<{ id: ThemePreference; label: string; icon: typeof Sun }>
              ).map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setTheme(opt.id);
                      setGlobalTheme(opt.id);
                    }}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                      active
                        ? 'qawire-nav-active'
                        : 'bg-background border-border text-zinc-500 dark:text-zinc-400 hover:border-zinc-400 dark:hover:border-zinc-600 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider mb-2.5 font-mono">
              Accent Theme
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(
                [
                  {
                    id: 'mono',
                    label: 'Monochrome Pro',
                    desc: 'Neutral Vercel / Linear style',
                    swatch: 'bg-zinc-900 dark:bg-zinc-100',
                  },
                  {
                    id: 'cobalt',
                    label: 'Precision Cobalt',
                    desc: 'Calm GitHub / Stripe blue',
                    swatch: 'bg-blue-600',
                  },
                  {
                    id: 'emerald',
                    label: 'Industrial Emerald',
                    desc: 'Clean Supabase / terminal green',
                    swatch: 'bg-emerald-500',
                  },
                ] as Array<{ id: AccentTheme; label: string; desc: string; swatch: string }>
              ).map((opt) => {
                const active = accent === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setAccent(opt.id);
                      setGlobalAccent(opt.id);
                    }}
                    className={`flex items-start gap-3 p-3 rounded-lg border text-left transition-colors ${
                      active
                        ? 'qawire-nav-active'
                        : 'bg-background border-border text-zinc-600 dark:text-zinc-400 hover:border-zinc-400 dark:hover:border-zinc-600 hover:text-zinc-900 dark:hover:text-zinc-100'
                    }`}
                  >
                    <span className={`w-4 h-4 rounded-full shrink-0 mt-0.5 border border-black/10 dark:border-white/20 ${opt.swatch}`} />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold leading-tight">{opt.label}</span>
                      <span className="block text-[11px] opacity-75 mt-0.5">{opt.desc}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 font-mono">
                Default Report Format
              </label>
              <select
                value={defaultFormat}
                onChange={(e) => setDefaultFormat(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border text-slate-200 text-sm focus:outline-none focus:border-primary"
              >
                <option value="html">Interactive HTML Report (Dark UI)</option>
                <option value="markdown">GitHub-Flavored Markdown</option>
                <option value="junit">JUnit XML (CI/CD Pipeline)</option>
                <option value="json">Raw JSON Analysis</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-2 font-mono">
                Report Payload Visibility
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="flex items-center gap-2.5 p-2.5 rounded-md border border-slate-800/80 bg-[#070C18] text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeRequestBodies}
                    onChange={(e) => setIncludeRequestBodies(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-primary"
                  />
                  <span>Include Request Bodies</span>
                </label>
                <label className="flex items-center gap-2.5 p-2.5 rounded-md border border-slate-800/80 bg-[#070C18] text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeResponseBodies}
                    onChange={(e) => setIncludeResponseBodies(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-700 bg-slate-900 text-primary"
                  />
                  <span>Include Response Bodies</span>
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Section 4: About Qawire */}
        <div className="panel p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-100 flex items-center gap-2">
              Qawire v1.1.0
              <span className="text-[11px] font-mono text-slate-500">local</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Autonomous API contract discovery, scenario generation, and live test runner.
            </p>
          </div>

          <div className="text-xs text-slate-500 font-mono">
            Fastify :4700 &middot; Next.js :3005
          </div>
        </div>
      </form>
    </div>
  );
}

