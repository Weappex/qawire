'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import {
  ArrowLeft,
  Link as LinkIcon,
  FileCode2,
  Terminal,
  FileJson,
  AlertCircle,
  Sparkles,
  FolderGit2,
  Braces,
  MessageSquareText,
} from 'lucide-react';

type SourceType =
  | 'url'
  | 'openapi'
  | 'postman'
  | 'code'
  | 'graphql'
  | 'blueprint'
  | 'natural_language';

type AuthScheme = 'none' | 'bearer' | 'api_key' | 'basic' | 'login_endpoint' | 'oauth2';

export default function NewProjectPage() {
  const router = useRouter();
  const [sourceType, setSourceType] = useState<SourceType>('openapi');
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [sourceValue, setSourceValue] = useState('');
  const [description, setDescription] = useState('');
  const [domain, setDomain] = useState('ecommerce');
  const [authType, setAuthType] = useState<AuthScheme>('none');
  const [bearerToken, setBearerToken] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [apiKeyHeader, setApiKeyHeader] = useState('X-API-Key');
  const [apiKeyLocation, setApiKeyLocation] = useState<'header' | 'query'>('header');
  const [basicUser, setBasicUser] = useState('');
  const [basicPass, setBasicPass] = useState('');
  const [loginPath, setLoginPath] = useState('/auth/login');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginTokenPath, setLoginTokenPath] = useState('$.data.accessToken');
  const [oauthTokenUrl, setOauthTokenUrl] = useState('');
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [executionProfile, setExecutionProfile] = useState<'safe_validation' | 'full_live'>('safe_validation');
  const [tenant, setTenant] = useState('');
  const [customHeadersText, setCustomHeadersText] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const buildAuthConfig = () => {
    switch (authType) {
      case 'bearer':
        return { type: 'bearer', token: bearerToken };
      case 'api_key':
        return { type: 'api_key', apiKey, apiKeyHeader, apiKeyLocation };
      case 'basic':
        return { type: 'basic', username: basicUser, password: basicPass };
      case 'login_endpoint':
        return {
          type: 'login_endpoint',
          loginEndpoint: {
            path: loginPath,
            method: 'POST',
            body: { email: loginEmail, password: loginPassword },
            tokenPath: loginTokenPath,
            tokenHeader: 'Authorization',
            tokenPrefix: 'Bearer ',
          },
        };
      case 'oauth2':
        return {
          type: 'oauth2',
          oauth2: {
            tokenUrl: oauthTokenUrl,
            clientId: oauthClientId,
            clientSecret: oauthClientSecret,
            grantType: 'client_credentials',
          },
        };
      default:
        return { type: 'none' };
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !baseUrl.trim()) {
      setError('Project name and Base URL are required');
      return;
    }

    let parsedHeaders: Record<string, string> | undefined;
    if (customHeadersText.trim()) {
      try {
        const obj = JSON.parse(customHeadersText);
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          throw new Error('Default headers must be a JSON object');
        }
        parsedHeaders = obj;
      } catch (err: any) {
        setError(`Invalid Default Headers JSON: ${err.message}`);
        return;
      }
    }

    try {
      setLoading(true);
      setError(null);

      const payload = {
        name,
        description: description || null,
        baseUrl,
        sourceType,
        sourceValue: sourceValue || null,
        domain,
        authConfig: buildAuthConfig(),
        config: {
          executionProfile,
          dataSignaturePrefix: 'qawire_test_',
          timeout: 30000,
          rateLimit: 10,
          retries: 2,
          cleanupAfterRun: true,
          ...(tenant.trim() ? { variables: { __tenant__: tenant.trim() } } : {}),
          ...(parsedHeaders ? { customHeaders: parsedHeaders } : {}),
        },
      };

      const project = await api.createProject(payload);
      router.push(`/projects/${project.id}`);
    } catch (err: any) {
      setError(err.message || 'Failed to create project');
      setLoading(false);
    }
  };

  const sourceInputMeta: Record<SourceType, { label: string; placeholder: string; multiline?: boolean }> = {
    url: { label: '', placeholder: '' },
    openapi: { label: 'OpenAPI / Swagger URL or JSON', placeholder: 'http://localhost:4700/api/store/openapi.json' },
    postman: { label: 'Postman Collection v2.1 JSON', placeholder: 'Paste Postman collection JSON...', multiline: true },
    code: { label: 'Local Source Code Directory Path', placeholder: '/home/user/projects/my-backend-api' },
    graphql: { label: 'GraphQL SDL or Introspection JSON', placeholder: 'type Query { products: [Product] }', multiline: true },
    blueprint: { label: 'Qawire Blueprint JSON', placeholder: 'Paste Qawire Blueprint JSON...', multiline: true },
    natural_language: {
      label: 'Natural Language API Description',
      placeholder: 'E-commerce API with auth, products, cart, and orders checkout',
      multiline: true,
    },
  };

  return (
    <div className="max-w-3xl mx-auto px-6 py-8 w-full">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-200 mb-5 transition-colors"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Projects
      </Link>

      <div className="mb-6">
        <h1 className="text-xl font-semibold text-slate-100 tracking-tight">New Project</h1>
        <p className="text-xs text-slate-400 mt-1">
          Connect a target API from OpenAPI, source code, URL crawl, Postman, GraphQL, Blueprint, or natural language.
        </p>
      </div>

      {error && (
        <div className="mb-6 px-4 py-3 rounded-lg bg-rose-500/[0.08] border border-rose-500/25 text-rose-300 text-xs flex items-center gap-2.5">
          <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Source Type Selector */}
        <div className="panel p-5">
          <label className="block text-xs font-medium text-slate-300 mb-3">
            Discovery Source
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { id: 'openapi', label: 'OpenAPI / Swagger', icon: FileCode2, desc: 'Spec URL or JSON' },
              { id: 'url', label: 'Base URL', icon: LinkIcon, desc: 'Live crawler' },
              { id: 'code', label: 'Source Code', icon: FolderGit2, desc: 'Express / .NET / FastAPI' },
              { id: 'postman', label: 'Postman', icon: Terminal, desc: 'Collection v2.1' },
              { id: 'graphql', label: 'GraphQL', icon: Braces, desc: 'SDL or introspection' },
              { id: 'blueprint', label: 'Blueprint', icon: FileJson, desc: 'JSON schema' },
              { id: 'natural_language', label: 'Description', icon: MessageSquareText, desc: 'Natural language' },
            ].map((src) => {
              const Icon = src.icon;
              const isSelected = sourceType === src.id;
              return (
                <button
                  type="button"
                  key={src.id}
                  onClick={() => setSourceType(src.id as SourceType)}
                  className={`p-3 rounded-md border text-left transition-colors ${
                    isSelected
                      ? 'border-slate-400 bg-[#1B1B22] text-slate-100'
                      : 'border-slate-800/80 bg-[#070C18] hover:border-slate-700/80 text-slate-400'
                  }`}
                >
                  <Icon className={`h-4 w-4 mb-1.5 ${isSelected ? 'text-slate-100' : 'text-slate-500'}`} />
                  <div className="font-medium text-xs text-slate-100 leading-tight">{src.label}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 truncate">{src.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Project Basic Info */}
        <div className="panel p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Project Name <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Acme Commerce API"
              className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-white placeholder-slate-500"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Target Base URL <span className="text-danger">*</span>
            </label>
            <input
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="http://localhost:4700/api/store"
              className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-white font-mono placeholder-slate-500"
              required
            />
          </div>

          {sourceType !== 'url' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {sourceInputMeta[sourceType].label}
              </label>
              {sourceInputMeta[sourceType].multiline ? (
                <textarea
                  rows={4}
                  value={sourceValue}
                  onChange={(e) => setSourceValue(e.target.value)}
                  placeholder={sourceInputMeta[sourceType].placeholder}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-xs text-white font-mono placeholder-slate-500 resize-y"
                />
              ) : (
                <input
                  type="text"
                  value={sourceValue}
                  onChange={(e) => setSourceValue(e.target.value)}
                  placeholder={sourceInputMeta[sourceType].placeholder}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-white font-mono placeholder-slate-500"
                />
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Description (Optional)</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short notes about this API environment"
              className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-white placeholder-slate-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Tenant ID (<code className="font-mono text-sky-400">__tenant__</code>) — Optional
              </label>
              <input
                type="text"
                value={tenant}
                onChange={(e) => setTenant(e.target.value)}
                placeholder="e.g. default or tenant-1"
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-white font-mono placeholder-slate-500"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Used to resolve <code className="font-mono">/{'{__tenant__}'}/...</code> multi-tenant routes.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Default Headers (JSON) — Optional
              </label>
              <input
                type="text"
                value={customHeadersText}
                onChange={(e) => setCustomHeadersText(e.target.value)}
                placeholder='{"X-Tenant-Id": "default"}'
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-white font-mono placeholder-slate-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Domain Classification</label>
              <select
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-white"
              >
                <option value="ecommerce">E-Commerce</option>
                <option value="saas">SaaS Platform</option>
                <option value="banking">FinTech / Banking</option>
                <option value="education">Education / LMS</option>
                <option value="social">Social Media</option>
                <option value="healthcare">Healthcare</option>
                <option value="logistics">Logistics / ERP</option>
                <option value="custom">Custom API</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Execution Strategy</label>
              <select
                value={executionProfile}
                onChange={(e) => setExecutionProfile(e.target.value as any)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-white font-medium"
              >
                <option value="safe_validation">Safe Validation (Non-Destructive)</option>
                <option value="full_live">Full Live Mutation (Staging Only)</option>
              </select>
            </div>
          </div>
        </div>

        {/* Auth Configuration */}
        <div className="glass-panel p-6 space-y-4">
          <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
            Authentication Scheme
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {[
              { id: 'none', label: 'No Auth / Public' },
              { id: 'bearer', label: 'Bearer Token' },
              { id: 'api_key', label: 'API Key' },
              { id: 'basic', label: 'Basic Auth' },
              { id: 'login_endpoint', label: 'Login Endpoint' },
              { id: 'oauth2', label: 'OAuth 2.0' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setAuthType(item.id as AuthScheme)}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold transition-all ${
                  authType === item.id
                    ? 'border-primary bg-primary/10 text-white'
                    : 'border-border bg-background/50 text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {authType === 'bearer' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">Bearer Token</label>
              <input
                type="password"
                value={bearerToken}
                onChange={(e) => setBearerToken(e.target.value)}
                placeholder="eyJhbGciOi..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-background border border-border focus:border-primary focus:outline-none text-sm text-white font-mono"
              />
            </div>
          )}

          {authType === 'api_key' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={apiKeyHeader}
                onChange={(e) => setApiKeyHeader(e.target.value)}
                placeholder="X-API-Key"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white font-mono focus:outline-none focus:border-primary"
              />
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="API Key Secret"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white font-mono focus:outline-none focus:border-primary"
              />
              <select
                value={apiKeyLocation}
                onChange={(e) => setApiKeyLocation(e.target.value as any)}
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white focus:outline-none focus:border-primary"
              >
                <option value="header">Header</option>
                <option value="query">Query Param</option>
              </select>
            </div>
          )}

          {authType === 'basic' && (
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={basicUser}
                onChange={(e) => setBasicUser(e.target.value)}
                placeholder="Username"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white focus:outline-none focus:border-primary"
              />
              <input
                type="password"
                value={basicPass}
                onChange={(e) => setBasicPass(e.target.value)}
                placeholder="Password"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white focus:outline-none focus:border-primary"
              />
            </div>
          )}

          {authType === 'login_endpoint' && (
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={loginPath}
                onChange={(e) => setLoginPath(e.target.value)}
                placeholder="/auth/login"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white font-mono focus:outline-none focus:border-primary"
              />
              <input
                type="text"
                value={loginTokenPath}
                onChange={(e) => setLoginTokenPath(e.target.value)}
                placeholder="$.data.accessToken"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white font-mono focus:outline-none focus:border-primary"
              />
              <input
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="test@example.com"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white focus:outline-none focus:border-primary"
              />
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Password"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white focus:outline-none focus:border-primary"
              />
            </div>
          )}

          {authType === 'oauth2' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="url"
                value={oauthTokenUrl}
                onChange={(e) => setOauthTokenUrl(e.target.value)}
                placeholder="https://auth.example.com/oauth/token"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white font-mono focus:outline-none focus:border-primary"
              />
              <input
                type="text"
                value={oauthClientId}
                onChange={(e) => setOauthClientId(e.target.value)}
                placeholder="Client ID"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white font-mono focus:outline-none focus:border-primary"
              />
              <input
                type="password"
                value={oauthClientSecret}
                onChange={(e) => setOauthClientSecret(e.target.value)}
                placeholder="Client Secret"
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs text-white font-mono focus:outline-none focus:border-primary"
              />
            </div>
          )}
        </div>

        {/* Submit */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <Link href="/" className="btn btn-secondary text-sm px-5 py-2.5">
            Cancel
          </Link>
          <button
            type="submit"
            disabled={loading}
            className="btn btn-cyber text-sm px-6 py-2.5 shadow-lg shadow-sky-500/20 disabled:opacity-50"
          >
            {loading ? 'Initializing Target...' : 'Create & Map Project'}
          </button>
        </div>
      </form>
    </div>
  );
}
