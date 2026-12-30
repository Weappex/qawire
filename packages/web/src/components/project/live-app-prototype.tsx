'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  CheckCircle2,
  Code2,
  Eye,
  EyeOff,
  LayoutGrid,
  Lock,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Plus,
  Search,
  Smartphone,
  Sun,
  Table2,
  Trash2,
  User,
  X,
  Pencil,
  Layers,
  ShieldAlert,
} from 'lucide-react';
import type {
  EndpointReadiness,
  FrontendActionButton,
  FrontendFormField,
  FrontendGuide,
  FrontendGuideLanguage,
  FrontendScreen,
} from '@qawire/shared';

export interface LiveAppPrototypeProps {
  guide: FrontendGuide;
  language: FrontendGuideLanguage;
  onInspectCode?: (screenId: string) => void;
}

function extractLiveRows(sampleResponse: unknown): Record<string, unknown>[] {
  if (!sampleResponse || typeof sampleResponse !== 'object') return [];
  if (Array.isArray(sampleResponse)) {
    return sampleResponse.filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
  }
  const root = sampleResponse as Record<string, unknown>;
  for (const k of ['items', 'data', 'results', 'records', 'rows', 'list']) {
    if (Array.isArray(root[k])) {
      return (root[k] as unknown[]).filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
    }
  }
  if (root.data && typeof root.data === 'object' && !Array.isArray(root.data)) {
    const nested = root.data as Record<string, unknown>;
    for (const k of ['items', 'results', 'records', 'rows', 'list']) {
      if (Array.isArray(nested[k])) {
        return (nested[k] as unknown[]).filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'));
      }
    }
    return [nested];
  }
  return [root];
}

function resolveRowFieldValue(row: Record<string, unknown>, jsonPath: string): unknown {
  const clean = jsonPath.replace(/^\$\.?/, '').replace(/^(data\.|items\[\]\.|data\[\]\.|results\[\]\.|\[\]\.)/, '');
  const parts = clean.split('.').map((p) => p.replace(/\[\]$/, ''));
  let curr: any = row;
  for (const part of parts) {
    if (curr === null || curr === undefined || typeof curr !== 'object') return undefined;
    curr = curr[part];
  }
  if (curr === undefined && parts.length > 0) {
    return row[parts[parts.length - 1]];
  }
  return curr;
}

function formatCellDisplay(val: unknown): string {
  if (val === null || val === undefined) return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'object') return JSON.stringify(val);
  const str = String(val);
  return str.length > 36 ? `${str.slice(0, 33)}...` : str;
}

function readinessDotColor(r: EndpointReadiness): string {
  if (r === 'verified') return 'bg-emerald-500';
  if (r === 'auth_verified') return 'bg-sky-500';
  if (r === 'degraded') return 'bg-amber-500';
  if (r === 'blocked') return 'bg-rose-500';
  return 'bg-slate-400';
}

function AppFieldInput({
  field,
  value,
  onChange,
  isLight,
  xRay,
}: {
  field: FrontendFormField;
  value: string;
  onChange: (val: string) => void;
  isLight: boolean;
  xRay: boolean;
}) {
  const [showPass, setShowPass] = useState(false);
  const inputCls = isLight
    ? 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20'
    : 'w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className={`text-xs font-medium ${isLight ? 'text-slate-700' : 'text-slate-200'}`}>
          {field.label}
          {field.required && <span className="text-rose-500 ml-0.5">*</span>}
        </label>
        {xRay && (
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-500">
            {field.lookupEndpoint ? `GET ${field.lookupEndpoint.path}` : `${field.location}.${field.name}`}
          </span>
        )}
      </div>

      {field.inputType === 'textarea' ? (
        <textarea
          rows={3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={field.placeholder || `Enter ${field.label}...`}
          className={inputCls}
        />
      ) : field.inputType === 'select' || field.lookupEndpoint ? (
        <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
          <option value="">
            {field.lookupEndpoint
              ? `Select ${field.label} (from ${field.lookupEndpoint.path})`
              : `Select ${field.label}...`}
          </option>
          {(field.enumValues || []).map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      ) : field.inputType === 'checkbox' ? (
        <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={value === 'true'}
            onChange={(e) => onChange(e.target.checked ? 'true' : 'false')}
            className="rounded accent-indigo-600"
          />
          <span className={isLight ? 'text-slate-600' : 'text-slate-300'}>Enable {field.label}</span>
        </label>
      ) : (
        <div className="relative">
          <input
            type={
              field.inputType === 'password'
                ? showPass
                  ? 'text'
                  : 'password'
                : field.inputType === 'number'
                  ? 'number'
                  : field.inputType === 'email'
                    ? 'email'
                    : field.inputType === 'date'
                      ? 'date'
                      : 'text'
            }
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={field.placeholder || `Enter ${field.label}...`}
            className={inputCls}
          />
          {field.inputType === 'password' && (
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600"
            >
              {showPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>
      )}

      {field.validations.length > 0 && (
        <div className={`text-[10px] ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
          Rules: {field.validations.map((v) => v.type).join(' · ')}
        </div>
      )}
    </div>
  );
}

export function LiveAppPrototype({ guide, language, onInspectCode }: LiveAppPrototypeProps) {
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [xRay, setXRay] = useState<boolean>(false);
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const [navFilter, setNavFilter] = useState<'all' | 'ready'>('all');
  const [listMode, setListMode] = useState<'table' | 'cards'>('table');
  const [searchQuery, setSearchQuery] = useState('');

  const personas = guide.authArchitecture.personas.map((p) => p.name);
  const [activePersona, setActivePersona] = useState<string>(personas[0] || 'default');

  const initialScreen =
    guide.screens.find((s) => s.readiness === 'verified') || guide.screens[0] || null;
  const [activeScreenId, setActiveScreenId] = useState<string>(initialScreen?.id || '');

  // Interactive simulated modals & drawers inside the app prototype
  const [activeFormModal, setActiveFormModal] = useState<FrontendActionButton | null>(null);
  const [confirmModal, setConfirmModal] = useState<FrontendActionButton | null>(null);
  const [detailDrawerRow, setDetailDrawerRow] = useState<Record<string, unknown> | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [lastInspectedAction, setLastInspectedAction] = useState<FrontendActionButton | null>(null);
  const [appToast, setAppToast] = useState<string | null>(null);
  const [authTabIndex, setAuthTabIndex] = useState(0);

  const isLight = theme === 'light';

  const activeScreen: FrontendScreen | null = useMemo(() => {
    return guide.screens.find((s) => s.id === activeScreenId) || guide.screens[0] || null;
  }, [guide.screens, activeScreenId]);

  const navGroups = useMemo(() => {
    return guide.navigation
      .map((grp) => ({
        ...grp,
        screens: grp.screens.filter((s) =>
          navFilter === 'ready' ? s.readiness === 'verified' || s.readiness === 'degraded' : true
        ),
      }))
      .filter((grp) => grp.screens.length > 0);
  }, [guide.navigation, navFilter]);

  const liveRows = useMemo(() => {
    if (!activeScreen) return [];
    const sample = activeScreen.loadEndpoints[0]?.sampleResponse;
    const rows = extractLiveRows(sample);
    if (!searchQuery.trim()) return rows;
    const q = searchQuery.toLowerCase();
    return rows.filter((r) => JSON.stringify(r).toLowerCase().includes(q));
  }, [activeScreen, searchQuery]);

  const triggerToast = (msg: string) => {
    setAppToast(msg);
    setTimeout(() => setAppToast(null), 3200);
  };

  const handleActionClick = (act: FrontendActionButton) => {
    setLastInspectedAction(act);
    if (act.forbiddenPersonas.includes(activePersona) && !act.allowedPersonas.includes(activePersona)) {
      triggerToast(`Access Denied (403) for role "${activePersona}" on ${act.method} ${act.path}`);
      return;
    }
    if (act.requiresConfirm) {
      setConfirmModal(act);
      return;
    }
    if (act.formFields && act.formFields.length > 0) {
      setFormValues({});
      setActiveFormModal(act);
      return;
    }
    triggerToast(
      `Executed ${act.method} ${act.path} → Post-action: ${act.postAction}${act.readiness === 'blocked' ? ' (Blocked in Backend)' : ''}`
    );
  };

  const openSiblingDetail = (row?: Record<string, unknown>) => {
    if (!activeScreen) return;
    const detailScreen = guide.screens.find(
      (s) => s.controller === activeScreen.controller && s.screenType === 'detail'
    );
    if (detailScreen) {
      setActiveScreenId(detailScreen.id);
      setDetailDrawerRow(row || null);
    } else if (row) {
      setDetailDrawerRow(row);
    }
  };

  const navigateBackToList = () => {
    if (!activeScreen) return;
    const listScreen = guide.screens.find(
      (s) => s.controller === activeScreen.controller && s.screenType === 'list'
    );
    if (listScreen) {
      setActiveScreenId(listScreen.id);
      setDetailDrawerRow(null);
    }
  };

  const renderScreenBody = (scr: FrontendScreen) => {
    const bindings = scr.uiSections.flatMap((s) => s.bindings);
    const displayTitle = language === 'ar' && scr.titleAr ? scr.titleAr : scr.title;

    // 1. AUTH SCREEN UI
    if (scr.screenType === 'auth') {
      const authForms = scr.forms.length > 0 ? scr.forms : [];
      const currentForm = authForms[authTabIndex] || authForms[0];
      return (
        <div className="flex items-center justify-center py-6 px-3">
          <div
            className={`w-full max-w-md rounded-2xl border p-6 shadow-xl space-y-5 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
            }`}
          >
            <div className="text-center space-y-1.5">
              <div className="h-11 w-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center mx-auto shadow-md">
                <Lock className="h-5 w-5" />
              </div>
              <h3 className={`text-lg font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                {guide.projectName}
              </h3>
              <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                {displayTitle}
              </p>
            </div>

            {authForms.length > 1 && (
              <div className={`grid grid-cols-2 gap-1 p-1 rounded-lg ${isLight ? 'bg-slate-100' : 'bg-slate-800'}`}>
                {authForms.slice(0, 2).map((frm, i) => (
                  <button
                    key={frm.id}
                    type="button"
                    onClick={() => setAuthTabIndex(i)}
                    className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                      authTabIndex === i
                        ? isLight
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'bg-slate-700 text-white'
                        : isLight
                          ? 'text-slate-600'
                          : 'text-slate-400'
                    }`}
                  >
                    {frm.title}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-3">
              {(currentForm?.fields || []).length > 0 ? (
                currentForm!.fields.map((fld, idx) => (
                  <AppFieldInput
                    key={idx}
                    field={fld}
                    value={formValues[fld.name] || ''}
                    onChange={(v) => setFormValues((prev) => ({ ...prev, [fld.name]: v }))}
                    isLight={isLight}
                    xRay={xRay}
                  />
                ))
              ) : (
                <>
                  <div className="space-y-1">
                    <label className={`text-xs font-medium ${isLight ? 'text-slate-700' : 'text-slate-200'}`}>
                      Email / Username
                    </label>
                    <input
                      type="text"
                      placeholder="user@example.com"
                      className={`w-full rounded-lg border px-3 py-2 text-xs ${
                        isLight ? 'border-slate-300 bg-white text-slate-900' : 'border-slate-700 bg-slate-950 text-white'
                      }`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className={`text-xs font-medium ${isLight ? 'text-slate-700' : 'text-slate-200'}`}>
                      Password
                    </label>
                    <input
                      type="password"
                      placeholder="••••••••"
                      className={`w-full rounded-lg border px-3 py-2 text-xs ${
                        isLight ? 'border-slate-300 bg-white text-slate-900' : 'border-slate-700 bg-slate-950 text-white'
                      }`}
                    />
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                const matchingAct = scr.actions.find((a) => a.endpointId === currentForm?.endpointId) || scr.actions[0];
                if (matchingAct) handleActionClick(matchingAct);
              }}
              className="w-full py-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition-colors"
            >
              {currentForm?.submitLabel || 'Sign In'}
              {xRay && currentForm ? ` (${currentForm.method} ${currentForm.path})` : ''}
            </button>
          </div>
        </div>
      );
    }

    // 2. CREATE / EDIT STANDALONE FORM SCREEN
    if (scr.screenType === 'create_edit') {
      const form = scr.forms[0];
      const act = scr.actions[0];
      return (
        <div className="max-w-2xl mx-auto">
          <div
            className={`rounded-xl border p-6 shadow-sm space-y-5 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
            }`}
          >
            <div className="border-b pb-3 flex items-center justify-between gap-2 border-slate-200 dark:border-slate-800">
              <div>
                <h3 className={`text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                  {displayTitle}
                </h3>
                <p className={`text-xs mt-0.5 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                  {language === 'ar' && scr.descriptionAr ? scr.descriptionAr : scr.description}
                </p>
              </div>
              {xRay && form && (
                <code className="text-[11px] font-mono px-2 py-1 rounded bg-indigo-500/10 text-indigo-500">
                  {form.method} {form.path}
                </code>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(form?.fields || []).map((fld, idx) => (
                <AppFieldInput
                  key={idx}
                  field={fld}
                  value={formValues[fld.name] || ''}
                  onChange={(v) => setFormValues((prev) => ({ ...prev, [fld.name]: v }))}
                  isLight={isLight}
                  xRay={xRay}
                />
              ))}
              {(!form || form.fields.length === 0) && (
                <div className={`col-span-2 text-xs py-4 ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                  No body parameters required — click submit below to trigger this endpoint.
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              {act && (
                <button
                  type="button"
                  onClick={() => handleActionClick(act)}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm"
                >
                  {form?.submitLabel || act.label}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    // 3. DETAIL SCREEN UI
    if (scr.screenType === 'detail') {
      const sampleRow = detailDrawerRow || liveRows[0] || {};
      return (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={navigateBackToList}
              className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border ${
                isLight
                  ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  : 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to List
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {scr.actions.map((act) => (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => handleActionClick(act)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    act.intent === 'danger'
                      ? 'bg-rose-600 hover:bg-rose-700 text-white'
                      : act.intent === 'primary'
                        ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                        : isLight
                          ? 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50'
                          : 'bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {language === 'ar' && act.labelAr ? act.labelAr : act.label}
                  {xRay ? ` · ${act.method}` : ''}
                </button>
              ))}
            </div>
          </div>

          <div
            className={`rounded-xl border p-5 shadow-sm space-y-4 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between border-b pb-3 border-slate-200/70 dark:border-slate-800">
              <h3 className={`text-base font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                {displayTitle}
              </h3>
              {xRay && scr.loadEndpoints[0] && (
                <code className="text-[11px] font-mono text-indigo-500">
                  {scr.loadEndpoints[0].method} {scr.loadEndpoints[0].path}
                </code>
              )}
            </div>

            {bindings.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {bindings.map((b, i) => {
                  const val = resolveRowFieldValue(sampleRow, b.jsonPath) ?? b.sampleValue;
                  return (
                    <div
                      key={i}
                      className={`rounded-lg border p-3 ${
                        isLight ? 'bg-slate-50 border-slate-200' : 'bg-slate-950 border-slate-800'
                      }`}
                    >
                      <div className={`text-[11px] font-medium ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                        {b.label}
                      </div>
                      <div className={`text-sm font-semibold mt-1 ${isLight ? 'text-slate-900' : 'text-slate-100'}`}>
                        {formatCellDisplay(val)}
                      </div>
                      {xRay && (
                        <div className="text-[10px] font-mono text-emerald-500 mt-1 truncate">{b.jsonPath}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className={`text-xs py-6 text-center ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                Run a successful GET detail test to populate verified response fields automatically.
              </div>
            )}
          </div>
        </div>
      );
    }

    // 4. LIST / MANAGEMENT DASHBOARD SCREEN UI
    const primaryCreate = scr.actions.find((a) => a.method === 'POST' && !a.path.includes('{'));
    const otherActions = scr.actions.filter((a) => a.id !== primaryCreate?.id);
    const hasEdit = scr.actions.some((a) => a.method === 'PUT' || a.method === 'PATCH');
    const editAct = scr.actions.find((a) => a.method === 'PUT' || a.method === 'PATCH');
    const deleteAct = scr.actions.find((a) => a.method === 'DELETE');
    const cols = bindings.slice(0, device === 'mobile' ? 3 : 6);

    return (
      <div className="space-y-4">
        {/* Page Header & Primary CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className={`text-lg font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
              {displayTitle}
            </h2>
            <p className={`text-xs ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              {language === 'ar' && scr.descriptionAr ? scr.descriptionAr : scr.description}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {otherActions.slice(0, 3).map((act) => {
              const denied =
                act.forbiddenPersonas.includes(activePersona) && !act.allowedPersonas.includes(activePersona);
              return (
                <button
                  key={act.id}
                  type="button"
                  onClick={() => handleActionClick(act)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    denied ? 'opacity-45' : ''
                  } ${
                    act.intent === 'danger'
                      ? isLight
                        ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                        : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                      : isLight
                        ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {language === 'ar' && act.labelAr ? act.labelAr : act.label}
                  {xRay ? ` (${act.method})` : ''}
                </button>
              );
            })}
            {primaryCreate && (
              <button
                type="button"
                onClick={() => handleActionClick(primaryCreate)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm"
              >
                <Plus className="h-3.5 w-3.5" />
                {language === 'ar' && primaryCreate.labelAr ? primaryCreate.labelAr : primaryCreate.label}
              </button>
            )}
          </div>
        </div>

        {/* Mini KPI Summary Row */}
        <div className={`grid ${device === 'mobile' ? 'grid-cols-2' : 'grid-cols-3'} gap-3`}>
          <div className={`rounded-xl border p-3.5 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
            <div className={`text-[11px] font-medium ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              Loaded Records (Live)
            </div>
            <div className={`text-xl font-bold mt-1 ${isLight ? 'text-slate-900' : 'text-white'}`}>
              {liveRows.length}
            </div>
          </div>
          <div className={`rounded-xl border p-3.5 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
            <div className={`text-[11px] font-medium ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
              Screen Buttons
            </div>
            <div className={`text-xl font-bold mt-1 ${isLight ? 'text-slate-900' : 'text-white'}`}>
              {scr.actions.length}
            </div>
          </div>
          {device === 'desktop' && (
            <div className={`rounded-xl border p-3.5 ${isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'}`}>
              <div className={`text-[11px] font-medium ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                API Status
              </div>
              <div className="flex items-center gap-1.5 mt-1.5 text-xs font-semibold">
                <span className={`h-2.5 w-2.5 rounded-full ${readinessDotColor(scr.readiness)}`} />
                <span className={isLight ? 'text-slate-800' : 'text-slate-200'}>
                  {scr.readiness === 'verified'
                    ? 'Verified Live'
                    : scr.readiness === 'auth_verified'
                      ? 'Auth-Only Verified'
                      : scr.readiness === 'degraded'
                        ? 'Slow / Partial'
                        : scr.readiness === 'blocked'
                          ? 'Backend Blocker'
                          : 'Not Tested Yet'}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Blocker Alert Banner inside App if API Failed */}
        {scr.blockers.length > 0 && (
          <div
            className={`rounded-xl border p-3 flex items-start gap-2.5 text-xs ${
              isLight
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
            }`}
          >
            <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Backend API Issue Detected:</span>{' '}
              {scr.blockers[0].method} {scr.blockers[0].path} returned{' '}
              {scr.blockers[0].statusCode ?? 'error'} ({scr.blockers[0].reason}).
            </div>
          </div>
        )}

        {/* Toolbar: Search + Table/Card View Toggle */}
        <div
          className={`rounded-xl border shadow-sm overflow-hidden ${
            isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
          }`}
        >
          <div
            className={`px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2 ${
              isLight ? 'border-slate-200 bg-slate-50/70' : 'border-slate-800 bg-slate-950/40'
            }`}
          >
            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${scr.controller}...`}
                className={`w-full rounded-lg border pl-8 pr-3 py-1.5 text-xs focus:outline-none ${
                  isLight
                    ? 'bg-white border-slate-300 text-slate-900'
                    : 'bg-slate-900 border-slate-700 text-slate-100'
                }`}
              />
            </div>

            <div className="flex items-center gap-1.5">
              {xRay && scr.loadEndpoints[0] && (
                <code className="text-[10px] font-mono px-2 py-1 rounded bg-emerald-500/10 text-emerald-600">
                  {scr.loadEndpoints[0].method} {scr.loadEndpoints[0].path}
                </code>
              )}
              <div className={`inline-flex rounded-lg border p-0.5 ${isLight ? 'border-slate-200 bg-white' : 'border-slate-700 bg-slate-900'}`}>
                <button
                  type="button"
                  onClick={() => setListMode('table')}
                  className={`p-1.5 rounded ${
                    listMode === 'table'
                      ? 'bg-indigo-600 text-white'
                      : isLight
                        ? 'text-slate-500'
                        : 'text-slate-400'
                  }`}
                  title="Table Layout"
                >
                  <Table2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setListMode('cards')}
                  className={`p-1.5 rounded ${
                    listMode === 'cards'
                      ? 'bg-indigo-600 text-white'
                      : isLight
                        ? 'text-slate-500'
                        : 'text-slate-400'
                  }`}
                  title="Cards Layout"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Real Data Rows OR Honest Empty State */}
          {liveRows.length === 0 ? (
            <div className="p-8 text-center space-y-2.5">
              <Layers className={`h-8 w-8 mx-auto ${isLight ? 'text-slate-300' : 'text-slate-600'}`} />
              <div className={`text-sm font-semibold ${isLight ? 'text-slate-800' : 'text-slate-200'}`}>
                {scr.readiness === 'blocked'
                  ? 'No Live Data (GET Endpoint Blocked in Last Run)'
                  : `No ${scr.controller} Records in Last Test Sample`}
              </div>
              <p className={`text-xs max-w-md mx-auto ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                {scr.states.empty}
              </p>
              {primaryCreate && (
                <button
                  type="button"
                  onClick={() => handleActionClick(primaryCreate)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {primaryCreate.label}
                </button>
              )}
            </div>
          ) : listMode === 'cards' || device === 'mobile' ? (
            <div className={`p-4 grid ${device === 'mobile' ? 'grid-cols-1' : 'grid-cols-2'} gap-3`}>
              {liveRows.map((row, rIdx) => (
                <div
                  key={rIdx}
                  className={`rounded-xl border p-4 space-y-3 transition-shadow hover:shadow-md ${
                    isLight ? 'bg-slate-50/50 border-slate-200' : 'bg-slate-950/60 border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      {cols.slice(0, 4).map((c, cIdx) => {
                        const val = resolveRowFieldValue(row, c.jsonPath);
                        if (cIdx === 0) {
                          return (
                            <div key={cIdx} className={`text-sm font-bold ${isLight ? 'text-slate-900' : 'text-white'}`}>
                              {formatCellDisplay(val)}
                            </div>
                          );
                        }
                        return (
                          <div key={cIdx} className={`text-xs ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
                            <span className="opacity-70">{c.label}:</span> {formatCellDisplay(val)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => openSiblingDetail(row)}
                      className={`text-xs font-medium px-2.5 py-1 rounded-md ${
                        isLight ? 'bg-white border border-slate-300 text-slate-700' : 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      View
                    </button>
                    {hasEdit && editAct && (
                      <button
                        type="button"
                        onClick={() => handleActionClick(editAct)}
                        className="text-xs font-medium px-2.5 py-1 rounded-md bg-indigo-600 text-white"
                      >
                        Edit
                      </button>
                    )}
                    {deleteAct && (
                      <button
                        type="button"
                        onClick={() => handleActionClick(deleteAct)}
                        className="text-xs font-medium px-2.5 py-1 rounded-md bg-rose-600 text-white"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className={isLight ? 'bg-slate-50 text-slate-600' : 'bg-slate-950 text-slate-400'}>
                  <tr>
                    {cols.map((c, i) => (
                      <th key={i} className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">
                        {c.label}
                      </th>
                    ))}
                    <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className={`divide-y ${isLight ? 'divide-slate-200' : 'divide-slate-800'}`}>
                  {liveRows.map((row, rIdx) => (
                    <tr
                      key={rIdx}
                      className={isLight ? 'hover:bg-slate-50/80' : 'hover:bg-slate-800/40'}
                    >
                      {cols.map((c, cIdx) => {
                        const val = resolveRowFieldValue(row, c.jsonPath);
                        return (
                          <td key={cIdx} className={`px-4 py-3 whitespace-nowrap ${isLight ? 'text-slate-700' : 'text-slate-200'}`}>
                            {c.displayWidget === 'badge' ? (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-500/15 text-indigo-600">
                                {formatCellDisplay(val)}
                              </span>
                            ) : (
                              formatCellDisplay(val)
                            )}
                          </td>
                        );
                      })}
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => openSiblingDetail(row)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium ${
                            isLight ? 'bg-slate-100 text-slate-700 hover:bg-slate-200' : 'bg-slate-800 text-slate-200'
                          }`}
                        >
                          <Eye className="h-3 w-3" />
                          View
                        </button>
                        {hasEdit && editAct && (
                          <button
                            type="button"
                            onClick={() => handleActionClick(editAct)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-indigo-500/15 text-indigo-600 hover:bg-indigo-500/25"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                        )}
                        {deleteAct && (
                          <button
                            type="button"
                            onClick={() => handleActionClick(deleteAct)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-rose-500/15 text-rose-600 hover:bg-rose-500/25"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className={
        fullscreen
          ? 'fixed inset-3 z-50 rounded-2xl border border-slate-700 bg-[#090D16] p-4 flex flex-col shadow-2xl overflow-hidden'
          : 'space-y-3'
      }
    >
      {/* Prototype Studio Control Bar */}
      <div className="glass-panel px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-700/80 bg-[#0B1221] p-0.5">
            <button
              type="button"
              onClick={() => setDevice('desktop')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                device === 'desktop' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              Desktop Web
            </button>
            <button
              type="button"
              onClick={() => setDevice('mobile')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 ${
                device === 'mobile' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              Mobile App
            </button>
          </div>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            className="btn btn-secondary text-xs py-1.5"
            title="Switch Simulated App Theme"
          >
            {isLight ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5 text-sky-400" />}
            {isLight ? 'Light App UI' : 'Dark App UI'}
          </button>

          <button
            type="button"
            onClick={() => setXRay((v) => !v)}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium border flex items-center gap-1.5 transition-colors ${
              xRay
                ? 'bg-indigo-500/20 border-indigo-400/50 text-indigo-200'
                : 'bg-[#0F172A] border-slate-700 text-slate-300'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            X-Ray APIs: {xRay ? 'ON' : 'OFF'}
          </button>

          {personas.length > 0 && (
            <select
              value={activePersona}
              onChange={(e) => setActivePersona(e.target.value)}
              aria-label="Preview As Role"
              className="bg-[#0F172A] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-200"
            >
              {personas.map((p) => (
                <option key={p} value={p}>
                  Role: {p}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-2">
          {activeScreen && onInspectCode && (
            <button
              type="button"
              onClick={() => onInspectCode(activeScreen.id)}
              className="btn btn-secondary text-xs py-1.5"
            >
              <Code2 className="h-3.5 w-3.5" />
              View Screen Code
            </button>
          )}
          <button
            type="button"
            onClick={() => setFullscreen((f) => !f)}
            className="btn btn-secondary text-xs py-1.5"
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {fullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
          </button>
        </div>
      </div>

      {/* Simulated Real Application Frame */}
      <div
        className={`qawire-preview-isolated relative rounded-2xl border overflow-hidden shadow-2xl ${
          fullscreen ? 'flex-1 flex flex-col' : 'min-h-[680px] flex flex-col'
        } ${
          device === 'mobile'
            ? 'max-w-[430px] mx-auto border-[6px] border-slate-800 rounded-[2.2rem]'
            : isLight
              ? 'border-slate-300 bg-slate-100'
              : 'border-slate-800 bg-slate-950'
        }`}
      >
        {/* Simulated App Top Navbar */}
        <header
          className={`px-4 py-2.5 border-b flex items-center justify-between gap-3 shrink-0 ${
            isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-800 text-white'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-7 w-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
              {guide.projectName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{guide.projectName}</div>
              {activeScreen && (
                <div className={`text-[10px] font-mono truncate ${isLight ? 'text-slate-500' : 'text-slate-400'}`}>
                  {activeScreen.routePath}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-indigo-500/15 text-indigo-600">
              {activePersona}
            </span>
            <Bell className={`h-4 w-4 ${isLight ? 'text-slate-500' : 'text-slate-400'}`} />
            <div className={`h-7 w-7 rounded-full flex items-center justify-center ${isLight ? 'bg-slate-200 text-slate-700' : 'bg-slate-800 text-slate-200'}`}>
              <User className="h-3.5 w-3.5" />
            </div>
          </div>
        </header>

        {/* Simulated App Body (Desktop Sidebar + Canvas OR Mobile Scroll + Bottom Bar) */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {device === 'desktop' && (
            <aside
              className={`w-64 border-r flex flex-col shrink-0 ${
                isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
              }`}
            >
              <div className="p-2.5 border-b border-slate-200/70 dark:border-slate-800 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setNavFilter('all')}
                  className={`flex-1 py-1 rounded text-[11px] font-medium ${
                    navFilter === 'all'
                      ? 'bg-indigo-600 text-white'
                      : isLight
                        ? 'text-slate-600 hover:bg-slate-100'
                        : 'text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  All ({guide.screens.length})
                </button>
                <button
                  type="button"
                  onClick={() => setNavFilter('ready')}
                  className={`flex-1 py-1 rounded text-[11px] font-medium ${
                    navFilter === 'ready'
                      ? 'bg-emerald-600 text-white'
                      : isLight
                        ? 'text-slate-600 hover:bg-slate-100'
                        : 'text-slate-400 hover:bg-slate-800'
                  }`}
                >
                  Ready ({guide.screens.filter((s) => s.readiness === 'verified' || s.readiness === 'degraded').length})
                </button>
              </div>

              <nav className="flex-1 overflow-y-auto p-2.5 space-y-3">
                {navGroups.map((grp) => (
                  <div key={grp.controller} className="space-y-0.5">
                    <div className={`px-2 py-1 text-[10px] font-bold uppercase tracking-wider ${isLight ? 'text-slate-400' : 'text-slate-500'}`}>
                      {grp.controller}
                    </div>
                    {grp.screens.map((s) => {
                      const active = activeScreen?.id === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setActiveScreenId(s.id);
                            setDetailDrawerRow(null);
                            setSearchQuery('');
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-indigo-600 text-white font-semibold shadow-sm'
                              : isLight
                                ? 'text-slate-700 hover:bg-slate-100'
                                : 'text-slate-300 hover:bg-slate-800'
                          }`}
                        >
                          <span className="truncate">
                            {language === 'ar' && s.titleAr ? s.titleAr : s.title}
                          </span>
                          <span className={`h-2 w-2 rounded-full shrink-0 ${readinessDotColor(s.readiness)}`} />
                        </button>
                      );
                    })}
                  </div>
                ))}
              </nav>
            </aside>
          )}

          {/* Main App Viewport */}
          <main
            className={`flex-1 overflow-y-auto p-4 sm:p-6 ${
              isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100'
            }`}
          >
            {activeScreen ? renderScreenBody(activeScreen) : null}
          </main>
        </div>

        {/* Mobile Bottom Navigation Bar */}
        {device === 'mobile' && (
          <nav
            className={`border-t px-2 py-2 flex items-center justify-around gap-1 overflow-x-auto shrink-0 ${
              isLight ? 'bg-white border-slate-200' : 'bg-slate-900 border-slate-800'
            }`}
          >
            {guide.screens.slice(0, 5).map((s) => {
              const active = activeScreen?.id === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setActiveScreenId(s.id);
                    setDetailDrawerRow(null);
                  }}
                  className={`px-2 py-1 rounded-lg text-[10px] font-medium flex flex-col items-center gap-0.5 min-w-[64px] ${
                    active
                      ? 'text-indigo-600 font-bold'
                      : isLight
                        ? 'text-slate-500'
                        : 'text-slate-400'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${readinessDotColor(s.readiness)}`} />
                  <span className="truncate max-w-[68px]">{s.controller.split('·')[0].trim()}</span>
                </button>
              );
            })}
          </nav>
        )}

        {/* Simulated In-App Toast */}
        {appToast && (
          <div className="absolute bottom-4 right-4 z-30 max-w-sm rounded-xl bg-slate-900 text-white px-4 py-2.5 text-xs shadow-xl border border-slate-700 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{appToast}</span>
          </div>
        )}

        {/* Simulated In-App Form Modal */}
        {activeFormModal && (
          <div className="absolute inset-0 z-20 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4">
            <div
              className={`w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden ${
                isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-700 text-white'
              }`}
            >
              <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-bold">{activeFormModal.label}</h4>
                  {xRay && (
                    <code className="text-[11px] font-mono text-indigo-500">
                      {activeFormModal.method} {activeFormModal.path}
                    </code>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveFormModal(null)}
                  className="p-1 rounded-lg hover:bg-slate-200/50 text-slate-400"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 max-h-[360px] overflow-y-auto">
                {(activeFormModal.formFields || []).map((fld, idx) => (
                  <AppFieldInput
                    key={idx}
                    field={fld}
                    value={formValues[fld.name] || ''}
                    onChange={(v) => setFormValues((prev) => ({ ...prev, [fld.name]: v }))}
                    isLight={isLight}
                    xRay={xRay}
                  />
                ))}
              </div>
              <div className="px-5 py-3 border-t border-slate-200/80 dark:border-slate-800 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveFormModal(null)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium border ${
                    isLight ? 'border-slate-300 text-slate-700' : 'border-slate-700 text-slate-300'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const act = activeFormModal;
                    setActiveFormModal(null);
                    triggerToast(`Submitted ${act.method} ${act.path} → Post-action: ${act.postAction}`);
                  }}
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                >
                  {activeFormModal.label}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Simulated In-App Confirm Dialog */}
        {confirmModal && (
          <div className="absolute inset-0 z-20 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4">
            <div
              className={`w-full max-w-sm rounded-2xl border p-5 shadow-2xl space-y-4 ${
                isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900 border-slate-700 text-white'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-full bg-rose-500/15 text-rose-500 flex items-center justify-center shrink-0">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold">Confirm {confirmModal.label}</h4>
                  <p className={`text-xs mt-1 ${isLight ? 'text-slate-600' : 'text-slate-300'}`}>
                    {confirmModal.confirmMessage || `Are you sure you want to run ${confirmModal.label}?`}
                  </p>
                  {xRay && (
                    <code className="block text-[10px] font-mono text-rose-500 mt-1">
                      {confirmModal.method} {confirmModal.path}
                    </code>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmModal(null)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    isLight ? 'border-slate-300 text-slate-700' : 'border-slate-700 text-slate-300'
                  }`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const act = confirmModal;
                    setConfirmModal(null);
                    triggerToast(`Confirmed ${act.method} ${act.path} → Post-action: ${act.postAction}`);
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                >
                  Confirm
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* X-Ray Bottom Endpoint Inspector Bar (when X-Ray is ON and a button was clicked) */}
      {xRay && lastInspectedAction && (
        <div className="glass-panel px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2 font-mono">
            <span className="text-sky-400 font-semibold">{lastInspectedAction.label}</span>
            <span className="text-slate-400">→</span>
            <span className="text-emerald-300">{lastInspectedAction.method} {lastInspectedAction.path}</span>
            <span className="text-slate-500">|</span>
            <span className="text-slate-300">After: {lastInspectedAction.postAction}</span>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            Status: {lastInspectedAction.readiness}
          </span>
        </div>
      )}
    </div>
  );
}
