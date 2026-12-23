# Argus — Testing Pipeline Deep Dive

> Step-by-step: how the testing engine discovers, analyzes, executes, and reports.

---

## Table of Contents

1. [Pipeline Overview](#1-pipeline-overview)
2. [Stage 1: Ingestion](#2-stage-1-ingestion)
3. [Stage 2: AI Analysis](#3-stage-2-ai-analysis)
4. [Stage 3: DAG Building](#4-stage-3-dag-building)
5. [Stage 4: Execution](#5-stage-4-execution)
6. [Stage 5: Assertion Engine](#6-stage-5-assertion-engine)
7. [Stage 6: State Machine](#7-stage-6-state-machine)
8. [Stage 7: Cleanup](#8-stage-7-cleanup)
9. [Stage 8: Report Generation](#9-stage-8-report-generation)
10. [Complete Walkthrough Example](#10-complete-walkthrough-example)
11. [Error Handling & Edge Cases](#11-error-handling--edge-cases)
12. [Performance Considerations](#12-performance-considerations)

---

## 1. Pipeline Overview

```
┌───────────────────────────────────────────────────────────────────────┐
│                      Argus Testing Pipeline                           │
│                                                                       │
│   Input                                                               │
│   (URL/Spec/Code)                                                     │
│        │                                                              │
│        ▼                                                              │
│   ┌─────────────┐    ┌─────────────┐    ┌─────────────┐              │
│   │  Stage 1:   │    │  Stage 2:   │    │  Stage 3:   │              │
│   │  INGEST     │───▶│  ANALYZE    │───▶│  BUILD DAG  │              │
│   │             │    │  (AI Brain) │    │             │              │
│   │ Parse spec  │    │ Discover    │    │ Order tests │              │
│   │ Crawl URL   │    │ validations │    │ Resolve     │              │
│   │ Scan code   │    │ Generate    │    │ dependencies│              │
│   │             │    │ scenarios   │    │             │              │
│   └─────────────┘    └─────────────┘    └──────┬──────┘              │
│                                                │                      │
│                                                ▼                      │
│   ┌─────────────┐    ┌─────────────┐    ┌─────────────┐              │
│   │  Stage 8:   │    │  Stage 7:   │    │  Stage 4:   │              │
│   │  REPORT     │◀───│  CLEANUP    │◀───│  EXECUTE    │              │
│   │             │    │             │    │             │              │
│   │ Score       │    │ Delete test │    │ Send HTTP   │              │
│   │ Matrix      │    │ data        │    │ requests    │              │
│   │ Findings    │    │ Reverse ops │    │ Run         │              │
│   │ Export      │    │             │    │ assertions  │              │
│   └─────────────┘    └─────────────┘    │ Track state │              │
│        │                                 └─────────────┘              │
│        ▼                                                              │
│   Report (HTML/JSON/PDF/Markdown/JUnit)                               │
│                                                                       │
└───────────────────────────────────────────────────────────────────────┘
```

---

## 2. Stage 1: Ingestion

### What It Does
Transforms any input source into a unified **API Blueprint** — Argus's internal representation of the target API.

### Process

```
Input Sources:
  │
  ├── URL ("https://api.example.com")
  │     │
  │     ▼
  │   URLCrawler
  │     ├── Try common spec paths: /swagger.json, /openapi.json, /docs
  │     ├── If spec found → parse it
  │     ├── If not found → probe common patterns:
  │     │     /api, /api/v1, /auth, /users, /products ...
  │     │     For each: try GET, POST, PUT, DELETE
  │     │     Analyze responses (200 = exists, 404 = doesn't, 401 = exists + auth)
  │     └── Build endpoint list from discovered paths
  │
  ├── OpenAPI Spec ("https://api.example.com/swagger.json")
  │     │
  │     ▼
  │   OpenAPIParser
  │     ├── Validate spec (OpenAPI 3.x or Swagger 2.0)
  │     ├── Dereference all $ref pointers
  │     ├── Extract: paths, methods, parameters, requestBody, responses
  │     ├── Extract: security schemes (Bearer, OAuth2, API Key)
  │     ├── Extract: component schemas (DTOs, models)
  │     └── Map to Argus endpoint + field format
  │
  ├── Postman Collection ("collection.json")
  │     │
  │     ▼
  │   PostmanParser
  │     ├── Parse Collection v2.1 format
  │     ├── Extract: items (requests) + folders
  │     ├── Extract: auth (from collection-level or request-level)
  │     ├── Extract: variables ({{baseUrl}}, etc.)
  │     ├── Extract: example bodies + headers
  │     └── Map to Argus endpoint + field format
  │
  ├── Source Code ("/path/to/project")
  │     │
  │     ▼
  │   CodeAnalyzer (framework-specific)
  │     ├── Detect framework (Express, NestJS, FastAPI, ASP.NET, Django)
  │     ├── Parse route/controller files
  │     ├── Extract validation rules (decorators, schemas, attributes)
  │     ├── Extract model constraints (ORM definitions)
  │     └── Map to Argus endpoint + field + validation format
  │
  └── Argus Blueprint ("blueprint.json")
        │
        ▼
      DirectImport
        ├── Validate JSON structure
        ├── Map fields to internal types
        └── Skip discovery (data is pre-analyzed)

         │
         ▼
   ┌──────────────────────┐
   │   Unified API         │
   │   Blueprint           │
   │                       │
   │   {                   │
   │     baseUrl,          │
   │     authScheme,       │
   │     endpoints: [      │
   │       { path, method, │
   │         fields: [...],│
   │         ...           │
   │       }               │
   │     ]                 │
   │   }                   │
   └──────────────────────┘
```

### Ingestion Manager Code

```typescript
// File: packages/core/src/ingestion/index.ts

class IngestionManager {
  async ingest(source: ProjectSource): Promise<APIBlueprint> {
    switch (source.type) {
      case 'url':
        return this.ingestFromURL(source.value);
      case 'openapi':
        return this.ingestFromOpenAPI(source.value);
      case 'postman':
        return this.ingestFromPostman(source.value);
      case 'code':
        return this.ingestFromCode(source.value, source.framework);
      case 'blueprint':
        return this.ingestFromBlueprint(source.value);
      case 'natural_language':
        return this.ingestFromNaturalLanguage(source.value);
    }
  }
  
  private async ingestFromURL(baseUrl: string): Promise<APIBlueprint> {
    const crawler = new URLCrawler(this.httpClient);
    
    // Step 1: Try to find a spec
    const specUrl = await crawler.findSpec(baseUrl);
    if (specUrl) {
      // Found a spec! Parse it and enhance with probing
      const blueprint = await this.ingestFromOpenAPI(specUrl);
      blueprint.baseUrl = baseUrl;
      return blueprint;
    }
    
    // Step 2: No spec found — crawl and discover
    const endpoints = await crawler.discoverEndpoints(baseUrl);
    
    // Step 3: For each endpoint, probe to discover fields
    for (const endpoint of endpoints) {
      const fields = await crawler.probeFields(endpoint);
      endpoint.fields = fields;
    }
    
    return { baseUrl, endpoints, authScheme: crawler.detectedAuth };
  }
}
```

---

## 3. Stage 2: AI Analysis

### What It Does
Takes the raw API Blueprint and uses AI agents to:
1. Understand the domain and authentication
2. Discover all validation rules per field
3. Build business flows
4. Generate test scenarios

### Process

```
API Blueprint
    │
    ▼
┌───────────────────────────────────────────────────────────────┐
│                      AI Agent Orchestrator                     │
│                                                               │
│  Step 1: Explorer Agent                                       │
│  ─────────────────────                                        │
│  Input:  Raw endpoint list                                    │
│  LLM:    "Classify domain, detect auth, map dependencies"     │
│  Output: Domain=ecommerce, Auth=login_endpoint,               │
│          Suggested flows, Endpoint groups                     │
│                                                               │
│  Step 2: Analyzer Agent (per endpoint)                        │
│  ─────────────────────────────────────                        │
│  Input:  Endpoint fields + types + spec constraints           │
│  LLM:    "Predict all validations for each field"             │
│  Output: Predicted validation rules per field                 │
│          │                                                    │
│          ▼                                                    │
│  Step 2b: Live Probing (per predicted validation)             │
│  ─────────────────────────────────────────────                │
│  For each prediction:                                         │
│    1. Build a request that violates this specific rule         │
│    2. Send it to the REAL API                                 │
│    3. Analyze the response:                                   │
│       - API returned error → validation EXISTS, extract msg   │
│       - API accepted it → validation does NOT exist           │
│       - API crashed (500) → that's a BUG!                     │
│    4. Mark validation as verified/unverified                  │
│                                                               │
│  Step 3: Flow Agent                                           │
│  ──────────────────                                           │
│  Input:  Endpoints + dependencies + domain                    │
│  LLM:    "Build business flows in logical order"              │
│  Output: Ordered FlowSteps with data mappings                 │
│                                                               │
│  Step 4: Scenario Generator Agent (per endpoint)              │
│  ────────────────────────────────────────────────             │
│  Input:  Endpoint + verified validations + flows              │
│  LLM:    "Generate comprehensive test scenarios"              │
│  Output: TestScenarios with request/expected definitions      │
│                                                               │
│  Step 5: Data Intelligence Agent                              │
│  ────────────────────────────────                             │
│  Input:  All fields + their constraints + locale              │
│  LLM:    "Generate realistic test data factory config"        │
│  Output: Data generation rules per field                      │
│                                                               │
│  Step 6: Security Agent (per endpoint)                        │
│  ─────────────────────────────────────                        │
│  Input:  Endpoint + fields                                    │
│  LLM:    "Generate OWASP Top 10 security test scenarios"      │
│  Output: Security-focused TestScenarios                       │
│                                                               │
└───────────────────────────────────────────────────────────────┘
    │
    ▼
All scenarios saved to database
```

### Probing Sequence Detail

```
For endpoint: POST /api/auth/register
Field: "email" (type: string, format: email)

AI Predicted Validations:
  1. required      (confidence: 0.99)
  2. format:email  (confidence: 0.95)
  3. unique        (confidence: 0.90)
  4. maxLength:255 (confidence: 0.80)

Probing Process:

  ┌── Probe 1: "email required?" ──────────────────────────────┐
  │                                                            │
  │  Send: POST /register                                      │
  │  Body: { "username": "probe1", "password": "Test123!" }    │
  │  (email is MISSING)                                        │
  │                                                            │
  │  Response: 400 Bad Request                                 │
  │  Body: { "errors": [{ "field": "email",                   │
  │           "message": "Email is required" }] }              │
  │                                                            │
  │  Result: ✅ VERIFIED                                       │
  │  → type: "required"                                        │
  │  → errorHttpStatus: 400                                    │
  │  → errorMessage: "Email is required"                       │
  │  → errorPath: "$.errors[0].message"                        │
  └────────────────────────────────────────────────────────────┘

  ┌── Probe 2: "email format?" ────────────────────────────────┐
  │                                                            │
  │  Send: POST /register                                      │
  │  Body: { "username": "probe2",                             │
  │          "email": "not-an-email",                          │
  │          "password": "Test123!" }                           │
  │                                                            │
  │  Response: 400 Bad Request                                 │
  │  Body: { "errors": [{ "field": "email",                   │
  │           "message": "Invalid email format" }] }           │
  │                                                            │
  │  Result: ✅ VERIFIED                                       │
  │  → type: "format", params: { format: "email" }            │
  │  → errorMessage: "Invalid email format"                    │
  └────────────────────────────────────────────────────────────┘

  ┌── Probe 3: "email unique?" ────────────────────────────────┐
  │                                                            │
  │  Step A: Create a user first                               │
  │  Send: POST /register                                      │
  │  Body: { "username": "probe3a",                            │
  │          "email": "duplicate@test.com",                    │
  │          "password": "Test123!" }                           │
  │  Response: 201 Created ✅ (user created)                   │
  │                                                            │
  │  Step B: Try to create another user with SAME email        │
  │  Send: POST /register                                      │
  │  Body: { "username": "probe3b",                            │
  │          "email": "duplicate@test.com",                    │
  │          "password": "Test123!" }                           │
  │                                                            │
  │  Response: 409 Conflict                                    │
  │  Body: { "error": "Email already registered" }             │
  │                                                            │
  │  Result: ✅ VERIFIED                                       │
  │  → type: "unique"                                          │
  │  → errorHttpStatus: 409                                    │
  │  → errorMessage: "Email already registered"                │
  └────────────────────────────────────────────────────────────┘

  ┌── Probe 4: "email maxLength?" ─────────────────────────────┐
  │                                                            │
  │  Send: POST /register                                      │
  │  Body: { "username": "probe4",                             │
  │          "email": "a"×250 + "@test.com",                   │
  │          "password": "Test123!" }                           │
  │                                                            │
  │  Response: 201 Created (!!!)                               │
  │  → Email with 259 chars was ACCEPTED                       │
  │                                                            │
  │  Result: ❌ NOT VERIFIED (validation doesn't exist)        │
  │  → AI predicted maxLength:255 but API doesn't enforce it   │
  │  → This becomes an informational finding in the report     │
  └────────────────────────────────────────────────────────────┘
```

---

## 4. Stage 3: DAG Building

### What It Does
Builds a Directed Acyclic Graph (DAG) that determines the execution order of test scenarios.

### Process

```
All scenarios from database
    │
    ▼
┌───────────────────────────────────────────────────────────────┐
│                      DAG Builder                               │
│                                                               │
│  Input: 489 test scenarios with dependencies                  │
│                                                               │
│  Step 1: Build dependency graph                               │
│  ───────────────────────────────                              │
│                                                               │
│  Scenario Dependencies:                                       │
│                                                               │
│  sc_001 (register happy)         → depends on: nothing        │
│  sc_002 (register duplicate)     → depends on: sc_001         │
│  sc_020 (login happy)            → depends on: sc_001         │
│  sc_021 (login wrong password)   → depends on: sc_001         │
│  sc_040 (get products)           → depends on: sc_020         │
│  sc_050 (add to cart)            → depends on: sc_020, sc_040 │
│  sc_060 (checkout)               → depends on: sc_050         │
│  sc_100 (register SQL injection) → depends on: nothing        │
│  sc_101 (register XSS)           → depends on: nothing        │
│                                                               │
│  Step 2: Topological sort                                     │
│  ────────────────────────                                     │
│                                                               │
│  Level 0 (no dependencies): sc_001, sc_100, sc_101, ...       │
│  Level 1 (depends on L0):   sc_002, sc_020, sc_021, ...       │
│  Level 2 (depends on L1):   sc_040, sc_041, ...               │
│  Level 3 (depends on L2):   sc_050, sc_051, ...               │
│  Level 4 (depends on L3):   sc_060, sc_061, ...               │
│                                                               │
│  Step 3: Identify parallel groups                             │
│  ────────────────────────────────                             │
│                                                               │
│  Within each level, independent scenarios CAN run in parallel │
│  BUT: we default to sequential (parallelism=1) because       │
│  stateful APIs can have race conditions                      │
│                                                               │
│  Step 4: Handle circular dependencies                         │
│  ────────────────────────────────────                         │
│  If detected: break cycle, warn user, mark as "needs review"  │
│                                                               │
│  Output: Ordered execution plan                               │
│  ───────────────────────────                                  │
│  [sc_001, sc_100, sc_101, ...,                                │
│   sc_002, sc_020, sc_021, ...,                                │
│   sc_040, sc_041, ...,                                        │
│   sc_050, sc_051, ...,                                        │
│   sc_060, sc_061, ...]                                        │
│                                                               │
└───────────────────────────────────────────────────────────────┘
```

### DAG Builder Code

```typescript
// File: packages/core/src/engine/dag-builder.ts

class DAGBuilder {
  /**
   * Builds an execution-ordered list from scenarios with dependencies.
   * Uses Kahn's algorithm for topological sort.
   */
  buildExecutionPlan(scenarios: TestScenario[]): ExecutionPlan {
    // Build adjacency list
    const graph = new Map<string, string[]>();
    const inDegree = new Map<string, number>();
    
    for (const sc of scenarios) {
      graph.set(sc.id, []);
      inDegree.set(sc.id, 0);
    }
    
    for (const sc of scenarios) {
      for (const depId of sc.dependsOn) {
        graph.get(depId)?.push(sc.id);
        inDegree.set(sc.id, (inDegree.get(sc.id) || 0) + 1);
      }
    }
    
    // Kahn's algorithm
    const queue: string[] = [];
    for (const [id, deg] of inDegree) {
      if (deg === 0) queue.push(id);
    }
    
    const ordered: string[] = [];
    const levels: string[][] = [];
    
    while (queue.length > 0) {
      const currentLevel = [...queue];
      levels.push(currentLevel);
      queue.length = 0;
      
      for (const id of currentLevel) {
        ordered.push(id);
        for (const neighbor of graph.get(id) || []) {
          inDegree.set(neighbor, (inDegree.get(neighbor) || 0) - 1);
          if (inDegree.get(neighbor) === 0) {
            queue.push(neighbor);
          }
        }
      }
    }
    
    // Check for cycles
    if (ordered.length !== scenarios.length) {
      const cycleNodes = scenarios
        .filter(sc => !ordered.includes(sc.id))
        .map(sc => sc.id);
      throw new CircularDependencyError(cycleNodes);
    }
    
    return {
      ordered: ordered.map(id => scenarios.find(sc => sc.id === id)!),
      levels,
      totalLevels: levels.length,
    };
  }
}
```

---

## 5. Stage 4: Execution

### What It Does
Walks the DAG and executes each scenario by sending real HTTP requests.

### Process

```
Execution Plan (ordered scenarios)
    │
    ▼
┌───────────────────────────────────────────────────────────────┐
│                      DAG Runner                                │
│                                                               │
│  For each scenario in order:                                  │
│                                                               │
│    1. CHECK DEPENDENCIES                                      │
│       ├── All dependencies passed? → Continue                 │
│       └── Any dependency failed? → SKIP this scenario         │
│                                                               │
│    2. RESOLVE STATE                                           │
│       ├── Does this scenario need data from previous ones?    │
│       │   e.g., requiresState: { "token": true }              │
│       ├── Fetch from State Machine:                           │
│       │   state.get("token") → "eyJhbG..."                   │
│       └── If state not available → SKIP                       │
│                                                               │
│    3. BUILD REQUEST                                           │
│       ├── Start with scenario's request template              │
│       ├── Replace {{generated:xxx}} with DataFactory values   │
│       ├── Replace {{state:xxx}} with StateMachine values      │
│       ├── Replace {{step:N.xxx}} with flow step data          │
│       ├── Add auth headers from AuthHandler                   │
│       └── Produce final HTTP request                          │
│                                                               │
│    4. SEND REQUEST                                            │
│       ├── Use HTTPClient to send the request                  │
│       ├── Respect rate limits (wait if needed)                │
│       ├── Set timeout                                         │
│       └── Capture: status, headers, body, timing              │
│                                                               │
│    5. RUN ASSERTIONS                                          │
│       ├── Check status code                                   │
│       ├── Check response schema                               │
│       ├── Check body contains/not-contains                    │
│       ├── Check headers                                       │
│       ├── Check response time                                 │
│       ├── Run business logic assertions                       │
│       └── Produce: passed/failed + assertion details          │
│                                                               │
│    6. UPDATE STATE                                            │
│       ├── If scenario has producesState:                      │
│       │   Extract values from response using JSONPath          │
│       │   e.g., producesState: { "token": "$.data.token" }    │
│       │   state.set("token", "eyJhbG...")                     │
│       └── State is available for future scenarios              │
│                                                               │
│    7. SAVE RESULT                                             │
│       ├── Save TestResult to database                         │
│       ├── Emit SSE event: "test_completed"                    │
│       └── Update run statistics                               │
│                                                               │
│    8. RETRY IF NEEDED                                         │
│       ├── If transient failure (network, 503):                │
│       │   Wait (exponential backoff)                          │
│       │   Retry up to N times                                 │
│       └── If permanent failure: mark as failed                │
│                                                               │
└───────────────────────────────────────────────────────────────┘
```

### Request Building Example

```typescript
// File: packages/core/src/engine/request-builder.ts

class RequestBuilder {
  /**
   * Example: Building request for "Register with duplicate email"
   * 
   * Scenario template:
   * {
   *   method: "POST",
   *   path: "/api/auth/register",
   *   body: {
   *     username: "{{generated:username}}",
   *     email: "{{state:existingEmail}}",
   *     password: "StrongPass123!"
   *   }
   * }
   * 
   * After resolution:
   * {
   *   method: "POST",
   *   url: "https://api.mystore.com/v1/api/auth/register",
   *   headers: { "Content-Type": "application/json" },
   *   body: {
   *     username: "testuser_k9m2x",        ← DataFactory generated
   *     email: "probe1_a7x9k@argus.com",   ← From StateMachine
   *     password: "StrongPass123!"          ← Static value
   *   }
   * }
   */
  build(
    scenario: TestScenario,
    state: StateMachine,
    dataFactory: DataFactory,
    project: Project
  ): PreparedRequest {
    
    let body = JSON.parse(JSON.stringify(scenario.request.body));
    
    // Resolve all template variables
    body = this.resolveTemplates(body, {
      generated: (key: string) => dataFactory.generate(key),
      state: (key: string) => state.get(key),
      step: (ref: string) => state.getStepData(ref),
    });
    
    // Build full URL
    let url = project.baseUrl + scenario.request.path;
    
    // Replace path parameters
    for (const [param, value] of Object.entries(scenario.request.pathParams)) {
      const resolved = this.resolveValue(value, state, dataFactory);
      url = url.replace(`:${param}`, resolved);
      url = url.replace(`{${param}}`, resolved);
    }
    
    // Build headers
    const headers: Record<string, string> = {
      'Content-Type': scenario.request.contentType || 'application/json',
      ...scenario.request.headers,
    };
    
    // Add auth
    if (scenario.request.authOverride === null && project.authConfig) {
      const authHeaders = this.authHandler.getHeaders(project.authConfig, state);
      Object.assign(headers, authHeaders);
    }
    
    return { method: scenario.request.method, url, headers, body };
  }
}
```

---

## 6. Stage 5: Assertion Engine

### What It Does
Validates the response against expected results using a multi-layer assertion system.

### Assertion Layers

```
Layer 1: STATUS CODE
  │  Expected: 400
  │  Actual:   400
  │  Result:   ✅ PASS
  │
Layer 2: RESPONSE SCHEMA
  │  Expected: { type: "object", required: ["success", "error"] }
  │  Actual:   { success: false, error: { message: "..." } }
  │  Result:   ✅ PASS
  │
Layer 3: BODY CONTAINS
  │  Expected: { success: false }
  │  Actual:   { success: false, error: { ... } }
  │  Result:   ✅ PASS (success key exists and is false)
  │
Layer 4: BODY NOT CONTAINS
  │  Expected: should NOT contain "password" in response
  │  Actual:   no "password" field found
  │  Result:   ✅ PASS
  │
Layer 5: HEADERS
  │  Expected: Content-Type contains "application/json"
  │  Actual:   Content-Type: application/json; charset=utf-8
  │  Result:   ✅ PASS
  │
Layer 6: RESPONSE TIME
  │  Expected: < 5000ms
  │  Actual:   234ms
  │  Result:   ✅ PASS
  │
Layer 7: BUSINESS LOGIC (cross-request)
  │  Check: "Created user should appear in GET /users"
  │  Action: Send GET /users → search for new user ID
  │  Result: ✅ Found user in list
  │
Layer 8: SECURITY
  │  Check: "Response should not contain stack trace"
  │  Actual: No stack trace found
  │  Result: ✅ PASS

Overall: 8/8 assertions passed → Scenario PASSED ✅
```

### Assertion Engine Code

```typescript
// File: packages/core/src/engine/assertion-engine.ts

class AssertionEngine {
  
  async runAssertions(
    response: HTTPResponse,
    expected: ScenarioExpectation,
    state: StateMachine,
    httpClient: HTTPClient
  ): Promise<AssertionResult[]> {
    const results: AssertionResult[] = [];
    
    // Layer 1: Status Code
    if (expected.statusCode) {
      results.push({
        type: 'status_code',
        description: `Status code should be ${expected.statusCode}`,
        passed: response.statusCode === expected.statusCode,
        expected: expected.statusCode,
        actual: response.statusCode,
        severity: 'critical',
        message: response.statusCode === expected.statusCode
          ? null
          : `Expected ${expected.statusCode}, got ${response.statusCode}`,
      });
    }
    
    // Layer 2: Response Schema
    if (expected.bodySchema) {
      const schemaValid = this.validateSchema(response.body, expected.bodySchema);
      results.push({
        type: 'body_schema',
        description: 'Response body should match expected schema',
        passed: schemaValid.valid,
        expected: 'Valid schema',
        actual: schemaValid.valid ? 'Valid' : schemaValid.errors.join(', '),
        severity: 'major',
      });
    }
    
    // Layer 3: Body Contains
    if (expected.bodyContains) {
      for (const [key, value] of Object.entries(expected.bodyContains)) {
        const actual = this.getNestedValue(response.body, key);
        const matches = JSON.stringify(actual) === JSON.stringify(value);
        results.push({
          type: 'body_contains',
          description: `Response should contain ${key}: ${JSON.stringify(value)}`,
          passed: matches,
          expected: value,
          actual: actual,
          severity: 'major',
        });
      }
    }
    
    // Layer 4: Body Not Contains
    if (expected.bodyNotContains) {
      const bodyStr = JSON.stringify(response.body);
      for (const forbidden of expected.bodyNotContains) {
        const found = bodyStr.includes(forbidden);
        results.push({
          type: 'body_not_contains',
          description: `Response should NOT contain "${forbidden}"`,
          passed: !found,
          expected: `No "${forbidden}"`,
          actual: found ? `Found "${forbidden}" in response` : 'Not found',
          severity: 'major',
        });
      }
    }
    
    // Layer 5: Response Time
    if (expected.maxDuration) {
      results.push({
        type: 'response_time',
        description: `Response time should be under ${expected.maxDuration}ms`,
        passed: response.duration <= expected.maxDuration,
        expected: `< ${expected.maxDuration}ms`,
        actual: `${response.duration}ms`,
        severity: 'minor',
      });
    }
    
    // Layer 6: Business Logic (cross-request assertions)
    if (expected.businessAssertions) {
      for (const assertion of expected.businessAssertions) {
        const result = await this.runBusinessAssertion(
          assertion, state, httpClient
        );
        results.push(result);
      }
    }
    
    // Layer 7: Security (auto-detect sensitive data exposure)
    results.push(...this.checkDataExposure(response.body));
    
    return results;
  }
}
```

---

## 7. Stage 6: State Machine

### What It Does
Tracks all data produced by previous test scenarios so future scenarios can use it.

### How State Flows Between Scenarios

```
Scenario: "Successful registration" (sc_001)
  │
  │  Request: { username: "testuser_k9m2x", email: "test_k9m2x@argus.com", password: "Test123!" }
  │  Response: { data: { id: "usr_abc", username: "testuser_k9m2x", email: "test_k9m2x@argus.com" } }
  │
  │  producesState: {
  │    "registeredUserId": "$.data.id",        → state["registeredUserId"] = "usr_abc"
  │    "registeredEmail": "$.data.email",      → state["registeredEmail"] = "test_k9m2x@argus.com"
  │    "registeredUsername": "$.data.username"  → state["registeredUsername"] = "testuser_k9m2x"
  │  }
  │
  ▼
Scenario: "Login with registered credentials" (sc_020)
  │
  │  requiresState: { "registeredEmail": true }
  │  
  │  Request template: { email: "{{state:registeredEmail}}", password: "Test123!" }
  │  Resolved to:      { email: "test_k9m2x@argus.com", password: "Test123!" }
  │  
  │  Response: { data: { accessToken: "eyJhbG...", refreshToken: "eyJ..." } }
  │
  │  producesState: {
  │    "token": "$.data.accessToken"   → state["token"] = "eyJhbG..."
  │  }
  │
  ▼
Scenario: "Browse products" (sc_040)
  │
  │  requiresState: { "token": true }
  │
  │  Headers: { Authorization: "Bearer {{state:token}}" }
  │  Resolved: { Authorization: "Bearer eyJhbG..." }
  │
  │  Response: { data: [{ id: "prod_1", name: "Widget", price: 29.99 }, ...] }
  │
  │  producesState: {
  │    "firstProductId": "$.data[0].id"   → state["firstProductId"] = "prod_1"
  │  }
  │
  ▼
  ... and so on
```

### State Machine Code

```typescript
// File: packages/core/src/engine/state-machine.ts

class StateMachine {
  private state: Map<string, any> = new Map();
  private createdEntities: CreatedEntity[] = [];  // For cleanup

  /**
   * Extract values from a response and store them.
   */
  captureFromResponse(
    response: HTTPResponse,
    captures: Record<string, string>  // { "token": "$.data.accessToken" }
  ): void {
    for (const [key, jsonPath] of Object.entries(captures)) {
      const value = this.extractJsonPath(response.body, jsonPath);
      if (value !== undefined) {
        this.state.set(key, value);
      }
    }
  }

  /**
   * Track a created entity for later cleanup.
   */
  trackCreatedEntity(entity: {
    type: string;        // "user", "order", "cart_item"
    id: string;          // The entity ID
    deleteEndpoint: string;  // "DELETE /users/:id"
  }): void {
    this.createdEntities.push(entity);
  }

  /**
   * Get all created entities in REVERSE order (for cleanup).
   * Reverse because: delete order before deleting user (FK constraints).
   */
  getCleanupQueue(): CreatedEntity[] {
    return [...this.createdEntities].reverse();
  }

  get(key: string): any {
    return this.state.get(key);
  }

  has(key: string): boolean {
    return this.state.has(key);
  }
}
```

---

## 8. Stage 7: Cleanup

### What It Does
Deletes all test-created resources from the target API to leave it clean.

### Process

```
After all tests complete:
    │
    ▼
┌───────────────────────────────────────────────────────────────┐
│                      Cleanup Manager                           │
│                                                               │
│  Created entities (in creation order):                        │
│    1. User "usr_abc" via POST /register                       │
│    2. User "usr_def" via POST /register (duplicate test)      │
│    3. Cart item "ci_xyz" via POST /cart/items                 │
│    4. Order "ord_123" via POST /checkout                      │
│                                                               │
│  Cleanup order (REVERSE):                                     │
│    1. DELETE /orders/ord_123     ← delete order first         │
│    2. DELETE /cart/items/ci_xyz  ← then cart items             │
│    3. DELETE /users/usr_def     ← then duplicate user         │
│    4. DELETE /users/usr_abc     ← then original user          │
│                                                               │
│  For each cleanup request:                                    │
│    ├── Send DELETE request                                    │
│    ├── If 200/204 → ✅ cleaned                               │
│    ├── If 404 → ⚠️ already deleted (maybe cascade)           │
│    ├── If 403 → ⚠️ can't delete (insufficient permissions)  │
│    └── If error → ⚠️ log warning, continue                  │
│                                                               │
│  IMPORTANT: Cleanup failures are WARNINGS, never ERRORS       │
│  The test results are already recorded.                       │
│                                                               │
└───────────────────────────────────────────────────────────────┘
```

---

## 9. Stage 8: Report Generation

### What It Does
Takes all test results and generates a comprehensive report.

### Health Score Calculation

```typescript
// File: packages/core/src/reporting/health-score.ts

class HealthScoreCalculator {
  /**
   * Calculates a 0-100 health score based on weighted categories.
   * 
   * Weights:
   *   Happy path tests:     30%  (if basic operations fail, score tanks)
   *   Validation tests:     25%  (proper error handling)
   *   Security tests:       25%  (critical for production)
   *   Edge case tests:      10%  (nice to have)
   *   Auth tests:           10%  (important but usually pass/fail completely)
   */
  
  calculate(results: TestResult[], scenarios: TestScenario[]): number {
    const weights: Record<string, number> = {
      happy:      0.30,
      validation: 0.25,
      security:   0.25,
      edge:       0.10,
      auth:       0.10,
    };
    
    let totalScore = 0;
    
    for (const [category, weight] of Object.entries(weights)) {
      const categoryResults = results.filter(r => {
        const scenario = scenarios.find(s => s.id === r.scenarioId);
        return scenario?.category === category;
      });
      
      if (categoryResults.length === 0) continue;
      
      const passed = categoryResults.filter(r => r.status === 'passed').length;
      const categoryScore = (passed / categoryResults.length) * 100;
      
      totalScore += categoryScore * weight;
    }
    
    return Math.round(totalScore);
  }

  /**
   * Grade mapping:
   *   95-100: A+    75-79: B
   *   90-94:  A     70-74: C+
   *   85-89:  B+    60-69: C
   *   80-84:  B     40-59: D
   *                  0-39: F
   */
  getGrade(score: number): ReportGrade {
    if (score >= 95) return 'A+';
    if (score >= 90) return 'A';
    if (score >= 85) return 'B+';
    if (score >= 80) return 'B';
    if (score >= 75) return 'C+';
    if (score >= 60) return 'C';
    if (score >= 40) return 'D';
    return 'F';
  }
}
```

---

## 10. Complete Walkthrough Example

### Scenario: Testing a Fresh E-Commerce API

```
User clicks "New Project" → enters:
  Name: "MyStore API"
  URL:  https://api.mystore.com/v1/swagger.json
  Auth: Login endpoint (/auth/login, email + password)
  
User clicks "Create & Run Full Pipeline"

════════════════════════════════════════════════════════
 STAGE 1: INGESTION (5 seconds)
════════════════════════════════════════════════════════

→ Downloading swagger.json...
→ Parsing OpenAPI 3.0 spec...
→ Found 23 endpoints across 5 groups:
    auth (4): POST /register, POST /login, POST /logout, POST /refresh
    users (3): GET /me, PUT /me, GET /:id
    products (4): GET /, GET /:id, POST /, PUT /:id
    cart (4): GET /, POST /items, PUT /items/:id, DELETE /items/:id
    orders (4): POST /checkout, GET /, GET /:id, DELETE /:id
    admin (4): GET /users, PUT /users/:id, GET /stats, GET /reports

→ Extracted 87 fields across all endpoints
→ Extracted 34 validation rules from spec
→ API Blueprint created ✅

════════════════════════════════════════════════════════
 STAGE 2: AI ANALYSIS (45 seconds)
════════════════════════════════════════════════════════

→ Explorer Agent analyzing API...
  Domain: ecommerce (confidence: 0.95)
  Auth: login_endpoint (POST /auth/login → $.data.accessToken)
  Suggested 4 business flows

→ Analyzer Agent analyzing POST /auth/register...
  5 fields found: username, email, password, firstName, lastName
  AI predicted 23 validations
  Probing live API to verify...
    ✅ username:required VERIFIED (400: "Username is required")
    ✅ username:minLength(3) VERIFIED (400: "Min 3 chars")
    ✅ username:unique VERIFIED (409: "Already exists")
    ❌ username:maxLength(50) NOT FOUND (API accepts 100+ chars)
    ✅ email:required VERIFIED
    ✅ email:format VERIFIED
    ... (18 more)
  21/23 validations verified

→ Analyzer Agent analyzing POST /auth/login...
  ... (similar process)

→ ... (21 more endpoints)

→ Flow Agent building business flows...
  Flow 1: "Complete Purchase" (7 steps)
  Flow 2: "User Profile Management" (3 steps)
  Flow 3: "Admin Operations" (4 steps)
  Flow 4: "Return & Refund" (5 steps)

→ Scenario Agent generating test scenarios...
  POST /register: 42 scenarios (3 happy, 15 validation, 8 security, 12 edge, 4 auth)
  POST /login: 24 scenarios
  ... (21 more endpoints)
  Total: 489 scenarios generated

→ Security Agent generating security tests...
  OWASP API-1 (BOLA): 12 scenarios
  OWASP API-2 (Auth): 8 scenarios
  OWASP API-3 (Injection): 15 scenarios
  OWASP API-6 (Mass Assignment): 6 scenarios
  Total: 89 security scenarios (included in 489)

→ AI Analysis complete ✅

════════════════════════════════════════════════════════
 STAGE 3: DAG BUILDING (< 1 second)
════════════════════════════════════════════════════════

→ Building dependency graph...
→ Topological sort: 5 levels
→ 489 scenarios ordered for execution

════════════════════════════════════════════════════════
 STAGE 4-6: EXECUTION (4 minutes 32 seconds)
════════════════════════════════════════════════════════

→ Starting test run: run_xyz789

[  1/489] ✅  234ms  POST /register    "Valid registration"
[  2/489] ✅  189ms  POST /register    "Missing username → 400"
[  3/489] ✅  201ms  POST /register    "Short username → 400"
[  4/489] ✅  178ms  POST /register    "Long username → 400"
[  5/489] ✅  165ms  POST /register    "Duplicate username → 409"
[  6/489] ✅  198ms  POST /register    "Missing email → 400"
[  7/489] ✅  187ms  POST /register    "Invalid email → 400"
[  8/489] ❌  178ms  POST /register    "SQL injection → ACCEPTED! 🚨"
[  9/489] ❌  165ms  POST /register    "XSS → NOT SANITIZED! 🚨"
[ 10/489] ✅  201ms  POST /register    "Mass assignment rejected"
...
[ 50/489] ✅  312ms  POST /login       "Valid login"
[ 51/489] ✅  198ms  POST /login       "Wrong password → 401"
...
[200/489] ✅  445ms  GET  /products    "Browse products"
...
[400/489] ❌  789ms  POST /checkout    "Empty cart → ACCEPTED! Should be 400"
...
[489/489] ✅  234ms  DELETE /users/:id "Cleanup test user"

════════════════════════════════════════════════════════
 STAGE 7: CLEANUP (15 seconds)
════════════════════════════════════════════════════════

→ Deleting test-created resources...
  ✅ Deleted order ord_test_123
  ✅ Deleted cart items (3)
  ✅ Deleted test users (5)
→ Cleanup complete

════════════════════════════════════════════════════════
 STAGE 8: REPORT (3 seconds)
════════════════════════════════════════════════════════

→ Calculating health score...
→ Building coverage matrix...
→ Identifying findings...
→ Generating HTML report...

╔══════════════════════════════════════════════════════╗
║           ARGUS TEST REPORT — MyStore API            ║
╠══════════════════════════════════════════════════════╣
║                                                      ║
║  Health Score: 72 / 100  (Grade: C+)                 ║
║                                                      ║
║  Total: 489 │ ✅ 442 │ ❌ 35 │ ⚠️ 7 │ ⏭️ 5         ║
║  Pass Rate: 90.4%                                    ║
║  Avg Response: 312ms                                 ║
║                                                      ║
║  🐛 Bugs Found: 8                                    ║
║  🔒 Security Issues: 2 (CRITICAL)                    ║
║                                                      ║
║  Top Findings:                                       ║
║  🔴 SQL injection in POST /register (username)       ║
║  🔴 XSS not sanitized in POST /register (username)   ║
║  🟠 Empty cart checkout accepted (POST /checkout)     ║
║  🟡 No rate limiting on POST /login                  ║
║                                                      ║
╚══════════════════════════════════════════════════════╝

→ Report saved: /reports/rpt_001.html
→ Total pipeline time: 5 minutes 36 seconds
```

---

## 11. Error Handling & Edge Cases

### Target API is Down

```
Situation: Target API returns connection refused
Action:
  1. Retry 3 times with exponential backoff (1s, 2s, 4s)
  2. If still down → abort run with status "error"
  3. Report: "Target API at https://api.example.com is unreachable"
```

### Target API Rate Limits Us

```
Situation: API returns 429 Too Many Requests
Action:
  1. Read Retry-After header
  2. Wait specified time (or default 60s)
  3. Resume execution
  4. Reduce rate limit for remaining tests
  5. Note in report: "API enforces rate limiting (detected limit: X req/s)"
```

### LLM API Fails

```
Situation: Gemini/OpenAI API returns error
Action:
  1. Retry 3 times with backoff
  2. If using cached analysis → use cache
  3. If no cache → abort with descriptive error
  4. Never fail silently
```

### Scenario Creates Data That Can't Be Cleaned

```
Situation: Created an order but DELETE /orders doesn't exist
Action:
  1. Log warning: "Cannot cleanup order ord_xxx — no delete endpoint"
  2. Continue with other cleanup
  3. Note in report: "Manual cleanup may be needed"
```

---

## 12. Performance Considerations

### Typical Performance

```
API Size          │ Endpoints │ Scenarios │ Analysis │ Execution │ Total
──────────────────┼───────────┼───────────┼──────────┼───────────┼──────
Small (5-10 eps)  │    8      │   ~100    │  15s     │  1-2 min  │ ~2 min
Medium (20-30)    │   25      │   ~500    │  45s     │  4-6 min  │ ~7 min
Large (50-100)    │   75      │   ~1500   │  2 min   │  15-20min │ ~22 min
Very Large (200+) │   200     │   ~4000   │  5 min   │  40-60min │ ~65 min
```

### Optimization Strategies

| Strategy | Impact | Implementation |
|---|---|---|
| **Prompt caching** | -60% LLM costs | Cache AI analysis results, reuse for unchanged endpoints |
| **Parallel probing** | -50% probe time | Probe independent endpoints simultaneously |
| **Connection pooling** | -30% HTTP overhead | Reuse HTTP connections via undici pool |
| **Incremental analysis** | -80% re-analysis | Only re-analyze changed endpoints |
| **Smart scenario pruning** | -20% execution | Skip low-priority tests when time-constrained |
| **Response caching** | -40% business assertions | Cache GET responses for cross-request checks |

---

*Created: 2026-11-19*
*Author: Sora*

