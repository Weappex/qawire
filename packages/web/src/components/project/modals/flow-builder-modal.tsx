'use client';

import { useEffect, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Sparkles,
  Terminal,
  Workflow,
  Save,
  User,
} from 'lucide-react';
import {
  parseStatusExpectationInput,
  formatStatusExpectationInput,
  type ProjectPersona,
} from '@qawire/shared';
import { api } from '@/lib/api';
import { parseCurlCommand } from '@/lib/curl';

interface StepDraft {
  uid: string;
  endpointId: string;
  method: string;
  path: string;
  action: string;
  persona: string;
  statusInput: string;
  bodyText: string;
  outputCaptureText: string;
  expressionText: string;
  fieldTypesText: string;
  expanded: boolean;
}

export interface FlowBuilderModalProps {
  open: boolean;
  projectId: string;
  initialMode?: 'manual' | 'ai' | 'import';
  editingFlow?: any | null;
  endpoints: any[];
  scenarios: any[];
  personas: ProjectPersona[];
  onSaved: () => Promise<void>;
  onClose: () => void;
}

function makeStepUid(): string {
  return `st_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function FlowBuilderModal({
  open,
  projectId,
  initialMode = 'manual',
  editingFlow,
  endpoints,
  scenarios,
  personas,
  onSaved,
  onClose,
}: FlowBuilderModalProps) {
  const [mode, setMode] = useState<'manual' | 'ai' | 'import'>(initialMode);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [steps, setSteps] = useState<StepDraft[]>([]);
  const [selectedEndpointId, setSelectedEndpointId] = useState('');
  const [selectedScenarioId, setSelectedScenarioId] = useState('');

  // Mode 2: AI Prompt Composer
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [draftSource, setDraftSource] = useState<'ai' | 'heuristic' | 'recorded' | null>(null);

  // Mode 3: Console History / Multi-cURL Import
  const [importTab, setImportTab] = useState<'console' | 'curl'>('console');
  const [consoleHistory, setConsoleHistory] = useState<any[]>([]);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState<string[]>([]);
  const [multiCurlText, setMultiCurlText] = useState('');
  const [importLoading, setImportLoading] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setMode(editingFlow ? 'manual' : initialMode);
    setAiPrompt('');
    setDraftSource(null);
    setSelectedHistoryIds([]);
    setMultiCurlText('');
    setSelectedEndpointId(endpoints[0]?.id || '');
    setSelectedScenarioId(scenarios[0]?.id || '');

    if (editingFlow) {
      setName(editingFlow.name || '');
      setDescription(editingFlow.description || '');
      setSteps(
        (editingFlow.steps || []).map((s: any) => ({
          uid: makeStepUid(),
          endpointId: s.endpointId || '',
          method: s.method || 'GET',
          path: s.path || s.pathOverride || '/',
          action: s.action || '',
          persona: s.persona || '',
          statusInput: formatStatusExpectationInput(
            s.expectedConfig || { statusCode: s.expectedStatus || 200 }
          ),
          bodyText: s.bodyOverrides ? JSON.stringify(s.bodyOverrides, null, 2) : '',
          outputCaptureText:
            s.outputCapture && Object.keys(s.outputCapture).length > 0
              ? JSON.stringify(s.outputCapture)
              : '',
          expressionText:
            Array.isArray(s.expectedConfig?.expressions) && s.expectedConfig.expressions.length > 0
              ? s.expectedConfig.expressions.map((e: any) => e.expression).join('\n')
              : '',
          fieldTypesText:
            Array.isArray(s.expectedConfig?.fieldTypes) && s.expectedConfig.fieldTypes.length > 0
              ? JSON.stringify(s.expectedConfig.fieldTypes, null, 2)
              : '',
          expanded: false,
        }))
      );
    } else {
      setName('');
      setDescription('');
      setSteps([]);
    }

    api
      .getManualHistory(projectId)
      .then((list) => setConsoleHistory(Array.isArray(list) ? list : []))
      .catch(() => setConsoleHistory([]));
  }, [open, editingFlow, initialMode, projectId, endpoints, scenarios]);

  if (!open) return null;

  const mapDraftStepsToState = (rawSteps: any[]): StepDraft[] =>
    rawSteps.map((s) => ({
      uid: makeStepUid(),
      endpointId: s.endpointId || endpoints[0]?.id || '',
      method: s.method || 'GET',
      path: s.path || '/',
      action: s.action || `${s.method || 'GET'} ${s.path || '/'}`,
      persona: s.persona || '',
      statusInput: formatStatusExpectationInput(s.expected || { statusCode: s.expectedStatus || 200 }),
      bodyText: s.bodyOverrides ? JSON.stringify(s.bodyOverrides, null, 2) : '',
      outputCaptureText:
        s.outputCapture && Object.keys(s.outputCapture).length > 0
          ? JSON.stringify(s.outputCapture)
          : '',
      expressionText:
        Array.isArray(s.expected?.expressions) && s.expected.expressions.length > 0
          ? s.expected.expressions.map((e: any) => e.expression).join('\n')
          : '',
      fieldTypesText:
        Array.isArray(s.expected?.fieldTypes) && s.expected.fieldTypes.length > 0
          ? JSON.stringify(s.expected.fieldTypes, null, 2)
          : '',
      expanded: false,
    }));

  const handleAddEndpointStep = () => {
    const ep = endpoints.find((e) => e.id === selectedEndpointId);
    if (!ep) return;
    setSteps((prev) => [
      ...prev,
      {
        uid: makeStepUid(),
        endpointId: ep.id,
        method: ep.method,
        path: ep.path,
        action: ep.summary || `${ep.method} ${ep.path}`,
        persona: '',
        statusInput: ep.method === 'POST' ? '200, 201' : '200',
        bodyText: ['POST', 'PUT', 'PATCH'].includes(ep.method.toUpperCase()) ? '{\n  \n}' : '',
        outputCaptureText: ep.method === 'POST' ? '{"LAST_ID":"$.data.id || $.id"}' : '',
        expressionText: '',
        fieldTypesText: '',
        expanded: true,
      },
    ]);
  };

  const handleAddScenarioStep = () => {
    const sc = scenarios.find((s) => s.id === selectedScenarioId);
    if (!sc) return;
    const req = sc.request || {};
    const exp = sc.expected || {};
    setSteps((prev) => [
      ...prev,
      {
        uid: makeStepUid(),
        endpointId: sc.endpointId || endpoints[0]?.id || '',
        method: req.method || 'GET',
        path: req.path || '/',
        action: sc.name || `${req.method} ${req.path}`,
        persona: req.persona || '',
        statusInput: formatStatusExpectationInput(exp),
        bodyText: req.body ? JSON.stringify(req.body, null, 2) : '',
        outputCaptureText:
          sc.producesState && Object.keys(sc.producesState).length > 0
            ? JSON.stringify(sc.producesState)
            : '',
        expressionText: Array.isArray(exp.expressions)
          ? exp.expressions.map((e: any) => e.expression).join('\n')
          : '',
        fieldTypesText:
          Array.isArray(exp.fieldTypes) && exp.fieldTypes.length > 0
            ? JSON.stringify(exp.fieldTypes, null, 2)
            : '',
        expanded: false,
      },
    ]);
  };

  const handleMoveStep = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= steps.length) return;
    setSteps((prev) => {
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleComposeWithAI = async () => {
    if (!aiPrompt.trim()) {
      setError('Describe the user journey you want Qawire AI to build.');
      return;
    }
    setAiLoading(true);
    setError(null);
    try {
      const draft = await api.composeFlowWithAI(projectId, { prompt: aiPrompt.trim() });
      setName(draft.name || 'AI Composed Flow');
      setDescription(draft.description || aiPrompt.trim());
      setSteps(mapDraftStepsToState(draft.steps || []));
      setDraftSource(draft.source || 'ai');
      setMode('manual');
    } catch (err: any) {
      setError(err.message || 'AI flow composition failed');
    } finally {
      setAiLoading(false);
    }
  };

  const handleImportRecorded = async () => {
    setImportLoading(true);
    setError(null);
    try {
      let draft: any;
      if (importTab === 'console') {
        if (selectedHistoryIds.length === 0) {
          setError('Select at least one recorded request from Manual Console history.');
          setImportLoading(false);
          return;
        }
        draft = await api.buildFlowFromHistory(projectId, {
          name: name.trim() || 'Recorded Console Flow',
          manualRequestIds: selectedHistoryIds,
        });
      } else {
        // Split pasted multi-cURL text cleanly by lines starting with `curl `
        const blocks = multiCurlText
          .split(/\n(?=\s*curl\s+)/i)
          .map((b) => b.trim())
          .filter(Boolean);
        const parsedReqs = blocks.map((b) => parseCurlCommand(b)).filter(Boolean) as any[];
        if (parsedReqs.length === 0) {
          setError('Paste one or more valid curl commands (each starting with "curl ...").');
          setImportLoading(false);
          return;
        }
        draft = await api.buildFlowFromHistory(projectId, {
          name: name.trim() || 'Imported cURL Flow',
          requests: parsedReqs.map((r) => ({
            method: r.method,
            url: r.url,
            headers: r.headers,
            body: r.body,
          })),
        });
      }

      setName(draft.name || 'Recorded Flow');
      setDescription(draft.description || '');
      setSteps(mapDraftStepsToState(draft.steps || []));
      setMode('manual');
    } catch (err: any) {
      setError(err.message || 'Failed to import flow');
    } finally {
      setImportLoading(false);
    }
  };

  const handleSave = async () => {
    setError(null);
    if (!name.trim()) {
      setError('Flow name is required.');
      return;
    }
    if (steps.length === 0) {
      setError('Add at least one step to the flow.');
      return;
    }

    const formattedSteps: any[] = [];
    for (let i = 0; i < steps.length; i++) {
      const st = steps[i];
      let bodyOverrides: any = null;
      if (st.bodyText.trim()) {
        try {
          bodyOverrides = JSON.parse(st.bodyText);
        } catch (err: any) {
          setError(`Step ${i + 1} has invalid Body JSON: ${err.message}`);
          return;
        }
      }

      let outputCapture: Record<string, string> = {};
      if (st.outputCaptureText.trim()) {
        try {
          outputCapture = JSON.parse(st.outputCaptureText);
        } catch (err: any) {
          setError(`Step ${i + 1} has invalid Output Capture JSON: ${err.message}`);
          return;
        }
      }

      const parsedStatus = parseStatusExpectationInput(st.statusInput);
      const expressions = st.expressionText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((expression) => ({ expression }));

      let fieldTypes: any[] | undefined;
      if (st.fieldTypesText.trim()) {
        try {
          const parsed = JSON.parse(st.fieldTypesText);
          if (!Array.isArray(parsed)) {
            setError(`Step ${i + 1} Field Type Assertions must be a JSON array.`);
            return;
          }
          fieldTypes = parsed;
        } catch (err: any) {
          setError(`Step ${i + 1} has invalid Field Types JSON: ${err.message}`);
          return;
        }
      }

      formattedSteps.push({
        endpointId: st.endpointId,
        method: st.method,
        path: st.path,
        action: st.action.trim() || `${st.method} ${st.path}`,
        persona: st.persona || null,
        bodyOverrides,
        outputCapture,
        expectedStatus: parsedStatus.statusCode,
        expected: {
          ...parsedStatus,
          ...(expressions.length > 0 ? { expressions } : {}),
          ...(fieldTypes && fieldTypes.length > 0 ? { fieldTypes } : {}),
        },
      });
    }

    setSaving(true);
    try {
      if (editingFlow) {
        await api.updateFlow(projectId, editingFlow.id, {
          name: name.trim(),
          description: description.trim() || null,
          steps: formattedSteps,
        });
      } else {
        await api.createFlow(projectId, {
          name: name.trim(),
          description: description.trim() || null,
          steps: formattedSteps,
        });
      }
      await onSaved();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to save business flow');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#030712]/80 backdrop-blur-md p-4">
      <div className="w-full max-w-3xl bg-[#0B1221]/95 border border-slate-700/70 rounded-lg shadow-2xl flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800/80">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">
              {editingFlow ? 'Edit Business Flow' : 'Create Business Flow'}
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Build manually from endpoints/scenarios, compose with AI, or auto-chain from Console history.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-slate-500 hover:text-slate-200 hover:bg-[#131E35]/90"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        {!editingFlow && (
          <div className="flex items-center gap-4 px-5 border-b border-slate-800/80 bg-[#080D1A] text-xs">
            {[
              { id: 'manual', label: `Manual Builder (${steps.length})`, icon: Workflow },
              { id: 'ai', label: 'AI Natural Language', icon: Sparkles },
              { id: 'import', label: 'Import Console / cURL', icon: Terminal },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode(t.id as any);
                  }}
                  className={`py-2.5 inline-flex items-center gap-1.5 border-b-2 transition-colors ${
                    mode === t.id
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
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {error && (
            <div className="p-2.5 rounded border border-rose-500/30 bg-rose-500/10 text-rose-300 font-mono">
              {error}
            </div>
          )}

          {mode === 'ai' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-200 mb-1">
                  Describe the multi-step business flow (Arabic or English)
                </label>
                <p className="text-[11px] text-slate-500 mb-2">
                  Mention user roles (e.g., customer vs manager/admin) and what Qawire should verify at each step.
                </p>
                <textarea
                  rows={5}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="مثال: المستخدم يسجل دخول بحسابه -> يعمل GET للمنتجات -> يضيف منتج للسلة -> يعمل checkout -> بعدها المدير يسجل دخول ويوافق على الطلب ويتأكد ان الحالة صارت approved"
                  className="input-field resize-y leading-relaxed"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {[
                  'المستخدم يسجل دخول ثم يجيب المنتجات وبعدها يضيف في السلة وبعدها يعمل checkout',
                  'Customer registers, logs in, places an order, then Manager logs in and approves the order',
                ].map((example, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setAiPrompt(example)}
                    className="text-[11px] px-2.5 py-1 rounded bg-[#0F172A]/85 border border-slate-700/70 text-slate-400 hover:text-slate-200"
                  >
                    Use Example #{i + 1}
                  </button>
                ))}
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={handleComposeWithAI}
                  disabled={aiLoading}
                  className="btn btn-primary text-xs disabled:opacity-50"
                >
                  <Sparkles className={`h-3.5 w-3.5 ${aiLoading ? 'animate-spin' : ''}`} />
                  {aiLoading ? 'Composing Flow...' : 'Generate Flow Draft'}
                </button>
              </div>
            </div>
          )}

          {mode === 'import' && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setImportTab('console')}
                  className={`btn text-xs ${importTab === 'console' ? 'btn-primary' : 'btn-secondary'}`}
                >
                  Manual Console History ({consoleHistory.length})
                </button>
                <button
                  type="button"
                  onClick={() => setImportTab('curl')}
                  className={`btn text-xs ${importTab === 'curl' ? 'btn-primary' : 'btn-secondary'}`}
                >
                  Paste Multi-cURL Sequence
                </button>
              </div>

              {importTab === 'console' ? (
                consoleHistory.length === 0 ? (
                  <div className="p-6 rounded border border-dashed border-slate-700/70 text-center text-slate-500">
                    No recorded requests in Manual Console yet. Send requests in the Console tab, or switch to Multi-cURL paste.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                    {consoleHistory.map((item) => {
                      const checked = selectedHistoryIds.includes(item.id);
                      const status = item.responseData?.statusCode;
                      return (
                        <label
                          key={item.id}
                          className={`flex items-center gap-2.5 p-2.5 rounded border cursor-pointer ${
                            checked
                              ? 'border-[#38BDF8]/50 bg-[#38BDF8]/10'
                              : 'border-slate-800/80 bg-[#0F172A]/85 hover:border-slate-700/70'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedHistoryIds((prev) =>
                                e.target.checked
                                  ? [...prev, item.id]
                                  : prev.filter((id) => id !== item.id)
                              )
                            }
                            className="h-3.5 w-3.5 rounded accent-[#38BDF8]"
                          />
                          <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#131E35]/90 text-slate-200">
                            {item.method}
                          </span>
                          <span className="font-mono text-slate-300 truncate flex-1">{item.url}</span>
                          {status && (
                            <span className="font-mono text-[10px] text-slate-400">HTTP {status}</span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                )
              ) : (
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Paste 1 or more sequential cURL commands (Qawire auto-chains IDs & tokens between steps)
                  </label>
                  <textarea
                    rows={7}
                    value={multiCurlText}
                    onChange={(e) => setMultiCurlText(e.target.value)}
                    placeholder={`curl -X POST 'http://localhost:4700/api/store/auth/login' -H 'Content-Type: application/json' -d '{"email":"a@b.com","password":"Password123!"}\n\ncurl -X GET 'http://localhost:4700/api/store/products'`}
                    className="input-field font-mono resize-y"
                  />
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleImportRecorded}
                  disabled={importLoading}
                  className="btn btn-primary text-xs disabled:opacity-50"
                >
                  <Terminal className="h-3.5 w-3.5" />
                  {importLoading ? 'Auto-Chaining...' : 'Auto-Chain & Load Steps'}
                </button>
              </div>
            </div>
          )}

          {mode === 'manual' && (
            <>
              {draftSource && (
                <div
                  className={`px-3 py-2 rounded border text-[11px] font-mono flex items-center justify-between ${
                    draftSource === 'ai'
                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                      : 'border-amber-500/25 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  <span>
                    {draftSource === 'ai'
                      ? 'Generated by configured AI LLM — review steps, payloads & assertions before saving.'
                      : draftSource === 'recorded'
                        ? 'Auto-chained from recorded requests — review extracted {{state:...}} variables before saving.'
                        : 'Generated by Heuristic fallback (AI provider unavailable or returned invalid schema) — review steps before saving.'}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Flow Name</label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Customer Checkout → Manager Approval"
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Description</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="End-to-end role-based order lifecycle"
                    className="input-field"
                  />
                </div>
              </div>

              {/* Add step from Endpoints OR Scenarios */}
              <div className="p-3 rounded-md border border-slate-800/80 bg-[#0F172A]/85 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                    Add Step from Endpoint
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={selectedEndpointId}
                      onChange={(e) => setSelectedEndpointId(e.target.value)}
                      className="input-field font-mono flex-1"
                    >
                      {endpoints.map((ep) => (
                        <option key={ep.id} value={ep.id}>
                          {ep.method} {ep.path}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddEndpointStep}
                      disabled={!selectedEndpointId}
                      className="btn btn-secondary text-xs shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-slate-500 mb-1">
                    Or Import Existing Scenario
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={selectedScenarioId}
                      onChange={(e) => setSelectedScenarioId(e.target.value)}
                      className="input-field flex-1"
                    >
                      {scenarios.slice(0, 120).map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          {sc.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddScenarioStep}
                      disabled={!selectedScenarioId}
                      className="btn btn-secondary text-xs shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                </div>
              </div>

              {/* Ordered Steps List */}
              {steps.length === 0 ? (
                <div className="p-6 rounded border border-dashed border-slate-700/70 text-center text-slate-500">
                  No steps yet. Add an endpoint or scenario above, or switch to the AI / Import tab.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {steps.map((st, idx) => (
                    <div
                      key={st.uid}
                      className="p-3 rounded-md border border-slate-800/80 bg-[#0F172A]/85 space-y-2.5"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="h-5 w-5 rounded bg-[#131E35]/90 border border-slate-700/70 text-slate-300 font-mono font-semibold flex items-center justify-center text-[11px]">
                          {idx + 1}
                        </span>
                        <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#131E35]/90 text-slate-200 border border-slate-700/70">
                          {st.method}
                        </span>
                        <input
                          type="text"
                          value={st.action}
                          onChange={(e) =>
                            setSteps((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, action: e.target.value } : x))
                            )
                          }
                          placeholder="Step action label"
                          className="input-field flex-1 min-w-[160px]"
                        />

                        <div className="inline-flex items-center gap-1">
                          <User className="h-3 w-3 text-slate-500" />
                          <select
                            value={st.persona}
                            onChange={(e) =>
                              setSteps((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, persona: e.target.value } : x))
                              )
                            }
                            aria-label="Step persona"
                            className="input-field font-mono w-32"
                          >
                            <option value="">Default Auth</option>
                            {personas.map((p) => (
                              <option key={p.id || p.key} value={p.key}>
                                {p.name} ({p.key})
                              </option>
                            ))}
                            <option value="userB">Secondary (userB)</option>
                          </select>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveStep(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-30"
                            title="Move Up"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveStep(idx, 1)}
                            disabled={idx === steps.length - 1}
                            className="p-1 rounded text-slate-500 hover:text-slate-200 disabled:opacity-30"
                            title="Move Down"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setSteps((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, expanded: !x.expanded } : x))
                              )
                            }
                            className="btn btn-secondary text-[11px] py-1 px-2"
                          >
                            {st.expanded ? 'Hide' : 'Configure'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 rounded text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {st.expanded && (
                        <div className="pt-2 border-t border-slate-800/80 space-y-2.5">
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] text-slate-500 mb-1">
                                Path (supports &#123;&#123;state:VAR&#125;&#125;)
                              </label>
                              <input
                                type="text"
                                value={st.path}
                                onChange={(e) =>
                                  setSteps((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, path: e.target.value } : x))
                                  )
                                }
                                className="input-field font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-1">
                                Expected HTTP (e.g. 200, 201 or 200-204)
                              </label>
                              <input
                                type="text"
                                value={st.statusInput}
                                onChange={(e) =>
                                  setSteps((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, statusInput: e.target.value } : x
                                    )
                                  )
                                }
                                className="input-field font-mono"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-1">
                                Output Capture JSON (e.g. &#123;&quot;ORDER_ID&quot;:&quot;$.data.id&quot;&#125;)
                              </label>
                              <input
                                type="text"
                                value={st.outputCaptureText}
                                onChange={(e) =>
                                  setSteps((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, outputCaptureText: e.target.value } : x
                                    )
                                  )
                                }
                                className="input-field font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-1">
                                Math / Logic Assertions (one per line)
                              </label>
                              <textarea
                                rows={2}
                                value={st.expressionText}
                                onChange={(e) =>
                                  setSteps((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, expressionText: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder="$.data.status == 'approved'"
                                className="input-field font-mono resize-y"
                              />
                            </div>
                          </div>

                          {['POST', 'PUT', 'PATCH', 'DELETE'].includes(st.method.toUpperCase()) && (
                            <div>
                              <label className="block text-[10px] text-slate-500 mb-1">
                                Request Body Override (JSON, optional)
                              </label>
                              <textarea
                                rows={3}
                                value={st.bodyText}
                                onChange={(e) =>
                                  setSteps((prev) =>
                                    prev.map((x, i) =>
                                      i === idx ? { ...x, bodyText: e.target.value } : x
                                    )
                                  )
                                }
                                className="input-field font-mono resize-y"
                              />
                            </div>
                          )}

                          <div>
                            <label className="block text-[10px] text-slate-500 mb-1">
                              Response Shape / Field Type Assertions (JSON array, optional)
                            </label>
                            <textarea
                              rows={2}
                              value={st.fieldTypesText}
                              onChange={(e) =>
                                setSteps((prev) =>
                                  prev.map((x, i) =>
                                    i === idx ? { ...x, fieldTypesText: e.target.value } : x
                                  )
                                )
                              }
                              placeholder='[{"path":"$.data.id","expectedType":"string","nonEmpty":true}]'
                              className="input-field font-mono resize-y"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-800/80 flex items-center justify-between">
          <span className="text-[11px] font-mono text-slate-500">
            {steps.length} step(s) ready
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="btn btn-secondary text-xs">
              Cancel
            </button>
            {mode === 'manual' && (
              <button
                type="button"
                onClick={handleSave}
                disabled={saving || steps.length === 0}
                className="btn btn-primary text-xs disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : editingFlow ? 'Update Flow' : 'Save Business Flow'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
