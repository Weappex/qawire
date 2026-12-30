export interface PrecedenceInfo {
  rank: number;
  code: string;
  label: string;
}

export interface HierarchyOperationItem {
  id: string;
  endpointId: string;
  name: string;
  description?: string | null;
  category: string;
  subcategory?: string | null;
  priority: string;
  executionOrder: number;
  precedenceRank: number;
  precedenceLabel: string;
  dependsOn: string[];
  producesState: Record<string, string>;
  requiresState: Record<string, string>;
  lastStatus?: string | null;
  enabled?: boolean;
  raw: any;
}

export interface HierarchyEndpointGroup {
  endpointId: string;
  method: string;
  path: string;
  summary: string;
  controller: string;
  authRequired: boolean;
  fieldCount: number;
  precedence: number;
  lastTestStatus?: string | null;
  totalOperations: number;
  passedCount: number;
  failedCount: number;
  operations: HierarchyOperationItem[];
  raw: any;
}

export interface HierarchyControllerGroup {
  name: string;
  precedence: PrecedenceInfo;
  orderIndex: number;
  totalEndpoints: number;
  totalOperations: number;
  passedCount: number;
  failedCount: number;
  passRate: number;
  endpoints: HierarchyEndpointGroup[];
}

export interface ReportOperationItem {
  resultId: string;
  scenarioId: string;
  endpointId: string;
  name: string;
  category: string;
  priority: string;
  executionOrder: number;
  precedenceRank: number;
  precedenceLabel: string;
  dependsOn: string[];
  producesState: Record<string, string>;
  status: string;
  statusCode: number | null;
  durationMs: number;
  assertionsPassed: number;
  assertionsFailed: number;
  hasSecurityLeak: boolean;
  failedAssertions: Array<{
    type: string;
    description: string;
    message: string | null;
    expected?: any;
    actual?: any;
  }>;
  request?: any;
  response?: any;
  assertions?: any[];
}

export interface ReportEndpointGroup {
  endpointId: string;
  method: string;
  path: string;
  summary: string;
  authRequired: boolean;
  precedence: number;
  totalOperations: number;
  passed: number;
  failed: number;
  skipped: number;
  securityLeaks: number;
  avgDurationMs: number;
  operations: ReportOperationItem[];
}

export interface ReportControllerGroup {
  name: string;
  precedence: PrecedenceInfo;
  orderIndex: number;
  totalEndpoints: number;
  totalOperations: number;
  passed: number;
  failed: number;
  skipped: number;
  securityLeaks: number;
  passRate: number;
  avgDurationMs: number;
  endpoints: ReportEndpointGroup[];
}

const P1_AUTH_KEYWORDS = [
  'auth',
  'authentication',
  'login',
  'oauth',
  'identity',
  'token',
  'session',
  'onboarding',
  'register',
];

const P2_CONFIG_KEYWORDS = [
  'user',
  'users',
  'role',
  'roles',
  'permission',
  'permissions',
  'setting',
  'settings',
  'config',
  'configuration',
  'tenant',
  'tenants',
  'organization',
  'organizations',
  'branch',
  'branches',
  'health',
  'system',
];

const P3_MASTER_KEYWORDS = [
  'academic',
  'department',
  'departments',
  'staff',
  'teacher',
  'teachers',
  'hr',
  'employee',
  'employees',
  'student',
  'students',
  'guardian',
  'guardians',
  'parent',
  'parents',
  'customer',
  'customers',
  'product',
  'products',
  'catalog',
  'category',
  'categories',
  'inventory',
  'facilit',
  'building',
  'room',
  'store',
];

const P5_AUDIT_KEYWORDS = [
  'audit',
  'security',
  'compliance',
  'quality',
  'hardening',
  'report',
  'reports',
  'analytic',
  'analytics',
  'metric',
  'metrics',
  'log',
  'logs',
  'webhook',
  'webhooks',
  'export',
];

function toDisplayName(raw: string): string {
  let cleaned = raw
    .replace(/Controller$/i, '')
    .trim();

  // Group Vertical-Slice / REPR action-endpoint tags (e.g. CreateAttachmentEndpoint, GetAllAttachmentsEndpoint)
  // under their unified resource category (e.g. "Attachment" / "Dynamic Field Category")
  if (/Endpoint$/i.test(cleaned)) {
    cleaned = cleaned
      .replace(/Endpoint$/i, '')
      .replace(
        /^(?:Create|Add|Update|Edit|Delete|Remove|GetAll|GetByIds|GetById|GetPage|Get|List|SetValue|SetRecord|Set|ChangeState|ChangeStatus|Change|Resolve|Retry|Publish|Close|Acknowledge|Answer|Read|ExpireDate|LookupBy|Lookup)/i,
        ''
      )
      .trim();
    // Normalize simple plurals so "Attachments" & "Attachment" merge cleanly
    if (/ies$/i.test(cleaned) && cleaned.length > 4) {
      cleaned = cleaned.replace(/ies$/i, 'y');
    } else if (/s$/i.test(cleaned) && !/(ss|us|is|status)$/i.test(cleaned) && cleaned.length > 3) {
      cleaned = cleaned.replace(/s$/i, '');
    }
  }

  cleaned = cleaned
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  if (!cleaned) return 'General';
  return cleaned
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

const PUBLIC_AUTH_BOOTSTRAP_PATTERNS = [
  /\/auth\/(login|signin|register|signup|refresh-token|refresh|forgot-password|reset-password|verify-email)\b/i,
  /\/identity\/(login|register|token|refresh)\b/i,
  /\/onboarding\/register\b/i,
  /\/(login|signin|signup|forgot-password|reset-password)\/?$/i,
];

const PUBLIC_HEALTH_DOCS_PATTERNS = [
  /^\/(?:(?:api\/)?v\d+(?:\.\d+)?\/|api\/)?(health|healthz|ready|readyz|livez|ping|status|swagger|openapi)(?:\/(?:live|ready|json|v\d+\/swagger\.json))?\/?$/i,
];

/**
 * Returns true if an endpoint path represents a standard public bootstrap/auth/health route
 * that should NOT be flagged as broken auth when global OpenAPI security is inherited.
 * Health/status/docs routes are strictly anchored to root/versioned root and GET/HEAD only.
 */
export function isPublicBootstrapEndpoint(path: string, method?: string): boolean {
  const clean = String(path || '').split('?')[0].trim();
  if (!clean) return false;
  const upperMethod = method ? method.toUpperCase() : '';
  if (upperMethod === 'OPTIONS') return true;
  if (PUBLIC_AUTH_BOOTSTRAP_PATTERNS.some((re) => re.test(clean))) return true;
  if (!upperMethod || upperMethod === 'GET' || upperMethod === 'HEAD') {
    return PUBLIC_HEALTH_DOCS_PATTERNS.some((re) => re.test(clean));
  }
  return false;
}

/**
 * Resolve the canonical Controller / Category name for an endpoint.
 */
export function resolveControllerName(endpoint?: {
  tags?: string[] | null;
  path?: string | null;
  summary?: string | null;
} | null): string {
  if (!endpoint) return 'General';

  if (Array.isArray(endpoint.tags) && endpoint.tags.length > 0) {
    const firstTag = String(endpoint.tags[0] || '').trim();
    if (firstTag && firstTag.toLowerCase() !== 'default') {
      return toDisplayName(firstTag);
    }
  }

  const rawPath = String(endpoint.path || '').split('?')[0];
  const segments = rawPath
    .split('/')
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 0 &&
        !/^api$/i.test(s) &&
        !/^v\d+$/i.test(s) &&
        !s.startsWith('{') &&
        !s.startsWith(':')
    );

  if (segments.length > 0) {
    return toDisplayName(segments[0]);
  }

  return 'General';
}

/**
 * Determine execution precedence tier for a Controller / Category.
 * P1 Auth -> P2 Config/RBAC -> P3 Core Entities -> P4 Domain Operations -> P5 Audit & Compliance
 */
export function getControllerPrecedence(controllerName: string): PrecedenceInfo {
  const lower = controllerName.toLowerCase().replace(/\s+/g, '');

  if (P1_AUTH_KEYWORDS.some((kw) => lower === kw || lower.includes(kw))) {
    return { rank: 1, code: 'P1', label: 'Auth & Identity' };
  }
  if (P2_CONFIG_KEYWORDS.some((kw) => lower === kw || lower.startsWith(kw))) {
    return { rank: 2, code: 'P2', label: 'Access & Settings' };
  }
  if (P3_MASTER_KEYWORDS.some((kw) => lower === kw || lower.includes(kw))) {
    return { rank: 3, code: 'P3', label: 'Core Master Data' };
  }
  if (P5_AUDIT_KEYWORDS.some((kw) => lower === kw || lower.includes(kw))) {
    return { rank: 5, code: 'P5', label: 'Audit & Compliance' };
  }
  return { rank: 4, code: 'P4', label: 'Domain Operations' };
}

/**
 * Determine CRUD / lifecycle execution precedence for an endpoint inside its controller.
 */
export function getEndpointPrecedence(method: string, path: string): number {
  const m = String(method || 'GET').toUpperCase();
  const lowerPath = String(path || '').toLowerCase();

  // Auth lifecycle precedence
  if (lowerPath.includes('/register') || lowerPath.includes('/signup')) return 1;
  if (lowerPath.includes('/login') || lowerPath.includes('/signin') || lowerPath.includes('/token')) return 2;
  if (lowerPath.includes('/refresh')) return 3;
  if (lowerPath.endsWith('/me') || lowerPath.includes('/profile')) return 4;
  if (lowerPath.includes('/logout') || lowerPath.includes('/revoke')) return 90;

  const hasParam = /\{[^}]+\}|:[a-zA-Z_]/.test(lowerPath);
  const isActionPost =
    m === 'POST' &&
    (hasParam ||
      /\/(activate|deactivate|approve|reject|cancel|start|stop|generate|auto-generate|assign|submit|grade|verify|sync|provision|schedule|export)$/.test(
        lowerPath
      ));

  if (m === 'POST' && !isActionPost) return 10; // Create resource first
  if (m === 'GET' && !hasParam) return 20;      // List / collection read
  if (m === 'GET' && hasParam) return 30;       // Single resource read
  if (isActionPost) return 40;                  // State transitions / actions
  if (m === 'PUT' || m === 'PATCH') return 50;  // Update resource
  if (m === 'DELETE') return 60;                // Cleanup / delete last
  return 70;
}

/**
 * Determine execution precedence for an operation/scenario within an endpoint.
 */
export function getOperationPrecedence(scenario: {
  category?: string | null;
  subcategory?: string | null;
  producesState?: Record<string, string> | null;
  dependsOn?: string[] | null;
}): { rank: number; label: string } {
  const producesCount = scenario.producesState ? Object.keys(scenario.producesState).length : 0;
  const cat = String(scenario.category || 'happy').toLowerCase();

  if (producesCount > 0 && cat === 'happy') {
    return { rank: 1, label: 'Prerequisite' };
  }
  if (cat === 'happy') return { rank: 2, label: 'Happy Path' };
  if (cat === 'business') return { rank: 3, label: 'Business Flow' };
  if (cat === 'validation') return { rank: 4, label: 'Validation' };
  if (cat === 'edge' || cat === 'edge_case') return { rank: 5, label: 'Edge Case' };
  if (cat === 'security') return { rank: 6, label: 'Security Probe' };
  return { rank: 7, label: 'General' };
}

/**
 * Group endpoints and their scenarios into a precedence-ordered Controller -> Endpoint -> Operations tree.
 */
export function buildScenarioHierarchy(
  endpoints: any[],
  scenarios: any[]
): HierarchyControllerGroup[] {
  const endpointById = new Map<string, any>();
  const endpointByKey = new Map<string, any>();

  for (const ep of endpoints || []) {
    endpointById.set(ep.id, ep);
    const key = `${String(ep.method || 'GET').toUpperCase()}:${String(ep.path || '')}`;
    endpointByKey.set(key, ep);
  }

  // Group scenarios by endpointId (or synthetic key if orphan)
  const scenariosByEndpoint = new Map<string, any[]>();
  const syntheticEndpoints = new Map<string, any>();

  for (const sc of scenarios || []) {
    let epId = sc.endpointId;
    if (!epId || !endpointById.has(epId)) {
      const m = String(sc.request?.method || 'GET').toUpperCase();
      const p = String(sc.request?.path || '/');
      const matched = endpointByKey.get(`${m}:${p}`);
      if (matched) {
        epId = matched.id;
      } else {
        epId = `synthetic:${m}:${p}`;
        if (!syntheticEndpoints.has(epId)) {
          syntheticEndpoints.set(epId, {
            id: epId,
            method: m,
            path: p,
            summary: sc.name || `${m} ${p}`,
            tags: [],
            authRequired: false,
            fieldCount: 0,
          });
        }
      }
    }
    const list = scenariosByEndpoint.get(epId) || [];
    list.push(sc);
    scenariosByEndpoint.set(epId, list);
  }

  const allEndpoints = [...(endpoints || []), ...Array.from(syntheticEndpoints.values())];

  // Bucket endpoints by Controller name
  const controllerBuckets = new Map<string, HierarchyEndpointGroup[]>();

  for (const ep of allEndpoints) {
    const controller = resolveControllerName(ep);
    const epScenarios = scenariosByEndpoint.get(ep.id) || [];

    const operations: HierarchyOperationItem[] = epScenarios
      .map((sc) => {
        const prec = getOperationPrecedence(sc);
        return {
          id: sc.id,
          endpointId: ep.id,
          name: sc.name || 'Unnamed Scenario',
          description: sc.description || null,
          category: sc.category || 'happy',
          subcategory: sc.subcategory || null,
          priority: sc.priority || 'medium',
          executionOrder: 0,
          precedenceRank: prec.rank,
          precedenceLabel: prec.label,
          dependsOn: Array.isArray(sc.dependsOn) ? sc.dependsOn : [],
          producesState: sc.producesState && typeof sc.producesState === 'object' ? sc.producesState : {},
          requiresState: sc.requiresState && typeof sc.requiresState === 'object' ? sc.requiresState : {},
          lastStatus: sc.lastStatus || null,
          enabled: sc.enabled !== false,
          raw: sc,
        };
      })
      .sort((a, b) => {
        if (a.precedenceRank !== b.precedenceRank) return a.precedenceRank - b.precedenceRank;
        if (a.dependsOn.length !== b.dependsOn.length) return a.dependsOn.length - b.dependsOn.length;
        return a.name.localeCompare(b.name);
      });

    const passedCount = operations.filter((o) => o.lastStatus === 'passed').length;
    const failedCount = operations.filter((o) => o.lastStatus === 'failed').length;

    const epGroup: HierarchyEndpointGroup = {
      endpointId: ep.id,
      method: String(ep.method || 'GET').toUpperCase(),
      path: String(ep.path || '/'),
      summary: ep.summary || '',
      controller,
      authRequired: Boolean(ep.authRequired ?? (ep.isPublic === false)),
      fieldCount: ep.fieldCount ?? ep.fields?.length ?? 0,
      precedence: getEndpointPrecedence(ep.method, ep.path),
      lastTestStatus: ep.lastTestStatus || null,
      totalOperations: operations.length,
      passedCount,
      failedCount,
      operations,
      raw: ep,
    };

    const bucket = controllerBuckets.get(controller) || [];
    bucket.push(epGroup);
    controllerBuckets.set(controller, bucket);
  }

  // Sort endpoints within each controller and sort controllers by Precedence tier
  const controllers: HierarchyControllerGroup[] = Array.from(controllerBuckets.entries())
    .map(([name, epList]) => {
      epList.sort((a, b) => {
        if (a.precedence !== b.precedence) return a.precedence - b.precedence;
        if (a.path.length !== b.path.length) return a.path.length - b.path.length;
        return a.path.localeCompare(b.path);
      });

      const totalOperations = epList.reduce((acc, e) => acc + e.totalOperations, 0);
      const passedCount = epList.reduce((acc, e) => acc + e.passedCount, 0);
      const failedCount = epList.reduce((acc, e) => acc + e.failedCount, 0);
      const evaluated = passedCount + failedCount;

      return {
        name,
        precedence: getControllerPrecedence(name),
        orderIndex: 0,
        totalEndpoints: epList.length,
        totalOperations,
        passedCount,
        failedCount,
        passRate: evaluated > 0 ? Math.round((passedCount / evaluated) * 100) : 0,
        endpoints: epList,
      };
    })
    .sort((a, b) => {
      if (a.precedence.rank !== b.precedence.rank) return a.precedence.rank - b.precedence.rank;
      return a.name.localeCompare(b.name);
    });

  // Assign global sequential execution order across Controllers -> Endpoints -> Operations
  let globalOpSeq = 1;
  controllers.forEach((ctrl, idx) => {
    ctrl.orderIndex = idx + 1;
    for (const ep of ctrl.endpoints) {
      for (const op of ep.operations) {
        op.executionOrder = globalOpSeq++;
      }
    }
  });

  return controllers;
}

/**
 * Group test execution results into a precedence-ordered Controller -> Endpoint -> Operations report tree.
 */
export function buildReportHierarchy(params: {
  endpoints?: any[];
  scenarios?: any[];
  results: any[];
  includePayloads?: boolean;
}): ReportControllerGroup[] {
  const { endpoints = [], scenarios = [], results = [], includePayloads = false } = params;

  const endpointById = new Map<string, any>();
  const endpointByKey = new Map<string, any>();
  for (const ep of endpoints) {
    endpointById.set(ep.id, ep);
    endpointByKey.set(`${String(ep.method || 'GET').toUpperCase()}:${String(ep.path || '')}`, ep);
  }

  const scenarioById = new Map<string, any>();
  for (const sc of scenarios) {
    scenarioById.set(sc.id, sc);
  }

  // Bucket results by endpoint
  const endpointResultsMap = new Map<
    string,
    { ep: any; ops: ReportOperationItem[] }
  >();

  for (const r of results) {
    const req = r.request || r.requestData || {};
    const resp = r.response || r.responseData || {};
    const assertions: any[] = r.assertions || r.assertionsData || [];
    const sc = scenarioById.get(r.scenarioId);

    let ep = r.endpointId ? endpointById.get(r.endpointId) : null;
    if (!ep) {
      const method = String(req.method || sc?.request?.method || 'GET').toUpperCase();
      let reqPath = String(sc?.request?.path || req.path || '');
      if (!reqPath && req.url) {
        try {
          reqPath = new URL(req.url).pathname;
        } catch {
          reqPath = String(req.url);
        }
      }
      ep = endpointByKey.get(`${method}:${reqPath}`) || {
        id: r.endpointId || `ep:${method}:${reqPath}`,
        method,
        path: reqPath || '/',
        summary: sc?.name || `${method} ${reqPath}`,
        tags: [],
        authRequired: false,
      };
    }

    const epKey = ep.id;
    const prec = getOperationPrecedence(sc || { category: r.category || 'happy' });
    const failedAsserts = assertions
      .filter((a: any) => !a.passed)
      .map((a: any) => ({
        type: String(a.type || 'assertion'),
        description: String(a.description || a.type || 'Assertion'),
        message: a.message ? String(a.message) : null,
        expected: a.expected,
        actual: a.actual,
      }));

    const hasSecurityLeak = failedAsserts.some((a) => a.type === 'security');

    const op: ReportOperationItem = {
      resultId: r.id,
      scenarioId: r.scenarioId,
      endpointId: ep.id,
      name: sc?.name || r.scenarioName || `${ep.method} ${ep.path} (${r.scenarioId})`,
      category: sc?.category || r.category || 'general',
      priority: sc?.priority || 'medium',
      executionOrder: 0,
      precedenceRank: prec.rank,
      precedenceLabel: prec.label,
      dependsOn: Array.isArray(sc?.dependsOn) ? sc.dependsOn : [],
      producesState: sc?.producesState && typeof sc.producesState === 'object' ? sc.producesState : {},
      status: r.status || 'failed',
      statusCode: resp?.statusCode ?? null,
      durationMs: r.duration ?? 0,
      assertionsPassed: r.assertionsPassed ?? assertions.filter((a: any) => a.passed).length,
      assertionsFailed: r.assertionsFailed ?? failedAsserts.length,
      hasSecurityLeak,
      failedAssertions: failedAsserts,
      ...(includePayloads ? { request: req, response: resp, assertions } : {}),
    };

    const existing = endpointResultsMap.get(epKey);
    if (existing) {
      existing.ops.push(op);
    } else {
      endpointResultsMap.set(epKey, { ep, ops: [op] });
    }
  }

  // Group endpoints into Controllers
  const controllerBuckets = new Map<string, ReportEndpointGroup[]>();

  for (const { ep, ops } of endpointResultsMap.values()) {
    ops.sort((a, b) => {
      if (a.precedenceRank !== b.precedenceRank) return a.precedenceRank - b.precedenceRank;
      if (a.dependsOn.length !== b.dependsOn.length) return a.dependsOn.length - b.dependsOn.length;
      return a.name.localeCompare(b.name);
    });

    const controller = resolveControllerName(ep);
    const passed = ops.filter((o) => o.status === 'passed').length;
    const failed = ops.filter((o) => o.status === 'failed').length;
    const skipped = ops.filter((o) => o.status === 'skipped').length;
    const securityLeaks = ops.filter((o) => o.hasSecurityLeak).length;
    const avgDurationMs =
      ops.length > 0 ? Math.round(ops.reduce((acc, o) => acc + o.durationMs, 0) / ops.length) : 0;

    const epGroup: ReportEndpointGroup = {
      endpointId: ep.id,
      method: String(ep.method || 'GET').toUpperCase(),
      path: String(ep.path || '/'),
      summary: ep.summary || '',
      authRequired: Boolean(ep.authRequired ?? (ep.isPublic === false)),
      precedence: getEndpointPrecedence(ep.method, ep.path),
      totalOperations: ops.length,
      passed,
      failed,
      skipped,
      securityLeaks,
      avgDurationMs,
      operations: ops,
    };

    const list = controllerBuckets.get(controller) || [];
    list.push(epGroup);
    controllerBuckets.set(controller, list);
  }

  const controllers: ReportControllerGroup[] = Array.from(controllerBuckets.entries())
    .map(([name, epList]) => {
      epList.sort((a, b) => {
        if (a.precedence !== b.precedence) return a.precedence - b.precedence;
        if (a.path.length !== b.path.length) return a.path.length - b.path.length;
        return a.path.localeCompare(b.path);
      });

      const totalOperations = epList.reduce((acc, e) => acc + e.totalOperations, 0);
      const passed = epList.reduce((acc, e) => acc + e.passed, 0);
      const failed = epList.reduce((acc, e) => acc + e.failed, 0);
      const skipped = epList.reduce((acc, e) => acc + e.skipped, 0);
      const securityLeaks = epList.reduce((acc, e) => acc + e.securityLeaks, 0);
      const totalDur = epList.reduce(
        (acc, e) => acc + e.operations.reduce((s, o) => s + o.durationMs, 0),
        0
      );

      return {
        name,
        precedence: getControllerPrecedence(name),
        orderIndex: 0,
        totalEndpoints: epList.length,
        totalOperations,
        passed,
        failed,
        skipped,
        securityLeaks,
        passRate: totalOperations > 0 ? Number(((passed / totalOperations) * 100).toFixed(1)) : 0,
        avgDurationMs: totalOperations > 0 ? Math.round(totalDur / totalOperations) : 0,
        endpoints: epList,
      };
    })
    .sort((a, b) => {
      if (a.precedence.rank !== b.precedence.rank) return a.precedence.rank - b.precedence.rank;
      return a.name.localeCompare(b.name);
    });

  let globalOpSeq = 1;
  controllers.forEach((ctrl, idx) => {
    ctrl.orderIndex = idx + 1;
    for (const ep of ctrl.endpoints) {
      for (const op of ep.operations) {
        op.executionOrder = globalOpSeq++;
      }
    }
  });

  return controllers;
}
