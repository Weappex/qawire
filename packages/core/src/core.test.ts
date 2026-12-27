import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import fs from 'fs';
import os from 'os';
import path from 'path';
import http from 'http';
import { 
  OpenApiParser, 
  AgentOrchestrator, 
  ScenarioAgent, 
  FlowAgent,
  ExecutionEngine,
  HealthScoreCalculator,
  LLMClient,
  RateLimiter,
  RetryHandler,
  AuthHandler,
  CleanupManager,
  AssertionEngine,
  SafeExpressionEvaluator,
  ExecutionStateMachine,
  interpolateEndpointPathWithState,
  joinBaseUrlAndPath,
  HttpClient,
  IngestionManager,
  CodeAnalyzerFactory,
  GraphQLParser,
  DagBuilder,
  RefineAgent,
  SpecDriftAnalyzer,
  AssertionComposerAgent,
} from './index.js';
import {
  parseStatusExpectationInput,
  inferShapeAssertionsFromSample,
  extractFieldsFromResponseSchema,
  extractFieldsFromSampleBody,
  compileVisualRuleToExpression,
  parseExpressionToVisualRule,
} from '@qawire/shared';

describe('@qawire/core Engine & Agent Pipeline', () => {
  const sampleSpec = {
    openapi: '3.0.0',
    info: { title: 'Test E-Commerce API', version: '1.0.0' },
    servers: [{ url: 'https://api.teststore.com/v1' }],
    paths: {
      '/auth/login': {
        post: {
          summary: 'User Login',
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['email', 'password'],
                  properties: {
                    email: { type: 'string', format: 'email' },
                    password: { type: 'string', minLength: 8 },
                  },
                },
              },
            },
          },
          responses: {
            '200': { description: 'Success' },
            '401': { description: 'Unauthorized' },
          },
        },
      },
      '/products': {
        get: {
          summary: 'List Products',
          responses: { '200': { description: 'Success' } },
        },
        post: {
          summary: 'Create Product',
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['title', 'price'],
                  properties: {
                    title: { type: 'string', minLength: 3 },
                    price: { type: 'number', minimum: 1 },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Created' } },
        },
      },
    },
  };

  it('1. Ingestion: OpenApiParser successfully parses OpenAPI 3 spec into ApiBlueprint', async () => {
    const parser = new OpenApiParser();
    const blueprint = await parser.parse({
      projectId: 'prj_test_1',
      specContent: sampleSpec,
    });

    expect(blueprint.endpoints).toHaveLength(3);
    const loginEp = blueprint.endpoints.find((e) => e.path === '/auth/login');
    expect(loginEp).toBeDefined();
    expect(loginEp?.method).toBe('POST');
    expect(loginEp?.fields).toHaveLength(2);

    const emailField = loginEp?.fields.find((f) => f.name === 'email');
    expect(emailField?.isRequired).toBe(true);
    expect(emailField?.validations.some((v) => v.type === 'format')).toBe(true);
  });

  it('1b. Ingestion: OpenApiParser handles circular $ref and sibling DTO reuse without stack overflow', async () => {
    const parser = new OpenApiParser();
    const cyclicSpec = {
      openapi: '3.0.1',
      info: { title: 'Cyclic API', version: '1.0.0' },
      paths: {
        '/categories': {
          post: {
            summary: 'Create Category',
            requestBody: {
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/CategoryNode' },
                },
              },
            },
            responses: { '201': { description: 'Created' } },
          },
        },
        '/orders': {
          post: {
            summary: 'Create Order',
            requestBody: {
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/OrderRequest' },
                },
              },
            },
            responses: { '201': { description: 'Created' } },
          },
        },
      },
      components: {
        schemas: {
          CategoryNode: {
            type: 'object',
            required: ['name'],
            properties: {
              name: { type: 'string' },
              parent: { $ref: '#/components/schemas/CategoryNode' },
              related: { $ref: '#/components/schemas/RelatedNode' },
              children: {
                type: 'array',
                items: { $ref: '#/components/schemas/CategoryNode' },
              },
            },
          },
          RelatedNode: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              backToCategory: { $ref: '#/components/schemas/CategoryNode' },
            },
          },
          Address: {
            type: 'object',
            required: ['city'],
            properties: {
              city: { type: 'string' },
            },
          },
          OrderRequest: {
            type: 'object',
            properties: {
              billingAddress: { $ref: '#/components/schemas/Address' },
              shippingAddress: { $ref: '#/components/schemas/Address' },
            },
          },
        },
      },
    };

    const blueprint = await parser.parse({
      projectId: 'prj_cyclic_1',
      specContent: cyclicSpec,
    });

    expect(blueprint.endpoints).toHaveLength(2);
    const catEp = blueprint.endpoints.find((e) => e.path === '/categories');
    expect(catEp?.fields.some((f) => f.name === 'name' && f.isRequired)).toBe(true);
    expect(catEp?.fields.some((f) => f.name === 'parent')).toBe(true);
    expect(catEp?.fields.some((f) => f.name === 'related.title')).toBe(true);
    expect(catEp?.fields.some((f) => f.name === 'related.backToCategory')).toBe(true);

    const orderEp = blueprint.endpoints.find((e) => e.path === '/orders');
    expect(orderEp?.fields.some((f) => f.name === 'billingAddress.city')).toBe(true);
    expect(orderEp?.fields.some((f) => f.name === 'shippingAddress.city')).toBe(true);
  });

  it('1c. Ingestion: OpenApiParser normalizes OpenAPI 3.1 nullable type arrays into string field types', async () => {
    const parser = new OpenApiParser();
    const oas31Spec = {
      openapi: '3.1.0',
      info: { title: 'OAS 3.1 API', version: '1.0.0' },
      paths: {
        '/patients/search': {
          post: {
            summary: 'Search Patients',
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    type: ['null', 'object'],
                    properties: {
                      query: { type: ['null', 'string'] },
                      age: { type: ['null', 'integer'] },
                      filters: {
                        type: ['null', 'array'],
                        items: {
                          type: ['null', 'object'],
                          properties: {
                            field: { type: ['null', 'string'] },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
            responses: { '200': { description: 'OK' } },
          },
        },
      },
    };

    const blueprint = await parser.parse({
      projectId: 'prj_oas31',
      specContent: oas31Spec,
    });

    expect(blueprint.endpoints).toHaveLength(1);
    const ep = blueprint.endpoints[0];
    const queryField = ep.fields.find((f) => f.name === 'query');
    const ageField = ep.fields.find((f) => f.name === 'age');
    const nestedFilterField = ep.fields.find((f) => f.name === 'filters[].field');

    expect(queryField?.type).toBe('string');
    expect(ageField?.type).toBe('integer');
    expect(nestedFilterField?.type).toBe('string');
    for (const f of ep.fields) {
      expect(typeof f.type).toBe('string');
    }
  });

  it('2. Agents: ScenarioAgent generates Happy Path, Validation, and Security scenarios', async () => {
    const parser = new OpenApiParser();
    const blueprint = await parser.parse({
      projectId: 'prj_test_1',
      specContent: sampleSpec,
    });

    const scenarioAgent = new ScenarioAgent();
    const scenarios = scenarioAgent.generateSuite('prj_test_1', blueprint.endpoints, 'ecommerce');

    expect(scenarios.length).toBeGreaterThan(5);

    // Verify Happy Path
    const happyPath = scenarios.find((s) => s.category === 'happy' && s.request.path === '/products' && s.request.method === 'POST');
    expect(happyPath).toBeDefined();
    expect(happyPath?.expected.statusCode).toBe(201);

    // Verify Validation
    const validation = scenarios.find((s) => s.category === 'validation' && s.name.includes('Missing required field: title'));
    expect(validation).toBeDefined();

    // Verify Security
    const security = scenarios.find((s) => s.category === 'security' && s.name.includes('SQL Injection'));
    expect(security).toBeDefined();
  });

  it('3. Orchestration: AgentOrchestrator builds flows and clusters domain resources', async () => {
    const parser = new OpenApiParser();
    const blueprint = await parser.parse({
      projectId: 'prj_test_1',
      specContent: sampleSpec,
    });

    const orchestrator = new AgentOrchestrator();
    const result = await orchestrator.processBlueprint('prj_test_1', blueprint, { domain: 'ecommerce' });

    expect(result.groups.length).toBeGreaterThanOrEqual(2);
    expect(result.flows.length).toBeGreaterThanOrEqual(1);
    expect(result.scenarios.length).toBeGreaterThanOrEqual(5);
  });

  it('4. Reporting: HealthScoreCalculator calculates accurate score metrics', () => {
    const calc = new HealthScoreCalculator();
    const mockResults: any[] = [
      { id: '1', status: 'passed', duration: 150, scenarioId: 'happy_1', request: { url: '/test' } },
      { id: '2', status: 'passed', duration: 250, scenarioId: 'validation_1', request: { url: '/test' } },
      { id: '3', status: 'failed', duration: 1200, scenarioId: 'validation_2', request: { url: '/test' } },
    ];

    const health = calc.calculate(mockResults);
    expect(health.score).toBeGreaterThan(0);
    expect(health.passRate).toBe(67);
  });

  it('5. ExecutionEngine: isolates stateMachine across consecutive runs (no token leak)', async () => {
    const engine = new ExecutionEngine();

    const run1 = await engine.execute({
      runId: 'run_iso_1',
      projectId: 'prj_a',
      baseUrl: 'http://127.0.0.1:1',
      scenarios: [],
      initialVariables: { AUTH_TOKEN: 'secret_project_a', USER_ID: 'usr_a' },
    });

    expect(run1.variables?.AUTH_TOKEN).toBe('secret_project_a');
    expect(run1.cancelled).toBe(false);

    const run2 = await engine.execute({
      runId: 'run_iso_2',
      projectId: 'prj_b',
      baseUrl: 'http://127.0.0.1:1',
      scenarios: [],
    });

    expect(run2.variables?.AUTH_TOKEN).toBeUndefined();
    expect(run2.variables?.USER_ID).toBeUndefined();
  });

  it('6. ExecutionEngine: stops immediately when isCancelled returns true and counts skipped', async () => {
    const engine = new ExecutionEngine();
    const requestSpy = vi.spyOn((engine as any).httpClient, 'request').mockResolvedValue({
      statusCode: 200,
      statusText: 'OK',
      headers: {},
      body: { ok: true },
      durationMs: 12,
      bodySizeBytes: 11,
      isError: false,
    });

    const mkScenario = (id: string): any => ({
      id,
      projectId: 'prj_cancel',
      endpointId: 'ep_1',
      name: `Scenario ${id}`,
      description: 'Cancel test',
      category: 'happy',
      priority: 'high',
      tags: [],
      request: { method: 'GET', path: '/health', headers: {} },
      expected: { statusCode: 200 },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      generatedBy: 'manual',
      enabled: true,
    });

    let shouldCancel = false;
    const summary = await engine.execute({
      runId: 'run_cancel_1',
      projectId: 'prj_cancel',
      baseUrl: 'http://localhost:9999',
      scenarios: [mkScenario('sc_1'), mkScenario('sc_2'), mkScenario('sc_3')],
      isCancelled: () => shouldCancel,
      onEvent: (ev) => {
        if (ev.type === 'scenario_completed') {
          shouldCancel = true; // cancel right after first scenario finishes
        }
      },
    });

    expect(summary.cancelled).toBe(true);
    expect(summary.results).toHaveLength(1);
    expect(summary.passed).toBe(1);
    expect(summary.skipped).toBe(2);
    expect(requestSpy).toHaveBeenCalledTimes(1);
  });

  it('7. LLMClient: defaults to gemini-2.5-flash, marks ollama configured without API key, and honors cache TTL', async () => {
    const geminiClient = new LLMClient({ provider: 'gemini', apiKey: '' });
    expect(geminiClient.model).toBe('gemini-2.5-flash');

    const ollamaClient = new LLMClient({ provider: 'ollama', baseUrl: 'http://localhost:11434' });
    expect(ollamaClient.isConfigured).toBe(true);

    const cachedClient = new LLMClient({ provider: 'gemini', apiKey: '', cacheTtlMs: 50 });
    const fallback = vi.fn(() => ({ ok: true }));
    const schema = z.object({ ok: z.boolean() });

    const r1 = await cachedClient.generateStructured({
      system: 'sys',
      prompt: 'p',
      schema,
      cacheKey: 'ttl_test',
      heuristicFallback: fallback,
    });
    const r2 = await cachedClient.generateStructured({
      system: 'sys',
      prompt: 'p',
      schema,
      cacheKey: 'ttl_test',
      heuristicFallback: fallback,
    });

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
    expect(fallback).toHaveBeenCalledTimes(1);
  });

  it('8. RateLimiter: throttles consecutive acquires according to requestsPerSecond', async () => {
    const limiter = new RateLimiter({ requestsPerSecond: 20 }); // 50ms interval
    const t0 = Date.now();
    await limiter.acquire();
    await limiter.acquire();
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeGreaterThanOrEqual(40);
  });

  it('9. RetryHandler: retries transient 503 failures and does NOT retry 400 validation errors', async () => {
    const retryHandler = new RetryHandler({ maxRetries: 2, baseDelayMs: 10, maxDelayMs: 50 });

    let transientCalls = 0;
    const recovered = await retryHandler.execute(async () => {
      transientCalls++;
      if (transientCalls < 3) {
        return {
          statusCode: 503,
          statusText: 'Service Unavailable',
          headers: {},
          body: null,
          durationMs: 5,
          bodySizeBytes: 0,
          isError: true,
        };
      }
      return {
        statusCode: 200,
        statusText: 'OK',
        headers: {},
        body: { ok: true },
        durationMs: 5,
        bodySizeBytes: 11,
        isError: false,
      };
    });

    expect(recovered.response.statusCode).toBe(200);
    expect(recovered.retryCount).toBe(2);

    let validationCalls = 0;
    const nonRetryable = await retryHandler.execute(async () => {
      validationCalls++;
      return {
        statusCode: 400,
        statusText: 'Bad Request',
        headers: {},
        body: { error: 'Invalid input' },
        durationMs: 5,
        bodySizeBytes: 25,
        isError: false,
      };
    });

    expect(validationCalls).toBe(1);
    expect(nonRetryable.retryCount).toBe(0);
  });

  it('10. AuthHandler: resolves api_key (header/query), basic, and login_endpoint auth strategies', async () => {
    const httpClient = new HttpClient();
    vi.spyOn(httpClient, 'request').mockResolvedValue({
      statusCode: 200,
      statusText: 'OK',
      headers: {},
      body: { data: { accessToken: 'tok_live_999' } },
      durationMs: 10,
      bodySizeBytes: 35,
      isError: false,
    });

    const authHandler = new AuthHandler(httpClient);
    const sm = new ExecutionStateMachine();

    const apiKeyQuery = await authHandler.resolveAuth(
      { type: 'api_key', apiKey: 'k_123', apiKeyHeader: 'api_key', apiKeyLocation: 'query' },
      sm,
      'https://api.example.com'
    );
    expect(apiKeyQuery.queryParams.api_key).toBe('k_123');

    const basicAuth = await authHandler.resolveAuth(
      { type: 'basic', username: 'alice', password: 'secret' },
      sm,
      'https://api.example.com'
    );
    expect(basicAuth.headers.Authorization).toBe(`Basic ${Buffer.from('alice:secret').toString('base64')}`);

    const loginAuth = await authHandler.resolveAuth(
      {
        type: 'login_endpoint',
        loginEndpoint: {
          path: '/auth/login',
          method: 'POST',
          body: { email: 'a@b.com', password: '123' },
          tokenPath: '$.data.accessToken',
        },
      },
      sm,
      'https://api.example.com'
    );
    expect(loginAuth.headers.Authorization).toBe('Bearer tok_live_999');
    expect(sm.getVariable('AUTH_TOKEN')).toBe('tok_live_999');
  });

  it('11. CleanupManager: deletes created resources in REVERSE (LIFO) order with non-fatal warnings', async () => {
    const manager = new CleanupManager();
    manager.trackFromResponse({
      method: 'POST',
      requestUrl: 'https://api.example.com/users',
      statusCode: 201,
      responseBody: { id: 'usr_1' },
    });
    manager.trackFromResponse({
      method: 'POST',
      requestUrl: 'https://api.example.com/orders',
      statusCode: 201,
      responseBody: { data: { id: 'ord_2' } },
    });
    // Login endpoint must NOT be tracked for deletion
    manager.trackFromResponse({
      method: 'POST',
      requestUrl: 'https://api.example.com/auth/login',
      statusCode: 200,
      responseBody: { id: 'sess_3', token: 'abc' },
    });

    const deletedUrls: string[] = [];
    const mockHttp = new HttpClient();
    vi.spyOn(mockHttp, 'request').mockImplementation(async (opts) => {
      deletedUrls.push(opts.url);
      const status = opts.url.includes('ord_2') ? 204 : 404;
      return {
        statusCode: status,
        statusText: status === 204 ? 'No Content' : 'Not Found',
        headers: {},
        body: null,
        durationMs: 3,
        bodySizeBytes: 0,
        isError: false,
      };
    });

    const summary = await manager.cleanup(mockHttp);
    expect(deletedUrls).toEqual([
      'https://api.example.com/orders/ord_2',
      'https://api.example.com/users/usr_1',
    ]);
    expect(summary.total).toBe(2);
    expect(summary.cleaned).toBe(1);
    expect(summary.alreadyDeleted).toBe(1);
    expect(summary.warnings).toBe(0);
  });

  it('12. AssertionEngine: validates JSON Schema, bodyNotContains, Security Leak Detection, and Business Logic', async () => {
    const engine = new AssertionEngine();
    const sm = new ExecutionStateMachine();
    sm.setVariable('NEW_ID', 'prod_42');

    const mockHttp = new HttpClient();
    vi.spyOn(mockHttp, 'request').mockResolvedValue({
      statusCode: 200,
      statusText: 'OK',
      headers: {},
      body: { items: ['prod_1', 'prod_42'] },
      durationMs: 12,
      bodySizeBytes: 30,
      isError: false,
    });

    const assertions = await engine.evaluateAll(
      'res_test_12',
      {
        statusCode: 201,
        bodySchema: {
          type: 'object',
          required: ['id', 'price'],
          properties: {
            id: { type: 'string', minLength: 3 },
            price: { type: 'number', minimum: 0 },
          },
        },
        bodyNotContains: ['passwordHash'],
        businessAssertions: [
          {
            type: 'exists_in',
            checkEndpoint: { method: 'GET', path: '/products' },
            checkPath: '$.items',
            expected: '{{state:NEW_ID}}',
            description: 'Created product appears in product listing',
          },
        ],
      },
      {
        statusCode: 201,
        statusText: 'Created',
        headers: { 'content-type': 'application/json' },
        body: { id: 'prod_42', price: 49.99 },
        durationMs: 18,
        bodySizeBytes: 32,
        isError: false,
      },
      {
        baseUrl: 'https://api.example.com',
        httpClient: mockHttp,
        stateMachine: sm,
      }
    );

    expect(assertions.every((a) => a.passed)).toBe(true);
    expect(assertions.some((a) => a.type === 'body_schema')).toBe(true);
    expect(assertions.some((a) => a.type === 'body_not_contains')).toBe(true);
    expect(assertions.some((a) => a.type === 'business_logic')).toBe(true);

    // Verify security leak detection flags SQL error leaks
    const leaked = engine.evaluateExpectation('res_leak', { statusCode: 500 }, {
      statusCode: 500,
      statusText: 'Internal Server Error',
      headers: {},
      body: { error: 'SQLSTATE[42P01]: relation users does not exist' },
      durationMs: 10,
      bodySizeBytes: 50,
      isError: true,
    });
    expect(leaked.some((a) => a.type === 'security' && !a.passed)).toBe(true);
  });

  it('13. CodeAnalyzerFactory: detects and extracts routes from Express, FastAPI, and ASP.NET codebases', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'qawire-code-test-'));
    try {
      // Express fixture
      const expDir = path.join(tmpRoot, 'exp-app');
      fs.mkdirSync(expDir);
      fs.writeFileSync(path.join(expDir, 'package.json'), JSON.stringify({ dependencies: { express: '^4.19.0' } }));
      fs.writeFileSync(
        path.join(expDir, 'routes.ts'),
        `import express from 'express';
         const router = express.Router();
         router.get('/api/items', (req, res) => {});
         router.post('/api/items', requireAuth, (req, res) => { const { name, price } = req.body; });`
      );

      // FastAPI fixture
      const pyDir = path.join(tmpRoot, 'py-app');
      fs.mkdirSync(pyDir);
      fs.writeFileSync(
        path.join(pyDir, 'main.py'),
        `from fastapi import FastAPI, APIRouter, Depends
router = APIRouter(prefix="/v1")
@router.get("/books/{book_id}")
async def get_book(book_id: str, include_author: bool = False):
    pass`
      );

      // ASP.NET fixture
      const csDir = path.join(tmpRoot, 'cs-app');
      fs.mkdirSync(csDir);
      fs.writeFileSync(
        path.join(csDir, 'OrdersController.cs'),
        `[ApiController]
[Authorize]
[Route("api/[controller]")]
public class OrdersController {
  [HttpGet]
  [AllowAnonymous]
  public IActionResult List() => Ok();
  [HttpPost("{id}")]
  public IActionResult Create(string id) => Ok();
}`
      );

      const factory = new CodeAnalyzerFactory();
      const expBp = await factory.analyzeDirectory(expDir);
      expect(expBp.endpoints).toHaveLength(2);
      expect(expBp.endpoints.find((e) => e.method === 'POST')?.isPublic).toBe(false);

      const pyBp = await factory.analyzeDirectory(pyDir);
      expect(pyBp.endpoints).toHaveLength(1);
      expect(pyBp.endpoints[0].path).toBe('/v1/books/{book_id}');

      const csBp = await factory.analyzeDirectory(csDir);
      expect(csBp.endpoints).toHaveLength(2);
      expect(csBp.endpoints.find((e) => e.method === 'GET')?.isPublic).toBe(true);
      expect(csBp.endpoints.find((e) => e.method === 'POST')?.isPublic).toBe(false);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('14. GraphQLParser: parses SDL Query & Mutation operations with typed required arguments', () => {
    const parser = new GraphQLParser();
    const sdl = `
      type Query {
        product(id: ID!): Product
        products(limit: Int): [Product]
      }
      type Mutation {
        createOrder(productId: ID!, quantity: Int!): Order
      }
    `;
    const bp = parser.parse({ projectId: 'prj_gql', schemaContent: sdl });
    expect(bp.endpoints).toHaveLength(3);
    const mut = bp.endpoints.find((e) => e.path.includes('Mutation.createOrder'));
    expect(mut).toBeDefined();
    expect(mut?.fields).toHaveLength(2);
    expect(mut?.fields.every((f) => f.required)).toBe(true);
  });

  it('15. IngestionManager + NaturalLanguageParser: infers domain endpoints from natural language description', async () => {
    const manager = new IngestionManager();
    const bp = await manager.ingest({
      projectId: 'prj_nl',
      sourceType: 'natural_language',
      sourceValue: 'E-commerce API with auth, products, cart, and orders checkout',
      baseUrl: 'https://api.mystore.com',
    });

    expect(bp.metadata.source).toBe('natural_language');
    expect(bp.endpoints.length).toBeGreaterThanOrEqual(8);
    expect(bp.endpoints.some((e) => e.path.includes('/auth/login'))).toBe(true);
    expect(bp.endpoints.some((e) => e.path.includes('/products'))).toBe(true);
    expect(bp.endpoints.some((e) => e.path.includes('/checkout'))).toBe(true);
  });

  it('16. False-Positive Elimination: skips Missing Auth on public bootstrap routes, fixes SQLi query probes, locks configured AUTH_TOKEN, and captures IDs from paginated GET lists', async () => {
    // 1. OpenApiParser with global Bearer security should still treat /auth/register & /onboarding/register as public
    const parser = new OpenApiParser();
    const bp = await parser.parse({
      projectId: 'prj_fp',
      specContent: {
        openapi: '3.0.0',
        info: { title: 'Protected API', version: '1.0.0' },
        security: [{ Bearer: [] }],
        paths: {
          '/api/v1/auth/register': {
            post: { responses: { '200': { description: 'OK' } } },
          },
          '/api/v1/users': {
            get: {
              parameters: [{ name: 'search', in: 'query', schema: { type: 'string' } }],
              responses: { '200': { description: 'OK' } },
            },
          },
        },
      },
    });
    const regEp = bp.endpoints.find((e) => e.path === '/api/v1/auth/register')!;
    const usersEp = bp.endpoints.find((e) => e.path === '/api/v1/users')!;
    expect(regEp.isPublic).toBe(true);
    expect(usersEp.isPublic).toBe(false);

    // 2. SecurityAgent skips Missing Auth on /auth/register and puts GET SQLi into query with [200, 499]
    const scenarioAgent = new ScenarioAgent();
    const suite = scenarioAgent.generateSuite('prj_fp', bp.endpoints);
    expect(suite.some((s) => s.name.includes('Missing Auth') && s.request.path.includes('/auth/register'))).toBe(false);
    const sqli = suite.find((s) => s.subcategory === 'injection' && s.request.path === '/api/v1/users');
    expect(sqli).toBeDefined();
    expect(sqli?.request.query?.search).toContain("' OR '1'='1");
    expect(sqli?.request.body).toBeUndefined();
    expect(sqli?.expected.statusCodeRange).toEqual([200, 499]);

    // 3. ExecutionStateMachine locks configured AUTH_TOKEN & extracts IDs from paginated GET responses
    const sm = new ExecutionStateMachine();
    sm.lockAuthToken('superadmin-jwt-token');
    sm.extractFromResponse({ accessToken: 'disposable-low-priv-token' }, undefined, { path: '/api/v1/auth/login' });
    expect(sm.getVariable('AUTH_TOKEN')).toBe('superadmin-jwt-token');

    sm.extractFromResponse(
      { items: [{ id: 'role-uuid-123', name: 'Principal' }], totalCount: 1 },
      undefined,
      { method: 'GET', path: '/api/v1/roles' }
    );
    expect(sm.getVariable('ROLE_ID')).toBe('role-uuid-123');
    expect(sm.interpolate('/api/v1/roles/{id}/permissions')).toBe('/api/v1/roles/role-uuid-123/permissions');
  });

  it('17. Universal Entity ID Chaining & DAG Ordering: wires CreateDiscretePO before CreateAdvanceShipNotice/Update/Delete and prevents invalid hardcoded IDs', () => {
    const scenarioAgent = new ScenarioAgent();
    const endpoints: any[] = [
      {
        id: 'ep_asn',
        method: 'POST',
        path: '/api/{__tenant__}/CreateAdvanceShipNotice',
        fields: [
          { name: 'id', location: 'body', type: 'string', format: 'uuid', isRequired: true, validations: [] },
          { name: 'discretePOId', location: 'body', type: 'string', format: 'uuid', isRequired: true, validations: [] },
        ],
      },
      {
        id: 'ep_del_po',
        method: 'DELETE',
        path: '/api/{__tenant__}/DeleteDiscretePO',
        fields: [
          { name: 'id', location: 'body', type: 'string', format: 'uuid', isRequired: true, validations: [] },
        ],
      },
      {
        id: 'ep_get_ids_po',
        method: 'POST',
        path: '/api/{__tenant__}/GetByIdsDiscretePO',
        fields: [
          { name: 'ids', location: 'body', type: 'array', isRequired: true, validations: [] },
        ],
      },
      {
        id: 'ep_create_po',
        method: 'POST',
        path: '/api/{__tenant__}/CreateDiscretePO',
        fields: [
          { name: 'id', location: 'body', type: 'string', format: 'uuid', isRequired: true, validations: [] },
          { name: 'status', location: 'body', type: 'integer', isRequired: true, validations: [] },
        ],
      },
    ];

    const suite = scenarioAgent.generateSuite('prj_sp', endpoints);
    const dag = new DagBuilder();
    const sorted = dag.sortScenarios(suite).filter((s) => s.category === 'happy');

    const createPoIdx = sorted.findIndex((s) => s.request.path.endsWith('/CreateDiscretePO'));
    const createAsnIdx = sorted.findIndex((s) => s.request.path.endsWith('/CreateAdvanceShipNotice'));
    const getIdsPoIdx = sorted.findIndex((s) => s.request.path.endsWith('/GetByIdsDiscretePO'));
    const deletePoIdx = sorted.findIndex((s) => s.request.path.endsWith('/DeleteDiscretePO'));

    // CreateDiscretePO must execute BEFORE CreateAdvanceShipNotice and GetByIdsDiscretePO, and DeleteDiscretePO must execute LAST
    expect(createPoIdx).toBeLessThan(createAsnIdx);
    expect(createPoIdx).toBeLessThan(getIdsPoIdx);
    expect(createAsnIdx).toBeLessThan(deletePoIdx);
    expect(getIdsPoIdx).toBeLessThan(deletePoIdx);

    // Check dynamic templates instead of static '11111111-1111-1111-1111-111111111111'
    const createPoSc = sorted[createPoIdx];
    const createAsnSc = sorted[createAsnIdx];
    const getIdsPoSc = sorted[getIdsPoIdx];
    expect(createPoSc.request.body.id).toBe('{{$uuid}}');
    expect(createAsnSc.request.body.discretePOId).toBe('{{state:ENTITY_DISCRETEPO_ID}}');
    expect(getIdsPoSc.request.body.ids).toEqual(['{{state:ENTITY_DISCRETEPO_ID}}']);

    // Verify StateMachine extracts client-generated requestBody.id on CQRS 200 OK with empty response
    const sm = new ExecutionStateMachine();
    const resolvedCreateBody = sm.interpolateObject(createPoSc.request.body);
    expect(resolvedCreateBody.id).toMatch(/^[0-9a-f-]{36}$/i);

    sm.extractFromResponse(null, undefined, {
      method: 'POST',
      path: '/api/acme-tenant-1/CreateDiscretePO',
      requestBody: resolvedCreateBody,
    });
    expect(sm.getVariable('ENTITY_DISCRETEPO_ID')).toBe(resolvedCreateBody.id);

    const resolvedAsnBody = sm.interpolateObject(createAsnSc.request.body);
    expect(resolvedAsnBody.discretePOId).toBe(resolvedCreateBody.id);

    // Verify RefineAgent fixes 404 "Not Found Record with DiscretePO id(...)" and does not corrupt Status enum with date
    const refineAgent = new RefineAgent();
    const refined = refineAgent.refine(
      'run_test',
      [
        {
          scenarioId: createAsnSc.id,
          status: 'failed',
          requestData: createAsnSc.request,
          responseData: {
            statusCode: 404,
            body: { message: 'Not Found Record with DiscretePO id(11111111-1111-1111-1111-111111111111)' },
          },
        },
        {
          scenarioId: createPoSc.id,
          status: 'failed',
          requestData: createPoSc.request,
          responseData: {
            statusCode: 400,
            body: { errors: { Status: ['Invalid status'], AcknowledgementStatus: ['Invalid status'] } },
          },
        },
      ],
      suite
    );

    const patchedPo = refined.updatedScenarios.find((s) => s.id === createPoSc.id);
    expect(patchedPo?.request.body.Status).toBe(1);
    expect(patchedPo?.request.body.AcknowledgementStatus).toBe(1);
  });

  it('18. OpenApiParser + ScenarioAgent: extracts 2xx responseSchema and wires bodySchema assertion onto Happy Path scenarios', async () => {
    const parser = new OpenApiParser();
    const blueprint = await parser.parse({
      projectId: 'prj_schema',
      specContent: {
        openapi: '3.0.0',
        info: { title: 'Schema Test', version: '1.0.0' },
        security: [{ bearerAuth: [] }],
        components: {
          schemas: {
            Widget: {
              type: 'object',
              required: ['id', 'name'],
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
              },
            },
          },
        },
        paths: {
          '/widgets/{id}': {
            get: {
              parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
              responses: {
                '200': {
                  description: 'Widget',
                  content: { 'application/json': { schema: { $ref: '#/components/schemas/Widget' } } },
                },
              },
            },
          },
        },
      },
    });

    expect(blueprint.endpoints[0].responseSchema).toBeDefined();
    expect(blueprint.endpoints[0].responseSchema.required).toEqual(['id', 'name']);

    const agent = new ScenarioAgent();
    const scenarios = agent.generateSuite('prj_schema', blueprint.endpoints, 'saas');
    const happy = scenarios.find((s) => s.category === 'happy');
    expect(happy?.expected.bodySchema).toBeDefined();
    expect(happy?.expected.bodySchema.properties.id.type).toBe('string');

    const bola = scenarios.find((s) => s.subcategory === 'bola_idor');
    expect(bola).toBeDefined();
    expect(bola?.request.persona).toBe('userB');
  });

  it('19. SpecDriftAnalyzer: identifies breaking contract drift, auth tightening, and response property removal', () => {
    const prevEndpoints: any[] = [
      {
        path: '/orders',
        method: 'POST',
        isPublic: true,
        tags: [],
        summary: 'Create order',
        fields: [{ name: 'total', location: 'body', type: 'number', isRequired: false, validations: [] }],
        responseSchema: {
          type: 'object',
          properties: { id: { type: 'string' }, receiptUrl: { type: 'string' } },
        },
      },
      {
        path: '/deprecated',
        method: 'GET',
        isPublic: true,
        tags: [],
        summary: 'Old',
        fields: [],
      },
    ];

    const currEndpoints: any[] = [
      {
        path: '/orders',
        method: 'POST',
        isPublic: false,
        tags: [],
        summary: 'Create order',
        fields: [
          { name: 'total', location: 'body', type: 'string', isRequired: true, validations: [] },
          { name: 'currency', location: 'body', type: 'string', isRequired: true, validations: [] },
        ],
        responseSchema: {
          type: 'object',
          properties: { id: { type: 'string' } },
        },
      },
      {
        path: '/orders/{id}',
        method: 'GET',
        isPublic: false,
        tags: [],
        summary: 'Get order',
        fields: [],
      },
    ];

    const report = SpecDriftAnalyzer.diff(prevEndpoints, currEndpoints);
    expect(report.hasDrift).toBe(true);
    expect(report.hasBreakingChanges).toBe(true);
    expect(report.summary.endpointsRemoved).toBe(1);
    expect(report.summary.endpointsAdded).toBe(1);
    const types = new Set(report.changes.map((c) => c.type));
    expect(types.has('endpoint_removed')).toBe(true);
    expect(types.has('auth_changed')).toBe(true);
    expect(types.has('field_added_required')).toBe(true);
    expect(types.has('field_type_changed')).toBe(true);
    expect(types.has('response_schema_changed')).toBe(true);
    expect(types.has('endpoint_added')).toBe(true);
  });

  it('20. ExecutionEngine: enforces Two-Persona BOLA/IDOR isolation, skips gracefully without userB, and tracks SLO latency breaches', async () => {
    const server = http.createServer((req, res) => {
      if (req.method === 'POST' && req.url === '/orders') {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'ord_userA_99', total: 100 }));
        return;
      }
      if (req.method === 'GET' && req.url === '/orders/ord_userA_99') {
        // Vulnerable cross-tenant BOLA endpoint returns 200 even to userB!
        const delayMs = 60;
        setTimeout(() => {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ id: 'ord_userA_99', owner: 'userA' }));
        }, delayMs);
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const parser = new OpenApiParser();
      const bp = await parser.parse({
        projectId: 'prj_bola',
        specContent: {
          openapi: '3.0.0',
          info: { title: 'BOLA Test', version: '1.0.0' },
          security: [{ bearerAuth: [] }],
          paths: {
            '/orders': {
              post: {
                requestBody: {
                  required: true,
                  content: { 'application/json': { schema: { type: 'object', required: ['total'], properties: { total: { type: 'number' } } } } },
                },
                responses: { '201': { description: 'Created' } },
              },
            },
            '/orders/{id}': {
              get: {
                parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
                responses: { '200': { description: 'OK' } },
              },
            },
          },
        },
      });

      const agent = new ScenarioAgent();
      const scenarios = agent
        .generateSuite('prj_bola', bp.endpoints, 'ecommerce')
        .filter((s) => s.category === 'happy' || s.subcategory === 'bola_idor');

      const engine = new ExecutionEngine();

      // Run 1: NO secondaryAuthConfig -> BOLA probe MUST skip gracefully
      const noUserBRun = await engine.execute({
        runId: 'run_no_userb',
        projectId: 'prj_bola',
        baseUrl,
        scenarios,
        authConfig: { type: 'bearer', token: 'token_user_A' },
        sloConfig: { defaultMaxDurationMs: 25, p95MaxDurationMs: 25 },
      });
      expect(noUserBRun.skipped).toBeGreaterThanOrEqual(1);
      expect(noUserBRun.sloReport?.breachedP95).toBe(true);
      expect(noUserBRun.sloReport?.breaches.length).toBeGreaterThanOrEqual(1);

      // Run 2: WITH secondaryAuthConfig -> BOLA probe sends token_user_B and catches 200 OK leak as FAILED
      const withUserBRun = await engine.execute({
        runId: 'run_with_userb',
        projectId: 'prj_bola',
        baseUrl,
        scenarios,
        authConfig: { type: 'bearer', token: 'token_user_A' },
        secondaryAuthConfig: { type: 'bearer', token: 'token_user_B' },
      });
      const bolaResult = withUserBRun.results.find((r) =>
        scenarios.find((s) => s.id === r.scenarioId && s.subcategory === 'bola_idor')
      );
      expect(bolaResult).toBeDefined();
      expect(bolaResult?.status).toBe('failed');
      expect(bolaResult?.request.headers?.['Authorization']).toBe('Bearer token_user_B');
    } finally {
      server.close();
    }
  });

  it('21. Auth Email/Username Chaining: Register -> Email Login succeeds end-to-end across ScenarioAgent, FlowAgent, and ExecutionEngine', async () => {
    let lastLoginBody: any = null;
    const server = http.createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};

      if (req.method === 'POST' && req.url === '/auth/register') {
        if (!body.email || !String(body.email).includes('@')) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Invalid email' }));
          return;
        }
        // Intentionally omit email/username from response body to test requestBody fallback extraction!
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: 'usr_101', status: 'created' }));
        return;
      }

      if (req.method === 'POST' && req.url === '/auth/login') {
        lastLoginBody = body;
        if (!body.email || !String(body.email).includes('@') || !body.password) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Valid email & password required' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: { accessToken: 'tok_from_email_login' } }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const parser = new OpenApiParser();
      const bp = await parser.parse({
        projectId: 'prj_auth_chain',
        specContent: {
          openapi: '3.0.0',
          info: { title: 'Auth Chain API', version: '1.0.0' },
          paths: {
            '/auth/login': {
              post: {
                requestBody: {
                  required: true,
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        required: ['email', 'password'],
                        properties: {
                          email: { type: 'string', format: 'email' },
                          password: { type: 'string' },
                        },
                      },
                    },
                  },
                },
                responses: { '200': { description: 'OK' } },
              },
            },
            '/auth/register': {
              post: {
                requestBody: {
                  required: true,
                  content: {
                    'application/json': {
                      schema: {
                        type: 'object',
                        required: ['username', 'email', 'password'],
                        properties: {
                          username: { type: 'string' },
                          email: { type: 'string', format: 'email' },
                          password: { type: 'string', minLength: 8 },
                        },
                      },
                    },
                  },
                },
                responses: { '201': { description: 'Created' } },
              },
            },
          },
        },
      });

      const orchestrator = new AgentOrchestrator();
      const orchestrated = await orchestrator.processBlueprint('prj_auth_chain', bp, { domain: 'saas' });

      // Run both flow_derived and spec_derived happy scenarios
      const happyAndFlow = orchestrated.scenarios.filter(
        (s) => s.category === 'happy' || s.category === 'business'
      );

      const engine = new ExecutionEngine();
      const summary = await engine.execute({
        runId: 'run_auth_chain',
        projectId: 'prj_auth_chain',
        baseUrl,
        scenarios: happyAndFlow,
      });

      expect(summary.failed).toBe(0);
      expect(summary.passed).toBe(happyAndFlow.length);
      expect(lastLoginBody?.email).toContain('@');
      expect(summary.variables?.['AUTH_TOKEN']).toBe('tok_from_email_login');
    } finally {
      server.close();
    }
  });

  it('22. Deep Assertions: multi-status codes, range, type-only shape checks, and safe math/formula expressions', () => {
    expect(parseStatusExpectationInput('200, 201, 204')).toEqual({
      statusCode: 200,
      statusCodes: [200, 201, 204],
    });
    expect(parseStatusExpectationInput('400-499')).toEqual({
      statusCode: 400,
      statusCodeRange: [400, 499],
    });

    const samplePayload = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      createdAt: '2026-11-25T07:00:00Z',
      subtotal: 100.1,
      tax: 15.2,
      discount: 5.0,
      total: 110.3,
      balanceAfter: 889.7,
      status: 'approved',
      items: [
        { sku: 'A1', price: 60.1 },
        { sku: 'A2', price: 40.0 },
      ],
    };

    const inferredTypes = inferShapeAssertionsFromSample(samplePayload);
    expect(inferredTypes.find((t) => t.path === '$.id')?.expectedType).toBe('uuid');
    expect(inferredTypes.find((t) => t.path === '$.createdAt')?.expectedType).toBe('iso_date');

    const engine = new AssertionEngine();
    const res = {
      statusCode: 201,
      statusText: 'Created',
      headers: {},
      body: samplePayload,
      durationMs: 12,
      bodySizeBytes: 200,
      isError: false,
    };

    const asts = engine.evaluateExpectation(
      'res_deep',
      {
        statusCode: 200,
        statusCodes: [200, 201],
        fieldTypes: [
          { path: '$.id', expectedType: 'uuid' },
          { path: '$.total', expectedType: 'number' },
          { path: '$.items', expectedType: 'array', nonEmpty: true },
          { path: '$.status', expectedType: 'string', enumValues: ['pending', 'approved'] },
        ],
        expressions: [
          { expression: '$.total == $.subtotal + $.tax - $.discount' },
          { expression: "sum($.items, 'price') == $.subtotal" },
          { expression: '$.balanceAfter == {{state:PREV_BALANCE}} - $req.chargeAmount' },
          { expression: "$.status == 'approved' && len($.items) == 2" },
        ],
      },
      res,
      {
        requestBody: { chargeAmount: 110.3 },
        stateVariables: { PREV_BALANCE: 1000 },
      }
    );

    expect(asts.every((a) => a.passed)).toBe(true);

    // Negative check: wrong math calculation MUST fail
    const badMath = SafeExpressionEvaluator.evaluate('$.total == $.subtotal + 50', {
      responseBody: samplePayload,
    });
    expect(badMath.passed).toBe(false);
  });

  it('23. Dynamic Multi-Persona Runner + AI Flow Composer + Recorded Console Auto-Chaining', async () => {
    const authHeadersSeen: Array<{ path: string; auth: string | undefined; roleHdr: string | undefined }> = [];
    const server = http.createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};

      if (req.method === 'POST' && req.url === '/auth/login') {
        const tok = body.email === 'manager@test.com' ? 'tok_manager_live' : 'tok_customer_live';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: { token: tok } }));
        return;
      }

      authHeadersSeen.push({
        path: req.url || '',
        auth: req.headers['authorization'] as string | undefined,
        roleHdr: req.headers['x-actor'] as string | undefined,
      });

      if (req.method === 'POST' && req.url === '/orders') {
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: { id: 'ord_777', subtotal: 50, tax: 5, total: 55, status: 'pending' } }));
        return;
      }

      if (req.method === 'PATCH' && req.url === '/orders/ord_777/approve') {
        if (req.headers['authorization'] !== 'Bearer tok_manager_live') {
          res.writeHead(403, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Manager role required' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: { id: 'ord_777', status: 'approved' } }));
        return;
      }

      if (req.method === 'GET' && req.url === '/public/catalog') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ items: ['item1'] }));
        return;
      }

      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as any).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const personas: any[] = [
        {
          id: 'p_cust',
          key: 'customer',
          name: 'Customer',
          authConfig: {
            type: 'login_endpoint',
            loginEndpoint: { path: '/auth/login', method: 'POST', body: { email: 'cust@test.com', password: 'pw' }, tokenPath: '$.data.token' },
          },
          customHeaders: { 'X-Actor': 'customer' },
        },
        {
          id: 'p_mgr',
          key: 'manager',
          name: 'Manager',
          authConfig: {
            type: 'login_endpoint',
            loginEndpoint: { path: '/auth/login', method: 'POST', body: { email: 'manager@test.com', password: 'pw' }, tokenPath: '$.data.token' },
          },
          customHeaders: { 'X-Actor': 'manager' },
        },
        {
          id: 'p_guest',
          key: 'guest',
          name: 'Guest',
          authConfig: { type: 'none' },
        },
      ];

      const engine = new ExecutionEngine();
      const now = new Date().toISOString();
      const runSummary = await engine.execute({
        runId: 'run_multi_persona',
        projectId: 'prj_mp',
        baseUrl,
        personas,
        scenarios: [
          {
            id: 'sc_1',
            projectId: 'prj_mp',
            endpointId: 'ep_1',
            flowId: 'fl_1',
            flowStepId: 'st_1',
            category: 'business',
            subcategory: 'flow_step',
            priority: 'critical',
            tags: [],
            persona: 'customer',
            name: 'Customer creates order',
            description: 'Create order',
            request: { method: 'POST', path: '/orders', persona: 'customer', body: { item: 'x' } },
            expected: {
              statusCode: 201,
              expressions: [{ expression: '$.data.total == $.data.subtotal + $.data.tax' }],
            },
            dependsOn: [],
            requiresState: {},
            producesState: { ORDER_ID: '$.data.id' },
            generatedBy: 'manual',
            enabled: true,
            lastStatus: null,
            lastRunAt: null,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'sc_2',
            projectId: 'prj_mp',
            endpointId: 'ep_2',
            flowId: 'fl_1',
            flowStepId: 'st_2',
            category: 'business',
            subcategory: 'flow_step',
            priority: 'critical',
            tags: [],
            persona: 'manager',
            name: 'Manager approves order',
            description: 'Approve order',
            request: { method: 'PATCH', path: '/orders/{{state:ORDER_ID}}/approve', persona: 'manager', body: {} },
            expected: {
              statusCode: 200,
              expressions: [{ expression: "$.data.status == 'approved'" }],
            },
            dependsOn: ['sc_1'],
            requiresState: { ORDER_ID: true },
            producesState: {},
            generatedBy: 'manual',
            enabled: true,
            lastStatus: null,
            lastRunAt: null,
            createdAt: now,
            updatedAt: now,
          },
          {
            id: 'sc_3',
            projectId: 'prj_mp',
            endpointId: 'ep_3',
            flowId: 'fl_1',
            flowStepId: 'st_3',
            category: 'business',
            subcategory: 'flow_step',
            priority: 'medium',
            tags: [],
            persona: 'guest',
            name: 'Guest browses catalog without token',
            description: 'Public read',
            request: { method: 'GET', path: '/public/catalog', persona: 'guest' },
            expected: { statusCode: 200 },
            dependsOn: ['sc_2'],
            requiresState: {},
            producesState: {},
            generatedBy: 'manual',
            enabled: true,
            lastStatus: null,
            lastRunAt: null,
            createdAt: now,
            updatedAt: now,
          },
        ],
      });

      expect(runSummary.failed).toBe(0);
      expect(runSummary.passed).toBe(3);
      expect(authHeadersSeen[0]).toEqual({ path: '/orders', auth: 'Bearer tok_customer_live', roleHdr: 'customer' });
      expect(authHeadersSeen[1]).toEqual({ path: '/orders/ord_777/approve', auth: 'Bearer tok_manager_live', roleHdr: 'manager' });
      expect(authHeadersSeen[2]).toEqual({ path: '/public/catalog', auth: undefined, roleHdr: undefined });

      // Test AI Flow Composer (heuristic fallback with Arabic multi-role prompt)
      const flowAgent = new FlowAgent(new LLMClient());
      const sampleEndpoints: any[] = [
        { id: 'e1', method: 'POST', path: '/auth/login', summary: 'Login', tags: [], fields: [] },
        { id: 'e2', method: 'GET', path: '/products', summary: 'List products', tags: [], fields: [] },
        { id: 'e3', method: 'POST', path: '/cart', summary: 'Add to cart', tags: [], fields: [] },
        { id: 'e4', method: 'POST', path: '/checkout', summary: 'Checkout order', tags: [], fields: [] },
        { id: 'e5', method: 'PATCH', path: '/orders/{id}/approve', summary: 'Approve order', tags: [], fields: [] },
      ];
      const composed = await flowAgent.composeFlowFromPrompt({
        projectId: 'prj_mp',
        prompt: 'المستخدم يسجل دخول ثم يجيب المنتجات وبعدها يضيف في السلة وبعدها يعمل checkout ثم المدير يوافق على الطلب',
        endpoints: sampleEndpoints,
        personas,
      });
      expect(composed.steps.length).toBeGreaterThanOrEqual(4);
      expect(composed.steps[composed.steps.length - 1].persona).toBe('manager');

      // Test Idea #3: Record / Import from Console auto-chaining IDs
      const recordedFlow = flowAgent.buildFlowFromRecordedRequests({
        projectId: 'prj_mp',
        name: 'Recorded Order Flow',
        baseUrl,
        endpoints: sampleEndpoints,
        requests: [
          {
            method: 'POST',
            url: `${baseUrl}/checkout`,
            body: { shippingAddress: 'Sanaa St' },
            responseStatus: 201,
            responseBody: { data: { orderId: 'ord_9988' } },
          },
          {
            method: 'PATCH',
            url: `${baseUrl}/orders/ord_9988/approve`,
            body: { orderId: 'ord_9988' },
            responseStatus: 200,
          },
        ],
      });
      expect(recordedFlow.steps).toHaveLength(2);
      expect(recordedFlow.steps[0].outputCapture).toEqual({ STEP_1_ORDERID: '$.data.orderId' });
      expect(recordedFlow.steps[1].path).toBe('/orders/{{state:STEP_1_ORDERID}}/approve');
      expect(recordedFlow.steps[1].bodyOverrides?.orderId).toBe('{{state:STEP_1_ORDERID}}');
    } finally {
      server.close();
    }
  });

  it('24. SafeExpressionEvaluator nullish semantics, short-circuit ||, coalesce/exists, and rich diagnostic messages', () => {
    const body = {
      success: true,
      data: { token: 'tok_abc', status: 'confirmed', items: [{ price: 10 }, { price: 20 }] },
    };

    // Missing field != null MUST be false (undefined is nullish!)
    const missingNotNull = SafeExpressionEvaluator.evaluate('$.token != null', { responseBody: body });
    expect(missingNotNull.passed).toBe(false);
    expect(missingNotNull.resolvedRefs?.['$.token']).toBeUndefined();

    // Missing field == null MUST be true
    expect(SafeExpressionEvaluator.evaluate('$.token == null', { responseBody: body }).passed).toBe(true);

    // Existing field != null MUST be true
    expect(SafeExpressionEvaluator.evaluate('$.data.token != null', { responseBody: body }).passed).toBe(true);

    // Short-circuit || and coalesce()/exists()
    expect(
      SafeExpressionEvaluator.evaluate('($.token || $.data.token) != null', { responseBody: body }).passed
    ).toBe(true);
    expect(
      SafeExpressionEvaluator.evaluate('coalesce($.token, $.data.token) == "tok_abc"', { responseBody: body }).passed
    ).toBe(true);
    expect(SafeExpressionEvaluator.evaluate('exists($.token)', { responseBody: body }).passed).toBe(false);
    expect(SafeExpressionEvaluator.evaluate('exists($.data.token)', { responseBody: body }).passed).toBe(true);

    // AssertionEngine failure message includes resolved reference values & response keys hint
    const engine = new AssertionEngine();
    const res = engine.evaluateExpectation(
      'res_diag',
      {
        statusCode: 200,
        expressions: [{ expression: "$.status == 'confirmed'" }],
      },
      {
        statusCode: 200,
        statusText: 'OK',
        headers: {},
        body,
        rawBody: JSON.stringify(body),
        bodySize: 100,
        durationMs: 5,
        isError: false,
      }
    );
    const exprAssert = res.find((a) => a.type === 'expression')!;
    expect(exprAssert.passed).toBe(false);
    expect(exprAssert.message).toContain('$.status = undefined');
    expect(exprAssert.message).toContain('response keys: success, data');

    // StateMachine.interpolateObject preserves numeric/boolean JSON types for standalone {{state:VAR}} placeholders
    const sm = new ExecutionStateMachine();
    sm.setVariable('PRODUCT_ID', 42);
    sm.setVariable('IS_ACTIVE', true);
    expect(sm.interpolateObject({ productId: '{{state:PRODUCT_ID}}', active: '{{state:IS_ACTIVE}}', label: 'item-{{state:PRODUCT_ID}}' })).toEqual({
      productId: 42,
      active: true,
      label: 'item-42',
    });
    expect(sm.interpolateObject({ 'X-Product-Id': '{{state:PRODUCT_ID}}' }, { preserveTypes: false })).toEqual({
      'X-Product-Id': '42',
    });
  });

  it('25. Response Schema/Sample Field Discovery, Visual No-Code Rule Compiler, and AssertionComposerAgent', async () => {
    // 1. Extract fields from OpenAPI responseSchema
    const schemaFields = extractFieldsFromResponseSchema({
      type: 'object',
      required: ['success', 'data'],
      properties: {
        success: { type: 'boolean' },
        data: {
          type: 'object',
          required: ['orderId', 'total', 'status'],
          properties: {
            orderId: { type: 'string', format: 'uuid' },
            total: { type: 'number' },
            status: { type: 'string', example: 'confirmed' },
            items: {
              type: 'array',
              items: {
                type: 'object',
                properties: { price: { type: 'number' } },
              },
            },
          },
        },
      },
    });
    expect(schemaFields.find((f) => f.path === '$.data.orderId')?.expectedType).toBe('uuid');
    expect(schemaFields.find((f) => f.path === '$.data.items[0].price')?.expectedType).toBe('number');

    // 2. Extract fields from live 2xx sample body
    const sampleFields = extractFieldsFromSampleBody({
      success: true,
      data: [{ id: 1, title: 'Headphones', price: 99.99 }],
      total: 1,
    });
    expect(sampleFields.find((f) => f.path === '$.data')?.expectedType).toBe('array');
    expect(sampleFields.find((f) => f.path === '$.data[0].id')?.expectedType).toBe('integer');

    // 3. Visual No-Code Rule Compiler & Round-Trip Parser
    const eqExpr = compileVisualRuleToExpression({ left: '$.data.status', operator: 'eq', right: 'confirmed' });
    expect(eqExpr).toBe("$.data.status == 'confirmed'");
    expect(parseExpressionToVisualRule(eqExpr)).toEqual({
      left: '$.data.status',
      operator: 'eq',
      right: 'confirmed',
      rightIsField: false,
    });

    const mathExpr = compileVisualRuleToExpression({
      left: '$.data.total',
      operator: 'math_eq',
      right: '$.data.subtotal',
      rightIsField: true,
      mathOp: '+',
      mathRight: '$.data.tax',
      mathRightIsField: true,
    });
    expect(mathExpr).toBe('$.data.total == $.data.subtotal + $.data.tax');
    expect(parseExpressionToVisualRule(mathExpr)).toMatchObject({
      left: '$.data.total',
      operator: 'math_eq',
      right: '$.data.subtotal',
      mathOp: '+',
      mathRight: '$.data.tax',
    });

    const lenExpr = compileVisualRuleToExpression({ left: '$.data', operator: 'len_gt', right: '0' });
    expect(lenExpr).toBe('len($.data) > 0');
    expect(parseExpressionToVisualRule(lenExpr)).toEqual({
      left: '$.data',
      operator: 'len_gt',
      right: '0',
    });

    // 4. AssertionComposerAgent heuristic fallback with Arabic prompt
    const composer = new AssertionComposerAgent(new LLMClient());
    const composed = await composer.composeAssertionsFromPrompt({
      prompt: 'تأكد إن status تساوي confirmed والـ orderId نص مش فاضي وحالة HTTP تكون 200, 201',
      method: 'POST',
      path: '/checkout',
      responseFields: schemaFields,
      requestFields: [],
    });
    expect(composed.statusInput).toBe('200, 201');
    expect(composed.expressions.some((e) => e.expression === "$.data.status == 'confirmed'")).toBe(true);
    expect(composed.fieldTypes.some((f) => f.path === '$.data.orderId' && f.expectedType === 'uuid')).toBe(true);
  });

  it('26. ScenarioAgent auto-derives fieldTypes from OpenAPI responseSchema & RefineAgent self-heals broken assertion paths + learns baseline fieldTypes', () => {
    // 1. ScenarioAgent auto-populates fieldTypes on Happy Path from OpenAPI responseSchema
    const sa = new ScenarioAgent();
    const generated = sa.generateForEndpoint('prj_gen', {
      id: 'ep_chk',
      method: 'POST',
      path: '/checkout',
      summary: 'Checkout',
      tags: ['Orders'],
      fields: [{ name: 'shippingAddress', location: 'body', type: 'string', isRequired: true, validations: [] }],
      responseSchema: {
        type: 'object',
        required: ['success', 'data'],
        properties: {
          success: { type: 'boolean' },
          data: {
            type: 'object',
            required: ['orderId', 'status'],
            properties: {
              orderId: { type: 'string' },
              status: { type: 'string' },
            },
          },
        },
      },
    } as any);
    const happy = generated.find((s) => s.category === 'happy')!;
    expect(happy.expected.fieldTypes?.some((f) => f.path === '$.data.orderId' && f.expectedType === 'string')).toBe(true);

    // 2. RefineAgent self-heals $.products.length > 0 & $.status == 'confirmed' -> $.data.* AND learns fieldTypes on passed 2xx Happy Path
    const refiner = new RefineAgent();
    const now = new Date().toISOString();
    const scProducts: any = {
      id: 'sc_prod',
      projectId: 'prj_ref',
      endpointId: 'ep_prod',
      name: 'List Products',
      description: 'List',
      category: 'business',
      priority: 'high',
      tags: [],
      request: { method: 'GET', path: '/products', headers: {} },
      expected: {
        statusCode: 200,
        expressions: [{ expression: '$.products.length > 0' }],
        fieldTypes: [{ path: '$.products', expectedType: 'array' }],
      },
      dependsOn: [],
      requiresState: {},
      producesState: {},
      generatedBy: 'manual',
      enabled: true,
      createdAt: now,
      updatedAt: now,
    };
    const scCheckout: any = {
      ...scProducts,
      id: 'sc_chk',
      endpointId: 'ep_chk',
      name: 'Checkout',
      request: { method: 'POST', path: '/checkout', headers: {} },
      expected: {
        statusCode: 201,
        expressions: [{ expression: "$.status == 'confirmed'" }],
      },
    };
    const scHappyUnasserted: any = {
      ...scProducts,
      id: 'sc_happy',
      endpointId: 'ep_login',
      category: 'happy',
      name: '[Happy Path] POST /auth/login',
      request: { method: 'POST', path: '/auth/login', headers: {} },
      expected: { statusCode: 200 },
    };

    const { updatedScenarios, result } = refiner.refine(
      'run_heal',
      [
        {
          scenarioId: 'sc_prod',
          status: 'failed',
          requestData: { method: 'GET', url: '/products' },
          responseData: { statusCode: 200, body: { success: true, data: [{ id: 1, price: 99.99 }], total: 1 } },
          assertionsData: [
            { type: 'expression', passed: false, expected: '$.products.length > 0' },
            { type: 'field_type', passed: false, expected: 'array' },
          ],
        },
        {
          scenarioId: 'sc_chk',
          status: 'failed',
          requestData: { method: 'POST', url: '/checkout' },
          responseData: { statusCode: 201, body: { success: true, data: { orderId: 'ord_1', status: 'confirmed' } } },
          assertionsData: [{ type: 'expression', passed: false, expected: "$.status == 'confirmed'" }],
        },
      ],
      [scProducts, scCheckout, scHappyUnasserted],
      [],
      [
        {
          scenarioId: 'sc_happy',
          status: 'passed',
          responseData: { statusCode: 200, body: { success: true, data: { token: 'tok_live_123' } } },
        },
      ]
    );

    const healedProd = updatedScenarios.find((s) => s.id === 'sc_prod')!;
    const healedChk = updatedScenarios.find((s) => s.id === 'sc_chk')!;
    const learnedHappy = updatedScenarios.find((s) => s.id === 'sc_happy')!;

    expect(healedProd.expected.expressions?.[0].expression).toBe('$.data.length > 0');
    expect(healedProd.expected.fieldTypes?.[0].path).toBe('$.data');
    expect(healedChk.expected.expressions?.[0].expression).toBe("$.data.status == 'confirmed'");
    expect(learnedHappy.expected.fieldTypes?.some((f) => f.path === '$.data.token' && f.expectedType === 'string')).toBe(true);
    expect(result.findings.some((f) => f.type === 'assertion_path')).toBe(true);
    expect(result.findings.some((f) => f.type === 'learned_schema')).toBe(true);
  });

  it('29. AgentOrchestrator Zero-LLM mode (useAi: false) runs deterministically with 0 fetch calls even with configured apiKey', async () => {
    const parser = new OpenApiParser();
    const bp = await parser.parse({ projectId: 'prj_zero_llm', specContent: sampleSpec });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('fetch() must NOT be called when useAi is false');
    });

    try {
      const orchestrator = new AgentOrchestrator({
        provider: 'gemini',
        apiKey: 'AIzaTestDummyKey12345',
        model: 'gemini-2.5-flash',
      });
      const result = await orchestrator.processBlueprint('prj_zero_llm', bp, {
        domain: 'ecommerce',
        probeLive: false,
        useAi: false,
      });

      expect(fetchSpy).not.toHaveBeenCalled();
      expect(result.groups.length).toBeGreaterThan(0);
      expect(result.flows.length).toBeGreaterThan(0);
      expect(result.flows.every((f) => f.discoveredBy === 'heuristic')).toBe(true);
      expect(result.scenarios.length).toBeGreaterThan(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('30. Multi-Tenant support: preserves __tenant__ placeholder, resolves tenant aliases, deduplicates overlapping baseUrl+path, and surfaces network error details', async () => {
    // 1. Tenant placeholder must NEVER be corrupted into USER_ID/ROLE_ID
    const interp = interpolateEndpointPathWithState('/{__tenant__}/users/{id}', 'GET');
    expect(interp.resolvedPath).toBe('/{{state:__tenant__}}/users/{{state:USER_ID}}');
    expect(interp.requiresState.__tenant__).toBe(true);

    // 2. ExecutionStateMachine resolves tenant aliases for both {{state:__tenant__}} and {__tenant__}
    const sm = new ExecutionStateMachine();
    sm.setVariable('tenantId', 'acme-corp');
    expect(sm.interpolate('/{{state:__tenant__}}/OrdersService/v1')).toBe('/acme-corp/OrdersService/v1');
    expect(sm.interpolate('/{__tenant__}/OrdersService/v1')).toBe('/acme-corp/OrdersService/v1');

    // 3. joinBaseUrlAndPath deduplicates overlapping segments and preserves query strings
    expect(
      joinBaseUrlAndPath(
        'https://example.com/api/default/OrdersService',
        '/default/OrdersService/ChatSession/v1/123?include=all'
      )
    ).toBe('https://example.com/api/default/OrdersService/ChatSession/v1/123?include=all');
    expect(
      joinBaseUrlAndPath('https://example.com/api', '/default/OrdersService/ChatSession/v1/123')
    ).toBe('https://example.com/api/default/OrdersService/ChatSession/v1/123');

    // 4. ExecutionEngine auto-infers tenant from baseUrl overlap and deduplicates path + surfaces network errors
    const receivedPaths: string[] = [];
    const srv = http.createServer((req, res) => {
      receivedPaths.push(req.url || '/');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    const port = (srv.address() as any).port;

    try {
      const engine = new ExecutionEngine();
      const summary = await engine.execute({
        runId: 'run_mt_ok',
        projectId: 'prj_mt',
        baseUrl: `http://127.0.0.1:${port}/api/default/OrdersService`,
        scenarios: [
          {
            id: 'sc_mt_1',
            projectId: 'prj_mt',
            endpointId: 'ep_mt_1',
            category: 'happy',
            priority: 'high',
            tags: [],
            name: 'Multi-tenant GET',
            description: 'Multi-tenant GET',
            request: {
              method: 'GET',
              path: '/{{state:__tenant__}}/OrdersService/items',
              headers: {},
            },
            expected: { statusCode: 200 },
            dependsOn: [],
            requiresState: { __tenant__: true },
            producesState: {},
            generatedBy: 'manual',
            enabled: true,
            lastStatus: null,
            lastRunAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      expect(summary.passed).toBe(1);
      expect(receivedPaths).toEqual(['/api/default/OrdersService/items']);

      // Unreachable port surfaces network error type & cause message
      const netSrv = http.createServer();
      await new Promise<void>((resolve) => netSrv.listen(0, '127.0.0.1', () => resolve()));
      const deadPort = (netSrv.address() as any).port;
      await new Promise<void>((resolve) => netSrv.close(() => resolve()));

      const netSummary = await engine.execute({
        runId: 'run_mt_net',
        projectId: 'prj_mt',
        baseUrl: `http://127.0.0.1:${deadPort}`,
        scenarios: [
          {
            id: 'sc_mt_2',
            projectId: 'prj_mt',
            endpointId: 'ep_mt_1',
            category: 'happy',
            priority: 'high',
            tags: [],
            name: 'Unreachable target',
            description: 'Unreachable target',
            request: { method: 'GET', path: '/health', headers: {} },
            expected: { statusCode: 200 },
            dependsOn: [],
            requiresState: {},
            producesState: {},
            generatedBy: 'manual',
            enabled: true,
            lastStatus: null,
            lastRunAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      expect(netSummary.failed).toBe(1);
      expect(netSummary.results[0].error?.type).toBe('network');
      expect(netSummary.results[0].error?.message).toBeTruthy();
    } finally {
      srv.close();
    }
  });

  it('AuthHandler login_endpoint interpolates path, deduplicates baseUrl overlap, and falls back to common token fields', async () => {
    const http = await import('node:http');
    let loginHits = 0;
    const srv = http.createServer((req, res) => {
      if (req.url === '/api/acme/auth/login' && req.method === 'POST') {
        loginHits++;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'tok_from_fallback_123' }));
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as any).port;

    try {
      const { AuthHandler } = await import('./engine/auth-handler.js');
      const handler = new AuthHandler();
      const sm = new ExecutionStateMachine();
      sm.setVariable('__tenant__', 'acme');

      const resolved = await handler.resolveAuth(
        {
          type: 'login_endpoint',
          loginEndpoint: {
            path: '/api/{__tenant__}/auth/login',
            method: 'POST',
            tokenPath: '$.data.accessToken',
            body: { username: 'ahmed', password: 'secret' },
          },
        },
        sm,
        `http://127.0.0.1:${port}/api`
      );

      expect(loginHits).toBe(1);
      expect(resolved.headers['Authorization']).toBe('Bearer tok_from_fallback_123');
      expect(sm.getVariable('AUTH_TOKEN')).toBe('tok_from_fallback_123');
    } finally {
      srv.close();
    }
  });

  it('ExecutionEngine respects explicit empty Authorization header and authOverride none', async () => {
    const http = await import('node:http');
    const seenAuthHeaders: Array<string | undefined> = [];
    const srv = http.createServer((req, res) => {
      seenAuthHeaders.push(req.headers.authorization);
      if (!req.headers.authorization) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as any).port;

    try {
      const engine = new ExecutionEngine();
      const summary = await engine.execute({
        runId: 'run_unauth_override_test',
        projectId: 'prj_test',
        baseUrl: `http://127.0.0.1:${port}`,
        authConfig: { type: 'bearer', token: 'admin-tok-123' },
        scenarios: [
          {
            id: 'sc_empty_auth',
            projectId: 'prj_test',
            endpointId: 'ep_1',
            category: 'security',
            subcategory: 'authn',
            priority: 'critical',
            tags: [],
            name: 'Empty Authorization Header Probe',
            description: 'Should omit Authorization header instead of injecting default token',
            request: {
              method: 'GET',
              path: '/protected',
              headers: { Authorization: '' },
            },
            expected: { statusCode: 401 },
            dependsOn: [],
            requiresState: {},
            producesState: {},
            generatedBy: 'manual',
            enabled: true,
            lastStatus: null,
            lastRunAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          {
            id: 'sc_auth_none',
            projectId: 'prj_test',
            endpointId: 'ep_1',
            category: 'security',
            subcategory: 'authn',
            priority: 'critical',
            tags: [],
            name: 'Explicit authOverride none Probe',
            description: 'Should omit Authorization header when authOverride is none',
            request: {
              method: 'GET',
              path: '/protected',
              authOverride: { type: 'none' },
            },
            expected: { statusCode: 401 },
            dependsOn: [],
            requiresState: {},
            producesState: {},
            generatedBy: 'manual',
            enabled: true,
            lastStatus: null,
            lastRunAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      });

      expect(summary.passed).toBe(2);
      expect(summary.failed).toBe(0);
      expect(seenAuthHeaders).toEqual([undefined, undefined]);
    } finally {
      srv.close();
    }
  });

  it('ExecutionStateMachine extracts parent entity id over child items[] and protects explicit producesState', () => {
    const sm = new ExecutionStateMachine();
    sm.extractFromResponse(
      {
        status: 201,
        data: {
          id: 'rx-parent-001',
          items: [{ id: 'rx-item-child-999' }],
        },
      },
      [{ targetVariable: 'PRESCRIPTION_ID', jsonPath: '$.data.id' }],
      { method: 'POST', path: '/api/v1/prescriptions' }
    );
    expect(sm.getVariable('PRESCRIPTION_ID')).toBe('rx-parent-001');
    expect(sm.getVariable('LAST_ID')).toBe('rx-parent-001');

    // Paginated collection without a parent entity id still extracts first item id
    const smList = new ExecutionStateMachine();
    smList.extractFromResponse(
      {
        status: 200,
        data: {
          items: [{ id: 'list-item-1' }],
          totalItems: 1,
        },
      },
      undefined,
      { method: 'POST', path: '/api/v1/patients/page' }
    );
    expect(smList.getVariable('LAST_ID')).toBe('list-item-1');
  });
});
