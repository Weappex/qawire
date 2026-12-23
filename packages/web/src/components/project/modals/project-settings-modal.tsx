'use client';

import { useEffect, useState } from 'react';
import { X, Trash2, Save, Plus, Send, Globe, Shield, Bell, Sliders, Users } from 'lucide-react';
import { api } from '@/lib/api';
import { parseCurlCommand } from '@/lib/curl';

interface PersonaDraft {
  id: string;
  key: string;
  name: string;
  description: string;
  authType: 'none' | 'bearer' | 'api_key' | 'basic' | 'login_endpoint';
  token: string;
  apiKey: string;
  apiKeyHeader: string;
  username: string;
  password: string;
  loginPath: string;
  tokenPath: string;
  loginBodyText: string;
  loginHeadersText: string;
  loginCurlInput: string;
  customHeadersText: string;
}

interface EnvDraft {
  id: string;
  name: string;
  baseUrl: string;
  authMode: 'inherit' | 'none' | 'bearer';
  token: string;
  tenant: string;
  existingVariables: Record<string, any>;
  customHeadersText: string;
}

interface WebhookDraft {
  id: string;
  name: string;
  provider: 'slack' | 'discord' | 'generic';
  url: string;
  events: string[];
  enabled: boolean;
}

export interface ProjectSettingsModalProps {
  open: boolean;
  project: any | null;
  saving: boolean;
  onSave: (payload: any) => Promise<void>;
  onRequestDelete: () => void;
  onClose: () => void;
}

export function ProjectSettingsModal({
  open,
  project,
  saving,
  onSave,
  onRequestDelete,
  onClose,
}: ProjectSettingsModalProps) {
  const [modalTab, setModalTab] = useState<'general' | 'personas' | 'environments' | 'bola_slo' | 'webhooks'>('general');

  // General & Auth
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [sourceValue, setSourceValue] = useState('');
  const [domain, setDomain] = useState('custom');
  const [authType, setAuthType] = useState<string>('none');
  const [token, setToken] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiKeyHeader, setApiKeyHeader] = useState('X-API-Key');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginPath, setLoginPath] = useState('/auth/login');
  const [tokenPath, setTokenPath] = useState('');
  const [loginBodyText, setLoginBodyText] = useState('{\n  "email": "",\n  "password": ""\n}');
  const [loginHeadersText, setLoginHeadersText] = useState('{}');
  const [loginCurlInput, setLoginCurlInput] = useState('');
  const [tenant, setTenant] = useState('');
  const [variablesText, setVariablesText] = useState('{}');
  const [customHeadersText, setCustomHeadersText] = useState('{}');

  // Dynamic Project Personas
  const [personas, setPersonas] = useState<PersonaDraft[]>([]);

  // Phase 4: Environments
  const [activeEnvironment, setActiveEnvironment] = useState<string>('');
  const [environments, setEnvironments] = useState<EnvDraft[]>([]);

  // Phase 4: Two-Persona BOLA User B & Latency SLO
  const [secAuthType, setSecAuthType] = useState<string>('none');
  const [secToken, setSecToken] = useState('');
  const [secApiKey, setSecApiKey] = useState('');
  const [secApiKeyHeader, setSecApiKeyHeader] = useState('X-API-Key');
  const [secLoginPath, setSecLoginPath] = useState('/auth/login');
  const [secTokenPath, setSecTokenPath] = useState('');
  const [secLoginBodyText, setSecLoginBodyText] = useState('{\n  "email": "",\n  "password": ""\n}');
  const [secUsername, setSecUsername] = useState('');
  const [secPassword, setSecPassword] = useState('');
  const [defaultMaxDurationMs, setDefaultMaxDurationMs] = useState('');
  const [p95MaxDurationMs, setP95MaxDurationMs] = useState('');
  const [validateResponseSchema, setValidateResponseSchema] = useState(true);

  // Phase 4: Webhooks
  const [webhooks, setWebhooks] = useState<WebhookDraft[]>([]);
  const [testingWebhookId, setTestingWebhookId] = useState<string | null>(null);
  const [webhookStatus, setWebhookStatus] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!project || !open) return;
    setName(project.name || '');
    setBaseUrl(project.baseUrl || '');
    setSourceValue(project.sourceValue || '');
    setDomain(project.domain || 'custom');

    const auth = project.authConfig || { type: 'none' };
    setAuthType(auth.type || 'none');
    setToken(auth.token || '');
    setApiKey(auth.apiKey || '');
    setApiKeyHeader(auth.apiKeyHeader || 'X-API-Key');
    setUsername(
      auth.username ||
        auth.loginEndpoint?.body?.email ||
        auth.loginEndpoint?.body?.username ||
        ''
    );
    setPassword(auth.password || auth.loginEndpoint?.body?.password || '');
    setLoginPath(auth.loginEndpoint?.path || '/auth/login');
    setTokenPath(auth.loginEndpoint?.tokenPath || '');
    setLoginBodyText(
      auth.loginEndpoint?.body && typeof auth.loginEndpoint.body === 'object'
        ? JSON.stringify(auth.loginEndpoint.body, null, 2)
        : '{\n  "email": "",\n  "password": ""\n}'
    );
    setLoginHeadersText(
      auth.loginEndpoint?.headers && typeof auth.loginEndpoint.headers === 'object'
        ? JSON.stringify(auth.loginEndpoint.headers, null, 2)
        : '{}'
    );
    setLoginCurlInput('');
    setCustomHeadersText(JSON.stringify(project.config?.customHeaders || {}, null, 2));

    const cfg = project.config || {};
    const cfgVars = cfg.variables && typeof cfg.variables === 'object' ? cfg.variables : {};
    setTenant(String(cfgVars.__tenant__ || cfgVars.tenant || cfgVars.TENANT || ''));
    const editableVars = { ...cfgVars };
    delete editableVars.AUTH_TOKEN;
    setVariablesText(JSON.stringify(editableVars, null, 2));

    setPersonas(
      Array.isArray(cfg.personas)
        ? cfg.personas.map((p: any) => ({
            id: p.id || `per_${Math.random().toString(36).slice(2, 8)}`,
            key: p.key || 'customer',
            name: p.name || p.key || 'Customer',
            description: p.description || '',
            authType: p.authConfig?.type || 'none',
            token: p.authConfig?.token || '',
            apiKey: p.authConfig?.apiKey || '',
            apiKeyHeader: p.authConfig?.apiKeyHeader || 'X-API-Key',
            username: p.authConfig?.username || p.authConfig?.loginEndpoint?.body?.email || p.authConfig?.loginEndpoint?.body?.username || '',
            password: p.authConfig?.password || p.authConfig?.loginEndpoint?.body?.password || '',
            loginPath: p.authConfig?.loginEndpoint?.path || '/auth/login',
            tokenPath: p.authConfig?.loginEndpoint?.tokenPath || '',
            loginBodyText:
              p.authConfig?.loginEndpoint?.body && typeof p.authConfig.loginEndpoint.body === 'object'
                ? JSON.stringify(p.authConfig.loginEndpoint.body, null, 2)
                : '{\n  "email": "",\n  "password": ""\n}',
            loginHeadersText:
              p.authConfig?.loginEndpoint?.headers && typeof p.authConfig.loginEndpoint.headers === 'object'
                ? JSON.stringify(p.authConfig.loginEndpoint.headers, null, 2)
                : '{}',
            loginCurlInput: '',
            customHeadersText: JSON.stringify(p.customHeaders || {}, null, 2),
          }))
        : []
    );
    setActiveEnvironment(cfg.activeEnvironment || '');
    setEnvironments(
      Array.isArray(cfg.environments)
        ? cfg.environments.map((e: any) => {
            const envVars = e.variables && typeof e.variables === 'object' ? e.variables : {};
            return {
              id: e.id || `env_${Math.random().toString(36).slice(2, 8)}`,
              name: e.name || 'staging',
              baseUrl: e.baseUrl || project.baseUrl || '',
              authMode: !e.authConfig ? 'inherit' : e.authConfig.type === 'bearer' ? 'bearer' : 'none',
              token: e.authConfig?.token || '',
              tenant: String(envVars.__tenant__ || envVars.tenant || ''),
              existingVariables: envVars,
              customHeadersText: JSON.stringify(e.customHeaders || {}, null, 2),
            };
          })
        : []
    );

    const secAuth = cfg.secondaryAuthConfig || { type: 'none' };
    setSecAuthType(secAuth.type || 'none');
    setSecToken(secAuth.token || '');
    setSecApiKey(secAuth.apiKey || '');
    setSecApiKeyHeader(secAuth.apiKeyHeader || 'X-API-Key');
    setSecLoginPath(secAuth.loginEndpoint?.path || '/auth/login');
    setSecTokenPath(secAuth.loginEndpoint?.tokenPath || '');
    setSecLoginBodyText(
      secAuth.loginEndpoint?.body && typeof secAuth.loginEndpoint.body === 'object'
        ? JSON.stringify(secAuth.loginEndpoint.body, null, 2)
        : '{\n  "email": "",\n  "password": ""\n}'
    );
    setSecUsername(
      secAuth.loginEndpoint?.body?.email ||
        secAuth.loginEndpoint?.body?.username ||
        secAuth.username ||
        ''
    );
    setSecPassword(secAuth.loginEndpoint?.body?.password || secAuth.password || '');

    setDefaultMaxDurationMs(cfg.slo?.defaultMaxDurationMs ? String(cfg.slo.defaultMaxDurationMs) : '');
    setP95MaxDurationMs(cfg.slo?.p95MaxDurationMs ? String(cfg.slo.p95MaxDurationMs) : '');
    setValidateResponseSchema(cfg.slo?.validateResponseSchema !== false);

    setWebhooks(
      Array.isArray(cfg.webhooks)
        ? cfg.webhooks.map((w: any) => ({
            id: w.id || `wh_${Math.random().toString(36).slice(2, 8)}`,
            name: w.name || 'Team Alert',
            provider: w.provider || 'generic',
            url: w.url || '',
            events: Array.isArray(w.events) ? w.events : ['run_failed', 'drift_detected'],
            enabled: w.enabled !== false,
          }))
        : []
    );

    setWebhookStatus(null);
    setError(null);
    setModalTab('general');
  }, [project, open]);

  if (!open || !project) return null;

  const extractLoginCurlFields = (rawCurl: string): {
    loginPath?: string;
    loginBodyText?: string;
    loginHeadersText?: string;
  } | null => {
    const parsed = parseCurlCommand(rawCurl);
    if (!parsed) return null;

    let nextLoginPath: string | undefined;
    if (parsed.url) {
      try {
        const u = new URL(parsed.url);
        const base = baseUrl.trim().replace(/\/+$/, '');
        if (base && parsed.url.startsWith(base)) {
          nextLoginPath = parsed.url.slice(base.length) || '/';
        } else {
          nextLoginPath = `${u.pathname}${u.search}` || '/auth/login';
        }
      } catch {
        nextLoginPath = parsed.url;
      }
    }

    let nextLoginBodyText: string | undefined;
    if (parsed.body) {
      try {
        const parsedJson = JSON.parse(parsed.body);
        nextLoginBodyText = JSON.stringify(parsedJson, null, 2);
      } catch {
        // Keep existing body if not JSON
      }
    }

    const ignoredHeaders = new Set([
      'user-agent',
      'accept',
      'accept-language',
      'accept-encoding',
      'content-type',
      'content-length',
      'origin',
      'alt-used',
      'connection',
      'referer',
      'host',
      'priority',
      'te',
      'cookie',
    ]);
    const extractedHeaders: Record<string, string> = {};
    for (const h of parsed.headers) {
      const lower = h.key.toLowerCase();
      if (ignoredHeaders.has(lower) || lower.startsWith('sec-fetch-')) continue;
      extractedHeaders[h.key] = h.value;
    }

    return {
      loginPath: nextLoginPath,
      loginBodyText: nextLoginBodyText,
      loginHeadersText:
        Object.keys(extractedHeaders).length > 0
          ? JSON.stringify(extractedHeaders, null, 2)
          : undefined,
    };
  };

  const handleImportLoginCurl = () => {
    const extracted = extractLoginCurlFields(loginCurlInput);
    if (!extracted) {
      setError('Invalid cURL command. Paste a command starting with curl.');
      return;
    }
    setError(null);
    if (extracted.loginPath) setLoginPath(extracted.loginPath);
    if (extracted.loginBodyText) setLoginBodyText(extracted.loginBodyText);
    if (extracted.loginHeadersText) setLoginHeadersText(extracted.loginHeadersText);
    setLoginCurlInput('');
  };

  const handleImportPersonaLoginCurl = (idx: number, rawCurl: string) => {
    const extracted = extractLoginCurlFields(rawCurl);
    if (!extracted) {
      setError('Invalid cURL command. Paste a command starting with curl.');
      setModalTab('personas');
      return;
    }
    setError(null);
    setPersonas((prev) =>
      prev.map((x, i) =>
        i === idx
          ? {
              ...x,
              ...(extracted.loginPath ? { loginPath: extracted.loginPath } : {}),
              ...(extracted.loginBodyText ? { loginBodyText: extracted.loginBodyText } : {}),
              ...(extracted.loginHeadersText ? { loginHeadersText: extracted.loginHeadersText } : {}),
              loginCurlInput: '',
            }
          : x
      )
    );
  };

  const buildAuthPayload = (
    type: string,
    vals: {
      token: string;
      apiKey: string;
      apiKeyHeader: string;
      username: string;
      password: string;
      loginPath: string;
      tokenPath?: string;
      loginBody?: Record<string, any>;
      loginHeaders?: Record<string, string>;
      existing?: any;
    }
  ) => {
    if (type === 'bearer') {
      return { type: 'bearer', token: vals.token.trim() };
    }
    if (type === 'api_key') {
      return {
        type: 'api_key',
        apiKey: vals.apiKey.trim(),
        apiKeyHeader: vals.apiKeyHeader.trim() || 'X-API-Key',
        apiKeyLocation: 'header',
      };
    }
    if (type === 'basic') {
      return { type: 'basic', username: vals.username.trim(), password: vals.password };
    }
    if (type === 'login_endpoint') {
      const existingLogin = { ...(vals.existing?.loginEndpoint || {}) };
      delete existingLogin.headers;
      return {
        type: 'login_endpoint',
        loginEndpoint: {
          ...existingLogin,
          path: vals.loginPath.trim() || '/auth/login',
          method: existingLogin.method || 'POST',
          tokenPath: vals.tokenPath !== undefined ? vals.tokenPath.trim() : (existingLogin.tokenPath || ''),
          body: vals.loginBody || existingLogin.body || {},
          ...(vals.loginHeaders && Object.keys(vals.loginHeaders).length > 0
            ? { headers: vals.loginHeaders }
            : {}),
        },
      };
    }
    return { type: 'none' };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    let parsedHeaders: Record<string, string> = {};
    try {
      const obj = JSON.parse(customHeadersText || '{}');
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new Error('Custom headers must be a JSON object');
      }
      parsedHeaders = obj;
    } catch (err: any) {
      setError(`Invalid custom headers JSON: ${err.message}`);
      return;
    }

    let parsedVariables: Record<string, any> = {};
    try {
      const obj = JSON.parse(variablesText || '{}');
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
        throw new Error('Variables must be a JSON object');
      }
      parsedVariables = obj;
    } catch (err: any) {
      setError(`Invalid default variables JSON: ${err.message}`);
      return;
    }

    const mergedVariables: Record<string, any> = {
      ...(project.config?.variables?.AUTH_TOKEN ? { AUTH_TOKEN: project.config.variables.AUTH_TOKEN } : {}),
      ...parsedVariables,
    };
    if (tenant.trim()) {
      mergedVariables.__tenant__ = tenant.trim();
    } else if ('__tenant__' in mergedVariables && !tenant.trim()) {
      delete mergedVariables.__tenant__;
    }

    const parsedEnvs: any[] = [];
    for (const env of environments) {
      if (!env.name.trim() || !env.baseUrl.trim()) {
        setError('Every environment profile must have a name and valid Base URL.');
        setModalTab('environments');
        return;
      }
      let envHdrs: Record<string, string> = {};
      try {
        envHdrs = JSON.parse(env.customHeadersText || '{}');
      } catch (err: any) {
        setError(`Invalid headers JSON in environment "${env.name}": ${err.message}`);
        setModalTab('environments');
        return;
      }
      parsedEnvs.push({
        id: env.id,
        name: env.name.trim(),
        baseUrl: env.baseUrl.trim(),
        customHeaders: envHdrs,
        variables: (() => {
          const nextVars = { ...(env.existingVariables || {}) };
          if (env.tenant.trim()) {
            nextVars.__tenant__ = env.tenant.trim();
          } else {
            delete nextVars.__tenant__;
          }
          return nextVars;
        })(),
        ...(env.authMode === 'bearer'
          ? { authConfig: { type: 'bearer', token: env.token.trim() } }
          : env.authMode === 'none'
            ? { authConfig: { type: 'none' } }
            : {}),
      });
    }

    const parsedPersonas: any[] = [];
    for (const p of personas) {
      const cleanKey = p.key.trim().replace(/\s+/g, '_');
      if (!cleanKey || !p.name.trim()) {
        setError('Every persona must have both a key (e.g. manager) and display name.');
        setModalTab('personas');
        return;
      }
      let pHdrs: Record<string, string> = {};
      try {
        pHdrs = JSON.parse(p.customHeadersText || '{}');
      } catch (err: any) {
        setError(`Invalid headers JSON in persona "${p.name}": ${err.message}`);
        setModalTab('personas');
        return;
      }
      let pLoginBody: Record<string, any> | undefined;
      let pLoginHeaders: Record<string, string> | undefined;
      if (p.authType === 'login_endpoint') {
        try {
          const bodyObj = JSON.parse(p.loginBodyText || '{}');
          if (!bodyObj || typeof bodyObj !== 'object' || Array.isArray(bodyObj)) {
            throw new Error('Login body must be a JSON object');
          }
          pLoginBody = bodyObj;
        } catch (err: any) {
          setError(`Invalid Login Body JSON in persona "${p.name}": ${err.message}`);
          setModalTab('personas');
          return;
        }
        try {
          const hdrObj = JSON.parse(p.loginHeadersText || '{}');
          if (!hdrObj || typeof hdrObj !== 'object' || Array.isArray(hdrObj)) {
            throw new Error('Login headers must be a JSON object');
          }
          pLoginHeaders = hdrObj;
        } catch (err: any) {
          setError(`Invalid Login Headers JSON in persona "${p.name}": ${err.message}`);
          setModalTab('personas');
          return;
        }
      }
      const existingPersona = Array.isArray(project.config?.personas)
        ? project.config.personas.find((ep: any) => ep.id === p.id || ep.key === cleanKey)
        : undefined;
      const pAuth = buildAuthPayload(p.authType, {
        token: p.token,
        apiKey: p.apiKey,
        apiKeyHeader: p.apiKeyHeader,
        username: p.username,
        password: p.password,
        loginPath: p.loginPath,
        tokenPath: p.tokenPath,
        loginBody: pLoginBody,
        loginHeaders: pLoginHeaders,
        existing: existingPersona?.authConfig,
      });
      parsedPersonas.push({
        id: p.id,
        key: cleanKey,
        name: p.name.trim(),
        description: p.description.trim() || undefined,
        authConfig: pAuth,
        customHeaders: pHdrs,
      });
    }

    const parsedWebhooks = webhooks
      .filter((w) => w.url.trim().length > 0)
      .map((w) => ({
        id: w.id,
        name: w.name.trim() || 'Alert Webhook',
        provider: w.provider,
        url: w.url.trim(),
        events: w.events.length > 0 ? w.events : ['run_failed'],
        enabled: w.enabled,
      }));

    const maxDurNum = defaultMaxDurationMs.trim() ? Number(defaultMaxDurationMs) : undefined;
    const p95Num = p95MaxDurationMs.trim() ? Number(p95MaxDurationMs) : undefined;

    let parsedLoginBody: Record<string, any> | undefined;
    let parsedLoginHeaders: Record<string, string> | undefined;
    if (authType === 'login_endpoint') {
      try {
        const obj = JSON.parse(loginBodyText || '{}');
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          throw new Error('Login body must be a JSON object');
        }
        parsedLoginBody = obj;
      } catch (err: any) {
        setError(`Invalid Login Body JSON: ${err.message}`);
        return;
      }
      try {
        const hdrObj = JSON.parse(loginHeadersText || '{}');
        if (!hdrObj || typeof hdrObj !== 'object' || Array.isArray(hdrObj)) {
          throw new Error('Login headers must be a JSON object');
        }
        parsedLoginHeaders = hdrObj;
      } catch (err: any) {
        setError(`Invalid Login Headers JSON: ${err.message}`);
        return;
      }
    }

    let parsedSecLoginBody: Record<string, any> | undefined;
    if (secAuthType === 'login_endpoint') {
      try {
        const obj = JSON.parse(secLoginBodyText || '{}');
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          throw new Error('Secondary login body must be a JSON object');
        }
        parsedSecLoginBody = obj;
      } catch (err: any) {
        setError(`Invalid Secondary Login Body JSON: ${err.message}`);
        return;
      }
    }

    const authConfig = buildAuthPayload(authType, {
      token,
      apiKey,
      apiKeyHeader,
      username,
      password,
      loginPath,
      tokenPath,
      loginBody: parsedLoginBody,
      loginHeaders: parsedLoginHeaders,
      existing: project.authConfig,
    });

    const secondaryAuthConfig =
      secAuthType === 'none'
        ? null
        : buildAuthPayload(secAuthType, {
            token: secToken,
            apiKey: secApiKey,
            apiKeyHeader: secApiKeyHeader,
            username: secUsername,
            password: secPassword,
            loginPath: secLoginPath,
            tokenPath: secTokenPath,
            loginBody: parsedSecLoginBody,
            existing: project.config?.secondaryAuthConfig,
          });

    try {
      await onSave({
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        sourceValue: sourceValue.trim() || null,
        domain,
        authConfig,
        config: {
          ...(project.config || {}),
          customHeaders: parsedHeaders,
          variables: mergedVariables,
          activeEnvironment: activeEnvironment || null,
          environments: parsedEnvs,
          personas: parsedPersonas,
          secondaryAuthConfig,
          slo: {
            ...(maxDurNum && maxDurNum > 0 ? { defaultMaxDurationMs: maxDurNum } : {}),
            ...(p95Num && p95Num > 0 ? { p95MaxDurationMs: p95Num } : {}),
            validateResponseSchema,
          },
          webhooks: parsedWebhooks,
        },
      });
    } catch (err: any) {
      setError(err.message || 'Failed to update project');
    }
  };

  const handleTestWebhook = async (webhookId: string) => {
    setTestingWebhookId(webhookId);
    setWebhookStatus(null);
    try {
      const res = await api.testProjectWebhook(project.id, webhookId);
      const first = res.deliveries?.[0];
      if (!first) {
        setWebhookStatus('Save settings first before sending a test notification to this webhook.');
      } else if (first.ok) {
        setWebhookStatus(`Delivered test alert to "${first.name}" (HTTP ${first.statusCode}).`);
      } else {
        setWebhookStatus(`Delivery failed for "${first.name}": ${first.error}`);
      }
    } catch (err: any) {
      setWebhookStatus(`Test failed: ${err.message}`);
    } finally {
      setTestingWebhookId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030712]/80 backdrop-blur-md p-4">
      <div className="w-full max-w-2xl bg-[#0B1221]/95 border border-slate-700/70 rounded-lg shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800/80">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">Project Settings</h3>
            <p className="text-[11px] text-slate-500 font-mono mt-0.5">{project.id}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-[#131E35]/90"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Settings Sub-Tabs */}
        <div className="flex items-center gap-4 px-5 border-b border-slate-800/80 bg-[#080D1A] text-xs overflow-x-auto">
          {[
            { id: 'general', label: 'General & Auth', icon: Sliders },
            { id: 'personas', label: `Personas (${personas.length})`, icon: Users },
            { id: 'environments', label: `Environments (${environments.length})`, icon: Globe },
            { id: 'bola_slo', label: 'BOLA & SLOs', icon: Shield },
            { id: 'webhooks', label: `Webhooks (${webhooks.length})`, icon: Bell },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setModalTab(t.id as any)}
                className={`py-2.5 inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                  modalTab === t.id
                    ? 'border-[#38BDF8] text-slate-100 font-medium'
                    : 'border-transparent text-slate-500 hover:text-slate-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2.5 rounded border border-rose-500/30 bg-rose-500/10 text-rose-300 font-mono">
              {error}
            </div>
          )}

          {modalTab === 'general' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Project Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Domain</label>
                  <select value={domain} onChange={(e) => setDomain(e.target.value)} className="input-field">
                    <option value="ecommerce">E-Commerce</option>
                    <option value="saas">SaaS</option>
                    <option value="banking">FinTech / Banking</option>
                    <option value="education">Education / LMS</option>
                    <option value="healthcare">Healthcare</option>
                    <option value="logistics">Logistics / ERP</option>
                    <option value="social">Social</option>
                    <option value="custom">Custom API</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Default Base URL</label>
                <input
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  required
                  className="input-field font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Spec / Source Path ({project.sourceType})</label>
                <input
                  type="text"
                  value={sourceValue}
                  onChange={(e) => setSourceValue(e.target.value)}
                  placeholder="OpenAPI URL or source directory"
                  className="input-field font-mono"
                />
              </div>

              <div className="pt-2 border-t border-slate-800/80 space-y-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Primary Authentication (User A)</label>
                  <select value={authType} onChange={(e) => setAuthType(e.target.value)} className="input-field">
                    <option value="none">No Auth / Public</option>
                    <option value="bearer">Bearer Token</option>
                    <option value="api_key">API Key Header</option>
                    <option value="basic">Basic Auth</option>
                    <option value="login_endpoint">Login Endpoint</option>
                  </select>
                </div>

                {authType === 'bearer' && (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Bearer Token <span className="text-slate-500">(leave masked value to keep stored secret)</span>
                    </label>
                    <input
                      type="text"
                      value={token}
                      onChange={(e) => setToken(e.target.value)}
                      placeholder="Paste JWT / Bearer token"
                      className="input-field font-mono"
                    />
                  </div>
                )}

                {authType === 'api_key' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Header Name</label>
                      <input type="text" value={apiKeyHeader} onChange={(e) => setApiKeyHeader(e.target.value)} className="input-field font-mono" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">API Key Value</label>
                      <input type="text" value={apiKey} onChange={(e) => setApiKey(e.target.value)} className="input-field font-mono" />
                    </div>
                  </div>
                )}

                {authType === 'basic' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Username / Email</label>
                      <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} className="input-field" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Password</label>
                      <input type="text" value={password} onChange={(e) => setPassword(e.target.value)} className="input-field font-mono" />
                    </div>
                  </div>
                )}

                {authType === 'login_endpoint' && (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-slate-800/80 bg-slate-900/40 p-2.5 space-y-2">
                      <label className="block text-[11px] text-slate-400">
                        Import from Login cURL <span className="text-slate-500">(optional — auto-fills path, body &amp; custom headers)</span>
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={loginCurlInput}
                          onChange={(e) => setLoginCurlInput(e.target.value)}
                          placeholder="Paste curl 'https://.../auth/login' -H '...' --data-raw '{...}'"
                          className="input-field font-mono text-xs flex-1"
                        />
                        <button
                          type="button"
                          onClick={handleImportLoginCurl}
                          disabled={!loginCurlInput.trim()}
                          className="px-3 py-1.5 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-500/30 text-xs font-medium hover:bg-sky-500/30 disabled:opacity-40 whitespace-nowrap"
                        >
                          Parse cURL
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">Login Path</label>
                        <input type="text" value={loginPath} onChange={(e) => setLoginPath(e.target.value)} placeholder="/auth/login" className="input-field font-mono" />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Token JSON Path <span className="text-slate-500">(blank = auto-detect)</span>
                        </label>
                        <input type="text" value={tokenPath} onChange={(e) => setTokenPath(e.target.value)} placeholder="Auto-detect (e.g. $.data.token)" className="input-field font-mono" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Login Request Body (JSON) <span className="text-slate-500">(supports any custom fields)</span>
                      </label>
                      <textarea
                        rows={5}
                        value={loginBodyText}
                        onChange={(e) => setLoginBodyText(e.target.value)}
                        className="input-field font-mono text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Login Headers (JSON, optional)
                      </label>
                      <textarea
                        rows={2}
                        value={loginHeadersText}
                        onChange={(e) => setLoginHeadersText(e.target.value)}
                        className="input-field font-mono text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Multi-Tenant ID (<code className="font-mono text-sky-400">__tenant__</code>)
                </label>
                <input
                  type="text"
                  value={tenant}
                  onChange={(e) => setTenant(e.target.value)}
                  placeholder="e.g. default or saned-dev-tenant-2"
                  className="input-field font-mono"
                />
                <p className="text-[10px] text-slate-500 mt-1">
                  Populates <code className="font-mono">config.variables.__tenant__</code> for <code className="font-mono">/{'{__tenant__}'}/...</code> routes.
                </p>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Default Variables (JSON)</label>
                <textarea
                  rows={3}
                  value={variablesText}
                  onChange={(e) => setVariablesText(e.target.value)}
                  placeholder='{"__tenant__": "default"}'
                  className="input-field font-mono resize-y"
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Default Custom Headers (JSON, e.g. X-Tenant-Id)</label>
                <textarea rows={3} value={customHeadersText} onChange={(e) => setCustomHeadersText(e.target.value)} className="input-field font-mono resize-y" />
              </div>

              <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-200">Delete Workspace</div>
                  <div className="text-[11px] text-slate-500">Permanently removes this project, runs, scenarios, and reports.</div>
                </div>
                <button type="button" onClick={onRequestDelete} className="btn btn-danger text-xs">
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Project
                </button>
              </div>
            </>
          )}

          {modalTab === 'personas' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-medium text-slate-200">Project Personas (Real Authenticated Roles)</h4>
                  <p className="text-[11px] text-slate-500">
                    Define real user roles (e.g. Customer, Manager, Admin, Guest) with isolated auth credentials used dynamically in Scenarios and Business Flows.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPersonas((prev) => [
                      ...prev,
                      {
                        id: `per_${Date.now().toString(36)}`,
                        key: prev.length === 0 ? 'customer' : prev.length === 1 ? 'manager' : `role_${prev.length + 1}`,
                        name: prev.length === 0 ? 'Customer' : prev.length === 1 ? 'Manager / Admin' : `Role ${prev.length + 1}`,
                        description: '',
                        authType: 'login_endpoint',
                        token: '',
                        apiKey: '',
                        apiKeyHeader: 'X-API-Key',
                        username: '',
                        password: '',
                        loginPath: '/auth/login',
                        tokenPath: '',
                        loginBodyText: '{\n  "email": "",\n  "password": ""\n}',
                        loginHeadersText: '{}',
                        loginCurlInput: '',
                        customHeadersText: '{}',
                      },
                    ])
                  }
                  className="btn btn-secondary text-xs shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Persona
                </button>
              </div>

              {personas.length === 0 ? (
                <div className="p-6 rounded-md border border-dashed border-slate-700/70 text-center text-slate-500">
                  No custom personas defined yet. Add roles like <span className="font-mono text-slate-300">customer</span> and <span className="font-mono text-slate-300">manager</span> to run multi-role flows with isolated login tokens.
                </div>
              ) : (
                <div className="space-y-3">
                  {personas.map((p, idx) => (
                    <div key={p.id} className="p-3.5 rounded-md border border-slate-800/80 bg-[#0F172A]/85 space-y-2.5">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={p.key}
                          onChange={(e) =>
                            setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)))
                          }
                          placeholder="key (e.g. manager)"
                          className="input-field font-mono w-32"
                        />
                        <input
                          type="text"
                          value={p.name}
                          onChange={(e) =>
                            setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                          }
                          placeholder="Display Name (e.g. Order Manager)"
                          className="input-field flex-1"
                        />
                        <select
                          value={p.authType}
                          onChange={(e) =>
                            setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, authType: e.target.value as any } : x)))
                          }
                          className="input-field w-36"
                        >
                          <option value="login_endpoint">Login Endpoint</option>
                          <option value="bearer">Bearer Token</option>
                          <option value="api_key">API Key</option>
                          <option value="basic">Basic Auth</option>
                          <option value="none">Guest (No Auth)</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => setPersonas((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 rounded text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {p.authType === 'bearer' && (
                        <input
                          type="text"
                          value={p.token}
                          onChange={(e) =>
                            setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, token: e.target.value } : x)))
                          }
                          placeholder="Bearer token (leave masked to keep existing)"
                          className="input-field font-mono"
                        />
                      )}

                      {p.authType === 'api_key' && (
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={p.apiKeyHeader}
                            onChange={(e) =>
                              setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, apiKeyHeader: e.target.value } : x)))
                            }
                            placeholder="X-API-Key"
                            className="input-field font-mono"
                          />
                          <input
                            type="text"
                            value={p.apiKey}
                            onChange={(e) =>
                              setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, apiKey: e.target.value } : x)))
                            }
                            placeholder="API Key value"
                            className="input-field font-mono"
                          />
                        </div>
                      )}

                      {p.authType === 'basic' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={p.username}
                            onChange={(e) =>
                              setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, username: e.target.value } : x)))
                            }
                            placeholder="Email / Username"
                            className="input-field"
                          />
                          <input
                            type="text"
                            value={p.password}
                            onChange={(e) =>
                              setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, password: e.target.value } : x)))
                            }
                            placeholder="Password"
                            className="input-field font-mono"
                          />
                        </div>
                      )}

                      {p.authType === 'login_endpoint' && (
                        <div className="space-y-2.5">
                          <div className="rounded-lg border border-slate-800/80 bg-slate-900/40 p-2 space-y-1.5">
                            <label className="block text-[10px] text-slate-400">
                              Import Persona Login cURL <span className="text-slate-500">(optional — auto-fills path, body &amp; headers)</span>
                            </label>
                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={p.loginCurlInput}
                                onChange={(e) =>
                                  setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, loginCurlInput: e.target.value } : x)))
                                }
                                placeholder="Paste curl 'https://.../auth/login' -H '...' --data-raw '{...}'"
                                className="input-field font-mono text-xs flex-1"
                              />
                              <button
                                type="button"
                                onClick={() => handleImportPersonaLoginCurl(idx, p.loginCurlInput)}
                                disabled={!p.loginCurlInput.trim()}
                                className="px-2.5 py-1 rounded-lg bg-sky-500/20 text-sky-300 border border-sky-500/30 text-xs font-medium hover:bg-sky-500/30 disabled:opacity-40 whitespace-nowrap"
                              >
                                Parse cURL
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={p.loginPath}
                              onChange={(e) =>
                                setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, loginPath: e.target.value } : x)))
                              }
                              placeholder="Login path (e.g. /api/v1/auth/login)"
                              className="input-field font-mono"
                            />
                            <input
                              type="text"
                              value={p.tokenPath}
                              onChange={(e) =>
                                setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, tokenPath: e.target.value } : x)))
                              }
                              placeholder="Token Path (blank = auto-detect)"
                              className="input-field font-mono"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">
                              Login Request Body (JSON)
                            </label>
                            <textarea
                              rows={4}
                              value={p.loginBodyText}
                              onChange={(e) =>
                                setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, loginBodyText: e.target.value } : x)))
                              }
                              placeholder='{"userNameOrEmail":"...","password":"..."}'
                              className="input-field font-mono text-xs"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-slate-400 mb-1">
                              Login Headers (JSON, optional)
                            </label>
                            <textarea
                              rows={2}
                              value={p.loginHeadersText}
                              onChange={(e) =>
                                setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, loginHeadersText: e.target.value } : x)))
                              }
                              placeholder='{"X-Organization-Id":"...","X-Branch-Id":"..."}'
                              className="input-field font-mono text-xs"
                            />
                          </div>
                        </div>
                      )}

                      <input
                        type="text"
                        value={p.customHeadersText}
                        onChange={(e) =>
                          setPersonas((prev) => prev.map((x, i) => (i === idx ? { ...x, customHeadersText: e.target.value } : x)))
                        }
                        placeholder='Role Headers JSON (e.g. {"X-Tenant-Id":"tenant-b"})'
                        className="input-field font-mono"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {modalTab === 'environments' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-medium text-slate-200">Target Environments</h4>
                  <p className="text-[11px] text-slate-500">Switch base URLs, tokens, and tenant headers across local, staging, or prod.</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEnvironments((prev) => [
                      ...prev,
                      {
                        id: `env_${Date.now().toString(36)}`,
                        name: prev.length === 0 ? 'staging' : `env-${prev.length + 1}`,
                        baseUrl: baseUrl || 'http://localhost:5000',
                        authMode: 'inherit',
                        token: '',
                        tenant: '',
                        existingVariables: {},
                        customHeadersText: '{}',
                      },
                    ])
                  }
                  className="btn btn-secondary text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Environment
                </button>
              </div>

              {environments.length === 0 ? (
                <div className="p-6 rounded-md border border-dashed border-slate-700/70 text-center text-slate-500">
                  No custom environment profiles configured. Using project default Base URL.
                </div>
              ) : (
                <div className="space-y-3">
                  {environments.map((env, idx) => (
                    <div key={env.id} className="p-3.5 rounded-md border border-slate-800/80 bg-[#0F172A]/85 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-1">
                          <input
                            type="text"
                            value={env.name}
                            onChange={(e) =>
                              setEnvironments((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                            }
                            placeholder="staging"
                            className="input-field font-mono w-32"
                          />
                          <input
                            type="url"
                            value={env.baseUrl}
                            onChange={(e) =>
                              setEnvironments((prev) => prev.map((x, i) => (i === idx ? { ...x, baseUrl: e.target.value } : x)))
                            }
                            placeholder="https://staging-api.example.com"
                            className="input-field font-mono flex-1"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (activeEnvironment === env.name) setActiveEnvironment('');
                            setEnvironments((prev) => prev.filter((_, i) => i !== idx));
                          }}
                          className="p-1.5 rounded text-slate-500 hover:text-rose-400"
                          title="Remove Environment"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-1">Auth Override</label>
                          <select
                            value={env.authMode}
                            onChange={(e) =>
                              setEnvironments((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, authMode: e.target.value as any } : x))
                              )
                            }
                            className="input-field"
                          >
                            <option value="inherit">Inherit Project Auth</option>
                            <option value="bearer">Custom Bearer Token</option>
                            <option value="none">No Auth</option>
                          </select>
                        </div>
                        {env.authMode === 'bearer' && (
                          <div>
                            <label className="block text-[10px] text-slate-500 mb-1">Environment Token</label>
                            <input
                              type="text"
                              value={env.token}
                              onChange={(e) =>
                                setEnvironments((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, token: e.target.value } : x))
                                )
                              }
                              placeholder="Bearer token"
                              className="input-field font-mono"
                            />
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="block text-[10px] text-slate-500 mb-1">
                          Tenant Override (<code className="font-mono">__tenant__</code>)
                        </label>
                        <input
                          type="text"
                          value={env.tenant}
                          onChange={(e) =>
                            setEnvironments((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, tenant: e.target.value } : x))
                            )
                          }
                          placeholder="e.g. default or tenant-staging"
                          className="input-field font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] text-slate-500 mb-1">Extra Headers JSON</label>
                        <input
                          type="text"
                          value={env.customHeadersText}
                          onChange={(e) =>
                            setEnvironments((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, customHeadersText: e.target.value } : x))
                            )
                          }
                          className="input-field font-mono"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {modalTab === 'bola_slo' && (
            <div className="space-y-5">
              <div className="space-y-3">
                <div>
                  <h4 className="text-xs font-medium text-slate-200">Two-Persona BOLA / IDOR Engine (User B)</h4>
                  <p className="text-[11px] text-slate-500">
                    Configure secondary credentials. Argus replays User A&apos;s created IDs as User B and flags any 200 OK cross-tenant leak.
                  </p>
                </div>

                <select value={secAuthType} onChange={(e) => setSecAuthType(e.target.value)} className="input-field">
                  <option value="none">Disabled (BOLA probes skip gracefully)</option>
                  <option value="bearer">Secondary Bearer Token (User B)</option>
                  <option value="api_key">Secondary API Key</option>
                  <option value="login_endpoint">Secondary Login Endpoint</option>
                </select>

                {secAuthType === 'bearer' && (
                  <input
                    type="text"
                    value={secToken}
                    onChange={(e) => setSecToken(e.target.value)}
                    placeholder="Paste User B JWT / Bearer token"
                    className="input-field font-mono"
                  />
                )}

                {secAuthType === 'api_key' && (
                  <div className="grid grid-cols-2 gap-3">
                    <input type="text" value={secApiKeyHeader} onChange={(e) => setSecApiKeyHeader(e.target.value)} placeholder="X-API-Key" className="input-field font-mono" />
                    <input type="text" value={secApiKey} onChange={(e) => setSecApiKey(e.target.value)} placeholder="User B API Key" className="input-field font-mono" />
                  </div>
                )}

                {secAuthType === 'login_endpoint' && (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input type="text" value={secLoginPath} onChange={(e) => setSecLoginPath(e.target.value)} placeholder="/auth/login" className="input-field font-mono" />
                      <input type="text" value={secTokenPath} onChange={(e) => setSecTokenPath(e.target.value)} placeholder="Token Path (blank = auto)" className="input-field font-mono" />
                    </div>
                    <textarea
                      rows={4}
                      value={secLoginBodyText}
                      onChange={(e) => setSecLoginBodyText(e.target.value)}
                      placeholder='{"email": "userb@example.com", "password": "..."}'
                      className="input-field font-mono text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="pt-4 border-t border-slate-800/80 space-y-3">
                <div>
                  <h4 className="text-xs font-medium text-slate-200">Latency SLO Budgets & Response Contract</h4>
                  <p className="text-[11px] text-slate-500">Enforce response schema validation and fail runs when latency exceeds SLO budgets.</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Per-Endpoint Max Latency (ms)</label>
                    <input
                      type="number"
                      min="10"
                      value={defaultMaxDurationMs}
                      onChange={(e) => setDefaultMaxDurationMs(e.target.value)}
                      placeholder="e.g. 2000"
                      className="input-field font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Run P95 Alert Budget (ms)</label>
                    <input
                      type="number"
                      min="10"
                      value={p95MaxDurationMs}
                      onChange={(e) => setP95MaxDurationMs(e.target.value)}
                      placeholder="e.g. 1500"
                      className="input-field font-mono"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={validateResponseSchema}
                    onChange={(e) => setValidateResponseSchema(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[#38BDF8]"
                  />
                  Validate live JSON responses against OpenAPI 2xx response schemas
                </label>
              </div>
            </div>
          )}

          {modalTab === 'webhooks' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-medium text-slate-200">Webhook Notifications</h4>
                  <p className="text-[11px] text-slate-500">Alert Slack, Discord, or CI endpoints on test failures, SLO breaches, or spec drift.</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setWebhooks((prev) => [
                      ...prev,
                      {
                        id: `wh_${Date.now().toString(36)}`,
                        name: 'Engineering Alerts',
                        provider: 'slack',
                        url: '',
                        events: ['run_failed', 'drift_detected', 'slo_breached'],
                        enabled: true,
                      },
                    ])
                  }
                  className="btn btn-secondary text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Webhook
                </button>
              </div>

              {webhookStatus && (
                <div className="p-2.5 rounded border border-slate-700/70 bg-[#0F172A]/85 text-slate-300 font-mono text-[11px]">
                  {webhookStatus}
                </div>
              )}

              {webhooks.length === 0 ? (
                <div className="p-6 rounded-md border border-dashed border-slate-700/70 text-center text-slate-500">
                  No webhooks configured yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {webhooks.map((wh, idx) => (
                    <div key={wh.id} className="p-3.5 rounded-md border border-slate-800/80 bg-[#0F172A]/85 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={wh.name}
                          onChange={(e) =>
                            setWebhooks((prev) => prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))
                          }
                          placeholder="Webhook Name"
                          className="input-field"
                        />
                        <select
                          value={wh.provider}
                          onChange={(e) =>
                            setWebhooks((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, provider: e.target.value as any } : x))
                            )
                          }
                          className="input-field"
                        >
                          <option value="slack">Slack Incoming Webhook</option>
                          <option value="discord">Discord Webhook</option>
                          <option value="generic">Generic JSON POST</option>
                        </select>
                        <div className="flex items-center justify-end gap-2">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={wh.enabled}
                              onChange={(e) =>
                                setWebhooks((prev) =>
                                  prev.map((x, i) => (i === idx ? { ...x, enabled: e.target.checked } : x))
                                )
                              }
                              className="h-3.5 w-3.5 rounded accent-[#38BDF8]"
                            />
                            Active
                          </label>
                          <button
                            type="button"
                            onClick={() => handleTestWebhook(wh.id)}
                            disabled={testingWebhookId === wh.id}
                            className="btn btn-secondary text-[11px] py-1 px-2"
                            title="Send test ping (save first if newly added)"
                          >
                            <Send className="h-3 w-3" />
                            Test
                          </button>
                          <button
                            type="button"
                            onClick={() => setWebhooks((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 rounded text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <input
                        type="url"
                        value={wh.url}
                        onChange={(e) =>
                          setWebhooks((prev) => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))
                        }
                        placeholder="https://hooks.slack.com/services/..."
                        className="input-field font-mono"
                      />

                      <div className="flex flex-wrap gap-3 pt-0.5 text-[11px] text-slate-400">
                        {(['run_completed', 'run_failed', 'slo_breached', 'drift_detected'] as const).map((ev) => (
                          <label key={ev} className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={wh.events.includes(ev)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setWebhooks((prev) =>
                                  prev.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          events: checked
                                            ? Array.from(new Set([...x.events, ev]))
                                            : x.events.filter((k) => k !== ev),
                                        }
                                      : x
                                  )
                                );
                              }}
                              className="h-3 w-3 rounded accent-[#38BDF8]"
                            />
                            <span className="font-mono">{ev}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-slate-800/80 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="btn btn-secondary text-xs">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn btn-primary text-xs disabled:opacity-50">
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
