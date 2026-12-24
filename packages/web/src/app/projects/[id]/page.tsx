'use client';

import { useEffect, useState, useRef, use } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import {
  ArrowLeft,
  Terminal,
  Layers,
  Activity,
  ShieldCheck,
  Play,
  Sparkles,
  Radar,
  Workflow,
  FileText,
  Zap,
  Settings2,
  Globe,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  LayoutTemplate,
  Plug,
  Gauge,
} from 'lucide-react';
import { useToast, ToastContainer } from '@/components/ui/toast';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { EndpointsTab } from '@/components/project/endpoints-tab';
import { FlowsTab } from '@/components/project/flows-tab';
import { RunsTab } from '@/components/project/runs-tab';
import { ReportsTab } from '@/components/project/reports-tab';
import { FrontendGuideTab } from '@/components/project/frontend-guide-tab';
import { ProtocolsTab } from '@/components/project/protocols-tab';
import { LoadTestingTab } from '@/components/project/load-testing-tab';
import {
  LiveExecutionModal,
  LiveScenarioEvent,
} from '@/components/project/modals/live-execution-modal';
import { EndpointInspectorModal } from '@/components/project/modals/endpoint-inspector-modal';
import { CompareRunsModal } from '@/components/project/modals/compare-runs-modal';
import { ProjectSettingsModal } from '@/components/project/modals/project-settings-modal';
import { FlowBuilderModal } from '@/components/project/modals/flow-builder-modal';
import {
  AddEndpointModal,
  ScenarioEditorModal,
  ScenarioFormState,
  SingleScenarioResultModal,
} from '@/components/project/modals/scenario-modals';
import { parseStatusExpectationInput, formatStatusExpectationInput } from '@qawire/shared';

const SHOW_FRONTEND_GUIDE_TAB = process.env.NEXT_PUBLIC_ENABLE_FRONTEND_GUIDE === 'true';

const DEFAULT_SCENARIO_FORM: ScenarioFormState = {
  name: '',
  description: '',
  category: 'happy',
  priority: 'high',
  persona: 'default',
  method: 'GET',
  path: '/api/v1/',
  statusInput: '200',
  body: '{\n  \n}',
  headers: '{\n  "Content-Type": "application/json"\n}',
  fieldTypes: [],
  expressions: [],
  businessAssertions: [],
};

export default function ProjectOverviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = use(params);
  const router = useRouter();
  const { toasts, toast, dismiss } = useToast();

  // Core Data State
  const [project, setProject] = useState<any>(null);
  const [endpoints, setEndpoints] = useState<any[]>([]);
  const [scenarios, setScenarios] = useState<any[]>([]);
  const [flows, setFlows] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [reports, setReports] = useState<any[]>([]);
  const [driftData, setDriftData] = useState<any | null>(null);
  const [showDriftDetails, setShowDriftDetails] = useState(false);
  const [switchingEnv, setSwitchingEnv] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'endpoints' | 'flows' | 'runs' | 'reports' | 'frontend-guide' | 'protocols' | 'load-testing'>('endpoints');
  const [runScopeCategory, setRunScopeCategory] = useState<'all' | 'happy' | 'validation' | 'security'>('all');

  // Action Loading States
  const [isScanning, setIsScanning] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isPipelineRunning, setIsPipelineRunning] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [refineFeedback, setRefineFeedback] = useState<string | null>(null);
  const [probingEndpointId, setProbingEndpointId] = useState<string | null>(null);
  const [testingEndpointId, setTestingEndpointId] = useState<string | null>(null);
  const [runningFlowId, setRunningFlowId] = useState<string | null>(null);
  const [runningSingleScenarioId, setRunningSingleScenarioId] = useState<string | null>(null);
  const [showProjectSettings, setShowProjectSettings] = useState(false);
  const [projectSaving, setProjectSaving] = useState(false);

  // Confirm Dialog State (replaces window.confirm)
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'danger' | 'primary';
    onConfirm: () => void;
  }>({
    open: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
    variant: 'primary',
    onConfirm: () => {},
  });

  // Live SSE Test Execution State
  const eventSourceRef = useRef<EventSource | null>(null);
  const [showLiveModal, setShowLiveModal] = useState(false);
  const [liveEvents, setLiveEvents] = useState<LiveScenarioEvent[]>([]);
  const [liveProgress, setLiveProgress] = useState(0);
  const [liveTotal, setLiveTotal] = useState(0);
  const [livePassed, setLivePassed] = useState(0);
  const [liveFailed, setLiveFailed] = useState(0);
  const [liveStatus, setLiveStatus] = useState<'idle' | 'running' | 'completed' | 'cancelled' | 'error'>('idle');
  const [liveRunId, setLiveRunId] = useState<string | null>(null);
  const [liveHealthScore, setLiveHealthScore] = useState<number | null>(null);
  const [liveErrorMessage, setLiveErrorMessage] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  // Endpoint Inspector State
  const [selectedEndpoint, setSelectedEndpoint] = useState<any | null>(null);
  const [endpointLoading, setEndpointLoading] = useState(false);
  const [detailedEndpoint, setDetailedEndpoint] = useState<any | null>(null);

  // Add Endpoint Modal State
  const [showAddModal, setShowAddModal] = useState(false);
  const [newPath, setNewPath] = useState('');
  const [newMethod, setNewMethod] = useState('GET');
  const [newSummary, setNewSummary] = useState('');

  // Regression Compare Modal State
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [compareBaseRunId, setCompareBaseRunId] = useState('');
  const [compareTargetRunId, setCompareTargetRunId] = useState('');
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareDiff, setCompareDiff] = useState<any | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);

  // Scenario Editor Modal State
  const [showScenarioModal, setShowScenarioModal] = useState(false);
  const [editingScenario, setEditingScenario] = useState<any | null>(null);
  const [scenarioForm, setScenarioForm] = useState<ScenarioFormState>(DEFAULT_SCENARIO_FORM);
  const [scenarioSaving, setScenarioSaving] = useState(false);
  const [scenarioError, setScenarioError] = useState<string | null>(null);

  // Single Scenario Result Modal State
  const [singleScenarioResult, setSingleScenarioResult] = useState<any | null>(null);
  const [showSingleResultModal, setShowSingleResultModal] = useState(false);

  // Flow Builder Modal State
  const [showFlowBuilder, setShowFlowBuilder] = useState(false);
  const [flowBuilderMode, setFlowBuilderMode] = useState<'manual' | 'ai' | 'import'>('manual');
  const [editingFlow, setEditingFlow] = useState<any | null>(null);

  const loadData = async () => {
    try {
      setLoading(true);
      setError(null);
      const [projData, epsData, scsData, flowsData, runsData, reportsData, driftRes] = await Promise.all([
        api.getProject(projectId),
        api.getEndpoints(projectId),
        api.getScenarios(projectId, true).catch(() => []),
        api.getFlows(projectId).catch(() => []),
        api.getRuns(projectId).catch(() => []),
        api.getReports(projectId).catch(() => []),
        api.getProjectDrift(projectId).catch(() => null),
      ]);
      setProject(projData);
      setEndpoints(epsData);
      setScenarios(scsData);
      setFlows(flowsData);
      setRuns(runsData);
      setReports(reportsData);
      setDriftData(driftRes);
    } catch (err: any) {
      setError(err.message || 'Failed to load project details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    return () => {
      eventSourceRef.current?.close();
    };
  }, [projectId]);

  // ── Project Pipeline Handlers ──
  const handleSwitchEnvironment = async (nextEnv: string) => {
    try {
      setSwitchingEnv(true);
      const updated = await api.activateEnvironment(projectId, nextEnv || null);
      setProject(updated);
      toast(
        'success',
        'Environment Activated',
        nextEnv ? `Active target environment switched to "${nextEnv}".` : 'Switched back to project default Base URL.'
      );
    } catch (err: any) {
      toast('error', 'Environment Switch Failed', err.message);
    } finally {
      setSwitchingEnv(false);
    }
  };

  const handleScan = async () => {
    try {
      setIsScanning(true);
      const res = await api.scanProject(projectId);
      if (res.drift?.hasBreakingChanges) {
        toast(
          'warning',
          'Spec Drift Detected',
          `Discovered ${res.endpointsFound} endpoints with ${res.drift.summary.breaking} breaking change(s).`
        );
      } else {
        toast('success', 'Auto-Scan Complete', `Discovered ${res.endpointsFound} endpoints (${res.endpointsSaved} saved).`);
      }
      await loadData();
    } catch (err: any) {
      toast('error', 'Scan Failed', err.message);
    } finally {
      setIsScanning(false);
    }
  };

  const handleAnalyze = async () => {
    try {
      setIsAnalyzing(true);
      const hasExisting = scenarios.length > 0 || flows.length > 0;
      const res = await api.analyzeProject(projectId, false, hasExisting);
      toast(
        'success',
        'AI Analysis Complete',
        `Generated ${res.scenariosGenerated} scenarios across ${res.flowsGenerated} business flows${hasExisting ? ' (existing scenarios & flows preserved)' : ''}.`
      );
      await loadData();
      setActiveTab('endpoints');
    } catch (err: any) {
      toast('error', 'AI Analysis Failed', err.message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const executeFullPipeline = async () => {
    setIsPipelineRunning(true);
    try {
      const res = await api.fullPipeline(projectId, { probeLive: true });
      await loadData();
      toast(
        'success',
        'Full Pipeline Complete',
        `${res.scan.endpointsFound} endpoints • ${res.test.passed}/${res.test.total} passed • Health ${res.test.healthScore}/100`
      );
      setActiveTab('reports');
    } catch (err: any) {
      toast('error', 'Full Pipeline Failed', err.message);
    } finally {
      setIsPipelineRunning(false);
    }
  };

  const handleFullPipeline = () => {
    setConfirmState({
      open: true,
      title: 'Run Full Autonomous Pipeline?',
      message:
        'This will re-scan endpoints, analyze validations with AI (live probing enabled), execute the full test suite, and persist a new audit report.',
      confirmLabel: 'Run Pipeline',
      variant: 'primary',
      onConfirm: () => {
        setConfirmState((prev) => ({ ...prev, open: false }));
        executeFullPipeline();
      },
    });
  };

  // ── Live SSE Test Runner & Cancellation ──
  const handleStartLiveTest = () => {
    eventSourceRef.current?.close();
    const scopedTotal =
      runScopeCategory === 'all'
        ? scenarios.filter((s) => s.enabled !== false).length
        : scenarios.filter((s) => s.enabled !== false && s.category === runScopeCategory).length;

    setLiveEvents([]);
    setLiveProgress(0);
    setLiveTotal(scopedTotal);
    setLivePassed(0);
    setLiveFailed(0);
    setLiveStatus('running');
    setLiveRunId(null);
    setLiveHealthScore(null);
    setLiveErrorMessage(null);
    setIsCancelling(false);
    setShowLiveModal(true);

    const params = new URLSearchParams();
    if (runScopeCategory !== 'all') params.set('categories', runScopeCategory);
    if (project?.config?.activeEnvironment) params.set('env', project.config.activeEnvironment);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const eventSource = new EventSource(`/api/projects/${projectId}/test/stream${qs}`);
    eventSourceRef.current = eventSource;
    let streamFinished = false;

    eventSource.addEventListener('run_started', (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data);
        setLiveRunId(data.runId);
        if (data.totalScenarios) setLiveTotal(data.totalScenarios);
      } catch (err) {
        console.warn('Failed to parse SSE run_started event:', err);
      }
    });

    eventSource.addEventListener('scenario_completed', (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data);
        const req = data.result?.request || data.result?.requestData;
        const resp = data.result?.response || data.result?.responseData;
        const assertions = data.result?.assertions || data.result?.assertionsData || [];
        const failedAst = assertions.find((a: any) => !a.passed);

        const item: LiveScenarioEvent = {
          scenarioId: data.scenarioId,
          method: req?.method || 'REQ',
          url: req?.url || '',
          status: data.status,
          durationMs: data.durationMs,
          statusCode: resp?.statusCode || data.statusCode,
          index: data.index,
          total: data.total,
          failureMessage: failedAst?.message || (data.status === 'failed' ? 'Assertion failed' : undefined),
        };

        setLiveEvents((prev) => [item, ...prev]);
        setLiveProgress(Math.round((data.index / Math.max(1, data.total)) * 100));
        if (data.status === 'passed') setLivePassed((p) => p + 1);
        else setLiveFailed((f) => f + 1);
      } catch (err) {
        console.warn('Failed to parse SSE scenario_completed event:', err);
      }
    });

    eventSource.addEventListener('run_completed', (e: MessageEvent) => {
      streamFinished = true;
      try {
        const data = JSON.parse(e.data);
        setLiveStatus('completed');
        setLiveHealthScore(data.healthScore);
        if (data.sloReport?.breachedP95 || (data.sloReport?.breaches?.length ?? 0) > 0) {
          toast(
            'warning',
            'Latency SLO Breached',
            `P95 latency ${data.sloReport.p95DurationMs}ms (${data.sloReport.breaches?.length ?? 0} endpoint breach(es)).`
          );
        }
        eventSource.close();
        loadData();
      } catch (err) {
        console.warn('Failed to parse SSE run_completed event:', err);
        eventSource.close();
      }
    });

    eventSource.addEventListener('run_cancelled', (e: MessageEvent) => {
      streamFinished = true;
      try {
        const data = JSON.parse(e.data);
        setLiveStatus('cancelled');
        setLiveHealthScore(data.healthScore ?? null);
        eventSource.close();
        loadData();
        toast('warning', 'Test Run Cancelled', `Stopped after ${data.executed ?? 0}/${data.totalScenarios ?? 0} scenarios.`);
      } catch (err) {
        console.warn('Failed to parse SSE run_cancelled event:', err);
        eventSource.close();
      }
    });

    eventSource.addEventListener('run_error', (e: MessageEvent) => {
      streamFinished = true;
      try {
        const data = JSON.parse(e.data);
        setLiveStatus('error');
        setLiveErrorMessage(data.error);
        eventSource.close();
      } catch (err) {
        console.warn('Failed to parse SSE run_error event:', err);
        eventSource.close();
      }
    });

    eventSource.onerror = () => {
      eventSource.close();
      if (!streamFinished) {
        setLiveStatus('error');
        setLiveErrorMessage('Connection to live execution stream lost or rejected (check matching scenarios).');
        toast('error', 'Live Stream Disconnected', 'SSE test stream closed unexpectedly.');
      }
    };
  };

  const handleCancelLiveRun = async () => {
    if (!liveRunId) return;
    setIsCancelling(true);
    try {
      await api.cancelRun(projectId, liveRunId);
    } catch (err: any) {
      toast('error', 'Failed to Cancel Run', err.message);
      setIsCancelling(false);
    }
  };

  // ── Endpoint Handlers ──
  const handleSelectEndpoint = async (ep: any) => {
    setSelectedEndpoint(ep);
    setEndpointLoading(true);
    setDetailedEndpoint(null);
    try {
      const full = await api.getEndpoint(projectId, ep.id);
      setDetailedEndpoint(full);
    } catch {
      setDetailedEndpoint(ep);
    } finally {
      setEndpointLoading(false);
    }
  };

  const handleProbeEndpoint = async (ep: any) => {
    setProbingEndpointId(ep.id);
    try {
      const res = await api.probeEndpoint(projectId, ep.id);
      toast(
        'success',
        `Live Probe Complete (${ep.method} ${ep.path})`,
        `Executed ${res.probesExecuted} probes • Confirmed ${res.confirmedLive} live validation rule(s).`
      );
      if (selectedEndpoint?.id === ep.id) {
        const refreshed = await api.getEndpoint(projectId, ep.id);
        setDetailedEndpoint(refreshed);
      }
      await loadData();
    } catch (err: any) {
      toast('error', 'Live Probe Failed', err.message);
    } finally {
      setProbingEndpointId(null);
    }
  };

  const handleTestEndpoint = async (ep: any) => {
    setTestingEndpointId(ep.id);
    try {
      const res = await api.testEndpoint(projectId, ep.id);
      toast(
        res.failed === 0 ? 'success' : 'warning',
        `Endpoint Test Complete (${ep.method} ${ep.path})`,
        `${res.passed}/${res.totalScenarios} passed • Health Score: ${res.healthScore}%`
      );
      await loadData();
    } catch (err: any) {
      toast('error', 'Endpoint Test Failed', err.message);
    } finally {
      setTestingEndpointId(null);
    }
  };

  const handleSaveProjectSettings = async (payload: any) => {
    setProjectSaving(true);
    try {
      const updated = await api.updateProject(projectId, payload);
      setProject(updated);
      setShowProjectSettings(false);
      toast('success', 'Project Updated', updated.name);
    } finally {
      setProjectSaving(false);
    }
  };

  const handleRequestDeleteProject = () => {
    setConfirmState({
      open: true,
      title: 'Delete Project Workspace?',
      message: `This will permanently delete "${project?.name}" and all its endpoints, scenarios, test runs, and reports.`,
      confirmLabel: 'Delete Workspace',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmState((prev) => ({ ...prev, open: false }));
        try {
          await api.deleteProject(projectId);
          setShowProjectSettings(false);
          router.push('/');
        } catch (err: any) {
          toast('error', 'Delete Failed', err.message);
        }
      },
    });
  };

  const handleDeleteEndpoint = (ep: any) => {
    const epId = ep.endpointId || ep.id;
    setConfirmState({
      open: true,
      title: 'Delete Endpoint?',
      message: `Remove ${ep.method} ${ep.path} and all associated scenarios and fields?`,
      confirmLabel: 'Delete',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmState((prev) => ({ ...prev, open: false }));
        try {
          await api.deleteEndpoint(projectId, epId);
          toast('success', 'Endpoint Deleted', `${ep.method} ${ep.path}`);
          if (selectedEndpoint?.id === epId) setSelectedEndpoint(null);
          await loadData();
        } catch (err: any) {
          toast('error', 'Failed to Delete Endpoint', err.message);
        }
      },
    });
  };

  const handleToggleScenarioEnabled = async (sc: any) => {
    try {
      const nextEnabled = sc.enabled === false;
      await api.updateScenario(projectId, sc.id, { enabled: nextEnabled });
      setScenarios((prev) =>
        prev.map((item) => (item.id === sc.id ? { ...item, enabled: nextEnabled } : item))
      );
      toast('success', nextEnabled ? 'Scenario Enabled' : 'Scenario Disabled', sc.name);
    } catch (err: any) {
      toast('error', 'Failed to Toggle Scenario', err.message);
    }
  };

  const handleAddEndpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPath.trim()) return;
    try {
      await api.createEndpoint(projectId, {
        path: newPath.startsWith('/') ? newPath : `/${newPath}`,
        method: newMethod,
        summary: newSummary || null,
        discoveredBy: 'manual',
      });
      setShowAddModal(false);
      setNewPath('');
      setNewSummary('');
      toast('success', 'Endpoint Added', `${newMethod} ${newPath}`);
      await loadData();
    } catch (err: any) {
      toast('error', 'Failed to Create Endpoint', err.message);
    }
  };

  // ── Flow Handlers ──
  const handleOpenAddFlow = (mode: 'manual' | 'ai' | 'import' = 'manual') => {
    setEditingFlow(null);
    setFlowBuilderMode(mode);
    setShowFlowBuilder(true);
  };

  const handleOpenEditFlow = (flow: any) => {
    setEditingFlow(flow);
    setFlowBuilderMode('manual');
    setShowFlowBuilder(true);
  };

  const handleDeleteFlow = (flow: any) => {
    setConfirmState({
      open: true,
      title: 'Delete Business Flow?',
      message: `Permanently delete "${flow.name}" and its flow steps?`,
      confirmLabel: 'Delete Flow',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmState((prev) => ({ ...prev, open: false }));
        try {
          await api.deleteFlow(projectId, flow.id);
          toast('success', 'Flow Deleted', flow.name);
          await loadData();
        } catch (err: any) {
          toast('error', 'Delete Failed', err.message);
        }
      },
    });
  };

  const handleRunFlow = async (flow: any) => {
    setRunningFlowId(flow.id);
    try {
      const res = await api.runFlow(projectId, flow.id, project?.config?.activeEnvironment || undefined);
      toast(
        res.failed === 0 ? 'success' : 'warning',
        `Flow "${flow.name}" Finished`,
        `${res.passed}/${res.totalSteps} steps passed • Health ${res.healthScore}%`
      );
      await loadData();
    } catch (err: any) {
      toast('error', 'Flow Execution Failed', err.message);
    } finally {
      setRunningFlowId(null);
    }
  };

  // ── Scenario Handlers ──
  const handleOpenAddScenario = (targetEndpoint?: any) => {
    setEditingScenario(null);
    setScenarioForm({
      ...DEFAULT_SCENARIO_FORM,
      method: targetEndpoint?.method || 'GET',
      path: targetEndpoint?.path || endpoints[0]?.path || '/api/v1/',
    });
    setScenarioError(null);
    setShowScenarioModal(true);
  };

  const handleOpenEditScenario = (sc: any) => {
    setEditingScenario(sc);
    setScenarioForm({
      name: sc.name || '',
      description: sc.description || '',
      category: sc.category || 'happy',
      priority: sc.priority || 'high',
      persona: sc.persona || sc.request?.persona || 'default',
      method: sc.request?.method || 'GET',
      path: sc.request?.path || '',
      statusInput: formatStatusExpectationInput(sc.expected),
      body: sc.request?.body
        ? typeof sc.request.body === 'string'
          ? sc.request.body
          : JSON.stringify(sc.request.body, null, 2)
        : '{\n  \n}',
      headers: sc.request?.headers
        ? JSON.stringify(sc.request.headers, null, 2)
        : '{\n  "Content-Type": "application/json"\n}',
      fieldTypes: Array.isArray(sc.expected?.fieldTypes) ? sc.expected.fieldTypes : [],
      expressions: Array.isArray(sc.expected?.expressions) ? sc.expected.expressions : [],
      businessAssertions: Array.isArray(sc.expected?.businessAssertions)
        ? sc.expected.businessAssertions
        : [],
    });
    setScenarioError(null);
    setShowScenarioModal(true);
  };

  const handleSaveScenario = async () => {
    if (!scenarioForm.name.trim() || !scenarioForm.path.trim()) {
      setScenarioError('Name and Path are required');
      return;
    }

    let parsedBody: any = undefined;
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(scenarioForm.method.toUpperCase()) && scenarioForm.body.trim()) {
      try {
        parsedBody = JSON.parse(scenarioForm.body);
      } catch (e: any) {
        setScenarioError('Request body must be valid JSON: ' + e.message);
        return;
      }
    }

    let parsedHeaders: any = {};
    if (scenarioForm.headers.trim()) {
      try {
        parsedHeaders = JSON.parse(scenarioForm.headers);
      } catch (e: any) {
        setScenarioError('Headers must be valid JSON: ' + e.message);
        return;
      }
    }

    const parsedStatus = parseStatusExpectationInput(scenarioForm.statusInput);

    setScenarioSaving(true);
    setScenarioError(null);
    try {
      const payload = {
        name: scenarioForm.name.trim(),
        description: scenarioForm.description.trim(),
        category: scenarioForm.category,
        priority: scenarioForm.priority,
        persona: scenarioForm.persona,
        request: {
          method: scenarioForm.method.toUpperCase(),
          path: scenarioForm.path.trim(),
          headers: parsedHeaders,
          body: parsedBody,
          persona: scenarioForm.persona !== 'default' ? scenarioForm.persona : undefined,
        },
        expected: {
          ...(editingScenario?.expected || {}),
          statusCode: parsedStatus.statusCode,
          statusCodes: parsedStatus.statusCodes ?? null,
          statusCodeRange: parsedStatus.statusCodeRange ?? null,
          fieldTypes: scenarioForm.fieldTypes.length > 0 ? scenarioForm.fieldTypes : null,
          expressions: scenarioForm.expressions.length > 0 ? scenarioForm.expressions : null,
          businessAssertions:
            scenarioForm.businessAssertions.length > 0 ? scenarioForm.businessAssertions : null,
        },
      };

      if (editingScenario) {
        await api.updateScenario(projectId, editingScenario.id, payload);
        toast('success', 'Scenario Updated', payload.name);
      } else {
        await api.createScenario(projectId, payload);
        toast('success', 'Scenario Created', payload.name);
      }

      const updatedList = await api.getScenarios(projectId, true);
      setScenarios(updatedList);
      setShowScenarioModal(false);
    } catch (err: any) {
      setScenarioError(err.message || 'Failed to save scenario');
    } finally {
      setScenarioSaving(false);
    }
  };

  const handleDeleteScenario = (sc: any) => {
    setConfirmState({
      open: true,
      title: 'Delete Test Scenario?',
      message: `Are you sure you want to permanently delete "${sc.name}"?`,
      confirmLabel: 'Delete',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmState((prev) => ({ ...prev, open: false }));
        try {
          await api.deleteScenario(projectId, sc.id);
          setScenarios((prev) => prev.filter((s) => s.id !== sc.id));
          toast('success', 'Scenario Deleted', sc.name);
        } catch (err: any) {
          toast('error', 'Delete Failed', err.message);
        }
      },
    });
  };

  const handleAutoRefine = async () => {
    setIsRefining(true);
    setRefineFeedback(null);
    try {
      const res = await api.autoRefine(projectId);
      const bugsCount = Array.isArray(res.apiBugs) ? res.apiBugs.length : 0;
      const parts = [
        `Refined ${res.scenariosRefined} scenario(s)`,
        res.llmRefinedCount ? `(${res.llmRefinedCount} via AI)` : '',
        `and updated ${res.fieldsUpdated} field(s)`,
        bugsCount > 0 ? `• Detected ${bugsCount} real API bug(s)` : '',
        res.unresolvedCount > 0 ? `• ${res.unresolvedCount} unresolved` : '',
        res.llmError ? `• AI Pass 2 failed: ${res.llmError}` : '',
      ].filter(Boolean);
      setRefineFeedback(parts.join(' '));
      const updatedList = await api.getScenarios(projectId, true);
      setScenarios(updatedList);
      toast(res.llmError ? 'warning' : 'success', 'Auto-Refine Complete', parts.join(' '));
    } catch (err: any) {
      toast('error', 'Auto-Refine Failed', err.message);
    } finally {
      setIsRefining(false);
    }
  };

  const handleRunSingleScenario = async (sc: any) => {
    setRunningSingleScenarioId(sc.id);
    try {
      const res = await api.runSingleScenario(projectId, sc.id);
      setSingleScenarioResult(res);
      setShowSingleResultModal(true);
      setScenarios((prev) => prev.map((s) => (s.id === sc.id ? { ...s, lastStatus: res.status } : s)));
    } catch (err: any) {
      toast('error', 'Scenario Execution Failed', err.message);
    } finally {
      setRunningSingleScenarioId(null);
    }
  };

  // ── Compare Runs Handlers ──
  const handleOpenCompareModal = async (baseId?: string, targetId?: string) => {
    if (runs.length < 2 && !baseId) return;
    const bId = baseId || runs[1]?.id || runs[0]?.id;
    const tId = targetId || runs[0]?.id;
    setCompareBaseRunId(bId);
    setCompareTargetRunId(tId);
    setShowCompareModal(true);
    setCompareLoading(true);
    setCompareError(null);
    setCompareDiff(null);

    try {
      const res = await api.compareRuns(projectId, bId, tId);
      setCompareDiff(res);
    } catch (err: any) {
      setCompareError(err.message || 'Failed to compare test runs');
    } finally {
      setCompareLoading(false);
    }
  };

  const handleExecuteComparison = async () => {
    if (!compareBaseRunId || !compareTargetRunId) return;
    setCompareLoading(true);
    setCompareError(null);
    try {
      const res = await api.compareRuns(projectId, compareBaseRunId, compareTargetRunId);
      setCompareDiff(res);
    } catch (err: any) {
      setCompareError(err.message || 'Failed to compare test runs');
    } finally {
      setCompareLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="p-12 text-center">
        <div className="inline-block h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent mb-3" />
        <p className="text-sm text-slate-400">Loading Qawire blueprint...</p>
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="p-8 max-w-4xl mx-auto">
        <div className="p-6 rounded-2xl bg-danger/10 border border-danger/20 text-danger text-sm">
          {error || 'Project not found'}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-6 lg:px-7 py-5 space-y-5">
      {/* Compact Workspace Header */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs text-slate-500 mb-2">
            <Link href="/" className="hover:text-slate-200 inline-flex items-center gap-1 transition-colors">
              <ArrowLeft className="h-3.5 w-3.5" />
              Projects
            </Link>
            <span className="text-slate-700">/</span>
            <span className="text-slate-300 truncate">{project.name}</span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-xl font-semibold text-slate-100 tracking-tight">{project.name}</h1>
            <span className="text-[11px] px-2 py-0.5 rounded font-mono bg-[#131E35]/90 text-slate-400 border border-slate-700/70 capitalize">
              {project.domain || 'General'}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-slate-400 capitalize">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              {project.status}
            </span>
            {Array.isArray(project.config?.environments) && project.config.environments.length > 0 && (
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0F172A]/85 border border-slate-700/70">
                <Globe className="h-3 w-3 text-[#38BDF8]" />
                <select
                  value={project.config?.activeEnvironment || ''}
                  onChange={(e) => handleSwitchEnvironment(e.target.value)}
                  disabled={switchingEnv}
                  aria-label="Active Environment Profile"
                  className="bg-transparent text-[11px] font-mono text-slate-200 focus:outline-none cursor-pointer"
                >
                  <option value="" className="bg-[#0B1221]/95">env: default</option>
                  {project.config.environments.map((env: any) => (
                    <option key={env.id || env.name} value={env.name} className="bg-[#0B1221]/95">
                      env: {env.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <p className="text-xs font-mono text-slate-500 mt-1 flex items-center gap-2 flex-wrap">
            <span className="text-slate-400">
              {(() => {
                const activeEnvName = project.config?.activeEnvironment;
                const matched = activeEnvName && Array.isArray(project.config?.environments)
                  ? project.config.environments.find((e: any) => e.name === activeEnvName)
                  : null;
                return matched?.baseUrl || project.baseUrl;
              })()}
            </span>
            <span className="text-slate-700">&middot;</span>
            <span className="uppercase">{project.sourceType}</span>
            {project.config?.slo?.defaultMaxDurationMs && (
              <>
                <span className="text-slate-700">&middot;</span>
                <span className="text-slate-400">SLO &le; {project.config.slo.defaultMaxDurationMs}ms</span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={handleScan}
            disabled={isScanning}
            className="btn btn-secondary text-xs disabled:opacity-50"
          >
            <Radar className={`h-3.5 w-3.5 text-slate-400 ${isScanning ? 'animate-spin' : ''}`} />
            {isScanning ? 'Scanning...' : 'Auto-Scan'}
          </button>

          <button
            onClick={handleAnalyze}
            disabled={isAnalyzing || endpoints.length === 0}
            className="btn btn-secondary text-xs disabled:opacity-50"
          >
            <Sparkles className={`h-3.5 w-3.5 text-slate-400 ${isAnalyzing ? 'animate-pulse' : ''}`} />
            {isAnalyzing ? 'Generating...' : 'Generate Scenarios'}
          </button>

          <button
            onClick={handleFullPipeline}
            disabled={isPipelineRunning || isScanning || isAnalyzing}
            title="Scan → Generate → Test in one run"
            className="btn btn-secondary text-xs disabled:opacity-50"
          >
            <Zap className="h-3.5 w-3.5 text-slate-400" />
            {isPipelineRunning ? 'Running...' : 'Full Pipeline'}
          </button>

          <Link
            href={`/projects/${projectId}/manual`}
            className="btn btn-secondary text-xs"
          >
            <Terminal className="h-3.5 w-3.5 text-slate-400" />
            Console
          </Link>

          <button
            type="button"
            onClick={() => setShowProjectSettings(true)}
            className="btn btn-secondary text-xs"
            title="Project Auth, Headers & Workspace Settings"
          >
            <Settings2 className="h-3.5 w-3.5 text-slate-400" />
            Settings
          </button>

          <div className="inline-flex items-center rounded-md border border-slate-700/70 bg-[#0F172A]/85">
            <select
              value={runScopeCategory}
              onChange={(e) => setRunScopeCategory(e.target.value as any)}
              aria-label="Test scope category"
              className="bg-transparent text-xs text-slate-300 px-2.5 py-1.5 border-r border-slate-700/70 focus:outline-none cursor-pointer"
            >
              <option value="all" className="bg-[#0B1221]/95">All Categories</option>
              <option value="happy" className="bg-[#0B1221]/95">Happy Only</option>
              <option value="validation" className="bg-[#0B1221]/95">Validation Only</option>
              <option value="security" className="bg-[#0B1221]/95">Security Only</option>
            </select>
            <button
              onClick={handleStartLiveTest}
              disabled={scenarios.length === 0}
              className="btn btn-primary text-xs rounded-l-none border-0 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Run Tests
            </button>
          </div>
        </div>
      </div>

      {/* NexusOps Bento Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bento-card glow-card-cyan px-5 py-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Endpoints</div>
          <div className="metric-number text-2xl mt-1">{endpoints.length}</div>
        </div>
        <div className="bento-card glow-card-cyan px-5 py-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Test Scenarios</div>
          <div className="metric-number text-2xl mt-1">{scenarios.length}</div>
        </div>
        <div className="bento-card glow-card-cyan px-5 py-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Business Flows</div>
          <div className="metric-number text-2xl mt-1">{flows.length}</div>
        </div>
        <div className="bento-card glow-card-emerald px-5 py-4">
          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400">Last Health Score</div>
          <div className="text-2xl font-mono font-extrabold mt-1 flex items-center gap-2">
            <span
              className={
                project.lastHealthScore !== null
                  ? project.lastHealthScore >= 85
                    ? 'text-emerald-400'
                    : project.lastHealthScore >= 70
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  : 'text-slate-500'
              }
            >
              {project.lastHealthScore !== null ? `${project.lastHealthScore}%` : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Spec Drift Alert Strip (Phase 4) */}
      {driftData?.latestDrift?.hasDrift && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            driftData.latestDrift.hasBreakingChanges
              ? 'border-amber-500/30 bg-amber-500/5 text-amber-200'
              : 'border-slate-700/70 bg-[#0F172A]/85 text-slate-300'
          }`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertTriangle
                className={`h-4 w-4 shrink-0 ${
                  driftData.latestDrift.hasBreakingChanges ? 'text-amber-400' : 'text-slate-400'
                }`}
              />
              <span className="font-medium">
                Spec Drift Detected:{' '}
                <span className="font-mono">
                  {driftData.latestDrift.summary?.breaking || 0} breaking,{' '}
                  {driftData.latestDrift.summary?.warnings || 0} warning,{' '}
                  {driftData.latestDrift.summary?.info || 0} added
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowDriftDetails((v) => !v)}
              className="btn btn-secondary text-[11px] py-1 px-2.5 shrink-0"
            >
              {showDriftDetails ? 'Hide Diff' : 'Inspect Changes'}
              {showDriftDetails ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
            </button>
          </div>
          {showDriftDetails && Array.isArray(driftData.latestDrift.changes) && (
            <div className="mt-3 pt-3 border-t border-slate-700/70 space-y-1.5 max-h-48 overflow-y-auto font-mono text-[11px]">
              {driftData.latestDrift.changes.map((c: any, idx: number) => (
                <div key={idx} className="flex items-start gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded uppercase text-[10px] font-semibold shrink-0 ${
                      c.severity === 'breaking'
                        ? 'bg-rose-500/15 text-rose-300'
                        : c.severity === 'warning'
                          ? 'bg-amber-500/15 text-amber-300'
                          : 'bg-sky-500/15 text-sky-300'
                    }`}
                  >
                    {c.severity}
                  </span>
                  <span className="text-slate-300">{c.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* NexusOps Cyber Pill Tab Bar */}
      <div className="glass-panel p-1.5 flex items-center gap-1.5 overflow-x-auto">
        {[
          { id: 'endpoints', label: 'Endpoints & Scenarios', count: `${endpoints.length} · ${scenarios.length}`, icon: Layers },
          { id: 'flows', label: 'Flows', count: flows.length, icon: Workflow },
          { id: 'runs', label: 'Test Runs', count: runs.length, icon: Activity },
          { id: 'reports', label: 'Reports', count: reports.length || runs.length, icon: FileText },
          { id: 'protocols', label: 'Protocols', count: 'WS · gRPC', icon: Plug },
          { id: 'load-testing', label: 'Load Testing', count: 'Perf', icon: Gauge },
          ...(SHOW_FRONTEND_GUIDE_TAB
            ? [{ id: 'frontend-guide', label: 'Frontend Guide', count: endpoints.length, icon: LayoutTemplate }]
            : []),
        ].map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`cyber-tab ${isActive ? 'active' : ''}`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              <span
                className={`text-[11px] font-mono px-1.5 py-0.5 rounded-md ${
                  isActive ? 'bg-sky-500/20 text-sky-300' : 'bg-slate-800/70 text-slate-400'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Active Tab View */}
      {activeTab === 'endpoints' && (
        <EndpointsTab
          projectId={projectId}
          baseUrl={project.baseUrl}
          endpoints={endpoints}
          scenarios={scenarios}
          runs={runs}
          isRefining={isRefining}
          refineFeedback={refineFeedback}
          probingEndpointId={probingEndpointId}
          testingEndpointId={testingEndpointId}
          runningSingleScenarioId={runningSingleScenarioId}
          onDismissRefineFeedback={() => setRefineFeedback(null)}
          onAutoRefine={handleAutoRefine}
          onSelectEndpoint={handleSelectEndpoint}
          onProbeEndpoint={handleProbeEndpoint}
          onTestEndpoint={handleTestEndpoint}
          onDeleteEndpoint={handleDeleteEndpoint}
          onAddScenario={handleOpenAddScenario}
          onEditScenario={handleOpenEditScenario}
          onDeleteScenario={handleDeleteScenario}
          onToggleScenario={handleToggleScenarioEnabled}
          onRunSingleScenario={handleRunSingleScenario}
          onOpenAddModal={() => setShowAddModal(true)}
        />
      )}

      {activeTab === 'flows' && (
        <FlowsTab
          flows={flows}
          runningFlowId={runningFlowId}
          onRunFlow={handleRunFlow}
          onAddFlow={handleOpenAddFlow}
          onEditFlow={handleOpenEditFlow}
          onDeleteFlow={handleDeleteFlow}
        />
      )}

      {activeTab === 'runs' && (
        <RunsTab
          projectId={projectId}
          baseUrl={project.baseUrl}
          runs={runs}
          endpoints={endpoints}
          scenarios={scenarios}
          onOpenCompare={handleOpenCompareModal}
        />
      )}

      {activeTab === 'reports' && (
        <ReportsTab
          projectId={projectId}
          baseUrl={project.baseUrl}
          runs={runs}
          reports={reports}
          onOpenCompare={handleOpenCompareModal}
        />
      )}

      {activeTab === 'protocols' && (
        <ProtocolsTab
          projectId={projectId}
          baseUrl={project.baseUrl}
          toast={toast}
          requestConfirm={(req) =>
            setConfirmState({
              open: true,
              title: req.title,
              message: req.message,
              confirmLabel: req.confirmLabel || 'Confirm',
              variant: req.variant || 'primary',
              onConfirm: () => {
                setConfirmState((prev) => ({ ...prev, open: false }));
                req.onConfirm();
              },
            })
          }
        />
      )}

      {activeTab === 'load-testing' && (
        <LoadTestingTab
          projectId={projectId}
          baseUrl={project.baseUrl}
          endpoints={endpoints}
          toast={toast}
          requestConfirm={(req) =>
            setConfirmState({
              open: true,
              title: req.title,
              message: req.message,
              confirmLabel: req.confirmLabel || 'Confirm',
              variant: req.variant || 'primary',
              onConfirm: () => {
                setConfirmState((prev) => ({ ...prev, open: false }));
                req.onConfirm();
              },
            })
          }
        />
      )}

      {SHOW_FRONTEND_GUIDE_TAB && activeTab === 'frontend-guide' && (
        <FrontendGuideTab
          projectId={projectId}
          runs={runs}
          endpointsCount={endpoints.length}
          toast={toast}
        />
      )}

      {/* Modals */}
      <ProjectSettingsModal
        open={showProjectSettings}
        project={project}
        saving={projectSaving}
        onSave={handleSaveProjectSettings}
        onRequestDelete={handleRequestDeleteProject}
        onClose={() => setShowProjectSettings(false)}
      />
      <LiveExecutionModal
        open={showLiveModal}
        liveStatus={liveStatus}
        liveRunId={liveRunId}
        liveProgress={liveProgress}
        liveTotal={liveTotal}
        livePassed={livePassed}
        liveFailed={liveFailed}
        liveHealthScore={liveHealthScore}
        liveErrorMessage={liveErrorMessage}
        liveEvents={liveEvents}
        isCancelling={isCancelling}
        onCancelRun={handleCancelLiveRun}
        onClose={() => {
          eventSourceRef.current?.close();
          setShowLiveModal(false);
          if (liveStatus === 'completed' || liveStatus === 'cancelled') {
            setActiveTab('runs');
          }
        }}
      />

      <EndpointInspectorModal
        projectId={projectId}
        baseUrl={project.baseUrl}
        selectedEndpoint={selectedEndpoint}
        detailedEndpoint={detailedEndpoint}
        loading={endpointLoading}
        scenarios={scenarios}
        isProbing={probingEndpointId === selectedEndpoint?.id}
        isTesting={testingEndpointId === selectedEndpoint?.id}
        onProbe={handleProbeEndpoint}
        onTest={handleTestEndpoint}
        onClose={() => setSelectedEndpoint(null)}
      />

      <AddEndpointModal
        open={showAddModal}
        method={newMethod}
        path={newPath}
        summary={newSummary}
        onChangeMethod={setNewMethod}
        onChangePath={setNewPath}
        onChangeSummary={setNewSummary}
        onSubmit={handleAddEndpoint}
        onClose={() => setShowAddModal(false)}
      />

      <CompareRunsModal
        open={showCompareModal}
        runs={runs}
        baseRunId={compareBaseRunId}
        targetRunId={compareTargetRunId}
        loading={compareLoading}
        error={compareError}
        diff={compareDiff}
        onChangeBase={setCompareBaseRunId}
        onChangeTarget={setCompareTargetRunId}
        onCompare={handleExecuteComparison}
        onClose={() => setShowCompareModal(false)}
      />

      <ScenarioEditorModal
        open={showScenarioModal}
        editing={Boolean(editingScenario)}
        projectId={projectId}
        endpointId={editingScenario?.endpointId || null}
        endpoints={endpoints}
        form={scenarioForm}
        personas={project.config?.personas || []}
        saving={scenarioSaving}
        error={scenarioError}
        onChange={setScenarioForm}
        onSave={handleSaveScenario}
        onClose={() => setShowScenarioModal(false)}
      />

      <FlowBuilderModal
        open={showFlowBuilder}
        projectId={projectId}
        initialMode={flowBuilderMode}
        editingFlow={editingFlow}
        endpoints={endpoints}
        scenarios={scenarios}
        personas={project.config?.personas || []}
        onSaved={async () => {
          toast('success', editingFlow ? 'Flow Updated' : 'Business Flow Saved', 'Ready to execute.');
          await loadData();
        }}
        onClose={() => setShowFlowBuilder(false)}
      />

      <SingleScenarioResultModal
        open={showSingleResultModal}
        result={singleScenarioResult}
        onClose={() => setShowSingleResultModal(false)}
      />

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        variant={confirmState.variant}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((prev) => ({ ...prev, open: false }))}
      />

      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
