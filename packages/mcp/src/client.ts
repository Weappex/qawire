export interface QawireClientConfig {
  baseUrl?: string;
  apiKey?: string;
}

function normalizePersonas(personas?: any[]): any[] | undefined {
  if (!Array.isArray(personas)) return undefined;
  return personas.map((p, idx) => {
    const { headers, customHeaders, ...rest } = p || {};
    const mergedHeaders =
      headers || customHeaders
        ? { ...(headers || {}), ...(customHeaders || {}) }
        : undefined;
    const rawKey = String(rest.key || rest.name || idx)
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_');
    return {
      ...rest,
      id: rest.id || `persona_${rawKey || idx}`,
      ...(mergedHeaders ? { customHeaders: mergedHeaders } : {}),
    };
  });
}

export class QawireApiClient {
  private baseUrl: string;
  private apiKey: string;

  constructor(config: QawireClientConfig = {}) {
    this.baseUrl = (config.baseUrl || process.env.QAWIRE_SERVER_URL || 'http://localhost:4700').replace(/\/$/, '');
    this.apiKey = (config.apiKey || process.env.QAWIRE_API_KEY || '').trim();
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  private async fetchWithDiagnostics(
    url: string,
    options: RequestInit = {},
    timeoutMs?: number
  ): Promise<Response> {
    const controller = timeoutMs ? new AbortController() : undefined;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;

    try {
      return await fetch(url, {
        ...options,
        signal: controller ? controller.signal : options.signal,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        const secs = timeoutMs ? Math.round(timeoutMs / 1000) : 0;
        throw new Error(
          `Qawire Server request timed out after ${secs}s (${url}). Try scoping with endpointFilter/controllerFilter.`
        );
      }
      const code = err?.cause?.code || err?.code || '';
      const msg = String(err?.message || err || '');
      if (
        ['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes(code) ||
        msg.toLowerCase().includes('fetch failed') ||
        msg.toLowerCase().includes('network')
      ) {
        throw new Error(
          `Qawire Server is unreachable at ${this.baseUrl}. Make sure the Qawire server is running on ${this.baseUrl} (e.g. 'pnpm --filter @qawire/server dev' or 'qawire serve') and retry.`
        );
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
    timeoutMs?: number
  ): Promise<T> {
    const url = `${this.baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(this.apiKey ? { 'X-API-Key': this.apiKey } : {}),
      ...((options.headers as Record<string, string>) || {}),
    };

    let body = options.body;
    if (options.method && ['POST', 'PUT', 'PATCH'].includes(options.method.toUpperCase()) && body === undefined) {
      body = '{}';
    }

    const res = await this.fetchWithDiagnostics(
      url,
      {
        ...options,
        headers,
        body,
      },
      timeoutMs
    );

    const json = await res.json().catch(() => null);

    if (!res.ok) {
      const msg =
        json?.error?.message ||
        json?.message ||
        (typeof json?.error === 'string' ? json.error : undefined) ||
        `HTTP ${res.status}: ${res.statusText}`;
      throw new Error(`Qawire Server Error: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    }

    return (json?.data !== undefined ? json.data : json) as T;
  }

  async createProject(params: {
    name: string;
    baseUrl: string;
    sourceType?: string;
    sourceValue?: string;
    domain?: string;
    authConfig?: any;
    headers?: Record<string, string>;
    variables?: Record<string, any>;
    personas?: any[];
    config?: Record<string, any>;
  }) {
    const payload: Record<string, any> = {
      name: params.name,
      baseUrl: params.baseUrl,
      sourceType: params.sourceType || 'openapi',
      sourceValue: params.sourceValue,
      domain: params.domain || 'ecommerce',
    };
    if (params.authConfig) payload.authConfig = params.authConfig;

    if (params.config || params.headers || params.variables || params.personas) {
      const baseConfig = params.config || {};
      const mergedCustomHeaders =
        baseConfig.customHeaders || params.headers
          ? { ...(baseConfig.customHeaders || {}), ...(params.headers || {}) }
          : undefined;

      payload.config = {
        ...baseConfig,
        ...(mergedCustomHeaders ? { customHeaders: mergedCustomHeaders } : {}),
        ...(params.variables ? { variables: params.variables } : {}),
        ...(params.personas ? { personas: normalizePersonas(params.personas) } : {}),
      };
    }

    return this.request<any>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async updateProject(
    projectId: string,
    params: {
      name?: string;
      baseUrl?: string;
      sourceType?: string;
      sourceValue?: string;
      domain?: string;
      authConfig?: any;
      headers?: Record<string, string>;
      variables?: Record<string, any>;
      personas?: any[];
      config?: Record<string, any>;
    }
  ) {
    const existing = await this.getProject(projectId).catch(() => null);
    const payload: Record<string, any> = {};
    if (params.name !== undefined) payload.name = params.name;
    if (params.baseUrl !== undefined) payload.baseUrl = params.baseUrl;
    if (params.sourceType !== undefined) payload.sourceType = params.sourceType;
    if (params.sourceValue !== undefined) payload.sourceValue = params.sourceValue;
    if (params.domain !== undefined) payload.domain = params.domain;
    if (params.authConfig !== undefined) payload.authConfig = params.authConfig;

    if (
      params.headers !== undefined ||
      params.variables !== undefined ||
      params.personas !== undefined ||
      params.config !== undefined
    ) {
      const existingConfig = existing?.config || {};
      const nextCustomHeaders =
        params.headers !== undefined || params.config?.customHeaders !== undefined
          ? {
              ...(existingConfig.customHeaders || {}),
              ...(params.config?.customHeaders || {}),
              ...(params.headers || {}),
            }
          : existingConfig.customHeaders;

      payload.config = {
        ...existingConfig,
        ...(params.config || {}),
        ...(nextCustomHeaders !== undefined ? { customHeaders: nextCustomHeaders } : {}),
        ...(params.personas !== undefined ? { personas: normalizePersonas(params.personas) } : {}),
        ...(params.variables !== undefined
          ? {
              variables: {
                ...(existingConfig.variables || {}),
                ...params.variables,
              },
            }
          : {}),
      };
    }

    return this.request<any>(`/api/projects/${projectId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  }

  async listProjects() {
    return this.request<any[]>('/api/projects?limit=100');
  }

  async getProject(projectId: string) {
    return this.request<any>(`/api/projects/${projectId}`);
  }

  async getEndpoints(projectId: string) {
    return this.request<any[]>(`/api/projects/${projectId}/endpoints`);
  }

  async scanApi(projectId: string) {
    return this.request<any>(`/api/projects/${projectId}/scan`, {
      method: 'POST',
      body: '{}',
    });
  }

  async analyzeApi(
    projectId: string,
    options: {
      probeLive?: boolean;
      specUrl?: string;
      codebasePath?: string;
      controllerFilter?: string[];
      endpointFilter?: string;
    } = {}
  ) {
    return this.request<any>(
      `/api/projects/${projectId}/analyze`,
      {
        method: 'POST',
        body: JSON.stringify({
          probeLive: options.probeLive ?? false,
          useAi: false,
          specUrl: options.specUrl,
          codebasePath: options.codebasePath,
          controllerFilter: options.controllerFilter,
          endpointFilter: options.endpointFilter,
        }),
      },
      120000
    );
  }

  async runTests(
    projectId: string,
    options: {
      categories?: string[];
      endpointFilter?: string;
      excludeFlowSteps?: boolean;
      standaloneOnly?: boolean;
      includeDependencies?: boolean;
      scenarioIds?: string[];
      tags?: string[];
      skipUnresolvedState?: boolean;
      variables?: Record<string, any>;
      defaultHeaders?: Record<string, string>;
    } = {}
  ) {
    // Race against a 45-second soft budget so MCP stdio clients (default 60s timeout) never time out on large suites
    const runPromise = this.request<any>(`/api/projects/${projectId}/test`, {
      method: 'POST',
      body: JSON.stringify(options),
    });

    const timeoutSymbol = Symbol('MCP_SOFT_TIMEOUT');
    const raced = await Promise.race([
      runPromise,
      new Promise<typeof timeoutSymbol>((resolve) =>
        setTimeout(() => resolve(timeoutSymbol), 45000)
      ),
    ]);

    if (raced !== timeoutSymbol) {
      return raced;
    }

    // Suite is still running after 45s — look up the active runId so the agent can poll via qawire_get_results
    const runs = await this.request<any[]>(`/api/projects/${projectId}/runs`).catch(() => []);
    const activeRun = Array.isArray(runs) ? runs[0] : undefined;
    return {
      runId: activeRun?.id,
      status: activeRun?.status || 'running',
      totalScenarios: activeRun?.totalScenarios,
      passed: activeRun?.passed || 0,
      failed: activeRun?.failed || 0,
      healthScore: activeRun?.healthScore ?? null,
      backgroundContinuing: true,
    };
  }

  async waitForRunCompletion(runId: string, maxWaitMs: number = 45000) {
    const start = Date.now();
    let runData = await this.getRun(runId);
    let status = runData?.run?.status || runData?.status;
    while (runData && status === 'running' && Date.now() - start < maxWaitMs) {
      await new Promise((r) => setTimeout(r, 2000));
      runData = await this.getRun(runId);
      status = runData?.run?.status || runData?.status;
    }
    return runData;
  }

  async autoRefine(projectId: string, runId?: string) {
    return this.request<any>(`/api/projects/${projectId}/auto-refine`, {
      method: 'POST',
      body: JSON.stringify({ ...(runId ? { runId } : {}), useAi: false }),
    });
  }

  async fullPipeline(
    projectId: string,
    options: { probeLive?: boolean; defaultHeaders?: Record<string, string> } = {}
  ) {
    const pipelinePromise = this.request<any>(`/api/projects/${projectId}/full-pipeline`, {
      method: 'POST',
      body: JSON.stringify({
        ...options,
        useAi: false,
      }),
    });

    const timeoutSymbol = Symbol('MCP_SOFT_TIMEOUT');
    const raced = await Promise.race([
      pipelinePromise,
      new Promise<typeof timeoutSymbol>((resolve) =>
        setTimeout(() => resolve(timeoutSymbol), 45000)
      ),
    ]);

    if (raced !== timeoutSymbol) {
      return raced;
    }

    const runs = await this.request<any[]>(`/api/projects/${projectId}/runs`).catch(() => []);
    const activeRun = Array.isArray(runs) ? runs[0] : undefined;
    return {
      runId: activeRun?.id,
      status: activeRun?.status || 'running',
      totalScenarios: activeRun?.totalScenarios,
      passed: activeRun?.passed || 0,
      failed: activeRun?.failed || 0,
      healthScore: activeRun?.healthScore ?? null,
      backgroundContinuing: true,
    };
  }

  async getRun(runId: string) {
    return this.request<any>(`/api/runs/${runId}`);
  }

  async getReport(runId: string, format: string = 'markdown') {
    const url = `${this.baseUrl}/api/runs/${runId}/report?format=${format}`;
    const res = await this.fetchWithDiagnostics(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch report: HTTP ${res.status}`);
    }
    return res.text();
  }

  async compareRuns(projectId: string, baseId?: string, targetId?: string) {
    if (baseId && targetId) {
      return this.request<any>(`/api/projects/${projectId}/runs/compare?base=${baseId}&target=${targetId}`);
    }
    return this.request<any>(`/api/projects/${projectId}/runs/latest-diff`);
  }

  async sendRequest(params: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: any;
  }) {
    return this.request<any>('/api/manual/send', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  }

  async importBlueprint(projectId: string, blueprint: any) {
    return this.request<any>(`/api/projects/${projectId}/blueprint`, {
      method: 'POST',
      body: JSON.stringify({ blueprint }),
    });
  }

  async addScenario(projectId: string, scenario: any) {
    return this.request<any>(`/api/projects/${projectId}/scenarios`, {
      method: 'POST',
      body: JSON.stringify(scenario),
    });
  }

  async updateScenario(projectId: string, scenarioId: string, updates: any) {
    return this.request<any>(`/api/projects/${projectId}/scenarios/${scenarioId}`, {
      method: 'PUT',
      body: JSON.stringify(updates),
    });
  }

  async batchUpsertScenarios(projectId: string, scenarios: any[]) {
    return this.request<any>(`/api/projects/${projectId}/scenarios/batch`, {
      method: 'POST',
      body: JSON.stringify({ scenarios }),
    });
  }

  async deleteScenario(projectId: string, scenarioId: string) {
    return this.request<any>(`/api/projects/${projectId}/scenarios/${scenarioId}`, {
      method: 'DELETE',
    });
  }

  async runScenario(projectId: string, scenarioId: string) {
    return this.request<any>(`/api/projects/${projectId}/scenarios/${scenarioId}/run`, {
      method: 'POST',
      body: '{}',
    });
  }

  async listScenarios(projectId: string, category?: string) {
    const qs = category ? `?category=${encodeURIComponent(category)}&limit=1000` : '?limit=1000';
    return this.request<any[]>(`/api/projects/${projectId}/scenarios${qs}`);
  }

  async getEndpointResponseFields(projectId: string, endpointId: string) {
    return this.request<any>(
      `/api/projects/${projectId}/endpoints/${endpointId}/response-fields`
    );
  }

  async listFlows(projectId: string) {
    return this.request<any[]>(`/api/projects/${projectId}/flows`);
  }

  async createFlow(projectId: string, payload: any) {
    return this.request<any>(`/api/projects/${projectId}/flows`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async runFlow(projectId: string, flowId: string, env?: string) {
    return this.request<any>(`/api/projects/${projectId}/flows/${flowId}/run`, {
      method: 'POST',
      body: JSON.stringify(env ? { env } : {}),
    });
  }

  async generateFrontendGuide(
    projectId: string,
    options: {
      runId?: string;
      targetStack?: 'agnostic' | 'nextjs' | 'flutter' | 'vue';
      language?: 'en' | 'ar' | 'bilingual';
      controllerFilter?: string[];
    } = {}
  ) {
    return this.request<any>(`/api/projects/${projectId}/frontend-guide`, {
      method: 'POST',
      body: JSON.stringify({
        ...options,
        useAi: false,
      }),
    });
  }

  async getFrontendGuide(
    projectId: string,
    options: { guideId?: string; format?: 'json' | 'markdown' | 'prompt'; stack?: string } = {}
  ) {
    if (options.format === 'markdown') {
      let gid = options.guideId;
      if (!gid) {
        const latest = await this.request<any>(`/api/projects/${projectId}/frontend-guide?latest=true`);
        if (!latest?.id) return null;
        gid = latest.id;
      }
      const qs = new URLSearchParams({ format: 'markdown' });
      if (options.stack) qs.set('stack', options.stack);
      const res = await this.fetchWithDiagnostics(
        `${this.baseUrl}/api/projects/${projectId}/frontend-guide/${gid}/export?${qs.toString()}`
      );
      if (!res.ok) throw new Error(`Failed to fetch markdown guide: HTTP ${res.status}`);
      return res.text();
    }

    if (options.guideId) {
      return this.request<any>(`/api/projects/${projectId}/frontend-guide/${options.guideId}`);
    }
    return this.request<any | null>(`/api/projects/${projectId}/frontend-guide?latest=true`);
  }

  async discoverProtocols(projectId: string, options: any = {}) {
    return this.request<any>(`/api/projects/${projectId}/protocols/discover`, {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  async getProtocolCatalog(projectId: string) {
    return this.request<{ grpc: any | null; websocket: any | null }>(
      `/api/projects/${projectId}/protocols/catalog`
    );
  }

  async listProtocolTests(projectId: string, protocol?: 'websocket' | 'grpc') {
    const qs = protocol ? `?protocol=${encodeURIComponent(protocol)}` : '';
    return this.request<any[]>(`/api/projects/${projectId}/protocols/tests${qs}`);
  }

  async saveProtocolTest(
    projectId: string,
    data: {
      testId?: string;
      protocol?: 'websocket' | 'grpc';
      name?: string;
      description?: string;
      tags?: string[];
      spec?: any;
    }
  ) {
    if (data.testId) {
      const { testId, protocol: _p, ...updates } = data;
      return this.request<any>(`/api/projects/${projectId}/protocols/tests/${testId}`, {
        method: 'PUT',
        body: JSON.stringify(updates),
      });
    }
    return this.request<any>(`/api/projects/${projectId}/protocols/tests`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async listProtocolRuns(projectId: string, protocol?: 'websocket' | 'grpc', limit: number = 30) {
    const qs = new URLSearchParams();
    if (protocol) qs.set('protocol', protocol);
    qs.set('limit', String(limit));
    return this.request<any[]>(`/api/projects/${projectId}/protocols/runs?${qs.toString()}`);
  }

  async runWebSocketTest(projectId: string, options: { testId?: string; spec?: any }) {
    return this.request<any>(
      `/api/projects/${projectId}/protocols/ws/run`,
      {
        method: 'POST',
        body: JSON.stringify(options),
      },
      125000
    );
  }

  async inspectGrpcServices(projectId: string, options: any) {
    return this.request<{ services: any[] }>(`/api/projects/${projectId}/protocols/grpc/inspect`, {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }

  async runGrpcTest(projectId: string, options: { testId?: string; spec?: any }) {
    return this.request<any>(
      `/api/projects/${projectId}/protocols/grpc/run`,
      {
        method: 'POST',
        body: JSON.stringify(options),
      },
      65000
    );
  }

  async runLoadTest(
    projectId: string,
    options: { profileId?: string; config?: any; thresholds?: any; waitForCompletion?: boolean; timeoutMs?: number }
  ) {
    const started = await this.request<{ runId: string; status: string }>(
      `/api/projects/${projectId}/load-tests/run`,
      {
        method: 'POST',
        body: JSON.stringify({
          ...(options.profileId ? { profileId: options.profileId } : {}),
          ...(options.config ? { config: options.config } : {}),
          ...(options.thresholds ? { thresholds: options.thresholds } : {}),
        }),
      }
    );

    if (!options.waitForCompletion) {
      return started;
    }

    const deadline = Date.now() + Math.min(45000, options.timeoutMs ?? 45000);
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1000));
      const run = await this.getLoadRun(projectId, started.runId);
      if (run.status !== 'running') {
        return run;
      }
    }
    return this.getLoadRun(projectId, started.runId);
  }

  async getLoadRun(projectId: string, runId: string) {
    return this.request<any>(`/api/projects/${projectId}/load-tests/runs/${runId}`);
  }
}

