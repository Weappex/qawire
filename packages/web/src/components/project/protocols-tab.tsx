'use client';

import { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import {
  Plug,
  Cpu,
  Play,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownLeft,
  Radio,
  Search,
  Clock,
  Shield,
  ChevronRight,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Layers,
} from 'lucide-react';
import { api } from '@/lib/api';
import type { ToastType } from '@/components/ui/toast';

interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  variant?: 'danger' | 'primary';
  onConfirm: () => void;
}

interface ProtocolsTabProps {
  projectId: string;
  baseUrl: string;
  toast: (type: ToastType, title: string, description?: string) => void;
  requestConfirm: (req: ConfirmRequest) => void;
}

interface WsStepDraft {
  action: 'send' | 'expect' | 'ping' | 'wait' | 'disconnect';
  name: string;
  payloadText: string;
  timeoutMs: number;
  waitMs: number;
  assertions: Array<{
    path: string;
    operator: 'exists' | 'equals' | 'contains' | 'regex' | 'expression' | 'json_type';
    expected: string;
    expression: string;
  }>;
  captureText: string;
}

function defaultWsSteps(): WsStepDraft[] {
  return [
    {
      action: 'send',
      name: 'Send ping payload',
      payloadText: JSON.stringify({ event: 'ping', ts: '{{TIMESTAMP}}' }, null, 2),
      timeoutMs: 5000,
      waitMs: 250,
      assertions: [],
      captureText: '',
    },
    {
      action: 'expect',
      name: 'Expect echo / ack',
      payloadText: '',
      timeoutMs: 5000,
      waitMs: 250,
      assertions: [{ path: '$', operator: 'exists', expected: '', expression: '' }],
      captureText: '',
    },
  ];
}

function toDefaultWsUrl(baseUrl: string): string {
  try {
    const u = new URL(baseUrl);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${u.origin}/ws`;
  } catch {
    return 'ws://localhost:8080/ws';
  }
}

function getGrpcCallTypeBadgeClass(callType: string): string {
  switch (callType) {
    case 'unary':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'server_stream':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    case 'client_stream':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'bidi_stream':
      return 'bg-violet-500/15 text-violet-300 border-violet-500/30';
    default:
      return 'bg-slate-800 text-slate-300 border-white/10';
  }
}

function getGrpcCallTypeShortLabel(callType: string): string {
  switch (callType) {
    case 'unary':
      return 'UNARY';
    case 'server_stream':
      return 'SERVER';
    case 'client_stream':
      return 'CLIENT';
    case 'bidi_stream':
      return 'BIDI';
    default:
      return String(callType || 'RPC').toUpperCase();
  }
}

export function ProtocolsTab({ projectId, baseUrl, toast, requestConfirm }: ProtocolsTabProps) {
  const [subMode, setSubMode] = useState<'websocket' | 'grpc'>('websocket');
  const [savedTests, setSavedTests] = useState<any[]>([]);
  const [recentRuns, setRecentRuns] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [canUseProtocols, setCanUseProtocols] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    api
      .getLicense()
      .then((lic) => {
        if (!mounted) return;
        setCanUseProtocols(Boolean(lic?.features?.protocols_studio));
      })
      .catch(() => {
        if (!mounted) return;
        setCanUseProtocols(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // ── WebSocket Studio State ──
  const [selectedWsId, setSelectedWsId] = useState<string | null>(null);
  const [wsName, setWsName] = useState('WebSocket Smoke Check');
  const [wsUrl, setWsUrl] = useState(() => toDefaultWsUrl(baseUrl));
  const [wsHeadersText, setWsHeadersText] = useState('{}');
  const [wsVariablesText, setWsVariablesText] = useState('{}');
  const [wsSubprotocols, setWsSubprotocols] = useState('');
  const [wsFraming, setWsFraming] = useState<'raw' | 'signalr'>('raw');
  const [wsInsecureTls, setWsInsecureTls] = useState(true);
  const [wsSteps, setWsSteps] = useState<WsStepDraft[]>(defaultWsSteps);
  const [wsRunning, setWsRunning] = useState(false);
  const [wsSaving, setWsSaving] = useState(false);
  const [wsResult, setWsResult] = useState<any | null>(null);
  const [wsHubs, setWsHubs] = useState<any[]>([]);
  const [wsCatalogMeta, setWsCatalogMeta] = useState<{ lastDiscoveredAt: string; source: string } | null>(null);
  const [showWsDiscovery, setShowWsDiscovery] = useState(false);
  const [wsDiscoverCodebase, setWsDiscoverCodebase] = useState('');
  const [wsDiscoverSnippet, setWsDiscoverSnippet] = useState('');
  const [wsDiscovering, setWsDiscovering] = useState(false);
  const [wsGeneratingAi, setWsGeneratingAi] = useState(false);
  const [collapsedWsHubs, setCollapsedWsHubs] = useState<Record<string, boolean>>({});
  const [grpcGeneratingAi, setGrpcGeneratingAi] = useState(false);

  // ── gRPC Explorer State ──
  const [selectedGrpcId, setSelectedGrpcId] = useState<string | null>(null);
  const [grpcName, setGrpcName] = useState('gRPC Method Check');
  const [grpcTarget, setGrpcTarget] = useState('127.0.0.1:50051');
  const [grpcTls, setGrpcTls] = useState(false);
  const [grpcInsecureTls, setGrpcInsecureTls] = useState(true);
  const [grpcDiscoverMode, setGrpcDiscoverMode] = useState<'proto' | 'reflection'>('proto');
  const [grpcProtoContent, setGrpcProtoContent] = useState(
    `syntax = "proto3";\npackage demo;\n\nservice Greeter {\n  rpc SayHello (HelloRequest) returns (HelloReply);\n}\n\nmessage HelloRequest {\n  string name = 1;\n}\n\nmessage HelloReply {\n  string message = 1;\n}`
  );
  const [grpcServices, setGrpcServices] = useState<any[]>([]);
  const [grpcCatalogMeta, setGrpcCatalogMeta] = useState<{
    lastInspectedAt: string;
    discoverMode: 'reflection' | 'proto';
    target: string;
  } | null>(null);
  const [showGrpcDiscoveryPanel, setShowGrpcDiscoveryPanel] = useState(true);
  const [grpcTreeSearch, setGrpcTreeSearch] = useState('');
  const [grpcCallTypeFilter, setGrpcCallTypeFilter] = useState<
    'ALL' | 'unary' | 'server_stream' | 'client_stream' | 'bidi_stream'
  >('ALL');
  const [collapsedGrpcServices, setCollapsedGrpcServices] = useState<Record<string, boolean>>({});
  const hydratedCatalogRef = useRef(false);
  const [grpcInspecting, setGrpcInspecting] = useState(false);
  const [grpcService, setGrpcService] = useState('demo.Greeter');
  const grpcServiceRef = useRef(grpcService);
  grpcServiceRef.current = grpcService;
  const [grpcMethod, setGrpcMethod] = useState('SayHello');
  const [grpcCallType, setGrpcCallType] = useState<'unary' | 'server_stream' | 'client_stream' | 'bidi_stream'>('unary');
  const [grpcMetadataText, setGrpcMetadataText] = useState('{}');
  const [grpcRequestText, setGrpcRequestText] = useState('{\n  "name": "Qawire"\n}');
  const [grpcExpectedCode, setGrpcExpectedCode] = useState(0);
  const [grpcAssertions, setGrpcAssertions] = useState<
    Array<{ path: string; operator: 'exists' | 'equals' | 'contains' | 'regex' | 'expression' | 'json_type'; expected: string; expression: string }>
  >([]);
  const [grpcRunning, setGrpcRunning] = useState(false);
  const [grpcSaving, setGrpcSaving] = useState(false);
  const [grpcResult, setGrpcResult] = useState<any | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [tests, runs, catalog, wsCat] = await Promise.all([
        api.getProtocolTests(projectId),
        api.getProtocolRuns(projectId),
        api.getGrpcCatalog(projectId).catch(() => null),
        api.getWsCatalog(projectId).catch(() => null),
      ]);
      setSavedTests(tests || []);
      setRecentRuns(runs || []);

      if (wsCat && Array.isArray(wsCat.hubs)) {
        setWsHubs(wsCat.hubs);
        setWsCatalogMeta({
          lastDiscoveredAt: wsCat.lastDiscoveredAt,
          source: wsCat.source || 'manual',
        });
      }

      if (!hydratedCatalogRef.current && catalog && Array.isArray(catalog.services) && catalog.services.length > 0) {
        hydratedCatalogRef.current = true;
        setGrpcServices(catalog.services);
        setGrpcCatalogMeta({
          lastInspectedAt: catalog.lastInspectedAt,
          discoverMode: catalog.discoverMode || 'reflection',
          target: catalog.target || '',
        });
        setGrpcDiscoverMode(catalog.discoverMode || 'reflection');
        if (catalog.target) setGrpcTarget(catalog.target);
        setGrpcTls(Boolean(catalog.tls));
        setGrpcInsecureTls(catalog.insecureSkipVerify !== undefined ? Boolean(catalog.insecureSkipVerify) : true);
        if (catalog.protoContent) setGrpcProtoContent(catalog.protoContent);
        setShowGrpcDiscoveryPanel(false);

        const firstSvc = catalog.services[0];
        const firstMethod = firstSvc?.methods?.[0];
        if (firstMethod && grpcServiceRef.current === 'demo.Greeter') {
          setGrpcService(firstSvc.fullName);
          setGrpcMethod(firstMethod.name);
          setGrpcCallType(firstMethod.callType);
          setGrpcRequestText(
            firstMethod.callType === 'client_stream' || firstMethod.callType === 'bidi_stream'
              ? JSON.stringify([firstMethod.sampleRequest], null, 2)
              : JSON.stringify(firstMethod.sampleRequest, null, 2)
          );
        }
      }
    } catch (err: any) {
      toast('error', 'Failed to load protocol tests', err?.message);
    } finally {
      setLoading(false);
    }
  }, [projectId, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ── WebSocket Helpers ──
  const buildWsSpecPayload = () => {
    let headers: Record<string, string> = {};
    let variables: Record<string, any> = {};
    try {
      headers = wsHeadersText.trim() ? JSON.parse(wsHeadersText) : {};
    } catch {
      throw new Error('WebSocket Headers must be valid JSON');
    }
    try {
      variables = wsVariablesText.trim() ? JSON.parse(wsVariablesText) : {};
    } catch {
      throw new Error('WebSocket Variables must be valid JSON');
    }

    const steps = wsSteps.map((s) => {
      let payload: any = undefined;
      if (s.action === 'send' && s.payloadText.trim()) {
        try {
          payload = JSON.parse(s.payloadText);
        } catch {
          payload = s.payloadText;
        }
      }
      let capture: Record<string, string> | undefined;
      if (s.captureText.trim()) {
        capture = JSON.parse(s.captureText);
      }
      const assertions = s.assertions
        .filter((a) => a.operator === 'expression' ? a.expression.trim() : true)
        .map((a) => ({
          path: a.path || '$',
          operator: a.operator,
          ...(a.operator === 'expression'
            ? { expression: a.expression }
            : a.expected !== ''
              ? { expected: tryParsePrimitive(a.expected) }
              : {}),
        }));

      return {
        action: s.action,
        name: s.name || undefined,
        ...(s.action === 'send' ? { payload } : {}),
        ...(s.action === 'expect' || s.action === 'ping' ? { timeoutMs: Number(s.timeoutMs) || 5000 } : {}),
        ...(s.action === 'wait' ? { waitMs: Number(s.waitMs) || 250 } : {}),
        ...(assertions.length > 0 ? { assertions } : {}),
        ...(capture ? { capture } : {}),
      };
    });

    const trimmedUrl = wsUrl.trim();
    const isWssOrRelative = trimmedUrl.toLowerCase().startsWith('wss://') || trimmedUrl.startsWith('/');
    return {
      url: trimmedUrl,
      headers,
      variables,
      framing: wsFraming,
      insecureSkipVerify: isWssOrRelative ? wsInsecureTls : false,
      ...(wsSubprotocols.trim()
        ? { subprotocols: wsSubprotocols.split(',').map((x) => x.trim()).filter(Boolean) }
        : {}),
      steps,
    };
  };

  const handleLoadSavedWs = (test: any) => {
    setSelectedWsId(test.id);
    setWsName(test.name);
    const spec = test.spec || {};
    setWsUrl(spec.url || '');
    setWsHeadersText(JSON.stringify(spec.headers || {}, null, 2));
    setWsVariablesText(JSON.stringify(spec.variables || {}, null, 2));
    setWsSubprotocols((spec.subprotocols || []).join(', '));
    setWsFraming(spec.framing === 'signalr' ? 'signalr' : 'raw');
    setWsInsecureTls(spec.insecureSkipVerify !== undefined ? Boolean(spec.insecureSkipVerify) : true);
    setWsSteps(
      (spec.steps || []).map((st: any) => ({
        action: st.action || 'send',
        name: st.name || '',
        payloadText:
          st.payload === undefined
            ? ''
            : typeof st.payload === 'string'
              ? st.payload
              : JSON.stringify(st.payload, null, 2),
        timeoutMs: st.timeoutMs || 5000,
        waitMs: st.waitMs || 250,
        assertions: (st.assertions || []).map((a: any) => ({
          path: a.path || '$',
          operator: a.operator || 'exists',
          expected: a.expected !== undefined ? (typeof a.expected === 'string' ? a.expected : JSON.stringify(a.expected)) : '',
          expression: a.expression || '',
        })),
        captureText: st.capture ? JSON.stringify(st.capture) : '',
      }))
    );
  };

  const handleSaveWs = async () => {
    setWsSaving(true);
    try {
      const spec = buildWsSpecPayload();
      if (selectedWsId) {
        const updated = await api.updateProtocolTest(projectId, selectedWsId, {
          name: wsName.trim() || 'WebSocket Test',
          spec,
        });
        toast('success', 'WebSocket test updated', updated.name);
      } else {
        const created = await api.createProtocolTest(projectId, {
          protocol: 'websocket',
          name: wsName.trim() || 'WebSocket Test',
          spec,
        });
        setSelectedWsId(created.id);
        toast('success', 'WebSocket test saved', created.name);
      }
      await loadData();
    } catch (err: any) {
      toast('error', 'Failed to save WebSocket test', err?.message);
    } finally {
      setWsSaving(false);
    }
  };

  const handleRunWs = async () => {
    setWsRunning(true);
    try {
      const spec = buildWsSpecPayload();
      const res = await api.runWebSocketTest(projectId, { spec });
      setWsResult(res.result);
      await loadData();
      toast(
        res.result.status === 'passed' ? 'success' : 'error',
        `WebSocket Run ${res.result.status.toUpperCase()}`,
        `${res.result.assertionsPassed} passed · ${res.result.assertionsFailed} failed (${res.result.durationMs}ms)`
      );
    } catch (err: any) {
      toast('error', 'WebSocket run failed', err?.message);
    } finally {
      setWsRunning(false);
    }
  };

  const applyHubMethodToStudio = (hub: any, method?: any) => {
    setSelectedWsId(null);
    setWsFraming(hub.framing === 'signalr' ? 'signalr' : 'raw');
    let nextUrl = hub.route || '/ws';
    try {
      const u = new URL(baseUrl);
      u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
      nextUrl = `${u.origin}${hub.route.startsWith('/') ? hub.route : `/${hub.route}`}`;
    } catch {
      nextUrl = `wss://localhost:7265${hub.route.startsWith('/') ? hub.route : `/${hub.route}`}`;
    }
    setWsUrl(nextUrl);
    setWsInsecureTls(nextUrl.startsWith('wss://localhost') || nextUrl.startsWith('wss://127.0.0.1'));
    setWsName(method ? `${hub.name}.${method.name}` : `${hub.name} Smoke`);

    if (hub.framing === 'signalr') {
      const steps: WsStepDraft[] = [
        {
          action: 'send',
          name: 'SignalR Handshake',
          payloadText: JSON.stringify({ protocol: 'json', version: 1 }),
          timeoutMs: 5000,
          waitMs: 250,
          assertions: [],
          captureText: '',
        },
        {
          action: 'expect',
          name: 'Handshake Ack',
          payloadText: '',
          timeoutMs: 5000,
          waitMs: 250,
          assertions: [{ path: '$', operator: 'exists', expected: '', expression: '' }],
          captureText: '',
        },
      ];
      const targets = method ? [method] : (hub.methods || []).slice(0, 2);
      targets.forEach((m: any, idx: number) => {
        steps.push({
          action: 'send',
          name: `Invoke ${m.name}`,
          payloadText: JSON.stringify(
            {
              type: 1,
              invocationId: String(idx + 1),
              target: m.name,
              arguments: m.sampleArguments || [],
            },
            null,
            2
          ),
          timeoutMs: 5000,
          waitMs: 250,
          assertions: [],
          captureText: '',
        });
        steps.push({
          action: 'expect',
          name: `Completion ${m.name} (type=3)`,
          payloadText: '',
          timeoutMs: 5000,
          waitMs: 250,
          assertions: [{ path: '$.type', operator: 'equals', expected: '3', expression: '' }],
          captureText: '',
        });
      });
      setWsSteps(steps);
    }
  };

  const handleDiscoverWsHubs = async () => {
    setWsDiscovering(true);
    try {
      const res = await api.discoverProtocols(projectId, {
        ...(wsDiscoverCodebase.trim() ? { codebasePath: wsDiscoverCodebase.trim() } : {}),
        ...(wsDiscoverSnippet.trim() ? { hubSourceCode: wsDiscoverSnippet.trim() } : {}),
        probeGrpcReflection: false,
      });
      const hubs = res.websocket?.hubs || [];
      setWsHubs(hubs);
      if (res.websocket) {
        setWsCatalogMeta({
          lastDiscoveredAt: res.websocket.lastDiscoveredAt,
          source: res.websocket.source || 'snippet',
        });
      }
      if (hubs.length > 0) {
        setShowWsDiscovery(false);
        applyHubMethodToStudio(hubs[0], hubs[0].methods?.[0]);
      }
      toast('success', 'WebSocket / SignalR Discovery Complete', `Discovered ${res.discoveredWsHubsCount || hubs.length} hub(s)`);
    } catch (err: any) {
      toast('error', 'Hub discovery failed', err?.message);
    } finally {
      setWsDiscovering(false);
    }
  };

  const handleAiGenerateProtocolTests = async (protocol: 'websocket' | 'grpc', hubName?: string) => {
    if (protocol === 'websocket') setWsGeneratingAi(true);
    else setGrpcGeneratingAi(true);
    try {
      const res = await api.generateProtocolTests(projectId, {
        protocol,
        ...(protocol === 'websocket'
          ? {
              hubName,
              ...(wsDiscoverSnippet.trim() ? { sourceCode: wsDiscoverSnippet.trim() } : {}),
            }
          : { serviceName: grpcService }),
        useAi: true,
        saveTests: true,
      });
      await loadData();
      toast(
        'success',
        `${protocol.toUpperCase()} Tests Generated (${res.generationMode})`,
        `Saved ${res.savedCount} new test(s) into Saved Specs`
      );
    } catch (err: any) {
      toast('error', 'AI generation failed', err?.message);
    } finally {
      if (protocol === 'websocket') setWsGeneratingAi(false);
      else setGrpcGeneratingAi(false);
    }
  };

  // ── gRPC Helpers ──
  const handleInspectGrpc = async () => {
    setGrpcInspecting(true);
    try {
      const payload =
        grpcDiscoverMode === 'reflection'
          ? {
              useReflection: true,
              target: grpcTarget.trim(),
              tls: grpcTls,
              insecureSkipVerify: grpcTls ? grpcInsecureTls : false,
              metadata: grpcMetadataText.trim() ? JSON.parse(grpcMetadataText) : {},
            }
          : { protoContent: grpcProtoContent };

      const res = await api.inspectGrpcServices(projectId, payload);
      const services = res.services || [];
      hydratedCatalogRef.current = true;
      setGrpcServices(services);
      setGrpcCatalogMeta({
        lastInspectedAt: res.catalog?.lastInspectedAt || new Date().toISOString(),
        discoverMode: res.catalog?.discoverMode || grpcDiscoverMode,
        target: res.catalog?.target || (grpcDiscoverMode === 'reflection' ? grpcTarget.trim() : ''),
      });
      if (services.length > 0) {
        setShowGrpcDiscoveryPanel(false);
      }
      if (services.length > 0 && services[0].methods?.length > 0) {
        const m = services[0].methods[0];
        setGrpcService(services[0].fullName);
        setGrpcMethod(m.name);
        setGrpcCallType(m.callType);
        setGrpcRequestText(
          m.callType === 'client_stream' || m.callType === 'bidi_stream'
            ? JSON.stringify([m.sampleRequest], null, 2)
            : JSON.stringify(m.sampleRequest, null, 2)
        );
      }
      toast('success', 'gRPC Schema Loaded', `Discovered ${services.length} service(s)`);
    } catch (err: any) {
      toast('error', 'Failed to inspect gRPC services', err?.message);
    } finally {
      setGrpcInspecting(false);
    }
  };

  const buildGrpcSpecPayload = () => {
    let metadata: Record<string, string> = {};
    let parsedReq: any = {};
    try {
      metadata = grpcMetadataText.trim() ? JSON.parse(grpcMetadataText) : {};
    } catch {
      throw new Error('gRPC Metadata must be valid JSON');
    }
    try {
      parsedReq = grpcRequestText.trim() ? JSON.parse(grpcRequestText) : {};
    } catch {
      throw new Error('gRPC Request payload must be valid JSON');
    }

    const isClientStreaming = grpcCallType === 'client_stream' || grpcCallType === 'bidi_stream';
    const assertions = grpcAssertions
      .filter((a) => (a.operator === 'expression' ? a.expression.trim() : true))
      .map((a) => ({
        path: a.path || '$',
        operator: a.operator,
        ...(a.operator === 'expression'
          ? { expression: a.expression }
          : a.expected !== ''
            ? { expected: tryParsePrimitive(a.expected) }
            : {}),
      }));

    return {
      target: grpcTarget.trim(),
      service: grpcService.trim(),
      method: grpcMethod.trim(),
      callType: grpcCallType,
      ...(grpcDiscoverMode === 'reflection' ? { useReflection: true } : { protoContent: grpcProtoContent }),
      tls: grpcTls,
      insecureSkipVerify: grpcTls ? grpcInsecureTls : false,
      metadata,
      expectedCode: Number(grpcExpectedCode) || 0,
      ...(isClientStreaming
        ? { requests: Array.isArray(parsedReq) ? parsedReq : [parsedReq] }
        : { request: Array.isArray(parsedReq) ? parsedReq[0] || {} : parsedReq }),
      ...(assertions.length > 0 ? { assertions } : {}),
    };
  };

  const handleLoadSavedGrpc = (test: any) => {
    setSelectedGrpcId(test.id);
    setGrpcName(test.name);
    const spec = test.spec || {};
    setGrpcTarget(spec.target || '');
    setGrpcService(spec.service || '');
    setGrpcMethod(spec.method || '');
    setGrpcCallType(spec.callType || 'unary');
    setGrpcTls(Boolean(spec.tls));
    setGrpcInsecureTls(spec.insecureSkipVerify !== undefined ? Boolean(spec.insecureSkipVerify) : true);
    if (spec.protoContent) {
      setGrpcDiscoverMode('proto');
      setGrpcProtoContent(spec.protoContent);
    } else if (spec.useReflection) {
      setGrpcDiscoverMode('reflection');
    }
    setGrpcMetadataText(JSON.stringify(spec.metadata || {}, null, 2));
    setGrpcExpectedCode(spec.expectedCode ?? 0);
    setGrpcRequestText(
      JSON.stringify(spec.requests || spec.request || {}, null, 2)
    );
    setGrpcAssertions(
      (spec.assertions || []).map((a: any) => ({
        path: a.path || '$',
        operator: a.operator || 'exists',
        expected: a.expected !== undefined ? (typeof a.expected === 'string' ? a.expected : JSON.stringify(a.expected)) : '',
        expression: a.expression || '',
      }))
    );
  };

  const handleSaveGrpc = async () => {
    setGrpcSaving(true);
    try {
      const spec = buildGrpcSpecPayload();
      if (selectedGrpcId) {
        const updated = await api.updateProtocolTest(projectId, selectedGrpcId, {
          name: grpcName.trim() || 'gRPC Test',
          spec,
        });
        toast('success', 'gRPC test updated', updated.name);
      } else {
        const created = await api.createProtocolTest(projectId, {
          protocol: 'grpc',
          name: grpcName.trim() || 'gRPC Test',
          spec,
        });
        setSelectedGrpcId(created.id);
        toast('success', 'gRPC test saved', created.name);
      }
      await loadData();
    } catch (err: any) {
      toast('error', 'Failed to save gRPC test', err?.message);
    } finally {
      setGrpcSaving(false);
    }
  };

  const handleRunGrpc = async () => {
    setGrpcRunning(true);
    try {
      const spec = buildGrpcSpecPayload();
      const res = await api.runGrpcTest(projectId, { spec });
      setGrpcResult(res.result);
      await loadData();
      toast(
        res.result.status === 'passed' ? 'success' : 'error',
        `gRPC ${res.result.grpcCodeName} (${res.result.status.toUpperCase()})`,
        `${res.result.messageCount} msg(s) · ${res.result.durationMs}ms`
      );
    } catch (err: any) {
      toast('error', 'gRPC run failed', err?.message);
    } finally {
      setGrpcRunning(false);
    }
  };

  const handleDeleteTest = (test: any) => {
    requestConfirm({
      title: `Delete ${test.protocol.toUpperCase()} Test`,
      message: `Delete saved test "${test.name}" and its execution runs?`,
      confirmLabel: 'Delete Test',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await api.deleteProtocolTest(projectId, test.id);
          if (selectedWsId === test.id) setSelectedWsId(null);
          if (selectedGrpcId === test.id) setSelectedGrpcId(null);
          await loadData();
          toast('success', 'Protocol test deleted');
        } catch (err: any) {
          toast('error', 'Delete failed', err?.message);
        }
      },
    });
  };

  const wsTests = savedTests.filter((t) => t.protocol === 'websocket');
  const grpcTests = savedTests.filter((t) => t.protocol === 'grpc');

  const lastMethodStatus = useMemo(() => {
    const map = new Map<string, 'passed' | 'failed' | 'error'>();
    for (const run of recentRuns) {
      if (run.protocol !== 'grpc') continue;
      const svc = run.summary?.service;
      const m = run.summary?.method;
      if (svc && m) {
        const key = `${svc}.${m}`;
        if (!map.has(key)) map.set(key, run.status);
      }
    }
    return map;
  }, [recentRuns]);

  const filteredGrpcServices = useMemo(() => {
    const q = grpcTreeSearch.trim().toLowerCase();
    return grpcServices
      .map((svc) => {
        const serviceMatches =
          !q ||
          String(svc.name || '').toLowerCase().includes(q) ||
          String(svc.fullName || '').toLowerCase().includes(q) ||
          String(svc.packageName || '').toLowerCase().includes(q);
        const methods = (svc.methods || []).filter((m: any) => {
          const typeMatch = grpcCallTypeFilter === 'ALL' || m.callType === grpcCallTypeFilter;
          if (!typeMatch) return false;
          if (!q || serviceMatches) return true;
          return (
            String(m.name || '').toLowerCase().includes(q) ||
            String(m.requestType || '').toLowerCase().includes(q) ||
            String(m.responseType || '').toLowerCase().includes(q)
          );
        });
        return { ...svc, methods };
      })
      .filter((svc) => svc.methods.length > 0);
  }, [grpcServices, grpcTreeSearch, grpcCallTypeFilter]);

  const totalFilteredMethods = useMemo(
    () => filteredGrpcServices.reduce((sum, s) => sum + (s.methods?.length || 0), 0),
    [filteredGrpcServices]
  );

  return (
    <div className="space-y-5">
      {canUseProtocols === false && (
        <div className="p-3.5 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-amber-200">
            <span className="font-semibold">Lifetime / Pro Feature:</span> gRPC &amp; WebSocket/SignalR Studio requires Qawire Lifetime (one-time), Pro Monthly/Annual (All-Access), or a free 14-day Trial.
          </div>
          <a href="/settings#license" className="btn btn-primary text-xs shrink-0">
            Upgrade / Start Trial
          </a>
        </div>
      )}
      {/* Sub-mode Switcher + Summary Strip */}
      <div className="glass-panel p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setSubMode('websocket')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition ${
              subMode === 'websocket'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>WebSocket Studio</span>
            <span className="font-mono text-[11px] px-1.5 py-0.2 rounded bg-slate-900/80 text-slate-300">
              {wsTests.length}
            </span>
          </button>
          <button
            onClick={() => setSubMode('grpc')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-2 transition ${
              subMode === 'grpc'
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/40'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>gRPC Explorer</span>
            <span className="font-mono text-[11px] px-1.5 py-0.2 rounded bg-slate-900/80 text-slate-300">
              {grpcTests.length}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span className="font-mono">
            Recent Runs: <strong className="text-slate-200">{recentRuns.length}</strong>
          </span>
        </div>
      </div>

      {/* ════════ WEBSOCKET STUDIO ════════ */}
      {subMode === 'websocket' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Discovered Hubs Tree + Saved Tests + Composer */}
          <div className="lg:col-span-6 space-y-4">
            {/* Discovered SignalR / WebSocket Hubs Tree */}
            <div className="glass-panel p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-300 font-semibold truncate">
                  Hubs &amp; Gateways ({wsHubs.length})
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleAiGenerateProtocolTests('websocket', wsHubs[0]?.name)}
                    disabled={wsGeneratingAi || (wsHubs.length === 0 && !wsDiscoverSnippet.trim())}
                    title="Auto-generate WebSocket/SignalR test specs via AI (falls back cleanly if LLM unconfigured)"
                    className="text-[10px] font-mono text-amber-200 hover:text-white inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 disabled:opacity-40"
                  >
                    <Sparkles className="h-3 w-3" />
                    {wsGeneratingAi ? 'Generating...' : 'AI Generate Tests'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowWsDiscovery((prev) => !prev)}
                    className={`text-[10px] font-mono inline-flex items-center gap-1 px-2 py-1 rounded border transition ${
                      showWsDiscovery
                        ? 'bg-slate-800 text-sky-200 border-sky-400/40'
                        : 'bg-white/[0.03] text-slate-300 hover:text-white border-white/[0.08]'
                    }`}
                  >
                    <Search className="h-3 w-3" />
                    Discover Hubs
                  </button>
                </div>
              </div>

              {wsCatalogMeta && (
                <div className="flex items-center justify-between px-2.5 py-1 rounded bg-slate-950/70 border border-white/[0.06] text-[10px] font-mono text-slate-400">
                  <span>Source: {wsCatalogMeta.source}</span>
                  <span>Synced {new Date(wsCatalogMeta.lastDiscoveredAt).toLocaleTimeString()}</span>
                </div>
              )}

              {(showWsDiscovery || wsHubs.length === 0) && (
                <div className="p-3 rounded-lg bg-slate-950/60 border border-white/10 space-y-2">
                  <div>
                    <label className="block text-[10px] font-mono text-slate-400 mb-1">
                      Optional Codebase Path (scans .cs SignalR Hubs, NestJS, FastAPI)
                    </label>
                    <input
                      value={wsDiscoverCodebase}
                      onChange={(e) => setWsDiscoverCodebase(e.target.value)}
                      placeholder="/path/to/backend/src"
                      className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-white/10 text-xs font-mono text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-mono text-slate-400 mb-1">
                      Or Paste SignalR / Hub Code Snippet (e.g. MapHub + Hub class)
                    </label>
                    <textarea
                      rows={4}
                      value={wsDiscoverSnippet}
                      onChange={(e) => setWsDiscoverSnippet(e.target.value)}
                      placeholder='app.MapHub<ChatHub>("/hubs/chat");&#10;public class ChatHub : Hub { ... }'
                      className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-slate-200"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleDiscoverWsHubs}
                    disabled={wsDiscovering || (!wsDiscoverCodebase.trim() && !wsDiscoverSnippet.trim())}
                    className="w-full py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {wsDiscovering ? 'Scanning Hubs...' : 'Discover & Save Hub Tree'}
                  </button>
                </div>
              )}

              {wsHubs.length > 0 && (
                <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
                  {wsHubs.map((hub) => {
                    const isCollapsed = Boolean(collapsedWsHubs[hub.name]);
                    return (
                      <div key={hub.name} className="rounded-lg border border-white/[0.06] bg-black/20 overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedWsHubs((prev) => ({ ...prev, [hub.name]: !prev[hub.name] }))
                          }
                          className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03]"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isCollapsed ? (
                              <ChevronRight className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                            )}
                            <span className="text-xs font-semibold text-slate-200 truncate">{hub.name}</span>
                            <span className="text-[10px] font-mono text-sky-300 truncate">{hub.route}</span>
                          </div>
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[9px] font-mono uppercase shrink-0">
                            {hub.kind} · {hub.methods?.length || 0}
                          </span>
                        </button>
                        {!isCollapsed && Array.isArray(hub.methods) && hub.methods.length > 0 && (
                          <div className="divide-y divide-white/[0.04] border-t border-white/[0.05]">
                            {hub.methods.map((m: any) => (
                              <button
                                key={m.name}
                                type="button"
                                onClick={() => applyHubMethodToStudio(hub, m)}
                                className="w-full px-3 py-1.5 text-left flex items-center justify-between gap-2 hover:bg-white/[0.04]"
                              >
                                <span className="text-[11px] font-mono font-semibold text-slate-200 truncate">
                                  {m.name}
                                  <span className="text-slate-500 font-normal">
                                    ({(m.parameters || []).map((p: any) => `${p.type} ${p.name}`).join(', ')})
                                  </span>
                                </span>
                                <span className="text-[10px] font-mono text-sky-400 shrink-0">Load →</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="glass-panel p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Plug className="h-4 w-4 text-sky-400" />
                  Saved WebSocket Specs
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedWsId(null);
                      setWsName('SignalR Hub Smoke');
                      setWsFraming('signalr');
                      setWsInsecureTls(true);
                      if (!wsUrl.includes('/hubs/')) {
                        setWsUrl(toDefaultWsUrl(baseUrl).replace(/\/ws$/, '/hubs/chat'));
                      }
                      setWsSteps([
                        {
                          action: 'send',
                          name: 'SignalR Handshake',
                          payloadText: JSON.stringify({ protocol: 'json', version: 1 }),
                          timeoutMs: 5000,
                          waitMs: 250,
                          assertions: [],
                          captureText: '',
                        },
                        {
                          action: 'expect',
                          name: 'Handshake Ack',
                          payloadText: '',
                          timeoutMs: 5000,
                          waitMs: 250,
                          assertions: [{ path: '$', operator: 'exists', expected: '', expression: '' }],
                          captureText: '',
                        },
                        {
                          action: 'send',
                          name: 'Invoke Hub Method',
                          payloadText: JSON.stringify(
                            {
                              type: 1,
                              invocationId: '1',
                              target: 'JoinSession',
                              arguments: ['test-session-1'],
                            },
                            null,
                            2
                          ),
                          timeoutMs: 5000,
                          waitMs: 250,
                          assertions: [],
                          captureText: '',
                        },
                        {
                          action: 'expect',
                          name: 'Completion (type=3)',
                          payloadText: '',
                          timeoutMs: 5000,
                          waitMs: 250,
                          assertions: [{ path: '$.type', operator: 'equals', expected: '3', expression: '' }],
                          captureText: '',
                        },
                      ]);
                    }}
                    className="text-xs px-2.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-200 font-medium"
                  >
                    SignalR Preset
                  </button>
                  <button
                    onClick={() => {
                      setSelectedWsId(null);
                      setWsName('New WebSocket Test');
                      setWsFraming('raw');
                      setWsUrl(toDefaultWsUrl(baseUrl));
                      setWsSteps(defaultWsSteps());
                    }}
                    className="text-xs px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-sky-300 flex items-center gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" /> New Spec
                  </button>
                </div>
              </div>

              {loading ? (
                <p className="text-xs text-slate-400">Loading specs...</p>
              ) : wsTests.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No saved WebSocket specs yet. Configure steps below and save or run directly.
                </p>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {wsTests.map((t) => (
                    <div
                      key={t.id}
                      className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs cursor-pointer transition ${
                        selectedWsId === t.id
                          ? 'bg-sky-500/10 border-sky-400/40 text-slate-100'
                          : 'bg-slate-900/50 border-white/5 text-slate-300 hover:border-white/15'
                      }`}
                      onClick={() => handleLoadSavedWs(t)}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium truncate">{t.name}</div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">{t.targetUrl}</div>
                      </div>
                      <div className="flex items-center gap-2 ml-2">
                        {t.lastStatus && (
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] uppercase ${
                              t.lastStatus === 'passed'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {t.lastStatus}
                          </span>
                        )}
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteTest(t);
                          }}
                          className="p-1 text-slate-400 hover:text-rose-400"
                          title="Delete spec"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Connection & Steps Form */}
            <div className="glass-panel p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Test Name</label>
                  <input
                    value={wsName}
                    onChange={(e) => setWsName(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 text-xs text-slate-100 focus:border-sky-400 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Subprotocols (comma-sep)</label>
                  <input
                    value={wsSubprotocols}
                    onChange={(e) => setWsSubprotocols(e.target.value)}
                    placeholder="graphql-transport-ws, json"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 text-xs font-mono text-slate-100 focus:border-sky-400 outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1">WebSocket URL (ws:// or wss:// or /path)</label>
                <input
                  value={wsUrl}
                  onChange={(e) => setWsUrl(e.target.value)}
                  placeholder="wss://api.example.com/ws"
                  className="w-full px-3 py-2 rounded-lg bg-slate-950/70 border border-white/10 text-xs font-mono text-sky-300 focus:border-sky-400 outline-none"
                />
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    Framing:
                    <select
                      value={wsFraming}
                      onChange={(e) => setWsFraming(e.target.value as 'raw' | 'signalr')}
                      className="px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-amber-300 focus:border-sky-400 outline-none"
                    >
                      <option value="raw">Raw WebSocket</option>
                      <option value="signalr">SignalR JSON (\x1E)</option>
                    </select>
                  </label>
                  {(wsUrl.trim().toLowerCase().startsWith('wss://') || wsUrl.trim().startsWith('/')) && (
                    <label
                      className="flex items-center gap-1.5 text-[11px] text-amber-300 cursor-pointer"
                      title="Allow local dev certificates such as dotnet dev-certs https"
                    >
                      <input
                        type="checkbox"
                        checked={wsInsecureTls}
                        onChange={(e) => setWsInsecureTls(e.target.checked)}
                        className="rounded border-white/20 bg-slate-950"
                      />
                      Self-Signed OK
                    </label>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Handshake Headers (JSON)</label>
                  <textarea
                    rows={3}
                    value={wsHeadersText}
                    onChange={(e) => setWsHeadersText(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 text-[11px] font-mono text-slate-200 focus:border-sky-400 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">Variables (JSON)</label>
                  <textarea
                    rows={3}
                    value={wsVariablesText}
                    onChange={(e) => setWsVariablesText(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 text-[11px] font-mono text-slate-200 focus:border-sky-400 outline-none"
                  />
                </div>
              </div>

              {/* Ordered Steps */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">Ordered Session Steps</span>
                  <button
                    onClick={() =>
                      setWsSteps((prev) => [
                        ...prev,
                        {
                          action: 'expect',
                          name: `Step ${prev.length + 1}`,
                          payloadText: '',
                          timeoutMs: 5000,
                          waitMs: 250,
                          assertions: [{ path: '$', operator: 'exists', expected: '', expression: '' }],
                          captureText: '',
                        },
                      ])
                    }
                    className="text-xs px-2.5 py-1 rounded-md bg-sky-500/15 text-sky-300 border border-sky-400/30 hover:bg-sky-500/25 flex items-center gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Step
                  </button>
                </div>

                {wsSteps.map((step, idx) => (
                  <div key={idx} className="p-3 rounded-lg bg-slate-900/70 border border-white/10 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-slate-500">#{idx + 1}</span>
                      <select
                        value={step.action}
                        onChange={(e) => {
                          const action = e.target.value as WsStepDraft['action'];
                          setWsSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, action } : s)));
                        }}
                        className="px-2 py-1 rounded bg-slate-950 border border-white/15 text-xs font-mono text-sky-300"
                      >
                        <option value="send">send</option>
                        <option value="expect">expect</option>
                        <option value="ping">ping</option>
                        <option value="wait">wait</option>
                        <option value="disconnect">disconnect</option>
                      </select>
                      <input
                        value={step.name}
                        onChange={(e) =>
                          setWsSteps((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, name: e.target.value } : s))
                          )
                        }
                        placeholder="Step label"
                        className="flex-1 px-2.5 py-1 rounded bg-slate-950 border border-white/10 text-xs text-slate-200"
                      />
                      <button
                        onClick={() => setWsSteps((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-400 hover:text-rose-400"
                        title="Remove step"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {step.action === 'send' && (
                      <textarea
                        rows={3}
                        value={step.payloadText}
                        onChange={(e) =>
                          setWsSteps((prev) =>
                            prev.map((s, i) => (i === idx ? { ...s, payloadText: e.target.value } : s))
                          )
                        }
                        placeholder='{"event": "subscribe", "channel": "orders"}'
                        className="w-full px-2.5 py-1.5 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-emerald-300"
                      />
                    )}

                    {(step.action === 'expect' || step.action === 'ping') && (
                      <div className="space-y-2">
                        <div className="flex items-center gap-3 text-[11px] text-slate-400">
                          <label className="flex items-center gap-1.5">
                            Timeout (ms):
                            <input
                              type="number"
                              value={step.timeoutMs}
                              onChange={(e) =>
                                setWsSteps((prev) =>
                                  prev.map((s, i) =>
                                    i === idx ? { ...s, timeoutMs: Number(e.target.value) } : s
                                  )
                                )
                              }
                              className="w-20 px-2 py-0.5 rounded bg-slate-950 border border-white/10 font-mono text-slate-200"
                            />
                          </label>
                          {step.action === 'expect' && (
                            <input
                              value={step.captureText}
                              onChange={(e) =>
                                setWsSteps((prev) =>
                                  prev.map((s, i) =>
                                    i === idx ? { ...s, captureText: e.target.value } : s
                                  )
                                )
                              }
                              placeholder='Capture JSON e.g. {"ID":"$.data.id"}'
                              className="flex-1 px-2 py-0.5 rounded bg-slate-950 border border-white/10 font-mono text-slate-200"
                            />
                          )}
                        </div>

                        {step.action === 'expect' && (
                          <div className="space-y-1.5">
                            {step.assertions.map((asrt, aIdx) => (
                              <div key={aIdx} className="flex flex-wrap items-center gap-1.5">
                                <input
                                  value={asrt.path}
                                  onChange={(e) =>
                                    setWsSteps((prev) =>
                                      prev.map((s, i) =>
                                        i === idx
                                          ? {
                                              ...s,
                                              assertions: s.assertions.map((a, j) =>
                                                j === aIdx ? { ...a, path: e.target.value } : a
                                              ),
                                            }
                                          : s
                                      )
                                    )
                                  }
                                  placeholder="$.path"
                                  className="w-28 px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-slate-200"
                                />
                                <select
                                  value={asrt.operator}
                                  onChange={(e) =>
                                    setWsSteps((prev) =>
                                      prev.map((s, i) =>
                                        i === idx
                                          ? {
                                              ...s,
                                              assertions: s.assertions.map((a, j) =>
                                                j === aIdx ? { ...a, operator: e.target.value as any } : a
                                              ),
                                            }
                                          : s
                                      )
                                    )
                                  }
                                  className="px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-sky-300"
                                >
                                  <option value="exists">exists</option>
                                  <option value="equals">equals</option>
                                  <option value="contains">contains</option>
                                  <option value="regex">regex</option>
                                  <option value="json_type">json_type</option>
                                  <option value="expression">expression</option>
                                </select>
                                {asrt.operator === 'expression' ? (
                                  <input
                                    value={asrt.expression}
                                    onChange={(e) =>
                                      setWsSteps((prev) =>
                                        prev.map((s, i) =>
                                          i === idx
                                            ? {
                                                ...s,
                                                assertions: s.assertions.map((a, j) =>
                                                  j === aIdx ? { ...a, expression: e.target.value } : a
                                                ),
                                              }
                                            : s
                                        )
                                      )
                                    }
                                    placeholder="$.total == $.qty * $.price"
                                    className="flex-1 px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-amber-300"
                                  />
                                ) : (
                                  asrt.operator !== 'exists' && (
                                    <input
                                      value={asrt.expected}
                                      onChange={(e) =>
                                        setWsSteps((prev) =>
                                          prev.map((s, i) =>
                                            i === idx
                                              ? {
                                                  ...s,
                                                  assertions: s.assertions.map((a, j) =>
                                                    j === aIdx ? { ...a, expected: e.target.value } : a
                                                  ),
                                                }
                                              : s
                                          )
                                        )
                                      }
                                      placeholder="Expected value"
                                      className="flex-1 px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-slate-200"
                                    />
                                  )
                                )}
                                <button
                                  onClick={() =>
                                    setWsSteps((prev) =>
                                      prev.map((s, i) =>
                                        i === idx
                                          ? { ...s, assertions: s.assertions.filter((_, j) => j !== aIdx) }
                                          : s
                                      )
                                    )
                                  }
                                  className="text-slate-500 hover:text-rose-400 p-1"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            ))}
                            <button
                              onClick={() =>
                                setWsSteps((prev) =>
                                  prev.map((s, i) =>
                                    i === idx
                                      ? {
                                          ...s,
                                          assertions: [
                                            ...s.assertions,
                                            { path: '$', operator: 'equals', expected: '', expression: '' },
                                          ],
                                        }
                                      : s
                                  )
                                )
                              }
                              className="text-[11px] text-sky-400 hover:text-sky-300"
                            >
                              + Add Assertion
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {step.action === 'wait' && (
                      <label className="flex items-center gap-2 text-[11px] text-slate-400">
                        Wait (ms):
                        <input
                          type="number"
                          value={step.waitMs}
                          onChange={(e) =>
                            setWsSteps((prev) =>
                              prev.map((s, i) => (i === idx ? { ...s, waitMs: Number(e.target.value) } : s))
                            )
                          }
                          className="w-24 px-2 py-0.5 rounded bg-slate-950 border border-white/10 font-mono text-slate-200"
                        />
                      </label>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  onClick={handleSaveWs}
                  disabled={wsSaving}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  {selectedWsId ? 'Update Spec' : 'Save Spec'}
                </button>
                <button
                  onClick={handleRunWs}
                  disabled={wsRunning}
                  className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {wsRunning ? 'Executing...' : 'Run WebSocket Test'}
                </button>
              </div>
            </div>
          </div>

          {/* Right: Live Frame Timeline */}
          <div className="lg:col-span-6 space-y-4">
            <div className="glass-panel p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">Frame Timeline & Assertions</h3>
                {wsResult && (
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-mono font-bold uppercase ${
                      wsResult.status === 'passed'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                        : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                    }`}
                  >
                    {wsResult.status}
                  </span>
                )}
              </div>

              {!wsResult ? (
                <div className="py-12 text-center text-xs text-slate-400 border border-dashed border-white/10 rounded-xl">
                  Run a WebSocket test to inspect handshake RTT, ordered IN/OUT frames, captured variables, and assertion verdicts.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-4 gap-2">
                    <div className="p-2.5 rounded-lg bg-slate-900/70 border border-white/10">
                      <div className="text-[10px] uppercase text-slate-400">Handshake</div>
                      <div className="text-sm font-mono font-bold text-sky-300 tabular-nums">{wsResult.handshakeMs}ms</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-900/70 border border-white/10">
                      <div className="text-[10px] uppercase text-slate-400">Total Time</div>
                      <div className="text-sm font-mono font-bold text-slate-100 tabular-nums">{wsResult.durationMs}ms</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-900/70 border border-white/10">
                      <div className="text-[10px] uppercase text-slate-400">Frames</div>
                      <div className="text-sm font-mono font-bold text-slate-100 tabular-nums">
                        ↑{wsResult.framesSent} / ↓{wsResult.framesReceived}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-900/70 border border-white/10">
                      <div className="text-[10px] uppercase text-slate-400">Assertions</div>
                      <div className="text-sm font-mono font-bold tabular-nums">
                        <span className="text-emerald-400">{wsResult.assertionsPassed}</span>
                        <span className="text-slate-500"> / </span>
                        <span className={wsResult.assertionsFailed > 0 ? 'text-rose-400' : 'text-slate-400'}>
                          {wsResult.assertionsFailed}
                        </span>
                      </div>
                    </div>
                  </div>

                  {wsResult.error && (
                    <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span className="font-mono">{wsResult.error}</span>
                    </div>
                  )}

                  <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                    {(wsResult.events || []).map((evt: any) => (
                      <div
                        key={evt.index}
                        className="p-3 rounded-lg bg-slate-950/80 border border-white/10 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {evt.direction === 'out' && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300 font-mono text-[10px] flex items-center gap-1">
                                <ArrowUpRight className="h-3 w-3" /> OUT
                              </span>
                            )}
                            {evt.direction === 'in' && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[10px] flex items-center gap-1">
                                <ArrowDownLeft className="h-3 w-3" /> IN
                              </span>
                            )}
                            {evt.direction === 'system' && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px]">
                                SYS
                              </span>
                            )}
                            <span className="font-medium text-slate-200">{evt.action}</span>
                          </div>
                          <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400 tabular-nums">
                            <span>{evt.byteSize} B</span>
                            <span>+{evt.elapsedMs}ms</span>
                          </div>
                        </div>

                        {evt.payloadPreview !== undefined && (
                          <pre className="p-2 rounded bg-slate-900/90 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-36">
                            {typeof evt.payloadPreview === 'string'
                              ? evt.payloadPreview
                              : JSON.stringify(evt.payloadPreview, null, 2)}
                          </pre>
                        )}

                        {Array.isArray(evt.assertions) && evt.assertions.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {evt.assertions.map((a: any, i: number) => (
                              <span
                                key={i}
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono ${
                                  a.passed
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                                }`}
                              >
                                {a.passed ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                                {a.description}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {wsResult.capturedState && Object.keys(wsResult.capturedState).length > 0 && (
                    <div className="p-3 rounded-lg bg-slate-900/60 border border-white/10">
                      <div className="text-[11px] font-semibold text-slate-300 mb-1">Captured Session State</div>
                      <pre className="text-[11px] font-mono text-sky-300 overflow-x-auto">
                        {JSON.stringify(wsResult.capturedState, null, 2)}
                      </pre>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ════════ gRPC EXPLORER ════════ */}
      {subMode === 'grpc' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Services & RPCs Tree + Discovery + Saved Specs */}
          <div className="lg:col-span-5 space-y-4">
            {/* Primary Card: Services (Controllers) & RPC Methods Tree */}
            <div className="glass-panel p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-slate-300 font-semibold truncate block">
                    Services ({filteredGrpcServices.length}) · {totalFilteredMethods} RPCs
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {filteredGrpcServices.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const allCollapsed = filteredGrpcServices.every((s) =>
                          Boolean(collapsedGrpcServices[s.fullName])
                        );
                        if (allCollapsed) {
                          setCollapsedGrpcServices({});
                        } else {
                          const next: Record<string, boolean> = {};
                          for (const s of grpcServices) {
                            next[s.fullName] = true;
                          }
                          setCollapsedGrpcServices(next);
                        }
                      }}
                      title="Collapse or expand all services"
                      className="text-[10px] font-mono text-slate-400 hover:text-indigo-300 inline-flex items-center gap-1 px-1.5 py-1 rounded bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06]"
                    >
                      {filteredGrpcServices.every((s) => Boolean(collapsedGrpcServices[s.fullName])) ? (
                        <>
                          <ChevronsUpDown className="h-3 w-3" /> Expand All
                        </>
                      ) : (
                        <>
                          <ChevronsDownUp className="h-3 w-3" /> Collapse All
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleAiGenerateProtocolTests('grpc')}
                    disabled={grpcGeneratingAi || grpcServices.length === 0}
                    title="Auto-generate saved gRPC test specs for the selected service"
                    className="text-[10px] font-mono text-amber-200 hover:text-white inline-flex items-center gap-1 px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 disabled:opacity-40"
                  >
                    <Sparkles className="h-3 w-3" />
                    {grpcGeneratingAi ? 'Gen...' : 'AI Gen'}
                  </button>
                  <button
                    type="button"
                    onClick={handleInspectGrpc}
                    disabled={grpcInspecting}
                    title="Re-sync gRPC schema from server or .proto"
                    className="text-[10px] font-mono text-indigo-300 hover:text-white inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${grpcInspecting ? 'animate-spin' : ''}`} />
                    {grpcInspecting ? 'Syncing' : 'Re-sync'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowGrpcDiscoveryPanel((prev) => !prev)}
                    title="Toggle schema discovery source"
                    className={`text-[10px] font-mono inline-flex items-center gap-1 px-2 py-1 rounded border transition ${
                      showGrpcDiscoveryPanel
                        ? 'bg-slate-800 text-indigo-200 border-indigo-400/40'
                        : 'bg-white/[0.03] text-slate-400 hover:text-slate-200 border-white/[0.06]'
                    }`}
                  >
                    <SlidersHorizontal className="h-3 w-3" />
                    Source
                  </button>
                </div>
              </div>

              {grpcCatalogMeta && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-950/70 border border-white/[0.06] text-[10px] font-mono text-slate-400">
                  <div className="flex items-center gap-1.5 truncate">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" />
                    <span className="truncate text-slate-300">
                      {grpcCatalogMeta.discoverMode === 'reflection'
                        ? grpcCatalogMeta.target || grpcTarget
                        : 'Inline .proto'}
                    </span>
                    {grpcCatalogMeta.discoverMode === 'reflection' && grpcTls && (
                      <span className="px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px]">
                        TLS
                      </span>
                    )}
                  </div>
                  <span className="shrink-0 text-slate-500">
                    Synced {new Date(grpcCatalogMeta.lastInspectedAt).toLocaleTimeString()}
                  </span>
                </div>
              )}

              {(showGrpcDiscoveryPanel || grpcServices.length === 0) && (
                <div className="p-3 rounded-lg bg-slate-950/60 border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-200">Schema Discovery</span>
                    <div className="flex gap-1 bg-slate-950 p-0.5 rounded-lg border border-white/10">
                      <button
                        onClick={() => setGrpcDiscoverMode('proto')}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                          grpcDiscoverMode === 'proto' ? 'bg-indigo-500/25 text-indigo-200' : 'text-slate-400'
                        }`}
                      >
                        Paste .proto
                      </button>
                      <button
                        onClick={() => setGrpcDiscoverMode('reflection')}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                          grpcDiscoverMode === 'reflection' ? 'bg-indigo-500/25 text-indigo-200' : 'text-slate-400'
                        }`}
                      >
                        Server Reflection
                      </button>
                    </div>
                  </div>

                  {grpcDiscoverMode === 'proto' ? (
                    <textarea
                      rows={6}
                      value={grpcProtoContent}
                      onChange={(e) => setGrpcProtoContent(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-950/80 border border-white/10 text-[11px] font-mono text-slate-200 focus:border-indigo-400 outline-none"
                    />
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      Probes <code className="text-indigo-300">grpc.reflection.v1</code> with automatic{' '}
                      <code className="text-indigo-300">v1alpha</code> fallback and caches discovered services per project.
                    </p>
                  )}

                  <button
                    onClick={handleInspectGrpc}
                    disabled={grpcInspecting}
                    className="w-full py-2 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 text-xs font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {grpcInspecting ? 'Inspecting...' : 'Inspect Services & Save Tree'}
                  </button>
                </div>
              )}

              {grpcServices.length > 0 && (
                <>
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={grpcTreeSearch}
                      onChange={(e) => setGrpcTreeSearch(e.target.value)}
                      placeholder="Filter services or RPC methods..."
                      className="input-field pl-8 py-1.5 text-xs font-mono"
                    />
                  </div>

                  <div className="flex items-center gap-1 flex-wrap">
                    {(
                      [
                        ['ALL', 'ALL'],
                        ['unary', 'UNARY'],
                        ['server_stream', 'SERVER'],
                        ['client_stream', 'CLIENT'],
                        ['bidi_stream', 'BIDI'],
                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setGrpcCallTypeFilter(val)}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                          grpcCallTypeFilter === val
                            ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-200'
                            : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5 max-h-[460px] overflow-y-auto pr-0.5">
                    {filteredGrpcServices.length === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500">
                        No matching gRPC services or RPC methods.
                      </div>
                    ) : (
                      filteredGrpcServices.map((svc) => {
                        const isCollapsed = Boolean(collapsedGrpcServices[svc.fullName]);
                        return (
                          <div
                            key={svc.fullName}
                            className="rounded-lg border border-white/[0.06] bg-black/20 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedGrpcServices((prev) => ({
                                  ...prev,
                                  [svc.fullName]: !prev[svc.fullName],
                                }))
                              }
                              className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03]"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {isCollapsed ? (
                                  <ChevronRight className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-slate-200 truncate">
                                    {svc.name || svc.fullName}
                                  </div>
                                  {svc.packageName && (
                                    <div className="text-[10px] font-mono text-slate-500 truncate">
                                      {svc.packageName}
                                    </div>
                                  )}
                                </div>
                              </div>
                              <span className="text-[10px] font-mono text-slate-400 shrink-0">
                                {svc.methods.length}
                              </span>
                            </button>

                            {!isCollapsed && (
                              <div className="divide-y divide-white/[0.04] border-t border-white/[0.05]">
                                {svc.methods.map((m: any) => {
                                  const isSelected = grpcService === svc.fullName && grpcMethod === m.name;
                                  const status = lastMethodStatus.get(`${svc.fullName}.${m.name}`);
                                  return (
                                    <button
                                      key={m.fullName}
                                      type="button"
                                      onClick={() => {
                                        setGrpcService(svc.fullName);
                                        setGrpcMethod(m.name);
                                        setGrpcCallType(m.callType);
                                        if (selectedGrpcId === null) {
                                          setGrpcName(`${svc.name || svc.fullName}.${m.name}`);
                                        }
                                        setGrpcRequestText(
                                          m.callType === 'client_stream' || m.callType === 'bidi_stream'
                                            ? JSON.stringify([m.sampleRequest], null, 2)
                                            : JSON.stringify(m.sampleRequest, null, 2)
                                        );
                                      }}
                                      className={`w-full px-3 py-2 text-left flex flex-col gap-1 transition-colors ${
                                        isSelected
                                          ? 'bg-indigo-500/15 border-l-2 border-l-indigo-400'
                                          : 'hover:bg-white/[0.03]'
                                      }`}
                                    >
                                      <div className="flex items-center justify-between gap-1.5 min-w-0">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <span
                                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold font-mono border shrink-0 ${getGrpcCallTypeBadgeClass(
                                              m.callType
                                            )}`}
                                          >
                                            {getGrpcCallTypeShortLabel(m.callType)}
                                          </span>
                                          <span className="text-[11px] font-mono font-semibold text-slate-100 truncate">
                                            {m.name}
                                          </span>
                                        </div>
                                        {status && (
                                          <span
                                            className={`px-1 rounded text-[10px] font-mono shrink-0 ${
                                              status === 'passed'
                                                ? 'bg-emerald-500/15 text-emerald-300'
                                                : 'bg-rose-500/15 text-rose-300'
                                            }`}
                                          >
                                            {status === 'passed' ? '✓' : '✗'}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[10px] font-mono text-slate-500 truncate pl-0.5">
                                        {m.requestType} → {m.responseType}
                                      </div>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Secondary Card: Saved gRPC Tests */}
            <div className="glass-panel p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Layers className="h-4 w-4 text-indigo-400" />
                  Saved gRPC Tests
                </h3>
                <button
                  onClick={() => {
                    setSelectedGrpcId(null);
                    setGrpcName('New gRPC Test');
                  }}
                  className="text-xs px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-indigo-300 flex items-center gap-1"
                >
                  <Plus className="h-3.5 w-3.5" /> New
                </button>
              </div>

              {grpcTests.length === 0 ? (
                <p className="text-xs text-slate-400">No saved gRPC tests yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-36 overflow-y-auto">
                  {grpcTests.map((t) => (
                    <div
                      key={t.id}
                      onClick={() => handleLoadSavedGrpc(t)}
                      className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                        selectedGrpcId === t.id
                          ? 'bg-indigo-500/10 border-indigo-400/40 text-slate-100'
                          : 'bg-slate-900/50 border-white/5 text-slate-300 hover:border-white/15'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium truncate">{t.name}</div>
                        <div className="text-[11px] font-mono text-slate-400 truncate">
                          {t.spec?.service}/{t.spec?.method}
                        </div>
                      </div>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteTest(t);
                        }}
                        className="p-1 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: gRPC Invoker & Response */}
          <div className="lg:col-span-7 space-y-4">
            <div className="glass-panel p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Test Name</label>
                  <input
                    value={grpcName}
                    onChange={(e) => setGrpcName(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Target (host:port)</label>
                  <input
                    value={grpcTarget}
                    onChange={(e) => setGrpcTarget(e.target.value)}
                    placeholder="127.0.0.1:50051"
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 text-xs font-mono text-indigo-300"
                  />
                </div>
                <div className="flex flex-wrap items-end gap-3 pb-1">
                  <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={grpcTls}
                      onChange={(e) => setGrpcTls(e.target.checked)}
                      className="rounded border-white/20 bg-slate-950"
                    />
                    <Shield className="h-3.5 w-3.5 text-emerald-400" />
                    TLS
                  </label>
                  {grpcTls && (
                    <label
                      className="flex items-center gap-1.5 text-[11px] text-amber-300 cursor-pointer"
                      title="Allow local dev certificates (e.g. dotnet dev-certs https)"
                    >
                      <input
                        type="checkbox"
                        checked={grpcInsecureTls}
                        onChange={(e) => setGrpcInsecureTls(e.target.checked)}
                        className="rounded border-white/20 bg-slate-950"
                      />
                      Self-Signed OK
                    </label>
                  )}
                  <label className="flex items-center gap-1.5 text-xs text-slate-300">
                    Expect Code:
                    <input
                      type="number"
                      min={0}
                      max={16}
                      value={grpcExpectedCode}
                      onChange={(e) => setGrpcExpectedCode(Number(e.target.value))}
                      className="w-14 px-2 py-1 rounded bg-slate-950 border border-white/10 font-mono text-xs"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Service Full Name</label>
                  <input
                    value={grpcService}
                    onChange={(e) => setGrpcService(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 text-xs font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Method Name</label>
                  <input
                    value={grpcMethod}
                    onChange={(e) => setGrpcMethod(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 text-xs font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Call Pattern</label>
                  <select
                    value={grpcCallType}
                    onChange={(e) => setGrpcCallType(e.target.value as any)}
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-950/70 border border-white/10 text-xs font-mono text-indigo-300"
                  >
                    <option value="unary">unary</option>
                    <option value="server_stream">server_stream</option>
                    <option value="client_stream">client_stream</option>
                    <option value="bidi_stream">bidi_stream</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Request Payload ({grpcCallType === 'client_stream' || grpcCallType === 'bidi_stream' ? 'JSON Array' : 'JSON'})
                  </label>
                  <textarea
                    rows={5}
                    value={grpcRequestText}
                    onChange={(e) => setGrpcRequestText(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950/70 border border-white/10 text-xs font-mono text-emerald-300"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">gRPC Metadata (JSON)</label>
                  <textarea
                    rows={5}
                    value={grpcMetadataText}
                    onChange={(e) => setGrpcMetadataText(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950/70 border border-white/10 text-xs font-mono text-slate-200"
                  />
                </div>
              </div>

              {/* gRPC Assertions */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-400">Response Assertions</span>
                  <button
                    onClick={() =>
                      setGrpcAssertions((prev) => [
                        ...prev,
                        { path: '$.message', operator: 'exists', expected: '', expression: '' },
                      ])
                    }
                    className="text-[11px] text-indigo-300 hover:text-indigo-200"
                  >
                    + Add Assertion
                  </button>
                </div>
                {grpcAssertions.map((a, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      value={a.path}
                      onChange={(e) =>
                        setGrpcAssertions((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, path: e.target.value } : x))
                        )
                      }
                      placeholder="$.field"
                      className="w-28 px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono"
                    />
                    <select
                      value={a.operator}
                      onChange={(e) =>
                        setGrpcAssertions((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, operator: e.target.value as any } : x))
                        )
                      }
                      className="px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-indigo-300"
                    >
                      <option value="exists">exists</option>
                      <option value="equals">equals</option>
                      <option value="contains">contains</option>
                      <option value="regex">regex</option>
                      <option value="json_type">json_type</option>
                      <option value="expression">expression</option>
                    </select>
                    {a.operator === 'expression' ? (
                      <input
                        value={a.expression}
                        onChange={(e) =>
                          setGrpcAssertions((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, expression: e.target.value } : x))
                          )
                        }
                        placeholder="len($) >= 1"
                        className="flex-1 px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono text-amber-300"
                      />
                    ) : (
                      a.operator !== 'exists' && (
                        <input
                          value={a.expected}
                          onChange={(e) =>
                            setGrpcAssertions((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, expected: e.target.value } : x))
                            )
                          }
                          placeholder="Expected"
                          className="flex-1 px-2 py-1 rounded bg-slate-950 border border-white/10 text-[11px] font-mono"
                        />
                      )
                    )}
                    <button
                      onClick={() => setGrpcAssertions((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  onClick={handleSaveGrpc}
                  disabled={grpcSaving}
                  className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1.5"
                >
                  <Save className="h-3.5 w-3.5" />
                  {selectedGrpcId ? 'Update Test' : 'Save Test'}
                </button>
                <button
                  onClick={handleRunGrpc}
                  disabled={grpcRunning}
                  className="px-4 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {grpcRunning ? 'Invoking...' : 'Invoke gRPC'}
                </button>
              </div>
            </div>

            {/* gRPC Response */}
            {grpcResult && (
              <div className="glass-panel p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-mono font-bold ${
                        grpcResult.status === 'passed'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                      }`}
                    >
                      {grpcResult.grpcCode} {grpcResult.grpcCodeName}
                    </span>
                    <span className="text-xs font-mono text-slate-400 flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> {grpcResult.durationMs}ms
                    </span>
                  </div>
                  <span className="text-xs font-mono text-slate-300">
                    {grpcResult.messageCount} message(s)
                  </span>
                </div>

                {(grpcResult.error || grpcResult.grpcDetails) && (
                  <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs font-mono text-rose-300">
                    {grpcResult.error || grpcResult.grpcDetails}
                  </div>
                )}

                {Array.isArray(grpcResult.assertionResults) && grpcResult.assertionResults.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {grpcResult.assertionResults.map((a: any, i: number) => (
                      <span
                        key={i}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-mono ${
                          a.passed
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        }`}
                      >
                        {a.passed ? <CheckCircle2 className="h-3 w-3" /> : <XCircle className="h-3 w-3" />}
                        {a.description}
                      </span>
                    ))}
                  </div>
                )}

                <pre className="p-3 rounded-lg bg-slate-950/90 border border-white/10 text-xs font-mono text-slate-200 overflow-x-auto max-h-72">
                  {JSON.stringify(grpcResult.messages, null, 2)}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function tryParsePrimitive(raw: string): any {
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return raw;
    }
  }
  return raw;
}
