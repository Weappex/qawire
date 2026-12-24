'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  X,
  Plus,
  Pencil,
  CheckCircle2,
  XCircle,
  Sparkles,
  Trash2,
  Wand2,
  Calculator,
  Braces,
  ShieldCheck,
  GripVertical,
  Code2,
  SlidersHorizontal,
  Loader2,
  Database,
} from 'lucide-react';
import {
  parseStatusExpectationInput,
  inferShapeAssertionsFromSample,
  compileVisualRuleToExpression,
  parseExpressionToVisualRule,
  type DiscoveredFieldDescriptor,
  type VisualRuleDraft,
  type VisualRuleOperator,
  type VisualMathOp,
  type FieldTypeAssertion,
  type ExpressionAssertion,
  type BusinessAssertion,
  type ProjectPersona,
} from '@qawire/shared';
import { api } from '@/lib/api';

export interface AddEndpointModalProps {
  open: boolean;
  method: string;
  path: string;
  summary: string;
  onChangeMethod: (v: string) => void;
  onChangePath: (v: string) => void;
  onChangeSummary: (v: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export function AddEndpointModal({
  open,
  method,
  path,
  summary,
  onChangeMethod,
  onChangePath,
  onChangeSummary,
  onSubmit,
  onClose,
}: AddEndpointModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030712]/80 backdrop-blur-md backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-[#0B1221]/95 border border-slate-700/70 rounded-lg p-6 shadow-2xl">
        <div className="flex items-center justify-between pb-4 border-b border-slate-800/80 mb-4">
          <h3 className="text-sm font-semibold text-slate-100">Add Endpoint Manually</h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-[#131E35]/90"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">HTTP Method</label>
            <select
              value={method}
              onChange={(e) => onChangeMethod(e.target.value)}
              className="input-field font-mono"
            >
              {['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Endpoint Path</label>
            <input
              type="text"
              placeholder="/api/v1/resource"
              value={path}
              onChange={(e) => onChangePath(e.target.value)}
              className="input-field font-mono"
              required
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Summary / Name</label>
            <input
              type="text"
              placeholder="Fetch active resources"
              value={summary}
              onChange={(e) => onChangeSummary(e.target.value)}
              className="input-field"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-4 border-t border-slate-800/80">
            <button type="button" onClick={onClose} className="btn btn-secondary text-xs">
              Cancel
            </button>
            <button type="submit" className="btn btn-primary text-xs">
              Save Endpoint
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export interface ScenarioFormState {
  name: string;
  description: string;
  category: string;
  priority: string;
  persona: string;
  method: string;
  path: string;
  statusInput: string; // Supports "200", "200, 201, 204", "400-499"
  body: string;
  headers: string;
  fieldTypes: FieldTypeAssertion[];
  expressions: ExpressionAssertion[];
  businessAssertions: BusinessAssertion[];
}

export interface ScenarioEditorModalProps {
  open: boolean;
  editing: boolean;
  projectId: string;
  endpointId?: string | null;
  endpoints?: any[];
  form: ScenarioFormState;
  personas: ProjectPersona[];
  saving: boolean;
  error: string | null;
  onChange: (form: ScenarioFormState) => void;
  onSave: () => void;
  onClose: () => void;
}

const VALUE_TYPES = [
  'string',
  'number',
  'integer',
  'boolean',
  'array',
  'object',
  'uuid',
  'email',
  'iso_date',
  'url',
  'null',
] as const;

const VISUAL_OPERATORS: Array<{ value: VisualRuleOperator; label: string }> = [
  { value: 'eq', label: 'equals (==)' },
  { value: 'neq', label: 'not equals (!=)' },
  { value: 'gt', label: 'greater than (>)' },
  { value: 'gte', label: 'at least (>=)' },
  { value: 'lt', label: 'less than (<)' },
  { value: 'lte', label: 'at most (<=)' },
  { value: 'contains', label: 'contains' },
  { value: 'startsWith', label: 'starts with' },
  { value: 'endsWith', label: 'ends with' },
  { value: 'exists', label: 'exists (not null)' },
  { value: 'not_exists', label: 'is null / missing' },
  { value: 'len_gt', label: 'items count >' },
  { value: 'len_gte', label: 'items count >=' },
  { value: 'len_eq', label: 'items count ==' },
  { value: 'math_eq', label: 'equals formula (A op B)' },
];

function fieldTypeBadgeClass(t: string): string {
  switch (t) {
    case 'string':
    case 'uuid':
    case 'email':
    case 'iso_date':
    case 'url':
      return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20';
    case 'number':
    case 'integer':
      return 'text-sky-400 bg-sky-500/10 border-sky-500/20';
    case 'boolean':
      return 'text-amber-400 bg-amber-500/10 border-amber-500/20';
    case 'array':
      return 'text-purple-400 bg-purple-500/10 border-purple-500/20';
    case 'object':
      return 'text-indigo-400 bg-indigo-500/10 border-indigo-500/20';
    default:
      return 'text-slate-400 bg-zinc-500/10 border-slate-500/20';
  }
}

export function ScenarioEditorModal({
  open,
  editing,
  projectId,
  endpointId,
  endpoints = [],
  form,
  personas,
  saving,
  error,
  onChange,
  onSave,
  onClose,
}: ScenarioEditorModalProps) {
  const [editorTab, setEditorTab] = useState<'request' | 'types' | 'math' | 'business'>('request');
  const [sampleJsonText, setSampleJsonText] = useState('');
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [showPasteJson, setShowPasteJson] = useState(false);

  // Auto-discovered endpoint response & request fields
  const [discoveredResponseFields, setDiscoveredResponseFields] = useState<DiscoveredFieldDescriptor[]>([]);
  const [discoveredRequestFields, setDiscoveredRequestFields] = useState<DiscoveredFieldDescriptor[]>([]);
  const [discoverySource, setDiscoverySource] = useState<string>('none');
  const [observedSample, setObservedSample] = useState<any | null>(null);
  const [discoveringFields, setDiscoveringFields] = useState(false);
  const [inferringAiFields, setInferringAiFields] = useState(false);

  // Drag-and-drop highlight states
  const [typeDropActive, setTypeDropActive] = useState(false);
  const [mathDropActive, setMathDropActive] = useState(false);

  // Per-expression raw-code mode override
  const [rawExprIndices, setRawExprIndices] = useState<Record<number, boolean>>({});

  // AI Natural-Language Assertion Assistant state
  const [aiAssertPrompt, setAiAssertPrompt] = useState('');
  const [aiAssertLoading, setAiAssertLoading] = useState(false);
  const [aiAssertFeedback, setAiAssertFeedback] = useState<{
    source: 'ai' | 'heuristic';
    message: string;
  } | null>(null);
  const [aiAssertError, setAiAssertError] = useState<string | null>(null);

  const matchedEndpointId = useMemo(() => {
    if (endpointId) return endpointId;
    const cleanPath = (form.path || '').split('?')[0].toLowerCase();
    const m = (form.method || 'GET').toUpperCase();
    const exact = endpoints.find(
      (e) => e.method?.toUpperCase() === m && (e.path || '').toLowerCase() === cleanPath
    );
    return exact?.id || null;
  }, [endpointId, endpoints, form.method, form.path]);

  useEffect(() => {
    if (!open) return;
    setAiAssertFeedback(null);
    setAiAssertError(null);
    setRawExprIndices({});
  }, [open]);

  useEffect(() => {
    if (!open || !projectId || !matchedEndpointId) {
      setDiscoveredResponseFields([]);
      setDiscoveredRequestFields([]);
      setDiscoverySource('none');
      setObservedSample(null);
      return;
    }

    let cancelled = false;
    setDiscoveringFields(true);
    api
      .getEndpointResponseFields(projectId, matchedEndpointId, false)
      .then((res) => {
        if (cancelled) return;
        setDiscoveredResponseFields(Array.isArray(res?.responseFields) ? res.responseFields : []);
        setDiscoveredRequestFields(Array.isArray(res?.requestFields) ? res.requestFields : []);
        setDiscoverySource(res?.source || 'none');
        setObservedSample(res?.sampleResponse ?? null);
      })
      .catch(() => {
        if (cancelled) return;
        setDiscoveredResponseFields([]);
        setDiscoveredRequestFields([]);
        setDiscoverySource('none');
      })
      .finally(() => {
        if (!cancelled) setDiscoveringFields(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, projectId, matchedEndpointId]);

  if (!open) return null;

  const parsedStatusPreview = parseStatusExpectationInput(form.statusInput);

  const allVisualFields: DiscoveredFieldDescriptor[] = [
    ...discoveredResponseFields,
    ...discoveredRequestFields,
  ];

  const handleInferFieldsWithAI = async () => {
    if (!projectId || !matchedEndpointId) return;
    setInferringAiFields(true);
    setAiAssertError(null);
    try {
      const res = await api.getEndpointResponseFields(projectId, matchedEndpointId, true);
      setDiscoveredResponseFields(Array.isArray(res?.responseFields) ? res.responseFields : []);
      setDiscoveredRequestFields(Array.isArray(res?.requestFields) ? res.requestFields : []);
      setDiscoverySource(res?.source || 'ai');
      if (res?.sampleResponse) setObservedSample(res.sampleResponse);
    } catch (err: any) {
      setAiAssertError(err?.message || 'Failed to infer response fields via AI');
    } finally {
      setInferringAiFields(false);
    }
  };

  const addFieldTypeCheck = (field: DiscoveredFieldDescriptor) => {
    const exists = form.fieldTypes.some((ft) => ft.path === field.path);
    if (exists) return;
    onChange({
      ...form,
      fieldTypes: [
        ...form.fieldTypes,
        {
          path: field.path,
          expectedType: field.expectedType,
          nonEmpty: field.nonEmpty ?? (field.expectedType === 'string' || field.expectedType === 'array'),
          nullable: field.nullable ?? false,
        },
      ],
    });
  };

  const handleAddAllDiscoveredTypes = () => {
    const existingPaths = new Set(form.fieldTypes.map((ft) => ft.path));
    const additions: FieldTypeAssertion[] = discoveredResponseFields
      .filter((f) => !existingPaths.has(f.path))
      .map((f) => ({
        path: f.path,
        expectedType: f.expectedType,
        nonEmpty: f.nonEmpty ?? (f.expectedType === 'string' || f.expectedType === 'array'),
        nullable: f.nullable ?? false,
      }));
    if (additions.length > 0) {
      onChange({ ...form, fieldTypes: [...form.fieldTypes, ...additions] });
    }
  };

  const handleDragStartField = (e: React.DragEvent, field: DiscoveredFieldDescriptor) => {
    e.dataTransfer.setData('application/x-qawire-field', JSON.stringify(field));
    e.dataTransfer.setData('text/plain', field.path);
    e.dataTransfer.effectAllowed = 'copy';
  };

  const readDroppedField = (e: React.DragEvent): DiscoveredFieldDescriptor | null => {
    const rawJson = e.dataTransfer.getData('application/x-qawire-field');
    if (rawJson) {
      try {
        return JSON.parse(rawJson);
      } catch {
        // Fallback below
      }
    }
    const plain = e.dataTransfer.getData('text/plain')?.trim();
    if (plain) {
      return {
        path: plain,
        label: plain.replace(/^\$\./, ''),
        expectedType: 'string',
        source: 'observed',
      };
    }
    return null;
  };

  const handleAddVisualRule = (seedField?: DiscoveredFieldDescriptor) => {
    const target = seedField || discoveredResponseFields[0];
    let draft: VisualRuleDraft;
    if (target) {
      if (target.expectedType === 'array') {
        draft = { left: target.path, operator: 'len_gt', right: '0' };
      } else if (target.expectedType === 'boolean') {
        draft = {
          left: target.path,
          operator: 'eq',
          right: target.sample !== undefined ? String(target.sample) : 'true',
        };
      } else if (target.expectedType === 'number' || target.expectedType === 'integer') {
        draft = { left: target.path, operator: 'gte', right: '0' };
      } else if (target.sample !== undefined && typeof target.sample === 'string' && target.sample.length < 30 && !target.path.toLowerCase().includes('id') && !target.path.toLowerCase().includes('token')) {
        draft = { left: target.path, operator: 'eq', right: target.sample };
      } else {
        draft = { left: target.path, operator: 'exists', right: '' };
      }
    } else {
      draft = { left: '$.data.status', operator: 'eq', right: 'confirmed' };
    }
    const compiled = compileVisualRuleToExpression(draft);
    onChange({
      ...form,
      expressions: [
        ...form.expressions,
        {
          expression: compiled,
          description: target ? `Verify ${target.label}` : '',
        },
      ],
    });
  };

  const handleComposeAssertionsWithAI = async () => {
    if (!aiAssertPrompt.trim() || !projectId) return;
    setAiAssertLoading(true);
    setAiAssertError(null);
    setAiAssertFeedback(null);
    try {
      const res = await api.composeScenarioAssertions(projectId, {
        endpointId: matchedEndpointId || undefined,
        method: form.method,
        path: form.path,
        prompt: aiAssertPrompt.trim(),
        sampleResponse: observedSample || undefined,
      });

      const nextFieldTypes = [...form.fieldTypes];
      let addedTypes = 0;
      for (const ft of res.fieldTypes || []) {
        if (!nextFieldTypes.some((x) => x.path === ft.path)) {
          nextFieldTypes.push(ft);
          addedTypes++;
        }
      }

      const nextExpressions = [...form.expressions];
      let addedExprs = 0;
      for (const ex of res.expressions || []) {
        if (!nextExpressions.some((x) => x.expression === ex.expression)) {
          nextExpressions.push(ex);
          addedExprs++;
        }
      }

      const nextBiz = [...form.businessAssertions];
      let addedBiz = 0;
      for (const ba of res.businessAssertions || []) {
        nextBiz.push(ba);
        addedBiz++;
      }

      onChange({
        ...form,
        statusInput: res.statusInput ? res.statusInput : form.statusInput,
        fieldTypes: nextFieldTypes,
        expressions: nextExpressions,
        businessAssertions: nextBiz,
      });

      const parts: string[] = [];
      if (res.statusInput) parts.push(`status: ${res.statusInput}`);
      if (addedTypes > 0) parts.push(`${addedTypes} type check(s)`);
      if (addedExprs > 0) parts.push(`${addedExprs} rule(s)`);
      if (addedBiz > 0) parts.push(`${addedBiz} business check(s)`);

      setAiAssertFeedback({
        source: res.source === 'ai' ? 'ai' : 'heuristic',
        message:
          parts.length > 0
            ? `Added ${parts.join(' + ')}${res.summary ? ` — ${res.summary}` : ''}`
            : res.summary || 'No new assertions were added (already present).',
      });
      setAiAssertPrompt('');
    } catch (err: any) {
      setAiAssertError(err?.message || 'AI assertion generation failed');
    } finally {
      setAiAssertLoading(false);
    }
  };

  const handleInferFromSample = () => {
    setSampleError(null);
    try {
      const parsed = JSON.parse(sampleJsonText);
      const inferred = inferShapeAssertionsFromSample(parsed);
      const existingPaths = new Set(form.fieldTypes.map((ft) => ft.path));
      const unique = inferred.filter((x) => !existingPaths.has(x.path));
      onChange({ ...form, fieldTypes: [...form.fieldTypes, ...unique] });
      setSampleJsonText('');
      setShowPasteJson(false);
    } catch (err: any) {
      setSampleError(`Invalid sample JSON: ${err.message}`);
    }
  };

  const discoverySourceLabel =
    discoverySource === 'observed+openapi'
      ? 'Live 2xx + Swagger'
      : discoverySource === 'observed'
        ? 'Live 2xx Response'
        : discoverySource === 'openapi'
          ? 'Swagger / OpenAPI'
          : discoverySource === 'ai'
            ? 'AI Inferred'
            : discoverySource === 'heuristic'
              ? 'Heuristic'
              : 'Not detected yet';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#030712]/80 backdrop-blur-md">
      <div className="w-full max-w-4xl bg-[#0B1221]/95 border border-slate-700/70 rounded-lg shadow-2xl max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800/80 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded bg-[#131E35]/90 border border-slate-700/70 text-slate-200">
              {editing ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                {editing ? 'Edit Test Scenario' : 'Create Custom Test Scenario'}
              </h3>
              <p className="text-[11px] text-slate-500">
                Configure multi-code status expectations, response shape types, and math/business assertions.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-[#131E35]/90"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Sub-Tabs */}
        <div className="flex items-center gap-4 px-5 border-b border-slate-800/80 bg-[#080D1A] text-xs shrink-0 overflow-x-auto">
          {[
            { id: 'request', label: 'Request & Status', icon: Pencil },
            { id: 'types', label: `Type & Shape (${form.fieldTypes.length})`, icon: Braces },
            { id: 'math', label: `Math & Logic (${form.expressions.length})`, icon: Calculator },
            { id: 'business', label: `Business Checks (${form.businessAssertions.length})`, icon: ShieldCheck },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setEditorTab(t.id as any)}
                className={`py-2.5 inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                  editorTab === t.id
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

        {error && (
          <div className="mx-5 mt-3 p-2.5 rounded bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs font-mono">
            {error}
          </div>
        )}

        {/* Persistent AI Natural-Language Assertion Assistant (on Assertion tabs) */}
        {editorTab !== 'request' && (
          <div className="mx-5 mt-3 p-3 rounded-md border border-[#38BDF8]/30 bg-[#0D182E]/90 space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-slate-200 inline-flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[#38BDF8]" />
                Ask AI to Add Assertions (Arabic / English)
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                Ground-truth fields: {discoveredResponseFields.length} ({discoverySourceLabel})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={aiAssertPrompt}
                onChange={(e) => setAiAssertPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleComposeAssertionsWithAI();
                  }
                }}
                placeholder="مثال: تأكد إن orderId نص مش فاضي والـ status تساوي confirmed والـ total يساوي subtotal + tax"
                className="input-field flex-1 text-xs"
              />
              <button
                type="button"
                onClick={handleComposeAssertionsWithAI}
                disabled={aiAssertLoading || !aiAssertPrompt.trim()}
                className="btn btn-primary text-xs shrink-0 disabled:opacity-50"
              >
                {aiAssertLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {aiAssertLoading ? 'Generating...' : 'Generate'}
              </button>
            </div>
            {aiAssertError && (
              <div className="text-[11px] text-rose-400 font-mono">{aiAssertError}</div>
            )}
            {aiAssertFeedback && (
              <div
                className={`text-[11px] px-2.5 py-1.5 rounded border flex items-center gap-2 ${
                  aiAssertFeedback.source === 'ai'
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                    : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                }`}
              >
                <span className="font-mono uppercase text-[9px] px-1.5 py-0.5 rounded bg-black/30">
                  {aiAssertFeedback.source}
                </span>
                <span>{aiAssertFeedback.message}</span>
              </div>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {editorTab === 'request' && (
            <>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Scenario Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => onChange({ ...form, name: e.target.value })}
                  placeholder="e.g. [Custom] Verify order total calculation"
                  className="input-field"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Category</label>
                  <select
                    value={form.category}
                    onChange={(e) => onChange({ ...form, category: e.target.value })}
                    className="input-field"
                  >
                    <option value="happy">Happy Path</option>
                    <option value="validation">Validation</option>
                    <option value="edge">Edge Case</option>
                    <option value="security">Security</option>
                    <option value="business">Business Flow</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Priority</label>
                  <select
                    value={form.priority}
                    onChange={(e) => onChange({ ...form, priority: e.target.value })}
                    className="input-field"
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Persona / Role{' '}
                    {personas.length === 0 && (
                      <span className="text-slate-500">(configure in Settings)</span>
                    )}
                  </label>
                  <select
                    value={form.persona}
                    onChange={(e) => onChange({ ...form, persona: e.target.value })}
                    className="input-field font-mono"
                  >
                    <option value="default">Default (Project Auth)</option>
                    {personas.map((p) => (
                      <option key={p.id || p.key} value={p.key}>
                        {p.name} ({p.key})
                      </option>
                    ))}
                    <option value="userB">Secondary BOLA User (userB)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">HTTP Method</label>
                  <select
                    value={form.method}
                    onChange={(e) => onChange({ ...form, method: e.target.value })}
                    className="input-field font-mono font-semibold"
                  >
                    {['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-400 mb-1">Endpoint Path</label>
                  <input
                    type="text"
                    value={form.path}
                    onChange={(e) => onChange({ ...form, path: e.target.value })}
                    placeholder="/api/v1/orders/{{state:ORDER_ID}}"
                    className="input-field font-mono"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-slate-400">
                    Expected HTTP Status <span className="text-slate-500">(single, comma list, or range)</span>
                  </label>
                  <span className="text-[10px] font-mono text-emerald-400">
                    {parsedStatusPreview.statusCodes
                      ? `Accepts [${parsedStatusPreview.statusCodes.join(', ')}]`
                      : parsedStatusPreview.statusCodeRange
                        ? `Range ${parsedStatusPreview.statusCodeRange[0]}–${parsedStatusPreview.statusCodeRange[1]}`
                        : `Exact ${parsedStatusPreview.statusCode}`}
                  </span>
                </div>
                <input
                  type="text"
                  value={form.statusInput}
                  onChange={(e) => onChange({ ...form, statusInput: e.target.value })}
                  placeholder="200, 201  or  400-499  or  200"
                  className="input-field font-mono text-emerald-400"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {['200', '200, 201', '200-204', '400, 422', '400-499', '401, 403'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => onChange({ ...form, statusInput: preset })}
                      className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#0F172A]/85 border border-slate-700/70 text-slate-400 hover:text-slate-200"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => onChange({ ...form, description: e.target.value })}
                  placeholder="Objective and expected business outcome"
                  className="input-field resize-none"
                />
              </div>

              {['POST', 'PUT', 'PATCH', 'DELETE'].includes(form.method.toUpperCase()) && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] text-slate-400">Request Body (JSON)</label>
                    <span className="text-[10px] font-mono text-slate-500">
                      Supports &#123;&#123;state:KEY&#125;&#125; and &#123;&#123;$uuid&#125;&#125;
                    </span>
                  </div>
                  <textarea
                    rows={5}
                    value={form.body}
                    onChange={(e) => onChange({ ...form, body: e.target.value })}
                    className="input-field font-mono resize-y"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Custom Headers (JSON)</label>
                <textarea
                  rows={2}
                  value={form.headers}
                  onChange={(e) => onChange({ ...form, headers: e.target.value })}
                  className="input-field font-mono resize-y"
                />
              </div>
            </>
          )}

          {editorTab === 'types' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h4 className="text-xs font-medium text-slate-200">Response Shape & Type Assertions</h4>
                  <p className="text-[11px] text-slate-500">
                    Drag any discovered response field into the checklist below (or click it) to verify types without brittle values.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowPasteJson((v) => !v)}
                    className="btn btn-secondary text-[11px] py-1 px-2.5"
                  >
                    <Wand2 className="h-3 w-3" />
                    {showPasteJson ? 'Hide JSON Paste' : 'Paste Sample JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        ...form,
                        fieldTypes: [
                          ...form.fieldTypes,
                          { path: discoveredResponseFields[0]?.path || '$.data.id', expectedType: 'string', nonEmpty: true },
                        ],
                      })
                    }
                    className="btn btn-secondary text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Manual
                  </button>
                </div>
              </div>

              {/* Auto-Discovered Response Fields Palette (Draggable Chips) */}
              <div className="p-3 rounded-md border border-slate-800/80 bg-[#0F172A]/85 space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-[11px] text-slate-300 font-medium inline-flex items-center gap-1.5">
                    <Database className="h-3.5 w-3.5 text-[#38BDF8]" />
                    Discovered Response Fields
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#131E35]/90 border border-slate-700/70 text-slate-400">
                      {discoveringFields ? 'Scanning...' : discoverySourceLabel}
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {matchedEndpointId && (
                      <button
                        type="button"
                        onClick={handleInferFieldsWithAI}
                        disabled={inferringAiFields}
                        className="btn btn-secondary text-[11px] py-1 px-2.5 disabled:opacity-50"
                      >
                        {inferringAiFields ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3 text-[#38BDF8]" />
                        )}
                        {inferringAiFields ? 'Inferring...' : 'Infer with AI / Code'}
                      </button>
                    )}
                    {discoveredResponseFields.length > 0 && (
                      <button
                        type="button"
                        onClick={handleAddAllDiscoveredTypes}
                        className="btn btn-secondary text-[11px] py-1 px-2.5"
                      >
                        + Add All ({discoveredResponseFields.length})
                      </button>
                    )}
                  </div>
                </div>

                {discoveredResponseFields.length === 0 ? (
                  <div className="text-[11px] text-slate-500 py-2">
                    {discoveringFields
                      ? 'Loading fields from Swagger / live responses...'
                      : 'No response fields detected yet. Click "Infer with AI / Code", run this endpoint once, or paste a sample JSON.'}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {discoveredResponseFields.map((field) => {
                      const alreadyAdded = form.fieldTypes.some((ft) => ft.path === field.path);
                      return (
                        <button
                          key={field.path}
                          type="button"
                          draggable
                          onDragStart={(e) => handleDragStartField(e, field)}
                          onClick={() => addFieldTypeCheck(field)}
                          title={`Drag or click to assert ${field.path} (${field.expectedType})${
                            field.sample !== undefined ? ` — e.g. ${JSON.stringify(field.sample)}` : ''
                          }`}
                          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[11px] font-mono transition-all cursor-grab active:cursor-grabbing ${
                            alreadyAdded
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300 opacity-75'
                              : 'border-slate-700/70 bg-[#080D1A] text-slate-200 hover:border-[#38BDF8]/60 hover:bg-[#13203A]'
                          }`}
                        >
                          <GripVertical className="h-3 w-3 text-slate-500 shrink-0" />
                          <span>{field.label}</span>
                          <span
                            className={`text-[9px] px-1 py-0.2 rounded border ${fieldTypeBadgeClass(
                              field.expectedType
                            )}`}
                          >
                            {field.expectedType}
                          </span>
                          {alreadyAdded && <CheckCircle2 className="h-3 w-3 text-emerald-400" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Optional Collapsible Paste Sample JSON Helper */}
              {showPasteJson && (
                <div className="p-3 rounded-md border border-slate-800/80 bg-[#0F172A]/85 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-400 inline-flex items-center gap-1.5">
                      <Wand2 className="h-3.5 w-3.5 text-[#38BDF8]" />
                      Auto-Infer Types from Sample Response JSON
                    </span>
                    <button
                      type="button"
                      onClick={handleInferFromSample}
                      disabled={!sampleJsonText.trim()}
                      className="btn btn-secondary text-[11px] py-1 px-2.5 disabled:opacity-40"
                    >
                      Extract Shape
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={sampleJsonText}
                    onChange={(e) => setSampleJsonText(e.target.value)}
                    placeholder='Paste sample JSON e.g. {"id":"550e8400-e29b-41d4-a716-446655440000","total":149.5,"items":[{"sku":"A1"}]}'
                    className="input-field font-mono resize-y"
                  />
                  {sampleError && <div className="text-[11px] text-rose-400 font-mono">{sampleError}</div>}
                </div>
              )}

              {/* Active Type Checks Drop Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  setTypeDropActive(true);
                }}
                onDragLeave={() => setTypeDropActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setTypeDropActive(false);
                  const dropped = readDroppedField(e);
                  if (dropped) addFieldTypeCheck(dropped);
                }}
                className={`rounded-md transition-colors ${
                  typeDropActive
                    ? 'p-2 border-2 border-dashed border-[#38BDF8] bg-[#38BDF8]/10'
                    : ''
                }`}
              >
                {form.fieldTypes.length === 0 ? (
                  <div className="p-6 rounded border border-dashed border-slate-700/70 text-center text-slate-500">
                    Drag &amp; drop any field chip from above here — or click a chip / ask AI above.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {form.fieldTypes.map((ft, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded border border-slate-800/80 bg-[#0F172A]/85 flex items-center gap-2 flex-wrap"
                      >
                        <input
                          type="text"
                          value={ft.path}
                          onChange={(e) =>
                            onChange({
                              ...form,
                              fieldTypes: form.fieldTypes.map((x, i) =>
                                i === idx ? { ...x, path: e.target.value } : x
                              ),
                            })
                          }
                          placeholder="$.data.total"
                          className="input-field font-mono flex-1 min-w-[160px]"
                        />
                        <select
                          value={ft.expectedType}
                          onChange={(e) =>
                            onChange({
                              ...form,
                              fieldTypes: form.fieldTypes.map((x, i) =>
                                i === idx ? { ...x, expectedType: e.target.value as any } : x
                              ),
                            })
                          }
                          className="input-field font-mono w-32"
                        >
                          {VALUE_TYPES.map((vt) => (
                            <option key={vt} value={vt}>
                              {vt}
                            </option>
                          ))}
                        </select>
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(ft.nonEmpty)}
                            onChange={(e) =>
                              onChange({
                                ...form,
                                fieldTypes: form.fieldTypes.map((x, i) =>
                                  i === idx ? { ...x, nonEmpty: e.target.checked } : x
                                ),
                              })
                            }
                            className="h-3.5 w-3.5 rounded accent-[#38BDF8]"
                          />
                          Non-empty
                        </label>
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(ft.nullable)}
                            onChange={(e) =>
                              onChange({
                                ...form,
                                fieldTypes: form.fieldTypes.map((x, i) =>
                                  i === idx ? { ...x, nullable: e.target.checked } : x
                                ),
                              })
                            }
                            className="h-3.5 w-3.5 rounded accent-[#38BDF8]"
                          />
                          Nullable
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...form,
                              fieldTypes: form.fieldTypes.filter((_, i) => i !== idx),
                            })
                          }
                          className="p-1 rounded text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {editorTab === 'math' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h4 className="text-xs font-medium text-slate-200">Visual Logic &amp; Math Rule Builder</h4>
                  <p className="text-[11px] text-slate-500">
                    Pick or drag fields into visual conditions — no coding required (toggle Raw Code anytime for advanced formulas).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleAddVisualRule()}
                  className="btn btn-secondary text-xs shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Visual Rule
                </button>
              </div>

              {/* Draggable Field Palette for Visual Rule Slots */}
              <div className="p-3 rounded-md border border-slate-800/80 bg-[#0F172A]/85 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-300 font-medium inline-flex items-center gap-1.5">
                    <Database className="h-3.5 w-3.5 text-[#38BDF8]" />
                    Drag fields into rule slots (or click to create a rule)
                  </span>
                  {matchedEndpointId && discoveredResponseFields.length === 0 && (
                    <button
                      type="button"
                      onClick={handleInferFieldsWithAI}
                      disabled={inferringAiFields}
                      className="btn btn-secondary text-[10px] py-0.5 px-2 disabled:opacity-50"
                    >
                      <Sparkles className="h-3 w-3 text-[#38BDF8]" />
                      {inferringAiFields ? 'Inferring...' : 'Infer Fields'}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {allVisualFields.map((field) => (
                    <button
                      key={field.path}
                      type="button"
                      draggable
                      onDragStart={(e) => handleDragStartField(e, field)}
                      onClick={() => handleAddVisualRule(field)}
                      title={`Drag onto any Left/Right rule slot or click to add rule for ${field.path}`}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-slate-700/70 bg-[#080D1A] text-slate-200 hover:border-[#38BDF8]/60 text-[11px] font-mono cursor-grab active:cursor-grabbing"
                    >
                      <GripVertical className="h-3 w-3 text-slate-500" />
                      <span className={field.source === 'request' ? 'text-amber-300' : 'text-slate-200'}>
                        {field.label}
                      </span>
                      <span
                        className={`text-[9px] px-1 rounded border ${fieldTypeBadgeClass(
                          field.expectedType
                        )}`}
                      >
                        {field.expectedType}
                      </span>
                    </button>
                  ))}
                  {['{{state:LAST_ID}}', '{{state:PREV_BALANCE}}'].map((stVar) => (
                    <span
                      key={stVar}
                      draggable
                      onDragStart={(e) =>
                        handleDragStartField(e, {
                          path: stVar,
                          label: stVar,
                          expectedType: 'string',
                          source: 'request',
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-dashed border-slate-700/70 bg-[#080D1A] text-sky-300 text-[10px] font-mono cursor-grab"
                      title="Drag onto any Right slot to compare against captured state"
                    >
                      <GripVertical className="h-3 w-3 text-slate-500" />
                      {stVar}
                    </span>
                  ))}
                </div>
              </div>

              {/* Shared datalist for easy autocomplete on every visual slot */}
              <datalist id="qawire-visual-fields-datalist">
                {allVisualFields.map((f) => (
                  <option key={f.path} value={f.path}>
                    {f.label} ({f.expectedType})
                  </option>
                ))}
                <option value="{{state:LAST_ID}}" />
                <option value="{{state:PREV_BALANCE}}" />
              </datalist>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  setMathDropActive(true);
                }}
                onDragLeave={() => setMathDropActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setMathDropActive(false);
                  const dropped = readDroppedField(e);
                  if (dropped) handleAddVisualRule(dropped);
                }}
                className={`rounded-md transition-colors ${
                  mathDropActive ? 'p-2 border-2 border-dashed border-[#38BDF8] bg-[#38BDF8]/10' : ''
                }`}
              >
                {form.expressions.length === 0 ? (
                  <div className="p-6 rounded border border-dashed border-slate-700/70 text-center text-slate-500">
                    No logic or math rules yet. Drag a field chip here, click &ldquo;Add Visual Rule&rdquo;, or ask AI above.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {form.expressions.map((ex, idx) => {
                      const parsedVisual = parseExpressionToVisualRule(ex.expression);
                      const useRawMode = rawExprIndices[idx] === true || !parsedVisual;

                      const updateVisual = (patch: Partial<VisualRuleDraft>) => {
                        const base: VisualRuleDraft = parsedVisual || {
                          left: discoveredResponseFields[0]?.path || '$.data',
                          operator: 'eq',
                          right: '',
                        };
                        const next = { ...base, ...patch };
                        const compiled = compileVisualRuleToExpression(next);
                        onChange({
                          ...form,
                          expressions: form.expressions.map((x, i) =>
                            i === idx ? { ...x, expression: compiled } : x
                          ),
                        });
                      };

                      return (
                        <div
                          key={idx}
                          className="p-3 rounded border border-slate-800/80 bg-[#0F172A]/85 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                              Rule #{idx + 1} &middot; {useRawMode ? 'Raw Formula' : 'Visual Builder'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setRawExprIndices((prev) => ({ ...prev, [idx]: !useRawMode }))
                                }
                                disabled={!useRawMode && !parsedVisual}
                                className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded bg-[#080D1A] border border-slate-700/70 text-slate-400 hover:text-slate-200"
                                title={
                                  useRawMode
                                    ? 'Switch to Visual No-Code Builder'
                                    : 'Switch to Raw Formula Editor'
                                }
                              >
                                {useRawMode ? (
                                  <>
                                    <SlidersHorizontal className="h-3 w-3" />
                                    Visual
                                  </>
                                ) : (
                                  <>
                                    <Code2 className="h-3 w-3" />
                                    Raw Code
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onChange({
                                    ...form,
                                    expressions: form.expressions.filter((_, i) => i !== idx),
                                  })
                                }
                                className="p-1 rounded text-slate-500 hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {!useRawMode && parsedVisual ? (
                            <div className="space-y-2">
                              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                {/* Left Field Drop/Select Slot */}
                                <div className="sm:col-span-4">
                                  <input
                                    type="text"
                                    list="qawire-visual-fields-datalist"
                                    value={parsedVisual.left}
                                    onChange={(e) => updateVisual({ left: e.target.value })}
                                    onDragOver={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      const dropped = readDroppedField(e);
                                      if (dropped) updateVisual({ left: dropped.path });
                                    }}
                                    placeholder="Field (drop or pick)"
                                    className="input-field font-mono w-full"
                                  />
                                </div>

                                {/* Condition Operator */}
                                <div className="sm:col-span-4">
                                  <select
                                    value={parsedVisual.operator}
                                    onChange={(e) => {
                                      const nextOp = e.target.value as VisualRuleOperator;
                                      updateVisual({
                                        operator: nextOp,
                                        ...(nextOp === 'math_eq' && !parsedVisual.mathOp
                                          ? {
                                              mathOp: '+',
                                              right:
                                                parsedVisual.right ||
                                                discoveredResponseFields[1]?.path ||
                                                '$.data.subtotal',
                                              rightIsField: true,
                                              mathRight:
                                                parsedVisual.mathRight ||
                                                discoveredRequestFields[0]?.path ||
                                                '0',
                                            }
                                          : {}),
                                      });
                                    }}
                                    className="input-field w-full"
                                  >
                                    {VISUAL_OPERATORS.map((op) => (
                                      <option key={op.value} value={op.value}>
                                        {op.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                {/* Right Value / Field Slot (Non-math, Non-null) */}
                                {parsedVisual.operator !== 'exists' &&
                                  parsedVisual.operator !== 'not_exists' &&
                                  parsedVisual.operator !== 'math_eq' && (
                                    <div className="sm:col-span-4">
                                      <input
                                        type="text"
                                        list="qawire-visual-fields-datalist"
                                        value={parsedVisual.right}
                                        onChange={(e) =>
                                          updateVisual({
                                            right: e.target.value,
                                            rightIsField:
                                              e.target.value.trim().startsWith('$') ||
                                              e.target.value.trim().startsWith('{{'),
                                          })
                                        }
                                        onDragOver={(e) => {
                                          e.preventDefault();
                                          e.stopPropagation();
                                        }}
                                        onDrop={(e) => {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          const dropped = readDroppedField(e);
                                          if (dropped) {
                                            updateVisual({
                                              right: dropped.path,
                                              rightIsField: true,
                                            });
                                          }
                                        }}
                                        placeholder={
                                          parsedVisual.operator.startsWith('len_')
                                            ? 'Number (e.g. 0)'
                                            : 'Value or drop a field'
                                        }
                                        className="input-field font-mono w-full"
                                      />
                                    </div>
                                  )}
                              </div>

                              {/* 3-Slot Visual Math Formula Row: [Field A] [+|-|*|/] [Field B or Number] */}
                              {parsedVisual.operator === 'math_eq' && (
                                <div className="grid grid-cols-1 sm:grid-cols-11 gap-2 items-center pl-2 border-l-2 border-[#38BDF8]/40">
                                  <input
                                    type="text"
                                    list="qawire-visual-fields-datalist"
                                    value={parsedVisual.right}
                                    onChange={(e) =>
                                      updateVisual({
                                        right: e.target.value,
                                        rightIsField:
                                          e.target.value.trim().startsWith('$') ||
                                          e.target.value.trim().startsWith('{{'),
                                      })
                                    }
                                    onDragOver={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      const dropped = readDroppedField(e);
                                      if (dropped) {
                                        updateVisual({ right: dropped.path, rightIsField: true });
                                      }
                                    }}
                                    placeholder="Operand A (field or number)"
                                    className="input-field font-mono sm:col-span-5"
                                  />
                                  <select
                                    value={parsedVisual.mathOp || '+'}
                                    onChange={(e) =>
                                      updateVisual({ mathOp: e.target.value as VisualMathOp })
                                    }
                                    className="input-field font-mono text-center sm:col-span-1"
                                  >
                                    <option value="+">+</option>
                                    <option value="-">-</option>
                                    <option value="*">×</option>
                                    <option value="/">÷</option>
                                  </select>
                                  <input
                                    type="text"
                                    list="qawire-visual-fields-datalist"
                                    value={parsedVisual.mathRight || ''}
                                    onChange={(e) =>
                                      updateVisual({
                                        mathRight: e.target.value,
                                        mathRightIsField:
                                          e.target.value.trim().startsWith('$') ||
                                          e.target.value.trim().startsWith('{{'),
                                      })
                                    }
                                    onDragOver={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      const dropped = readDroppedField(e);
                                      if (dropped) {
                                        updateVisual({
                                          mathRight: dropped.path,
                                          mathRightIsField: true,
                                        });
                                      }
                                    }}
                                    placeholder="Operand B (field or number)"
                                    className="input-field font-mono sm:col-span-5"
                                  />
                                </div>
                              )}

                              {/* Transparent Live Compiled Preview */}
                              <div className="px-2 py-1 rounded bg-[#060B17] border border-slate-800/80 font-mono text-[10px] text-slate-400 flex items-center justify-between gap-2">
                                <span className="truncate">
                                  <span className="text-slate-500">Preview: </span>
                                  <span className="text-emerald-400">{ex.expression}</span>
                                </span>
                              </div>
                            </div>
                          ) : (
                            <input
                              type="text"
                              value={ex.expression}
                              onChange={(e) =>
                                onChange({
                                  ...form,
                                  expressions: form.expressions.map((x, i) =>
                                    i === idx ? { ...x, expression: e.target.value } : x
                                  ),
                                })
                              }
                              placeholder="$.data.total == $.data.price * $.data.quantity"
                              className="input-field font-mono w-full"
                            />
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <input
                              type="text"
                              value={ex.description || ''}
                              onChange={(e) =>
                                onChange({
                                  ...form,
                                  expressions: form.expressions.map((x, i) =>
                                    i === idx ? { ...x, description: e.target.value } : x
                                  ),
                                })
                              }
                              placeholder="Label (optional)"
                              className="input-field sm:col-span-2"
                            />
                            <input
                              type="number"
                              step="0.001"
                              value={ex.tolerance ?? ''}
                              onChange={(e) =>
                                onChange({
                                  ...form,
                                  expressions: form.expressions.map((x, i) =>
                                    i === idx
                                      ? {
                                          ...x,
                                          tolerance: e.target.value
                                            ? Number(e.target.value)
                                            : undefined,
                                        }
                                      : x
                                  ),
                                })
                              }
                              placeholder="Tolerance (0.001)"
                              className="input-field font-mono"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {editorTab === 'business' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-medium text-slate-200">Cross-Endpoint Side-Effect Checks</h4>
                  <p className="text-[11px] text-slate-500">
                    Call a verification endpoint after this request to confirm real state persistence (e.g. GET order status).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      ...form,
                      businessAssertions: [
                        ...form.businessAssertions,
                        {
                          type: 'value_equals',
                          checkEndpoint: { method: 'GET', path: '/orders/{{state:LAST_ID}}' },
                          checkPath: '$.data.status',
                          expected: 'approved',
                          description: 'Verify persisted state changed',
                        },
                      ],
                    })
                  }
                  className="btn btn-secondary text-xs shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Check
                </button>
              </div>

              {form.businessAssertions.length === 0 ? (
                <div className="p-5 rounded border border-dashed border-slate-700/70 text-center text-slate-500">
                  No follow-up business state checks configured.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {form.businessAssertions.map((ba, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded border border-slate-800/80 bg-[#0F172A]/85 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <select
                          value={ba.type}
                          onChange={(e) =>
                            onChange({
                              ...form,
                              businessAssertions: form.businessAssertions.map((x, i) =>
                                i === idx ? { ...x, type: e.target.value as any } : x
                              ),
                            })
                          }
                          className="input-field font-mono w-36"
                        >
                          <option value="value_equals">value_equals</option>
                          <option value="exists_in">exists_in</option>
                          <option value="not_exists_in">not_exists_in</option>
                          <option value="count_changed">count_changed</option>
                        </select>
                        <input
                          type="text"
                          value={ba.checkEndpoint?.path || ''}
                          onChange={(e) =>
                            onChange({
                              ...form,
                              businessAssertions: form.businessAssertions.map((x, i) =>
                                i === idx
                                  ? {
                                      ...x,
                                      checkEndpoint: {
                                        ...(x.checkEndpoint || { method: 'GET' }),
                                        path: e.target.value,
                                      },
                                    }
                                  : x
                              ),
                            })
                          }
                          placeholder="GET /orders/{{state:LAST_ID}}"
                          className="input-field font-mono flex-1"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              ...form,
                              businessAssertions: form.businessAssertions.filter((_, i) => i !== idx),
                            })
                          }
                          className="p-1 rounded text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <input
                          type="text"
                          value={ba.checkPath}
                          onChange={(e) =>
                            onChange({
                              ...form,
                              businessAssertions: form.businessAssertions.map((x, i) =>
                                i === idx ? { ...x, checkPath: e.target.value } : x
                              ),
                            })
                          }
                          placeholder="$.data.status"
                          className="input-field font-mono"
                        />
                        <input
                          type="text"
                          value={String(ba.expected ?? '')}
                          onChange={(e) =>
                            onChange({
                              ...form,
                              businessAssertions: form.businessAssertions.map((x, i) =>
                                i === idx ? { ...x, expected: e.target.value } : x
                              ),
                            })
                          }
                          placeholder="Expected value"
                          className="input-field font-mono"
                        />
                        <input
                          type="text"
                          value={ba.description || ''}
                          onChange={(e) =>
                            onChange({
                              ...form,
                              businessAssertions: form.businessAssertions.map((x, i) =>
                                i === idx ? { ...x, description: e.target.value } : x
                              ),
                            })
                          }
                          placeholder="Description"
                          className="input-field"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-slate-800/80 shrink-0">
          <button type="button" onClick={onClose} className="btn btn-secondary text-xs">
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={saving}
            className="btn btn-primary text-xs disabled:opacity-50"
          >
            {saving ? 'Saving...' : editing ? 'Update Scenario' : 'Create Scenario'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SingleScenarioResultModal({
  open,
  result,
  onClose,
}: {
  open: boolean;
  result: any | null;
  onClose: () => void;
}) {
  if (!open || !result) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030712]/80 backdrop-blur-md p-4">
      <div className="w-full max-w-2xl bg-[#0B1221]/95 border border-slate-700/70 rounded-lg p-5 shadow-2xl flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-800/80">
          <div className="flex items-center gap-3">
            <div
              className={`p-2 rounded border ${
                result.status === 'passed'
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
              }`}
            >
              {result.status === 'passed' ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                Scenario Result: <span className="font-mono text-slate-300">{result.scenarioId}</span>
              </h3>
              <p className="text-xs text-slate-500">
                Status:{' '}
                <strong className={result.status === 'passed' ? 'text-emerald-400' : 'text-rose-400'}>
                  {String(result.status || 'failed').toUpperCase()}
                </strong>{' '}
                &middot; Duration: {result.duration}ms
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-[#131E35]/90"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="py-4 space-y-4 overflow-y-auto flex-1 text-xs">
          <div className="p-3 rounded bg-[#0F172A]/85 border border-slate-800/80 flex items-center justify-between gap-2">
            <span className="font-mono font-semibold text-slate-300 truncate">
              {result.request?.method} {result.request?.url}
            </span>
            <span
              className={`px-2 py-0.5 rounded font-mono font-bold shrink-0 ${
                result.response?.statusCode >= 200 && result.response?.statusCode < 300
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
              }`}
            >
              HTTP {result.response?.statusCode || 'Error'}
            </span>
          </div>

          {result.assertions && result.assertions.length > 0 && (
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase font-mono mb-2">
                Evaluated Assertions ({result.assertions.length})
              </div>
              <div className="space-y-1.5">
                {result.assertions.map((ast: any) => (
                  <div
                    key={ast.id}
                    className={`p-2.5 rounded border flex items-center justify-between gap-2 font-mono text-[11px] ${
                      ast.passed
                        ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/5 border-rose-500/20 text-rose-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {ast.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                      )}
                      <span className="truncate">{ast.description}</span>
                    </div>
                    <span className="text-slate-400 shrink-0">
                      {ast.actual !== undefined ? `Actual: ${JSON.stringify(ast.actual)}` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {result.response?.body && (
            <div>
              <div className="text-[11px] font-medium text-slate-400 uppercase font-mono mb-1">
                Response Body
              </div>
              <pre className="p-3 rounded bg-[#060B17] border border-slate-800/80 text-[11px] font-mono text-slate-200 overflow-x-auto max-h-48">
                {typeof result.response.body === 'object'
                  ? JSON.stringify(result.response.body, null, 2)
                  : result.response.body}
              </pre>
            </div>
          )}

          {result.variables && Object.keys(result.variables).length > 0 && (
            <div>
              <div className="text-[11px] font-medium text-slate-300 uppercase font-mono mb-1 flex items-center gap-1.5">
                <Sparkles className="h-3 w-3 text-[#38BDF8]" /> Captured State Variables
              </div>
              <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
                {Object.entries(result.variables)
                  .slice(0, 8)
                  .map(([k, v]) => (
                    <div key={k} className="p-2 rounded bg-[#0F172A]/85 border border-slate-800/80 text-slate-300 truncate">
                      <span className="text-[#38BDF8] font-bold">{k}:</span> {String(v)}
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-slate-800/80 flex justify-end">
          <button onClick={onClose} className="btn btn-secondary text-xs">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
