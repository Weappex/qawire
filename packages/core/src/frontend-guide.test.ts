import { describe, it, expect, vi } from 'vitest';
import {
  FrontendGuideBuilder,
  FrontendGuideWriter,
  FrontendGuideAgent,
  LLMClient,
  retargetGuideStack,
  sanitizeGuideValue,
} from './index.js';
import type {
  Endpoint,
  Field,
  Project,
  TestResult,
  TestRun,
  TestScenario,
  ValidationRule,
} from '@qawire/shared';

describe('Post-Test Frontend Implementation Guide (@qawire/core)', () => {
  const now = '2026-11-27T00:00:00.000Z';

  const sampleProject: Project = {
    id: 'prj_demo',
    name: 'Commerce <script>alert(1)</script> API',
    description: 'Live commerce backend',
    baseUrl: 'https://api.example.com/v1',
    sourceType: 'openapi',
    sourceValue: null,
    authConfig: { type: 'bearer' },
    domain: 'ecommerce',
    status: 'completed',
    lastScanAt: now,
    lastTestAt: now,
    endpointCount: 5,
    scenarioCount: 6,
    lastHealthScore: 84,
    config: {
      slo: { p95MaxDurationMs: 400 },
      personas: [
        { id: 'p_admin', key: 'admin', name: 'Admin', authConfig: null },
        { id: 'p_cust', key: 'customer', name: 'Customer', authConfig: null },
      ],
    },
    createdAt: now,
    updatedAt: now,
  };

  const sampleRun: TestRun = {
    id: 'run_01',
    projectId: 'prj_demo',
    scope: 'full',
    scopeTargetId: null,
    status: 'completed',
    startedAt: now,
    completedAt: now,
    duration: 1200,
    config: { environment: 'local', parallelism: 4, rateLimit: 10, timeout: 5000, retries: 0 },
    totalScenarios: 5,
    executed: 5,
    passed: 4,
    failed: 1,
    skipped: 0,
    warnings: 0,
    errors: 0,
    passRate: 80,
    healthScore: 84,
    bugsFound: 1,
    securityIssues: 0,
    createdAt: now,
  };

  const endpoints: Endpoint[] = [
    {
      id: 'ep_login',
      projectId: 'prj_demo',
      path: '/auth/login',
      method: 'POST',
      fullPath: '/auth/login',
      operationId: 'login',
      summary: 'Login',
      description: null,
      tags: ['Auth'],
      deprecated: false,
      authRequired: false,
      authType: null,
      contentType: 'application/json',
      successStatusCode: 200,
      responseSchema: null,
      discoveredBy: 'openapi_spec',
      confidence: 1,
      dependsOn: [],
      fieldCount: 2,
      validationCount: 1,
      scenarioCount: 1,
      lastTestStatus: 'passed',
      discoveredAt: now,
      lastProbedAt: null,
      lastTestedAt: now,
    },
    {
      id: 'ep_cats',
      projectId: 'prj_demo',
      path: '/categories',
      method: 'GET',
      fullPath: '/categories',
      operationId: 'listCategories',
      summary: 'List Categories',
      description: null,
      tags: ['Categories'],
      deprecated: false,
      authRequired: true,
      authType: 'bearer',
      contentType: 'application/json',
      successStatusCode: 200,
      responseSchema: null,
      discoveredBy: 'openapi_spec',
      confidence: 1,
      dependsOn: [],
      fieldCount: 0,
      validationCount: 0,
      scenarioCount: 1,
      lastTestStatus: 'passed',
      discoveredAt: now,
      lastProbedAt: null,
      lastTestedAt: now,
    },
    {
      id: 'ep_products_list',
      projectId: 'prj_demo',
      path: '/products',
      method: 'GET',
      fullPath: '/products',
      operationId: 'listProducts',
      summary: 'List Products',
      description: null,
      tags: ['Products'],
      deprecated: false,
      authRequired: true,
      authType: 'bearer',
      contentType: 'application/json',
      successStatusCode: 200,
      responseSchema: null,
      discoveredBy: 'openapi_spec',
      confidence: 1,
      dependsOn: [],
      fieldCount: 1,
      validationCount: 0,
      scenarioCount: 1,
      lastTestStatus: 'passed',
      discoveredAt: now,
      lastProbedAt: null,
      lastTestedAt: now,
    },
    {
      id: 'ep_products_create',
      projectId: 'prj_demo',
      path: '/products',
      method: 'POST',
      fullPath: '/products',
      operationId: 'createProduct',
      summary: 'Create Product',
      description: null,
      tags: ['Products'],
      deprecated: false,
      authRequired: true,
      authType: 'bearer',
      contentType: 'application/json',
      successStatusCode: 201,
      responseSchema: null,
      discoveredBy: 'openapi_spec',
      confidence: 1,
      dependsOn: [],
      fieldCount: 2,
      validationCount: 1,
      scenarioCount: 2,
      lastTestStatus: 'passed',
      discoveredAt: now,
      lastProbedAt: null,
      lastTestedAt: now,
    },
    {
      id: 'ep_orders_export',
      projectId: 'prj_demo',
      path: '/orders/export',
      method: 'GET',
      fullPath: '/orders/export',
      operationId: 'exportOrders',
      summary: 'Export Orders',
      description: '<script>alert(1)</script>',
      tags: ['Orders'],
      deprecated: false,
      authRequired: true,
      authType: 'bearer',
      contentType: 'application/json',
      successStatusCode: 200,
      responseSchema: null,
      discoveredBy: 'openapi_spec',
      confidence: 1,
      dependsOn: [],
      fieldCount: 0,
      validationCount: 0,
      scenarioCount: 1,
      lastTestStatus: 'failed',
      discoveredAt: now,
      lastProbedAt: null,
      lastTestedAt: now,
    },
  ];

  const fieldsByEndpoint = new Map<string, Field[]>([
    [
      'ep_products_create',
      [
        {
          id: 'f_title',
          endpointId: 'ep_products_create',
          location: 'body',
          name: 'title',
          path: 'title',
          parentPath: null,
          depth: 0,
          type: 'string',
          format: null,
          required: true,
          nullable: false,
          minLength: 3,
          maxLength: 100,
          pattern: null,
          minimum: null,
          maximum: null,
          exclusiveMin: false,
          exclusiveMax: false,
          multipleOf: null,
          minItems: null,
          maxItems: null,
          uniqueItems: false,
          enumValues: null,
          isUnique: false,
          isForeignKey: false,
          foreignKeyRef: null,
          description: null,
          example: 'Wireless Mouse',
          defaultValue: null,
          discoveredBy: 'openapi_spec',
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'f_cat',
          endpointId: 'ep_products_create',
          location: 'body',
          name: 'categoryId',
          path: 'categoryId',
          parentPath: null,
          depth: 0,
          type: 'string',
          format: 'uuid',
          required: true,
          nullable: false,
          minLength: null,
          maxLength: null,
          pattern: null,
          minimum: null,
          maximum: null,
          exclusiveMin: false,
          exclusiveMax: false,
          multipleOf: null,
          minItems: null,
          maxItems: null,
          uniqueItems: false,
          enumValues: null,
          isUnique: false,
          isForeignKey: true,
          foreignKeyRef: 'categories',
          description: null,
          example: null,
          defaultValue: null,
          discoveredBy: 'openapi_spec',
          createdAt: now,
          updatedAt: now,
        },
      ],
    ],
  ]);

  const validationsByEndpoint = new Map<string, ValidationRule[]>([
    [
      'ep_products_create',
      [
        {
          id: 'vr_1',
          fieldId: 'f_title',
          endpointId: 'ep_products_create',
          type: 'minLength',
          params: { min: 3 },
          errorHttpStatus: 422,
          errorMessage: 'Title must be at least 3 chars',
          errorCode: 'MIN_LENGTH',
          errorPath: 'title',
          discoveredBy: 'probe',
          verified: true,
          verifiedAt: now,
          description: null,
          severity: 'medium',
          createdAt: now,
          updatedAt: now,
        },
      ],
    ],
  ]);

  const scenarios: TestScenario[] = [
    {
      id: 'sc_login',
      endpointId: 'ep_login',
      projectId: 'prj_demo',
      flowId: null,
      flowStepId: null,
      category: 'happy',
      subcategory: null,
      priority: 'high',
      tags: [],
      name: 'Login Happy',
      description: 'Login',
      request: { method: 'POST', path: '/auth/login', headers: {}, body: { email: 'a@b.com', password: 'secret' } },
      expected: { statusCode: 200 },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      generatedBy: 'scenario_agent',
      enabled: true,
      lastStatus: 'passed',
      lastRunAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sc_prod_list',
      endpointId: 'ep_products_list',
      projectId: 'prj_demo',
      flowId: null,
      flowStepId: null,
      category: 'happy',
      subcategory: null,
      priority: 'high',
      tags: [],
      name: 'List Products Happy',
      description: 'List',
      request: { method: 'GET', path: '/products', headers: {}, persona: 'customer' },
      expected: { statusCode: 200 },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      generatedBy: 'scenario_agent',
      enabled: true,
      lastStatus: 'passed',
      lastRunAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sc_prod_create_admin',
      endpointId: 'ep_products_create',
      projectId: 'prj_demo',
      flowId: null,
      flowStepId: null,
      category: 'happy',
      subcategory: null,
      priority: 'high',
      tags: [],
      name: 'Admin Create Product',
      description: 'Create',
      request: { method: 'POST', path: '/products', headers: {}, persona: 'admin' },
      expected: { statusCode: 201 },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      generatedBy: 'scenario_agent',
      enabled: true,
      lastStatus: 'passed',
      lastRunAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sc_prod_create_cust_403',
      endpointId: 'ep_products_create',
      projectId: 'prj_demo',
      flowId: null,
      flowStepId: null,
      category: 'security',
      subcategory: null,
      priority: 'high',
      tags: [],
      name: 'Customer Forbidden Create Product',
      description: 'RBAC check',
      request: { method: 'POST', path: '/products', headers: {}, persona: 'customer' },
      expected: { statusCode: 403 },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      generatedBy: 'scenario_agent',
      enabled: true,
      lastStatus: 'passed',
      lastRunAt: now,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'sc_export_500',
      endpointId: 'ep_orders_export',
      projectId: 'prj_demo',
      flowId: null,
      flowStepId: null,
      category: 'happy',
      subcategory: null,
      priority: 'high',
      tags: [],
      name: 'Export Orders Happy',
      description: 'Export',
      request: { method: 'GET', path: '/orders/export', headers: {}, persona: 'admin' },
      expected: { statusCode: 200 },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      generatedBy: 'scenario_agent',
      enabled: true,
      lastStatus: 'failed',
      lastRunAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const fakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0In0.sig123';

  const results: TestResult[] = [
    {
      id: 'res_1',
      runId: 'run_01',
      scenarioId: 'sc_login',
      endpointId: 'ep_login',
      status: 'passed',
      request: { method: 'POST', url: 'https://api.example.com/v1/auth/login', headers: {} },
      response: {
        statusCode: 200,
        headers: {},
        body: { accessToken: fakeJwt, refreshToken: 'secret_ref_999', user: { id: 'u1' } },
        size: 120,
      },
      duration: 85,
      assertions: [],
      assertionsPassed: 1,
      assertionsFailed: 0,
      retryCount: 0,
      createdAt: now,
    },
    {
      id: 'res_2',
      runId: 'run_01',
      scenarioId: 'sc_prod_list',
      endpointId: 'ep_products_list',
      status: 'passed',
      request: { method: 'GET', url: 'https://api.example.com/v1/products', headers: {}, persona: 'customer' } as any,
      response: {
        statusCode: 200,
        headers: {},
        body: { data: [{ id: 'p1', title: 'Mouse', price: 29.99, status: 'active' }] },
        size: 150,
      },
      duration: 520, // Exceeds 400ms SLO
      assertions: [],
      assertionsPassed: 1,
      assertionsFailed: 0,
      retryCount: 0,
      createdAt: now,
    },
    {
      id: 'res_3',
      runId: 'run_01',
      scenarioId: 'sc_prod_create_admin',
      endpointId: 'ep_products_create',
      status: 'passed',
      request: { method: 'POST', url: 'https://api.example.com/v1/products', headers: {}, persona: 'admin' } as any,
      response: {
        statusCode: 201,
        headers: {},
        body: { id: 'p2', title: 'Keyboard' },
        size: 60,
      },
      duration: 110,
      assertions: [],
      assertionsPassed: 1,
      assertionsFailed: 0,
      retryCount: 0,
      createdAt: now,
    },
    {
      id: 'res_4',
      runId: 'run_01',
      scenarioId: 'sc_prod_create_cust_403',
      endpointId: 'ep_products_create',
      status: 'passed',
      request: { method: 'POST', url: 'https://api.example.com/v1/products', headers: {}, persona: 'customer' } as any,
      response: {
        statusCode: 403,
        headers: {},
        body: { error: 'Forbidden', apiKey: 'sk_live_secret_do_not_leak' },
        size: 60,
      },
      duration: 50,
      assertions: [],
      assertionsPassed: 1,
      assertionsFailed: 0,
      retryCount: 0,
      createdAt: now,
    },
    {
      id: 'res_5',
      runId: 'run_01',
      scenarioId: 'sc_export_500',
      endpointId: 'ep_orders_export',
      status: 'failed',
      request: { method: 'GET', url: 'https://api.example.com/v1/orders/export', headers: {}, persona: 'admin' } as any,
      response: {
        statusCode: 500,
        headers: {},
        body: { error: 'NullReferenceException <script>alert(1)</script>' },
        size: 80,
      },
      duration: 210,
      assertions: [],
      assertionsPassed: 0,
      assertionsFailed: 1,
      error: { type: 'assertion_error', message: 'Expected 200 but got 500' },
      retryCount: 0,
      createdAt: now,
    },
  ];

  it('sanitizes JWTs and sensitive keys recursively', () => {
    const cleaned = sanitizeGuideValue({
      token: fakeJwt,
      nested: { password: '123', safeField: 'hello', jwtVal: fakeJwt },
    }) as any;
    expect(cleaned.token).toBe('<REDACTED_JWT>');
    expect(cleaned.nested.password).toBe('<REDACTED>');
    expect(cleaned.nested.jwtVal).toBe('<REDACTED_JWT>');
    expect(cleaned.nested.safeField).toBe('hello');
  });

  it('builds deterministic guide with live JSONPath bindings, FK lookups, persona RBAC, SLO hints, and blocked APIs', () => {
    const builder = new FrontendGuideBuilder();
    const guide = builder.build({
      project: sampleProject,
      run: sampleRun,
      endpoints,
      fieldsByEndpoint,
      validationsByEndpoint,
      flows: [],
      scenarios,
      results,
      options: { targetStack: 'nextjs', language: 'bilingual' },
    });

    expect(guide.generationMode).toBe('deterministic');
    expect(guide.summary.blockedEndpoints).toBe(1);
    expect(guide.blockedEndpoints[0].path).toBe('/orders/export');
    expect(guide.blockedEndpoints[0].statusCode).toBe(500);
    expect(guide.aiCodingPrompt).toContain('BLOCKED BACKEND ENDPOINTS');
    expect(guide.aiCodingPrompt).toContain('/orders/export');

    const productsScreen = guide.screens.find((s) => s.controller === 'Products');
    expect(productsScreen).toBeDefined();
    expect(productsScreen!.readiness).toBe('degraded'); // 520ms > 400ms SLO
    expect(productsScreen!.performanceHints.some((h) => h.includes('520ms'))).toBe(true);

    // Real 2xx JSONPath bindings
    const bindings = productsScreen!.uiSections[0].bindings;
    expect(bindings.some((b) => b.jsonPath === '$.data[].price' && b.displayWidget === 'currency')).toBe(true);
    expect(bindings.some((b) => b.jsonPath === '$.data[].status' && b.displayWidget === 'badge')).toBe(true);

    // FK Lookup dropdown wired automatically to GET /categories
    const createForm = productsScreen!.forms.find((f) => f.method === 'POST');
    expect(createForm).toBeDefined();
    const catField = createForm!.fields.find((f) => f.name === 'categoryId');
    expect(catField?.lookupEndpoint?.path).toBe('/categories');

    // Persona access matrix on Create button
    const createBtn = productsScreen!.actions.find((a) => a.method === 'POST');
    expect(createBtn?.allowedPersonas).toContain('admin');
    expect(createBtn?.forbiddenPersonas).toContain('customer');

    // Zero JWT/secret leakage in serialized guide
    const serialized = JSON.stringify(guide);
    expect(serialized).not.toContain(fakeJwt);
    expect(serialized).not.toContain('secret_ref_999');
    expect(serialized).not.toContain('sk_live_secret_do_not_leak');
  });

  it('renders valid snippets across all 4 stacks and XSS-safe HTML/Markdown', () => {
    const builder = new FrontendGuideBuilder();
    const base = builder.build({
      project: sampleProject,
      run: sampleRun,
      endpoints,
      fieldsByEndpoint,
      validationsByEndpoint,
      flows: [],
      scenarios,
      results,
      options: { targetStack: 'agnostic' },
    });

    for (const stack of ['agnostic', 'nextjs', 'flutter', 'vue'] as const) {
      const retargeted = retargetGuideStack(base, stack);
      expect(retargeted.targetStack).toBe(stack);
      for (const scr of retargeted.screens) {
        expect(scr.stackSnippet?.stack).toBe(stack);
        expect(scr.stackSnippet?.code.length).toBeGreaterThan(20);
      }
    }

    const html = FrontendGuideWriter.renderHtml(retargetGuideStack(base, 'flutter'));
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain(fakeJwt);

    const md = FrontendGuideWriter.renderMarkdown(retargetGuideStack(base, 'vue'));
    expect(md).toContain('# Frontend Implementation Guide');
    expect(md).toContain('Blocked Backend APIs');
    expect(md).not.toContain(fakeJwt);
  });

  it('Stage 2 FrontendGuideAgent strictly allow-lists IDs and never mutates endpoints or readiness', async () => {
    const builder = new FrontendGuideBuilder();
    const base = builder.build({
      project: sampleProject,
      run: sampleRun,
      endpoints,
      fieldsByEndpoint,
      validationsByEndpoint,
      flows: [],
      scenarios,
      results,
      options: { targetStack: 'nextjs' },
    });

    const prodScreen = base.screens.find((s) => s.controller === 'Products')!;
    const mockLlm = new LLMClient({ provider: 'gemini', apiKey: 'test-key' });
    vi.spyOn(mockLlm, 'generateStructured').mockResolvedValue({
      screens: [
        {
          screenId: prodScreen.id,
          title: 'Products Catalog',
          titleAr: 'كتالوج المنتجات',
          uxPattern: 'cards',
          uxNotes: ['Group by category filter pills'],
        },
        {
          screenId: 'scr_hallucinated_fake',
          title: 'Fake Screen',
          uxPattern: 'kanban',
        },
      ],
    });

    const agent = new FrontendGuideAgent(mockLlm);
    const { guide, enriched } = await agent.enrich(base);

    expect(enriched).toBe(true);
    expect(guide.generationMode).toBe('hybrid_ai');
    expect(guide.screens.find((s) => s.id === 'scr_hallucinated_fake')).toBeUndefined();
    const updatedProd = guide.screens.find((s) => s.id === prodScreen.id)!;
    expect(updatedProd.title).toBe('Products Catalog');
    expect(updatedProd.uxPattern).toBe('cards');
    // Ground-truth endpoints and readiness untouched
    expect(updatedProd.readiness).toBe('degraded');
    expect(updatedProd.loadEndpoints[0].path).toBe('/products');
  });

  it('derives clean human button labels, splits mega-controllers, and populates buildSteps & HTML wireframes', () => {
    const builder = new FrontendGuideBuilder();
    const multiEps: Endpoint[] = [
      { ...endpoints[0], id: 'ep_ref', path: '/api/v1/auth/refresh-token', method: 'POST', tags: ['Auth'] },
      { ...endpoints[1], id: 'ep_ac_y1', path: '/api/v1/academic/years', method: 'GET', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_y2', path: '/api/v1/academic/years', method: 'POST', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_y3', path: '/api/v1/academic/years/{id}', method: 'GET', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_y4', path: '/api/v1/academic/years/{id}', method: 'DELETE', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_t1', path: '/api/v1/academic/terms', method: 'GET', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_t2', path: '/api/v1/academic/terms', method: 'POST', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_t3', path: '/api/v1/academic/terms/{id}', method: 'PUT', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_g1', path: '/api/v1/academic/grades', method: 'GET', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_g2', path: '/api/v1/academic/grades', method: 'POST', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_g3', path: '/api/v1/academic/grades/{id}', method: 'DELETE', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_r1', path: '/api/v1/academic/rooms', method: 'GET', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_ac_r2', path: '/api/v1/academic/rooms', method: 'POST', tags: ['Academic'] },
      { ...endpoints[1], id: 'ep_staff_reg', path: '/api/v1/staff/register', method: 'POST', tags: ['Staff'] },
      { ...endpoints[1], id: 'ep_set_apply', path: '/api/v1/settings/presets/apply', method: 'POST', tags: ['Settings'] },
      { ...endpoints[1], id: 'ep_set_diff', path: '/api/v1/settings/diff/{sector}', method: 'POST', tags: ['Settings'] },
      { ...endpoints[1], id: 'ep_set_tog', path: '/api/v1/settings/emergency-toggle', method: 'POST', tags: ['Settings'] },
    ];

    const guide = builder.build({
      project: sampleProject,
      run: sampleRun,
      endpoints: multiEps,
      fieldsByEndpoint: new Map(),
      validationsByEndpoint: new Map(),
      flows: [],
      scenarios: [],
      results: [],
      options: { targetStack: 'nextjs', language: 'bilingual' },
    });

    const authScreen = guide.screens.find((s) => s.screenType === 'auth')!;
    expect(authScreen.actions.some((a) => a.label === 'Refresh Session')).toBe(true);
    expect(authScreen.actions.some((a) => a.label.includes('Create Refresh'))).toBe(false);

    // Staff/register must NOT collide on /auth/login
    const staffScreen = guide.screens.find((s) => s.controller === 'Staff')!;
    expect(staffScreen.routePath).toBe('/staff');
    expect(staffScreen.screenType).toBe('create_edit');

    // Mega Academic controller (>=12 endpoints) split into Years, Terms, Grades + General
    expect(guide.screens.some((s) => s.controller === 'Academic · Years')).toBe(true);
    expect(guide.screens.some((s) => s.controller === 'Academic · Terms')).toBe(true);
    expect(guide.screens.some((s) => s.controller === 'Academic · Grades')).toBe(true);

    // Clean Settings action labels
    const settingsScreen = guide.screens.find((s) => s.controller === 'Settings')!;
    expect(settingsScreen.actions.some((a) => a.label === 'Apply Presets')).toBe(true);
    expect(settingsScreen.actions.some((a) => a.label === 'Compare Settings')).toBe(true);
    expect(settingsScreen.actions.some((a) => a.label === 'Toggle Emergency')).toBe(true);

    // Populated descriptionAr and buildSteps
    const yearsScreen = guide.screens.find((s) => s.controller === 'Academic · Years')!;
    expect(yearsScreen.descriptionAr).toBeTruthy();
    expect(yearsScreen.buildSteps?.length).toBeGreaterThan(0);

    // HTML output contains visual wireframe & readiness filters
    const html = FrontendGuideWriter.renderHtml(guide);
    expect(html).toContain('wireframe-box');
    expect(html).toContain('filter-pill');
  });
});
