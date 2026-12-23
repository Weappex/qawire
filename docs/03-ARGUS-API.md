# Argus — REST API Specification

> Every endpoint of Argus's own API — with full request/response examples.
> Server runs on `http://localhost:4700`.

---

## Table of Contents

1. [Projects API](#1-projects-api)
2. [Endpoints API](#2-endpoints-api)
3. [Fields & Validations API](#3-fields--validations-api)
4. [Business Flows API](#4-business-flows-api)
5. [Test Scenarios API](#5-test-scenarios-api)
6. [Test Runs API](#6-test-runs-api)
7. [Reports API](#7-reports-api)
8. [Manual Request API](#8-manual-request-api)
9. [Settings API](#9-settings-api)
10. [Health API](#10-health-api)
11. [SSE Streaming API](#11-sse-streaming-api)
12. [Error Response Format](#12-error-response-format)

---

## 1. Projects API

### `POST /api/projects` — Create Project

Create a new API testing project.

**Request Body:**
```json
{
  "name": "My E-Commerce API",
  "description": "Testing our store API",
  "baseUrl": "https://api.mystore.com/v1",
  "sourceType": "openapi",
  "sourceValue": "https://api.mystore.com/v1/swagger.json",
  "domain": "ecommerce",
  "authConfig": {
    "type": "login_endpoint",
    "loginEndpoint": {
      "path": "/auth/login",
      "method": "POST",
      "body": {
        "email": "test@example.com",
        "password": "Test123!"
      },
      "tokenPath": "$.data.accessToken",
      "tokenHeader": "Authorization",
      "tokenPrefix": "Bearer "
    }
  },
  "config": {
    "timeout": 30000,
    "rateLimit": 10,
    "locale": "en"
  }
}
```

**Response `201 Created`:**
```json
{
  "success": true,
  "data": {
    "id": "prj_a1b2c3d4",
    "name": "My E-Commerce API",
    "description": "Testing our store API",
    "baseUrl": "https://api.mystore.com/v1",
    "sourceType": "openapi",
    "sourceValue": "https://api.mystore.com/v1/swagger.json",
    "domain": "ecommerce",
    "status": "created",
    "authConfig": { "type": "login_endpoint", "..." : "..." },
    "endpointCount": 0,
    "scenarioCount": 0,
    "lastHealthScore": null,
    "config": { "timeout": 30000, "rateLimit": 10, "locale": "en" },
    "createdAt": "2026-11-19T00:00:00.000Z",
    "updatedAt": "2026-11-19T00:00:00.000Z"
  }
}
```

---

### `GET /api/projects` — List Projects

**Query Parameters:**
| Param | Type | Default | Description |
|---|---|---|---|
| `page` | number | 1 | Page number |
| `limit` | number | 20 | Items per page |
| `sort` | string | `updatedAt` | Sort field |
| `order` | string | `desc` | Sort order |
| `status` | string | — | Filter by status |
| `search` | string | — | Search by name |

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "prj_a1b2c3d4",
      "name": "My E-Commerce API",
      "baseUrl": "https://api.mystore.com/v1",
      "domain": "ecommerce",
      "status": "ready",
      "endpointCount": 23,
      "scenarioCount": 489,
      "lastHealthScore": 72,
      "lastTestAt": "2026-11-18T22:30:00.000Z",
      "createdAt": "2026-11-15T10:00:00.000Z",
      "updatedAt": "2026-11-18T22:30:00.000Z"
    }
  ],
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 3,
    "totalPages": 1
  }
}
```

---

### `GET /api/projects/:id` — Get Project

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "id": "prj_a1b2c3d4",
    "name": "My E-Commerce API",
    "description": "Testing our store API",
    "baseUrl": "https://api.mystore.com/v1",
    "sourceType": "openapi",
    "sourceValue": "https://api.mystore.com/v1/swagger.json",
    "domain": "ecommerce",
    "status": "ready",
    "authConfig": { "..." : "..." },
    "endpointCount": 23,
    "scenarioCount": 489,
    "lastHealthScore": 72,
    "lastScanAt": "2026-11-15T10:05:00.000Z",
    "lastTestAt": "2026-11-18T22:30:00.000Z",
    "config": { "..." : "..." },
    "createdAt": "2026-11-15T10:00:00.000Z",
    "updatedAt": "2026-11-18T22:30:00.000Z"
  }
}
```

---

### `PUT /api/projects/:id` — Update Project

**Request Body:** (partial update)
```json
{
  "name": "Updated Name",
  "baseUrl": "https://api.mystore.com/v2",
  "authConfig": {
    "type": "bearer",
    "token": "my-api-token"
  }
}
```

**Response `200 OK`:** Same as Get Project.

---

### `DELETE /api/projects/:id` — Delete Project

Deletes project and ALL related data (endpoints, scenarios, runs, reports).

**Response `200 OK`:**
```json
{
  "success": true,
  "message": "Project 'My E-Commerce API' deleted successfully"
}
```

---

### `POST /api/projects/:id/scan` — Scan API (Discover Endpoints)

Triggers endpoint discovery. Runs in background — subscribe to SSE for progress.

**Request Body:** (optional overrides)
```json
{
  "forceRescan": false,
  "sourceOverride": {
    "sourceType": "openapi",
    "sourceValue": "https://api.mystore.com/v2/openapi.json"
  }
}
```

**Response `202 Accepted`:**
```json
{
  "success": true,
  "data": {
    "projectId": "prj_a1b2c3d4",
    "status": "scanning",
    "message": "Scan started. Subscribe to SSE at /api/projects/prj_a1b2c3d4/events for progress."
  }
}
```

---

### `POST /api/projects/:id/analyze` — Analyze API (AI Validation Discovery)

Triggers AI analysis to discover validations, generate scenarios, and build flows. Requires scan to be complete first.

**Request Body:** (optional)
```json
{
  "forceReanalyze": false,
  "analysisOptions": {
    "discoverValidations": true,
    "generateScenarios": true,
    "buildFlows": true,
    "securityAnalysis": true
  }
}
```

**Response `202 Accepted`:**
```json
{
  "success": true,
  "data": {
    "projectId": "prj_a1b2c3d4",
    "status": "analyzing",
    "message": "AI analysis started. Subscribe to SSE for progress."
  }
}
```

---

### `POST /api/projects/:id/test` — Run Tests

Executes all test scenarios (or filtered subset). Runs in background.

**Request Body:** (optional filters)
```json
{
  "scope": "full",
  "config": {
    "timeout": 15000,
    "retries": 1,
    "rateLimit": 5,
    "parallelism": 1,
    "cleanupAfterRun": true,
    "securityEnabled": true
  },
  "filters": {
    "endpointIds": null,
    "categories": null,
    "priorities": ["critical", "high"],
    "flowId": null
  }
}
```

**Response `202 Accepted`:**
```json
{
  "success": true,
  "data": {
    "runId": "run_xyz789",
    "projectId": "prj_a1b2c3d4",
    "status": "running",
    "totalScenarios": 489,
    "sseUrl": "/api/runs/run_xyz789/stream"
  }
}
```

---

### `POST /api/projects/:id/full-pipeline` — Full Pipeline (Scan → Analyze → Test)

Runs the complete pipeline: discover endpoints → AI analyze → execute tests → generate report.

**Request Body:**
```json
{
  "config": {
    "timeout": 30000,
    "securityEnabled": true
  },
  "reportFormat": "html"
}
```

**Response `202 Accepted`:**
```json
{
  "success": true,
  "data": {
    "runId": "run_xyz789",
    "projectId": "prj_a1b2c3d4",
    "pipeline": ["scan", "analyze", "test", "report"],
    "status": "scanning",
    "sseUrl": "/api/runs/run_xyz789/stream"
  }
}
```

---

## 2. Endpoints API

### `GET /api/projects/:id/endpoints` — List Endpoints

**Query Parameters:**
| Param | Type | Description |
|---|---|---|
| `method` | string | Filter by HTTP method |
| `tag` | string | Filter by tag |
| `search` | string | Search in path/summary |
| `authRequired` | boolean | Filter by auth requirement |
| `hasFailures` | boolean | Filter endpoints with failing tests |

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "ep_001",
      "path": "/api/auth/register",
      "method": "POST",
      "summary": "Register a new user",
      "tags": ["auth"],
      "authRequired": false,
      "contentType": "application/json",
      "discoveredBy": "openapi_spec",
      "fieldCount": 5,
      "validationCount": 18,
      "scenarioCount": 42,
      "lastTestStatus": "failed",
      "confidence": 1.0
    },
    {
      "id": "ep_002",
      "path": "/api/auth/login",
      "method": "POST",
      "summary": "Login and get access token",
      "tags": ["auth"],
      "authRequired": false,
      "contentType": "application/json",
      "discoveredBy": "openapi_spec",
      "fieldCount": 2,
      "validationCount": 8,
      "scenarioCount": 24,
      "lastTestStatus": "passed",
      "confidence": 1.0
    }
  ],
  "pagination": { "page": 1, "limit": 50, "total": 23, "totalPages": 1 }
}
```

---

### `GET /api/projects/:id/endpoints/:eid` — Get Endpoint Detail

Returns complete endpoint info including all fields, validations, and scenarios.

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "id": "ep_001",
    "projectId": "prj_a1b2c3d4",
    "path": "/api/auth/register",
    "method": "POST",
    "fullPath": "https://api.mystore.com/v1/api/auth/register",
    "summary": "Register a new user",
    "description": "Creates a new user account",
    "tags": ["auth"],
    "deprecated": false,
    "authRequired": false,
    "contentType": "application/json",
    "successStatusCode": 201,
    "responseSchema": {
      "type": "object",
      "properties": {
        "success": { "type": "boolean" },
        "data": {
          "type": "object",
          "properties": {
            "id": { "type": "string" },
            "email": { "type": "string" },
            "username": { "type": "string" }
          }
        }
      }
    },
    "discoveredBy": "openapi_spec",
    "confidence": 1.0,
    "dependsOn": [],
    "fields": [
      {
        "id": "fld_001",
        "location": "body",
        "name": "username",
        "path": "body.username",
        "type": "string",
        "format": null,
        "required": true,
        "minLength": 3,
        "maxLength": 50,
        "pattern": "^[a-zA-Z0-9_]+$",
        "isUnique": true,
        "validations": [
          {
            "id": "val_001",
            "type": "required",
            "params": {},
            "errorHttpStatus": 400,
            "errorMessage": "Username is required",
            "verified": true
          },
          {
            "id": "val_002",
            "type": "minLength",
            "params": { "value": 3 },
            "errorHttpStatus": 400,
            "errorMessage": "Username must be at least 3 characters",
            "verified": true
          },
          {
            "id": "val_003",
            "type": "unique",
            "params": {},
            "errorHttpStatus": 409,
            "errorMessage": "Username already exists",
            "verified": true
          }
        ]
      },
      {
        "id": "fld_002",
        "location": "body",
        "name": "email",
        "path": "body.email",
        "type": "string",
        "format": "email",
        "required": true,
        "isUnique": true,
        "validations": [
          {
            "id": "val_004",
            "type": "required",
            "params": {},
            "errorHttpStatus": 400,
            "errorMessage": "Email is required",
            "verified": true
          },
          {
            "id": "val_005",
            "type": "format",
            "params": { "format": "email" },
            "errorHttpStatus": 400,
            "errorMessage": "Invalid email format",
            "verified": true
          },
          {
            "id": "val_006",
            "type": "unique",
            "params": {},
            "errorHttpStatus": 409,
            "errorMessage": "Email already registered",
            "verified": true
          }
        ]
      },
      {
        "id": "fld_003",
        "location": "body",
        "name": "password",
        "path": "body.password",
        "type": "string",
        "format": "password",
        "required": true,
        "minLength": 8,
        "validations": [
          {
            "id": "val_007",
            "type": "required",
            "params": {},
            "errorHttpStatus": 400,
            "errorMessage": "Password is required",
            "verified": true
          },
          {
            "id": "val_008",
            "type": "minLength",
            "params": { "value": 8 },
            "errorHttpStatus": 400,
            "errorMessage": "Password must be at least 8 characters",
            "verified": true
          },
          {
            "id": "val_009",
            "type": "custom",
            "params": { "description": "Must contain at least one uppercase letter and one number" },
            "errorHttpStatus": 400,
            "errorMessage": "Password must contain uppercase and number",
            "verified": true
          }
        ]
      }
    ],
    "scenarioCount": 42,
    "lastTestStatus": "failed",
    "discoveredAt": "2026-11-15T10:05:00.000Z",
    "lastTestedAt": "2026-11-18T22:30:00.000Z"
  }
}
```

---

### `POST /api/projects/:id/endpoints/:eid/probe` — Probe Endpoint

Send a real request to discover validations through probing.

**Request Body:** (optional)
```json
{
  "probeType": "full",
  "options": {
    "discoverRequired": true,
    "discoverTypes": true,
    "discoverLengths": true,
    "discoverUnique": true,
    "discoverPatterns": true
  }
}
```

**Response `202 Accepted`:**
```json
{
  "success": true,
  "data": {
    "endpointId": "ep_001",
    "status": "probing",
    "message": "Probing POST /api/auth/register — testing field validations..."
  }
}
```

---

### `POST /api/projects/:id/endpoints/:eid/test` — Test Single Endpoint

Run all scenarios for a specific endpoint.

**Response `202 Accepted`:**
```json
{
  "success": true,
  "data": {
    "runId": "run_single_001",
    "endpointId": "ep_001",
    "totalScenarios": 42,
    "sseUrl": "/api/runs/run_single_001/stream"
  }
}
```

---

## 3. Fields & Validations API

### `GET /api/projects/:id/endpoints/:eid/fields` — List Fields

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "fld_001",
      "location": "body",
      "name": "username",
      "path": "body.username",
      "type": "string",
      "required": true,
      "isUnique": true,
      "validationCount": 5,
      "constraints": {
        "minLength": 3,
        "maxLength": 50,
        "pattern": "^[a-zA-Z0-9_]+$"
      }
    }
  ]
}
```

### `GET /api/projects/:id/endpoints/:eid/validations` — List Validations

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "val_001",
      "fieldId": "fld_001",
      "fieldName": "username",
      "type": "required",
      "params": {},
      "errorHttpStatus": 400,
      "errorMessage": "Username is required",
      "discoveredBy": "probe",
      "verified": true,
      "severity": "critical"
    }
  ]
}
```

---

## 4. Business Flows API

### `GET /api/projects/:id/flows` — List Business Flows

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "flow_001",
      "name": "Complete Purchase Flow",
      "description": "Register, login, browse products, add to cart, checkout",
      "domain": "ecommerce",
      "priority": 1,
      "status": "confirmed",
      "stepCount": 7,
      "lastRunPassed": true,
      "steps": [
        { "order": 1, "action": "Register new account",    "endpoint": "POST /auth/register" },
        { "order": 2, "action": "Login to get token",      "endpoint": "POST /auth/login" },
        { "order": 3, "action": "Browse products",         "endpoint": "GET /products" },
        { "order": 4, "action": "View product details",    "endpoint": "GET /products/:id" },
        { "order": 5, "action": "Add item to cart",        "endpoint": "POST /cart/items" },
        { "order": 6, "action": "Confirm checkout",        "endpoint": "POST /checkout" },
        { "order": 7, "action": "Verify order created",    "endpoint": "GET /orders/:id" }
      ]
    }
  ]
}
```

### `GET /api/projects/:id/flows/:fid` — Get Flow Detail

Full flow with complete step definitions including data mappings.

### `POST /api/projects/:id/flows/:fid/run` — Run Flow Test

Execute a business flow end-to-end.

**Response `202 Accepted`:**
```json
{
  "success": true,
  "data": {
    "runId": "run_flow_001",
    "flowId": "flow_001",
    "flowName": "Complete Purchase Flow",
    "totalSteps": 7,
    "sseUrl": "/api/runs/run_flow_001/stream"
  }
}
```

---

## 5. Test Scenarios API

### `GET /api/projects/:id/scenarios` — List Scenarios

**Query Parameters:**
| Param | Type | Description |
|---|---|---|
| `endpointId` | string | Filter by endpoint |
| `category` | string | Filter by category |
| `priority` | string | Filter by priority |
| `status` | string | Filter by last status |
| `enabled` | boolean | Filter by enabled |
| `search` | string | Search in name/description |

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "sc_001",
      "endpointId": "ep_001",
      "endpointPath": "POST /api/auth/register",
      "category": "happy",
      "priority": "critical",
      "name": "Successful registration with valid data",
      "description": "Register with unique username, valid email, strong password",
      "lastStatus": "passed",
      "enabled": true,
      "generatedBy": "ai_generated"
    },
    {
      "id": "sc_002",
      "endpointId": "ep_001",
      "endpointPath": "POST /api/auth/register",
      "category": "validation",
      "priority": "high",
      "name": "Register with duplicate email",
      "description": "Should return 409 when email is already registered",
      "lastStatus": "failed",
      "enabled": true,
      "generatedBy": "ai_generated"
    }
  ],
  "pagination": { "page": 1, "limit": 50, "total": 489, "totalPages": 10 }
}
```

### `GET /api/projects/:id/scenarios/:sid` — Get Scenario Detail

Full scenario with request/expected definitions.

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "id": "sc_002",
    "endpointId": "ep_001",
    "endpointPath": "POST /api/auth/register",
    "category": "validation",
    "subcategory": "duplicate",
    "priority": "high",
    "name": "Register with duplicate email",
    "description": "Should return 409 when email is already registered",
    "request": {
      "method": "POST",
      "path": "/api/auth/register",
      "headers": { "Content-Type": "application/json" },
      "body": {
        "username": "{{generated:username}}",
        "email": "{{state:existingEmail}}",
        "password": "StrongPass123!"
      },
      "contentType": "application/json"
    },
    "expected": {
      "statusCode": 409,
      "bodyContains": {
        "success": false
      }
    },
    "dependsOn": ["sc_001"],
    "requiresState": { "existingEmail": true },
    "producesState": {},
    "enabled": true,
    "lastStatus": "failed",
    "generatedBy": "ai_generated"
  }
}
```

### `PUT /api/projects/:id/scenarios/:sid` — Update Scenario

User can edit generated scenarios.

### `POST /api/projects/:id/scenarios/:sid/run` — Run Single Scenario

---

## 6. Test Runs API

### `GET /api/projects/:id/runs` — List Test Runs

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "run_xyz789",
      "scope": "full",
      "status": "completed",
      "startedAt": "2026-11-18T22:25:00.000Z",
      "completedAt": "2026-11-18T22:30:00.000Z",
      "duration": 300000,
      "totalScenarios": 489,
      "executed": 489,
      "passed": 442,
      "failed": 35,
      "skipped": 5,
      "warnings": 7,
      "passRate": 90.4,
      "healthScore": 72,
      "bugsFound": 8,
      "securityIssues": 2
    }
  ],
  "pagination": { "..." : "..." }
}
```

### `GET /api/projects/:id/runs/:rid` — Get Run Detail

### `GET /api/projects/:id/runs/:rid/results` — Get Run Results

**Query Parameters:**
| Param | Type | Description |
|---|---|---|
| `status` | string | Filter by result status |
| `endpointId` | string | Filter by endpoint |
| `category` | string | Filter by scenario category |

**Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "id": "res_001",
      "scenarioId": "sc_001",
      "scenarioName": "Successful registration with valid data",
      "endpointPath": "POST /api/auth/register",
      "category": "happy",
      "status": "passed",
      "duration": 234,
      "request": {
        "method": "POST",
        "url": "https://api.mystore.com/v1/api/auth/register",
        "body": {
          "username": "testuser_a7x9k",
          "email": "testuser_a7x9k@argus-test.com",
          "password": "ArgusTest123!"
        }
      },
      "response": {
        "statusCode": 201,
        "body": {
          "success": true,
          "data": {
            "id": "usr_new123",
            "username": "testuser_a7x9k",
            "email": "testuser_a7x9k@argus-test.com"
          }
        }
      },
      "assertions": [
        { "type": "status_code", "passed": true, "expected": 201, "actual": 201 },
        { "type": "body_contains", "passed": true, "expected": { "success": true }, "actual": { "success": true } },
        { "type": "response_time", "passed": true, "expected": "< 5000ms", "actual": "234ms" }
      ]
    },
    {
      "id": "res_002",
      "scenarioId": "sc_015",
      "scenarioName": "Register with SQL injection in username",
      "endpointPath": "POST /api/auth/register",
      "category": "security",
      "status": "failed",
      "duration": 189,
      "request": {
        "method": "POST",
        "url": "https://api.mystore.com/v1/api/auth/register",
        "body": {
          "username": "'; DROP TABLE users; --",
          "email": "sqli@argus-test.com",
          "password": "Test123!"
        }
      },
      "response": {
        "statusCode": 201,
        "body": {
          "success": true,
          "data": { "id": "usr_oops", "username": "'; DROP TABLE users; --" }
        }
      },
      "assertions": [
        {
          "type": "status_code",
          "passed": false,
          "expected": 400,
          "actual": 201,
          "message": "SECURITY: SQL injection payload was accepted! Expected 400, got 201."
        }
      ]
    }
  ],
  "pagination": { "..." : "..." }
}
```

### `POST /api/projects/:id/runs/:rid/cancel` — Cancel Running Test

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "runId": "run_xyz789",
    "status": "cancelled",
    "executed": 156,
    "remaining": 333
  }
}
```

---

## 7. Reports API

### `GET /api/projects/:id/reports` — List Reports

### `GET /api/projects/:id/reports/:rid` — Get Report

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "id": "rpt_001",
    "runId": "run_xyz789",
    "healthScore": 72,
    "grade": "C+",
    "summary": "API has 23 endpoints with 489 test scenarios. 90.4% pass rate. Found 8 bugs including 2 critical security issues: SQL injection vulnerability in registration and missing rate limiting on login.",
    "stats": {
      "totalEndpoints": 23,
      "testedEndpoints": 23,
      "totalScenarios": 489,
      "passed": 442,
      "failed": 35,
      "skipped": 5,
      "warnings": 7,
      "passRate": 90.4,
      "avgResponseTime": 312,
      "maxResponseTime": 4821
    },
    "coverage": {
      "matrix": [
        { "endpoint": "POST /auth/register", "happy": "passed", "validation": "partial", "security": "failed", "edge": "partial" },
        { "endpoint": "POST /auth/login",    "happy": "passed", "validation": "passed",  "security": "passed", "edge": "passed" },
        { "endpoint": "GET /products",       "happy": "passed", "validation": "passed",  "security": "passed", "edge": "passed" }
      ],
      "byCategory": [
        { "category": "happy",      "total": 23, "passed": 23, "failed": 0,  "passRate": 100 },
        { "category": "validation", "total": 156,"passed": 141,"failed": 15, "passRate": 90.4 },
        { "category": "security",   "total": 89, "passed": 78, "failed": 11, "passRate": 87.6 },
        { "category": "edge",       "total": 134,"passed": 125,"failed": 9,  "passRate": 93.3 }
      ]
    },
    "findings": [
      {
        "severity": "critical",
        "category": "security",
        "title": "SQL Injection vulnerability in POST /auth/register (username field)",
        "description": "The username field accepts SQL injection payloads without sanitization.",
        "reproduction": {
          "request": { "method": "POST", "path": "/auth/register", "body": { "username": "'; DROP TABLE users; --" } },
          "expectedBehavior": "Should return 400 with validation error",
          "actualBehavior": "Returns 201 and creates user with SQL injection payload as username"
        },
        "recommendation": "Add input sanitization and parameterized queries. Reject special characters in username."
      }
    ],
    "recommendations": [
      "CRITICAL: Fix SQL injection vulnerability in registration endpoint",
      "HIGH: Implement rate limiting on login endpoint",
      "MEDIUM: Add email format validation on registration",
      "LOW: Consider adding pagination to GET /products"
    ],
    "generatedAt": "2026-11-18T22:31:00.000Z"
  }
}
```

### `GET /api/projects/:id/reports/:rid/export?format=html` — Export Report

**Query Parameters:**
| Param | Type | Options |
|---|---|---|
| `format` | string | `html`, `markdown`, `json`, `pdf`, `junit` |

**Response `200 OK`:** Returns the file content with appropriate Content-Type.

---

## 8. Manual Request API

### `POST /api/manual/send` — Send Manual Request

Postman-like manual request sender.

**Request Body:**
```json
{
  "projectId": "prj_a1b2c3d4",
  "method": "POST",
  "url": "https://api.mystore.com/v1/api/auth/register",
  "headers": {
    "Content-Type": "application/json"
  },
  "body": {
    "username": "testuser123",
    "email": "test@example.com",
    "password": "MyPass123!"
  },
  "saveToHistory": true
}
```

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "id": "req_manual_001",
    "request": {
      "method": "POST",
      "url": "https://api.mystore.com/v1/api/auth/register",
      "headers": { "Content-Type": "application/json" },
      "body": { "username": "testuser123", "email": "test@example.com", "password": "MyPass123!" },
      "sentAt": "2026-11-19T00:10:00.000Z"
    },
    "response": {
      "statusCode": 201,
      "statusText": "Created",
      "headers": {
        "content-type": "application/json",
        "x-request-id": "req-abc-123"
      },
      "body": {
        "success": true,
        "data": {
          "id": "usr_xyz",
          "username": "testuser123",
          "email": "test@example.com"
        }
      },
      "bodySize": 156,
      "duration": 243
    }
  }
}
```

### `GET /api/manual/history` — Get Request History

**Query Parameters:**
| Param | Type | Description |
|---|---|---|
| `projectId` | string | Filter by project |
| `method` | string | Filter by HTTP method |
| `limit` | number | Items per page |

---

## 9. Settings API

### `GET /api/settings` — Get Settings

### `PUT /api/settings` — Update Settings

**Request Body:**
```json
{
  "llm": {
    "provider": "gemini",
    "model": "gemini-2.5-flash",
    "apiKey": "AIza..."
  },
  "testing": {
    "timeout": 30000,
    "securityEnabled": true
  },
  "ui": {
    "theme": "dark"
  }
}
```

### `POST /api/settings/llm/test` — Test LLM Connection

**Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "provider": "gemini",
    "model": "gemini-2.5-flash",
    "connected": true,
    "responseTime": 1234,
    "message": "LLM connection successful"
  }
}
```

---

## 10. Health API

### `GET /api/health`

**Response `200 OK`:**
```json
{
  "status": "healthy",
  "version": "1.0.0",
  "uptime": 86400,
  "database": "connected",
  "llm": {
    "provider": "gemini",
    "connected": true
  }
}
```

---

## 11. SSE Streaming API

### `GET /api/runs/:rid/stream` — Subscribe to Run Events

Server-Sent Events stream for real-time test execution updates.

**Event types:**

```
event: run_started
data: {"runId":"run_xyz","total":489,"startedAt":"2026-11-19T00:00:00Z"}

event: pipeline_stage
data: {"stage":"scanning","message":"Discovering endpoints..."}

event: pipeline_stage
data: {"stage":"analyzing","message":"AI analyzing validations..."}

event: pipeline_stage
data: {"stage":"testing","message":"Executing test scenarios..."}

event: test_started
data: {"scenarioId":"sc_001","name":"Valid registration","endpoint":"POST /register","progress":"1/489"}

event: test_completed
data: {"scenarioId":"sc_001","status":"passed","duration":234,"progress":"1/489","passed":1,"failed":0}

event: test_completed
data: {"scenarioId":"sc_002","status":"failed","duration":189,"error":"Expected 400, got 201","progress":"2/489","passed":1,"failed":1}

event: run_completed
data: {"runId":"run_xyz","status":"completed","passed":442,"failed":35,"skipped":5,"warnings":7,"healthScore":72,"duration":300000,"reportId":"rpt_001"}

event: run_error
data: {"runId":"run_xyz","error":"Network timeout connecting to target API","failedAt":"sc_156"}
```

### `GET /api/projects/:id/events` — Subscribe to Project Events

For scan and analyze progress.

```
event: scan_started
data: {"projectId":"prj_abc","message":"Starting endpoint discovery..."}

event: endpoint_discovered
data: {"path":"/auth/register","method":"POST","total":5}

event: scan_completed
data: {"projectId":"prj_abc","endpointsFound":23}

event: analysis_started
data: {"projectId":"prj_abc","message":"AI analysis starting..."}

event: validation_discovered
data: {"endpoint":"POST /register","field":"username","validation":"required","total":3}

event: flow_discovered
data: {"name":"Complete Purchase Flow","steps":7}

event: analysis_completed
data: {"projectId":"prj_abc","validations":156,"scenarios":489,"flows":4}
```

---

## 12. Error Response Format

All errors follow a consistent format:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request body",
    "details": [
      {
        "field": "baseUrl",
        "message": "baseUrl is required",
        "code": "required"
      },
      {
        "field": "name",
        "message": "name must be at least 1 character",
        "code": "too_small"
      }
    ]
  }
}
```

**Standard Error Codes:**

| HTTP Status | Code | Description |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Invalid request body/params |
| 404 | `NOT_FOUND` | Resource not found |
| 409 | `CONFLICT` | Resource already exists |
| 422 | `UNPROCESSABLE` | Valid format but can't process |
| 429 | `RATE_LIMITED` | Too many requests |
| 500 | `INTERNAL_ERROR` | Server error |

---

*Created: 2026-11-19*
*Author: Sora*

