const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || '';
const API_KEY_STORAGE = 'qawire_api_key';

function getStoredApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(API_KEY_STORAGE) || window.localStorage.getItem('argus_api_key') || '';
  } catch {
    return '';
  }
}

function saveStoredApiKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (key) {
      window.localStorage.setItem(API_KEY_STORAGE, key);
    } else {
      window.localStorage.removeItem(API_KEY_STORAGE);
    }
  } catch {
    // Ignore storage errors
  }
}

export async function fetchApi<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE_URL}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

  const storedKey = getStoredApiKey();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(storedKey ? { 'X-API-Key': storedKey } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };

  let body = options.body;
  if (options.method && ['POST', 'PUT', 'PATCH'].includes(options.method.toUpperCase()) && body === undefined) {
    body = '{}';
  }

  let res = await fetch(url, {
    ...options,
    headers,
    body,
  });

  if (res.status === 401 && typeof window !== 'undefined') {
    const entered = window.prompt('Qawire API Key required (QAWIRE_API_KEY):', '');
    if (entered && entered.trim()) {
      const trimmed = entered.trim();
      saveStoredApiKey(trimmed);
      res = await fetch(url, {
        ...options,
        headers: { ...headers, 'X-API-Key': trimmed },
        body,
      });
    }
  }

  const text = await res.text();
  let json: any;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(
      `Server returned HTTP ${res.status} ${res.statusText || 'Error'} (non-JSON): ${text.slice(0, 150)}`
    );
  }

  if (!res.ok || json.success === false) {
    const err: any = new Error(
      json.error?.message || json.message || `Request failed with status ${res.status}`
    );
    err.status = res.status;
    err.code = json.error?.code;
    err.feature = json.error?.feature;
    err.plan = json.error?.plan;
    err.limits = json.error?.limits;
    throw err;
  }

  return json.data !== undefined ? json.data : json;
}

export const api = {
  // Projects
  getProjects: () => fetchApi<any[]>('/api/projects'),
  getProject: (id: string) => fetchApi<any>(`/api/projects/${id}`),
  launchDemoProject: () =>
    fetchApi<{ project: any; endpointsCount: number; reused: boolean }>('/api/projects/demo', {
      method: 'POST',
      body: '{}',
    }),
  createProject: (data: any) => fetchApi<any>('/api/projects', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  updateProject: (id: string, data: any) => fetchApi<any>(`/api/projects/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  deleteProject: (id: string) => fetchApi<any>(`/api/projects/${id}`, {
    method: 'DELETE',
  }),

  // Endpoints
  getEndpoints: (projectId: string) => fetchApi<any[]>(`/api/projects/${projectId}/endpoints`),
  getEndpoint: (projectId: string, endpointId: string) => fetchApi<any>(`/api/projects/${projectId}/endpoints/${endpointId}`),
  deleteEndpoint: (projectId: string, endpointId: string) => fetchApi<any>(`/api/projects/${projectId}/endpoints/${endpointId}`, {
    method: 'DELETE',
  }),
  getEndpointFields: (projectId: string, endpointId: string) => fetchApi<any[]>(`/api/projects/${projectId}/endpoints/${endpointId}/fields`),
  getEndpointResponseFields: (projectId: string, endpointId: string, inferAi: boolean = false) =>
    fetchApi<any>(
      `/api/projects/${projectId}/endpoints/${endpointId}/response-fields${inferAi ? '?inferAi=true' : ''}`
    ),
  getEndpointValidations: (projectId: string, endpointId: string) => fetchApi<any[]>(`/api/projects/${projectId}/endpoints/${endpointId}/validations`),
  probeEndpoint: (projectId: string, endpointId: string) => fetchApi<any>(`/api/projects/${projectId}/endpoints/${endpointId}/probe`, {
    method: 'POST',
    body: '{}',
  }),
  testEndpoint: (projectId: string, endpointId: string) => fetchApi<any>(`/api/projects/${projectId}/endpoints/${endpointId}/test`, {
    method: 'POST',
    body: '{}',
  }),
  createEndpoint: (projectId: string, data: any) => fetchApi<any>(`/api/projects/${projectId}/endpoints`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),

  // Flows
  getFlow: (projectId: string, flowId: string) => fetchApi<any>(`/api/projects/${projectId}/flows/${flowId}`),
  createFlow: (projectId: string, data: any) =>
    fetchApi<any>(`/api/projects/${projectId}/flows`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateFlow: (projectId: string, flowId: string, data: any) =>
    fetchApi<any>(`/api/projects/${projectId}/flows/${flowId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  deleteFlow: (projectId: string, flowId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/flows/${flowId}`, {
      method: 'DELETE',
    }),
  composeFlowWithAI: (projectId: string, data: { prompt: string; domain?: string; save?: boolean }) =>
    fetchApi<any>(`/api/projects/${projectId}/flows/compose-ai`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  buildFlowFromHistory: (
    projectId: string,
    data: { name?: string; description?: string; manualRequestIds?: string[]; requests?: any[]; save?: boolean }
  ) =>
    fetchApi<any>(`/api/projects/${projectId}/flows/from-history`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  runFlow: (projectId: string, flowId: string, env?: string) =>
    fetchApi<any>(`/api/projects/${projectId}/flows/${flowId}/run`, {
      method: 'POST',
      body: JSON.stringify(env ? { env } : {}),
    }),

  // Reports & Filtered Run Results
  getReports: (projectId: string) => fetchApi<any[]>(`/api/projects/${projectId}/reports`),
  getReport: (projectId: string, reportId: string) => fetchApi<any>(`/api/projects/${projectId}/reports/${reportId}`),
  getRunResults: (projectId: string, runId: string, filters?: { status?: string; endpointId?: string; category?: string }) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.endpointId) params.set('endpointId', filters.endpointId);
    if (filters?.category) params.set('category', filters.category);
    const qs = params.toString();
    return fetchApi<any[]>(`/api/projects/${projectId}/runs/${runId}/results${qs ? `?${qs}` : ''}`);
  },
  getScenarioResults: (projectId: string, scenarioId: string) =>
    fetchApi<any[]>(`/api/projects/${projectId}/scenarios/${scenarioId}/results`),
  getScenario: (projectId: string, scenarioId: string) => fetchApi<any>(`/api/projects/${projectId}/scenarios/${scenarioId}`),

  // AI & Testing Pipeline
  scanProject: (id: string) => fetchApi<any>(`/api/projects/${id}/scan`, { method: 'POST', body: '{}' }),
  analyzeProject: (id: string, probeLive: boolean = false, preserveExisting: boolean = false) =>
    fetchApi<any>(`/api/projects/${id}/analyze`, {
      method: 'POST',
      body: JSON.stringify({ probeLive, preserveExisting }),
    }),
  runTests: (id: string, options?: { categories?: string[]; endpointFilter?: string; env?: string }) =>
    fetchApi<any>(`/api/projects/${id}/test`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),
  activateEnvironment: (projectId: string, environment: string | null) =>
    fetchApi<any>(`/api/projects/${projectId}/environment/activate`, {
      method: 'POST',
      body: JSON.stringify({ environment }),
    }),
  getProjectDrift: (projectId: string, base?: string, target?: string) => {
    const params = new URLSearchParams();
    if (base) params.set('base', base);
    if (target) params.set('target', target);
    const qs = params.toString();
    return fetchApi<any>(`/api/projects/${projectId}/drift${qs ? `?${qs}` : ''}`);
  },
  testProjectWebhook: (projectId: string, webhookId?: string) =>
    fetchApi<any>(`/api/projects/${projectId}/webhooks/test`, {
      method: 'POST',
      body: JSON.stringify({ webhookId }),
    }),
  getScenarios: (id: string, includeArchived: boolean = false) =>
    fetchApi<any[]>(`/api/projects/${id}/scenarios${includeArchived ? '?includeArchived=true' : ''}`),
  getFlows: (id: string) => fetchApi<any[]>(`/api/projects/${id}/flows`),
  getRuns: (id: string) => fetchApi<any[]>(`/api/projects/${id}/runs`),
  getRunDetails: (runId: string) => fetchApi<any>(`/api/runs/${runId}`),

  // Regression & Breaking Changes
  compareRuns: (projectId: string, baseId: string, targetId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/runs/compare?base=${baseId}&target=${targetId}`),
  getLatestDiff: (projectId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/runs/latest-diff`),

  // Scenarios CRUD & Refinement
  createScenario: (projectId: string, data: any) => fetchApi<any>(`/api/projects/${projectId}/scenarios`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  updateScenario: (projectId: string, scenarioId: string, data: any) => fetchApi<any>(`/api/projects/${projectId}/scenarios/${scenarioId}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  deleteScenario: (projectId: string, scenarioId: string) => fetchApi<any>(`/api/projects/${projectId}/scenarios/${scenarioId}`, {
    method: 'DELETE',
  }),
  runSingleScenario: (projectId: string, scenarioId: string) => fetchApi<any>(`/api/projects/${projectId}/scenarios/${scenarioId}/run`, {
    method: 'POST',
    body: '{}',
  }),
  composeScenarioAssertions: (
    projectId: string,
    data: { endpointId?: string; method: string; path: string; prompt: string; sampleResponse?: any }
  ) =>
    fetchApi<any>(`/api/projects/${projectId}/scenarios/compose-assertions`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  autoRefine: (projectId: string, runId?: string) => fetchApi<any>(`/api/projects/${projectId}/auto-refine`, {
    method: 'POST',
    body: JSON.stringify({ runId }),
  }),

  // Full Automated Pipeline (Scan → Analyze → Test)
  fullPipeline: (projectId: string, data?: { probeLive?: boolean; defaultHeaders?: Record<string, string> }) =>
    fetchApi<any>(`/api/projects/${projectId}/full-pipeline`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    }),

  // Test Run Cancellation
  cancelRun: (projectId: string, runId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/runs/${runId}/cancel`, {
      method: 'POST',
      body: '{}',
    }),

  // Reports
  getRunReport: (runId: string, format: string = 'html') =>
    fetchApi<any>(`/api/runs/${runId}/report?format=${format}`),

  // Frontend Implementation Guide
  generateFrontendGuide: (
    projectId: string,
    data?: {
      runId?: string;
      targetStack?: 'agnostic' | 'nextjs' | 'flutter' | 'vue';
      useAi?: boolean;
      language?: 'en' | 'ar' | 'bilingual';
      controllerFilter?: string[];
    }
  ) =>
    fetchApi<any>(`/api/projects/${projectId}/frontend-guide`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    }),
  getFrontendGuides: (projectId: string) =>
    fetchApi<any[]>(`/api/projects/${projectId}/frontend-guide`),
  getLatestFrontendGuide: (projectId: string) =>
    fetchApi<any | null>(`/api/projects/${projectId}/frontend-guide?latest=true`),
  getFrontendGuide: (projectId: string, guideId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/frontend-guide/${guideId}`),
  deleteFrontendGuide: (projectId: string, guideId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/frontend-guide/${guideId}`, {
      method: 'DELETE',
    }),

  // Manual Console Proxy (Bypasses Browser CORS) & History
  sendManualRequest: (data: { projectId?: string; method: string; url: string; headers?: Record<string, string>; body?: any }) =>
    fetchApi<any>('/api/manual/send', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getManualHistory: (projectId?: string) =>
    fetchApi<any[]>(`/api/manual/history${projectId ? `?projectId=${projectId}` : ''}`),
  deleteManualHistoryItem: (id: string) =>
    fetchApi<any>(`/api/manual/history/${id}`, { method: 'DELETE' }),
  clearManualHistory: (projectId?: string) =>
    fetchApi<any>(`/api/manual/history${projectId ? `?projectId=${projectId}` : ''}`, { method: 'DELETE' }),

  // Health
  getHealth: () => fetchApi<any>('/api/health'),

  // Settings
  getSettings: () => fetchApi<any>('/api/settings'),
  updateSettings: (data: any) => fetchApi<any>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  testLLMConnection: (data: { provider: string; model?: string; apiKey?: string; baseUrl?: string }) =>
    fetchApi<any>('/api/settings/llm/test', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  // Phase 5: Protocols (WebSocket & gRPC)
  getProtocolTests: (projectId: string, protocol?: 'websocket' | 'grpc') =>
    fetchApi<any[]>(`/api/projects/${projectId}/protocols/tests${protocol ? `?protocol=${protocol}` : ''}`),
  createProtocolTest: (projectId: string, data: any) =>
    fetchApi<any>(`/api/projects/${projectId}/protocols/tests`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateProtocolTest: (projectId: string, testId: string, data: any) =>
    fetchApi<any>(`/api/projects/${projectId}/protocols/tests/${testId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  deleteProtocolTest: (projectId: string, testId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/protocols/tests/${testId}`, {
      method: 'DELETE',
    }),
  runWebSocketTest: (projectId: string, data: { testId?: string; spec?: any }) =>
    fetchApi<any>(`/api/projects/${projectId}/protocols/ws/run`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  inspectGrpcServices: (projectId: string, data: any) =>
    fetchApi<{ services: any[]; catalog?: any }>(`/api/projects/${projectId}/protocols/grpc/inspect`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getGrpcCatalog: (projectId: string) =>
    fetchApi<any | null>(`/api/projects/${projectId}/protocols/grpc/catalog`),
  clearGrpcCatalog: (projectId: string) =>
    fetchApi<{ cleared: boolean }>(`/api/projects/${projectId}/protocols/grpc/catalog`, {
      method: 'DELETE',
    }),
  getWsCatalog: (projectId: string) =>
    fetchApi<any | null>(`/api/projects/${projectId}/protocols/ws/catalog`),
  getProtocolCatalog: (projectId: string) =>
    fetchApi<{ grpc: any | null; websocket: any | null }>(`/api/projects/${projectId}/protocols/catalog`),
  discoverProtocols: (projectId: string, data: any) =>
    fetchApi<any>(`/api/projects/${projectId}/protocols/discover`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  generateProtocolTests: (projectId: string, data: any) =>
    fetchApi<any>(`/api/projects/${projectId}/protocols/generate-ai`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  runGrpcTest: (projectId: string, data: { testId?: string; spec?: any }) =>
    fetchApi<any>(`/api/projects/${projectId}/protocols/grpc/run`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getProtocolRuns: (projectId: string, protocol?: 'websocket' | 'grpc') =>
    fetchApi<any[]>(`/api/projects/${projectId}/protocols/runs${protocol ? `?protocol=${protocol}` : ''}`),

  // Phase 5: Load & Performance Testing
  getLoadProfiles: (projectId: string) =>
    fetchApi<any[]>(`/api/projects/${projectId}/load-tests/profiles`),
  createLoadProfile: (projectId: string, data: any) =>
    fetchApi<any>(`/api/projects/${projectId}/load-tests/profiles`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  updateLoadProfile: (projectId: string, profileId: string, data: any) =>
    fetchApi<any>(`/api/projects/${projectId}/load-tests/profiles/${profileId}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),
  deleteLoadProfile: (projectId: string, profileId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/load-tests/profiles/${profileId}`, {
      method: 'DELETE',
    }),
  startLoadRun: (projectId: string, data: { profileId?: string; config?: any; thresholds?: any }) =>
    fetchApi<{ runId: string; status: string }>(`/api/projects/${projectId}/load-tests/run`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getLoadRuns: (projectId: string) =>
    fetchApi<any[]>(`/api/projects/${projectId}/load-tests/runs`),
  getLoadRun: (projectId: string, runId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/load-tests/runs/${runId}`),
  cancelLoadRun: (projectId: string, runId: string) =>
    fetchApi<any>(`/api/projects/${projectId}/load-tests/runs/${runId}/cancel`, {
      method: 'POST',
      body: '{}',
    }),
  getLoadRunStreamUrl: (projectId: string, runId: string) =>
    `${API_BASE_URL}/api/projects/${projectId}/load-tests/runs/${runId}/stream`,

  // Open-Core Licensing & Executive Audit Report
  getLicense: () => fetchApi<any>('/api/license'),
  startLicenseTrial: (data: { email: string; organization?: string }) =>
    fetchApi<any>('/api/license/trial', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  activateLicense: (key: string) =>
    fetchApi<any>('/api/license/activate', {
      method: 'POST',
      body: JSON.stringify({ key }),
    }),
  clearLicense: () =>
    fetchApi<any>('/api/license', {
      method: 'DELETE',
    }),
  getExecutiveAuditUrl: (
    projectId: string,
    opts?: { clientName?: string; auditorName?: string; reportTitle?: string; download?: boolean }
  ) => {
    const params = new URLSearchParams();
    if (opts?.clientName?.trim()) params.set('clientName', opts.clientName.trim());
    if (opts?.auditorName?.trim()) params.set('auditorName', opts.auditorName.trim());
    if (opts?.reportTitle?.trim()) params.set('reportTitle', opts.reportTitle.trim());
    if (opts?.download) params.set('download', 'true');
    const qs = params.toString();
    return `${API_BASE_URL}/api/projects/${projectId}/reports/executive${qs ? `?${qs}` : ''}`;
  },
};
