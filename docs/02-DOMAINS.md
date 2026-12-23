# Argus — Domain Models Specification

> Every entity, every field, every enum, every relationship.

---

## Table of Contents

1. [Entity Relationship Overview](#1-entity-relationship-overview)
2. [Project](#2-project)
3. [Endpoint](#3-endpoint)
4. [Field](#4-field)
5. [ValidationRule](#5-validationrule)
6. [BusinessFlow & FlowStep](#6-businessflow--flowstep)
7. [TestScenario](#7-testscenario)
8. [TestRun](#8-testrun)
9. [TestResult](#9-testresult)
10. [AssertionResult](#10-assertionresult)
11. [Report](#11-report)
12. [ManualRequest](#12-manualrequest)
13. [Settings](#13-settings)
14. [Enums](#14-enums)
15. [Database Schema (SQL)](#15-database-schema-sql)

---

## 1. Entity Relationship Overview

```
┌──────────┐ 1    * ┌──────────┐ 1    * ┌──────────┐
│ Project  │───────▶│ Endpoint │───────▶│  Field   │
└──────────┘        └──────────┘        └──────────┘
     │ 1                 │ 1                 │ 1
     │                   │                   │
     │ *                 │ *                 │ *
┌──────────┐        ┌──────────┐        ┌──────────────┐
│ TestRun  │        │ Scenario │        │ValidationRule│
└──────────┘        └──────────┘        └──────────────┘
     │ 1                 │
     │                   │
     │ *                 │
┌──────────┐             │
│TestResult│◄────────────┘
└──────────┘    (scenarioId)
     │ 1
     │
     │ *
┌──────────────┐
│AssertionResult│
└──────────────┘

┌──────────┐ 1    * ┌──────────┐
│ Project  │───────▶│  Busines │
│          │        │  sFlow   │
└──────────┘        └──────────┘
                         │ 1
                         │
                         │ *
                    ┌──────────┐
                    │ FlowStep │
                    └──────────┘

┌──────────┐ 1    * ┌──────────────┐
│ Project  │───────▶│ManualRequest │
└──────────┘        └──────────────┘

┌──────────┐ 1    * ┌──────────┐
│ TestRun  │───────▶│  Report  │
└──────────┘        └──────────┘
```

---

## 2. Project

Represents a target API being tested.

```typescript
interface Project {
  // ═══ Identity ═══
  id: string;                    // nanoid, e.g. "prj_a1b2c3d4"
  name: string;                  // "My E-Commerce API"
  description: string | null;    // Optional description
  
  // ═══ Target API ═══
  baseUrl: string;               // "https://api.mystore.com/v1"
  
  // ═══ Input Source ═══
  sourceType: ProjectSourceType; // How the API was imported
  sourceValue: string | null;    // URL to spec, file path, etc.
  
  // ═══ Authentication ═══
  authConfig: AuthConfig | null; // How to authenticate with the target API
  
  // ═══ Domain ═══
  domain: DomainType | null;     // Detected or manual domain classification
  
  // ═══ State ═══
  status: ProjectStatus;         // Current project status
  lastScanAt: string | null;     // ISO 8601 timestamp of last scan
  lastTestAt: string | null;     // ISO 8601 timestamp of last test run
  
  // ═══ Statistics (denormalized for quick access) ═══
  endpointCount: number;         // Total discovered endpoints
  scenarioCount: number;         // Total generated test scenarios
  lastHealthScore: number | null; // Last computed health score (0-100)
  
  // ═══ Configuration Overrides ═══
  config: ProjectConfig | null;  // Per-project config overrides
  
  // ═══ Timestamps ═══
  createdAt: string;             // ISO 8601
  updatedAt: string;             // ISO 8601
}

// How the project was created
type ProjectSourceType = 
  | 'url'              // Base URL only (crawl to discover)
  | 'openapi'          // OpenAPI/Swagger spec
  | 'postman'          // Postman Collection
  | 'graphql'          // GraphQL introspection
  | 'code'             // Source code analysis
  | 'blueprint'        // Argus Blueprint JSON
  | 'natural_language'; // Natural language description

type ProjectStatus =
  | 'created'          // Just created, not scanned yet
  | 'scanning'         // Currently discovering endpoints
  | 'scanned'          // Endpoints discovered, not analyzed
  | 'analyzing'        // AI is analyzing validations/flows
  | 'ready'            // Analyzed, ready to test
  | 'testing'          // Currently running tests
  | 'completed'        // Test run completed
  | 'error';           // Something went wrong

// Authentication configuration for the target API
interface AuthConfig {
  type: AuthType;
  
  // For Bearer token
  token?: string;
  
  // For API Key
  apiKey?: string;
  apiKeyHeader?: string;         // Default: "X-API-Key"
  apiKeyLocation?: 'header' | 'query';
  
  // For Basic Auth
  username?: string;
  password?: string;
  
  // For OAuth2
  oauth2?: {
    tokenUrl: string;
    clientId: string;
    clientSecret: string;
    scope?: string;
    grantType: 'client_credentials' | 'password';
    username?: string;            // For password grant
    password?: string;            // For password grant
  };
  
  // For Login endpoint (most common)
  loginEndpoint?: {
    path: string;                 // "/auth/login"
    method: HttpMethod;           // "POST"
    body: Record<string, string>; // { "email": "test@example.com", "password": "Test123!" }
    tokenPath: string;            // "$.data.token" — JSONPath to extract token
    tokenHeader: string;          // "Authorization" — where to send token
    tokenPrefix: string;          // "Bearer " — prefix before token
  };
}

type AuthType = 'none' | 'bearer' | 'api_key' | 'basic' | 'oauth2' | 'login_endpoint';

// Per-project configuration overrides
interface ProjectConfig {
  timeout?: number;               // Request timeout in ms
  retries?: number;               // Retry count
  rateLimit?: number;             // Requests per second
  parallelism?: number;           // Concurrent test count
  cleanupAfterRun?: boolean;      // Delete test data after run
  customHeaders?: Record<string, string>;  // Extra headers for every request
  locale?: string;                // Data generation locale
}
```

---

## 3. Endpoint

Represents a single API endpoint discovered in the target API.

```typescript
interface Endpoint {
  // ═══ Identity ═══
  id: string;                    // nanoid, e.g. "ep_x1y2z3"
  projectId: string;             // FK → Project
  
  // ═══ HTTP ═══
  path: string;                  // "/api/auth/register"
  method: HttpMethod;            // "POST"
  fullPath: string;              // Computed: baseUrl + path
  
  // ═══ Metadata ═══
  operationId: string | null;    // From OpenAPI spec, e.g. "createUser"
  summary: string | null;        // Short description
  description: string | null;    // Full description
  tags: string[];                // Grouping tags, e.g. ["auth", "users"]
  deprecated: boolean;           // Whether the endpoint is deprecated
  
  // ═══ Authentication ═══
  authRequired: boolean;         // Whether auth is needed
  authType: AuthType | null;     // What type of auth
  
  // ═══ Request ═══
  contentType: ContentType;      // Request content type
  
  // ═══ Response ═══
  successStatusCode: number;     // Expected success status (200, 201, 204)
  responseSchema: JSONSchema | null;  // Expected response JSON schema
  
  // ═══ Discovery ═══
  discoveredBy: DiscoveryMethod; // How this endpoint was found
  confidence: number;            // 0.0–1.0, how confident we are it exists
  
  // ═══ Dependencies ═══
  dependsOn: string[];           // Endpoint IDs this depends on
  
  // ═══ Statistics ═══
  fieldCount: number;            // Total fields
  validationCount: number;       // Total discovered validations
  scenarioCount: number;         // Total test scenarios
  lastTestStatus: TestStatus | null;  // Last overall test result
  
  // ═══ Timestamps ═══
  discoveredAt: string;          // ISO 8601
  lastProbedAt: string | null;   // Last time we sent a real request
  lastTestedAt: string | null;   // Last time scenarios were executed
}

type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

type ContentType = 
  | 'application/json'
  | 'application/x-www-form-urlencoded'
  | 'multipart/form-data'
  | 'text/plain'
  | 'none';

type DiscoveryMethod =
  | 'openapi_spec'      // Parsed from OpenAPI/Swagger
  | 'postman_import'     // Imported from Postman collection
  | 'graphql_introspect' // GraphQL introspection
  | 'code_analysis'      // Source code analysis
  | 'url_crawl'          // URL crawling/probing
  | 'ai_inference'       // AI predicted from patterns
  | 'blueprint_import'   // Imported from Argus Blueprint
  | 'manual';            // Manually added by user
```

---

## 4. Field

Represents a single field/parameter in an endpoint's request or response.

```typescript
interface Field {
  // ═══ Identity ═══
  id: string;                    // nanoid
  endpointId: string;            // FK → Endpoint
  
  // ═══ Location ═══
  location: FieldLocation;       // Where this field lives
  
  // ═══ Path ═══
  name: string;                  // "username", "email", "address"
  path: string;                  // Full path: "body.user.address.city"
  parentPath: string | null;     // Parent: "body.user.address" (null if root)
  depth: number;                 // Nesting depth: 0 for root, 1 for child, etc.
  
  // ═══ Type ═══
  type: FieldType;               // Data type
  format: FieldFormat | null;    // Specific format (email, date, uuid)
  
  // ═══ Constraints (from spec or probing) ═══
  required: boolean;             // Is this field required?
  nullable: boolean;             // Can this field be null?
  
  // String constraints
  minLength: number | null;      // Minimum string length
  maxLength: number | null;      // Maximum string length
  pattern: string | null;        // Regex pattern
  
  // Number constraints
  minimum: number | null;        // Minimum numeric value
  maximum: number | null;        // Maximum numeric value
  exclusiveMin: boolean;         // Is minimum exclusive?
  exclusiveMax: boolean;         // Is maximum exclusive?
  multipleOf: number | null;     // Must be multiple of this
  
  // Array constraints
  minItems: number | null;       // Minimum array items
  maxItems: number | null;       // Maximum array items
  uniqueItems: boolean;          // Array items must be unique?
  
  // Enum
  enumValues: string[] | null;   // Allowed values
  
  // Relations
  isUnique: boolean;             // Value must be unique (e.g., email, username)
  isForeignKey: boolean;         // References another entity
  foreignKeyRef: string | null;  // "products.id"
  
  // ═══ Metadata ═══
  description: string | null;    // Field description
  example: any;                  // Example value
  defaultValue: any;             // Default value
  
  // ═══ Discovery ═══
  discoveredBy: DiscoveryMethod; // How constraints were found
  
  // ═══ Timestamps ═══
  createdAt: string;
  updatedAt: string;
}

type FieldLocation =
  | 'body'       // Request body field
  | 'query'      // Query parameter
  | 'path'       // Path parameter (:id)
  | 'header'     // Request header
  | 'cookie'     // Cookie
  | 'response';  // Response body field (for schema validation)

type FieldType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'array'
  | 'object'
  | 'null'
  | 'file';      // For multipart uploads

type FieldFormat =
  | 'email'
  | 'uri'
  | 'url'
  | 'uuid'
  | 'date'           // "2024-01-15"
  | 'date-time'      // "2024-01-15T10:30:00Z"
  | 'time'           // "10:30:00"
  | 'phone'          // Phone number
  | 'ipv4'
  | 'ipv6'
  | 'hostname'
  | 'password'       // Sensitive (mask in reports)
  | 'currency'       // "USD", "SAR"
  | 'credit-card'
  | 'base64'
  | 'slug'           // URL-safe string
  | 'hex-color';     // "#FF0000"
```

---

## 5. ValidationRule

Represents a specific validation rule discovered for a field. 
Each rule is a single thing the API validates (e.g., "email is required", "username must be unique").

```typescript
interface ValidationRule {
  // ═══ Identity ═══
  id: string;                    // nanoid
  fieldId: string;               // FK → Field
  endpointId: string;            // FK → Endpoint (denormalized for queries)
  
  // ═══ Rule Definition ═══
  type: ValidationType;          // What kind of validation
  params: Record<string, any>;   // Rule-specific parameters
  //
  // Examples:
  //   type: "required",         params: {}
  //   type: "minLength",        params: { value: 3 }
  //   type: "maxLength",        params: { value: 50 }
  //   type: "pattern",          params: { regex: "^[a-z]+$", description: "lowercase only" }
  //   type: "unique",           params: {}
  //   type: "enum",             params: { values: ["active", "inactive", "banned"] }
  //   type: "type",             params: { expected: "string" }
  //   type: "format",           params: { format: "email" }
  //   type: "min",              params: { value: 0 }
  //   type: "max",              params: { value: 9999 }
  //   type: "foreignKey",       params: { entity: "products", field: "id" }
  //   type: "custom",           params: { description: "Password must have uppercase + number" }
  
  // ═══ Error Response ═══
  errorHttpStatus: number;       // Status code when this rule is violated (400, 409, 422)
  errorMessage: string | null;   // Exact error message from the API
  errorCode: string | null;      // Error code from the API (e.g., "DUPLICATE_EMAIL")
  errorPath: string | null;      // JSONPath to the error in response body
  
  // ═══ Discovery ═══
  discoveredBy: ValidationDiscoveryMethod;
  verified: boolean;             // Has this been verified by actual probing?
  verifiedAt: string | null;     // When was it verified?
  
  // ═══ Metadata ═══
  description: string | null;    // Human-readable description
  severity: RuleSeverity;        // How important is this validation
  
  // ═══ Timestamps ═══
  createdAt: string;
  updatedAt: string;
}

type ValidationType =
  | 'required'          // Field must be present
  | 'type'              // Field must be specific type
  | 'format'            // Field must match format (email, uuid, etc.)
  | 'minLength'         // String minimum length
  | 'maxLength'         // String maximum length
  | 'pattern'           // String regex pattern
  | 'min'               // Number minimum value
  | 'max'               // Number maximum value
  | 'enum'              // Value must be in allowed list
  | 'unique'            // Value must be unique (not exist already)
  | 'foreignKey'        // Value must reference existing entity
  | 'email'             // Valid email format
  | 'url'               // Valid URL format
  | 'date'              // Valid date format
  | 'boolean'           // Must be true/false
  | 'integer'           // Must be integer (no decimals)
  | 'positive'          // Must be > 0
  | 'nonEmpty'          // String cannot be empty or whitespace-only
  | 'arrayMinItems'     // Array minimum items
  | 'arrayMaxItems'     // Array maximum items
  | 'fileType'          // File must be specific type (image/png, etc.)
  | 'fileSize'          // File must be under size limit
  | 'conditional'       // Required only if another field is set
  | 'custom';           // Custom business logic validation

type ValidationDiscoveryMethod =
  | 'spec'              // From OpenAPI/Swagger spec
  | 'probe'             // Discovered by sending actual requests
  | 'code_analysis'     // From source code analysis
  | 'ai_inference'      // AI predicted based on field name/type
  | 'blueprint'         // From imported blueprint
  | 'manual';           // Manually defined by user

type RuleSeverity =
  | 'critical'          // Must pass (required, type, auth)
  | 'high'              // Should pass (format, length, unique)
  | 'medium'            // Nice to have (pattern, enum)
  | 'low';              // Informational (default values)
```

---

## 6. BusinessFlow & FlowStep

Represents an ordered sequence of API operations that form a complete business workflow.

```typescript
interface BusinessFlow {
  // ═══ Identity ═══
  id: string;                    // nanoid
  projectId: string;             // FK → Project
  
  // ═══ Definition ═══
  name: string;                  // "Complete Purchase Flow"
  description: string | null;    // "Register, login, browse, add to cart, checkout"
  domain: DomainType;            // "ecommerce"
  priority: number;              // Execution priority (1 = first)
  
  // ═══ Steps ═══
  steps: FlowStep[];             // Ordered steps
  
  // ═══ State ═══
  status: FlowStatus;
  lastRunAt: string | null;
  lastRunPassed: boolean | null;
  
  // ═══ Discovery ═══
  discoveredBy: DiscoveryMethod;
  
  // ═══ Timestamps ═══
  createdAt: string;
  updatedAt: string;
}

interface FlowStep {
  // ═══ Identity ═══
  id: string;                    // nanoid
  flowId: string;                // FK → BusinessFlow
  endpointId: string;            // FK → Endpoint
  
  // ═══ Ordering ═══
  order: number;                 // Step order (1, 2, 3...)
  
  // ═══ Purpose ═══
  action: string;                // "Register new user account"
  
  // ═══ Data Mapping ═══
  //
  // How data flows FROM previous steps INTO this step's request:
  //
  // Example: { "token": "step:2.response.data.token" }
  //          { "productId": "step:4.response.data[0].id" }
  //          { "cartId": "step:6.response.data.cartId" }
  //
  inputMapping: Record<string, string>;
  
  // How data FROM this step's response is captured FOR future steps:
  //
  // Example: { "userId": "$.data.id" }
  //          { "token": "$.data.accessToken" }
  //
  outputCapture: Record<string, string>;
  
  // ═══ Request Overrides ═══
  //
  // Static values or templates for the request body:
  //
  // Example: { "quantity": 2 }
  //          { "email": "{{generated:email}}" }
  //
  bodyOverrides: Record<string, any> | null;
  queryOverrides: Record<string, any> | null;
  headerOverrides: Record<string, string> | null;
  
  // ═══ Conditions ═══
  skipIf: string | null;         // JSONPath condition to skip step
  failIf: string | null;         // JSONPath condition that marks flow as failed
  
  // ═══ Expectations ═══
  expectedStatus: number;        // Expected HTTP status code
}

type FlowStatus =
  | 'discovered'       // AI discovered this flow
  | 'confirmed'        // User confirmed it's correct
  | 'modified'         // User modified the flow
  | 'disabled';        // User disabled this flow

type DomainType =
  | 'ecommerce'        // E-commerce / online store
  | 'saas'             // SaaS / multi-tenant platform
  | 'social'           // Social media / community
  | 'banking'          // Banking / FinTech
  | 'healthcare'       // Healthcare / medical
  | 'cms'              // Content management
  | 'education'        // Education / LMS
  | 'logistics'        // Logistics / delivery
  | 'custom';          // Unknown / custom domain
```

---

## 7. TestScenario

A single test case generated for an endpoint. Each scenario tests one specific thing.

```typescript
interface TestScenario {
  // ═══ Identity ═══
  id: string;                    // nanoid
  endpointId: string;            // FK → Endpoint
  projectId: string;             // FK → Project (denormalized)
  flowId: string | null;         // FK → BusinessFlow (if part of a flow)
  flowStepId: string | null;     // FK → FlowStep (if part of a flow)
  
  // ═══ Classification ═══
  category: ScenarioCategory;    // Test category
  subcategory: string | null;    // More specific: "missing_field", "duplicate", etc.
  priority: ScenarioPriority;    // How important this test is
  tags: string[];                // Extra tags for filtering
  
  // ═══ Description ═══
  name: string;                  // "Register with duplicate email"
  description: string;           // "Should return 409 when email already exists"
  
  // ═══ Request Definition ═══
  request: ScenarioRequest;
  
  // ═══ Expected Result ═══
  expected: ScenarioExpectation;
  
  // ═══ Dependencies ═══
  //
  // Other scenario IDs that must run before this one.
  // E.g., "register_happy" must run before "login_happy"
  //
  dependsOn: string[];
  
  // ═══ Data Requirements ═══
  //
  // What data this scenario needs from the state machine:
  //   { "token": true }         — needs an auth token
  //   { "userId": true }        — needs a created user ID
  //   { "productId": true }     — needs a product ID
  //
  requiresState: Record<string, boolean>;
  
  // ═══ State Output ═══
  //
  // What data this scenario produces for the state machine:
  //   { "token": "$.data.token" }
  //   { "userId": "$.data.id" }
  //
  producesState: Record<string, string>;
  
  // ═══ Discovery ═══
  generatedBy: ScenarioGenerationMethod;
  
  // ═══ State ═══
  enabled: boolean;              // Can be disabled by user
  lastStatus: TestStatus | null; // Last execution result
  lastRunAt: string | null;
  
  // ═══ Timestamps ═══
  createdAt: string;
  updatedAt: string;
}

interface ScenarioRequest {
  method: HttpMethod;
  path: string;                  // "/api/auth/register"
  
  // Headers
  headers: Record<string, string>;
  
  // Query parameters
  query: Record<string, string | number | boolean>;
  
  // Path parameters (for :id style)
  pathParams: Record<string, string>;
  
  // Request body
  body: any;                     // JSON body
  contentType: ContentType;
  
  // Auth override (null = use project auth)
  authOverride: AuthConfig | null;
}

interface ScenarioExpectation {
  // ═══ Status Code ═══
  statusCode: number;            // 200, 201, 400, 401, 404, etc.
  statusCodeRange?: [number, number]; // Alternative: range like [200, 299]
  
  // ═══ Response Body ═══
  bodySchema: JSONSchema | null; // Expected JSON structure
  bodyContains: Record<string, any> | null;  // Key-value pairs that must exist
  bodyNotContains: string[] | null;          // Values that must NOT exist
  bodyExactMatch: any | null;                // Exact body match (rare)
  
  // ═══ Response Headers ═══
  headers: Record<string, string> | null;    // Headers that must exist
  
  // ═══ Timing ═══
  maxDuration: number | null;    // Max response time in ms
  
  // ═══ Business Logic ═══
  //
  // Cross-request assertions:
  //   "After creating a user, GET /users should include the new user"
  //   "After deleting an item, GET /cart should not include it"
  //
  businessAssertions: BusinessAssertion[] | null;
}

interface BusinessAssertion {
  type: 'exists_in' | 'not_exists_in' | 'count_changed' | 'value_equals';
  
  // The endpoint to check
  checkEndpoint: {
    method: HttpMethod;
    path: string;
  };
  
  // What to check in the response
  checkPath: string;             // JSONPath: "$.data[*].id"
  
  // Expected condition
  expected: any;                 // The value to check for
  
  description: string;           // "Created user should appear in user list"
}

type ScenarioCategory =
  | 'happy'            // Valid input → expected success
  | 'validation'       // Invalid input → expected validation error
  | 'edge'             // Boundary values, empty strings, nulls
  | 'security'         // SQL injection, XSS, BOLA, mass assignment
  | 'auth'             // Authentication/authorization tests
  | 'business'         // Business logic validation
  | 'performance'      // Response time checks
  | 'idempotency'      // Same request twice → same result
  | 'pagination'       // Pagination parameter tests
  | 'filtering'        // Filter/search/sort parameter tests
  | 'error_handling';  // Error response format validation

type ScenarioPriority =
  | 'critical'         // Must pass for API to be functional
  | 'high'             // Important for correctness
  | 'medium'           // Good coverage
  | 'low';             // Nice to have

type ScenarioGenerationMethod =
  | 'ai_generated'     // Generated by AI agent
  | 'spec_derived'     // Derived from OpenAPI spec
  | 'flow_derived'     // Derived from business flow
  | 'security_scan'    // Generated by security agent
  | 'manual';          // Manually created by user
```

---

## 8. TestRun

A single execution of a set of test scenarios.

```typescript
interface TestRun {
  // ═══ Identity ═══
  id: string;                    // nanoid, e.g. "run_abc123"
  projectId: string;             // FK → Project
  
  // ═══ Scope ═══
  //
  // What was tested in this run:
  //   "full"      — all scenarios
  //   "endpoint"  — single endpoint
  //   "flow"      — single business flow
  //   "category"  — single category (security, validation, etc.)
  //   "manual"    — manually selected scenarios
  //
  scope: RunScope;
  scopeTargetId: string | null;  // Endpoint ID, Flow ID, or Category name
  
  // ═══ Execution ═══
  status: RunStatus;
  startedAt: string;             // ISO 8601
  completedAt: string | null;    // ISO 8601
  duration: number | null;       // Total duration in ms
  
  // ═══ Configuration ═══
  config: RunConfig;             // Snapshot of config used for this run
  
  // ═══ Statistics ═══
  totalScenarios: number;        // Total scenarios in this run
  executed: number;              // How many were actually executed
  passed: number;                // ✅ Passed
  failed: number;                // ❌ Failed
  skipped: number;               // ⏭️ Skipped (dependency failed)
  warnings: number;              // ⚠️ Passed with warnings
  errors: number;                // 💥 Execution errors (not test failures)
  
  // ═══ Computed ═══
  passRate: number;              // passed / executed × 100
  healthScore: number | null;    // Overall health score (0-100)
  
  // ═══ Findings ═══
  bugsFound: number;             // Distinct bugs identified
  securityIssues: number;        // Security issues found
  
  // ═══ Timestamps ═══
  createdAt: string;
}

type RunScope = 'full' | 'endpoint' | 'flow' | 'category' | 'manual' | 'rerun_failed';

type RunStatus =
  | 'pending'          // Queued, not started
  | 'running'          // Currently executing
  | 'completed'        // Finished successfully
  | 'cancelled'        // Cancelled by user
  | 'error';           // Crashed (not test failure — engine error)

interface RunConfig {
  timeout: number;
  retries: number;
  rateLimit: number;
  parallelism: number;
  cleanupAfterRun: boolean;
  securityEnabled: boolean;
}
```

---

## 9. TestResult

The result of executing a single test scenario.

```typescript
interface TestResult {
  // ═══ Identity ═══
  id: string;                    // nanoid
  runId: string;                 // FK → TestRun
  scenarioId: string;            // FK → TestScenario
  endpointId: string;            // FK → Endpoint (denormalized)
  
  // ═══ Status ═══
  status: TestStatus;
  
  // ═══ Request Sent ═══
  request: {
    method: HttpMethod;
    url: string;                 // Full URL that was actually called
    headers: Record<string, string>;
    body: any;
    sentAt: string;              // ISO 8601
  };
  
  // ═══ Response Received ═══
  response: {
    statusCode: number;
    statusText: string;          // "OK", "Bad Request", etc.
    headers: Record<string, string>;
    body: any;                   // Parsed JSON body
    rawBody: string;             // Raw string body (truncated if large)
    bodySize: number;            // Response body size in bytes
    receivedAt: string;          // ISO 8601
  } | null;                     // null if request failed (timeout, network error)
  
  // ═══ Timing ═══
  duration: number;              // Response time in ms
  
  // ═══ Assertions ═══
  assertions: AssertionResult[]; // Individual assertion results
  assertionsPassed: number;
  assertionsFailed: number;
  
  // ═══ Error ═══
  error: {
    type: 'network' | 'timeout' | 'parse' | 'assertion' | 'engine';
    message: string;
    stack: string | null;
  } | null;
  
  // ═══ Metadata ═══
  retryCount: number;            // How many times this was retried
  
  // ═══ Timestamps ═══
  createdAt: string;
}

type TestStatus =
  | 'passed'           // ✅ All assertions passed
  | 'failed'           // ❌ One or more assertions failed
  | 'skipped'          // ⏭️ Skipped (dependency not met)
  | 'warning'          // ⚠️ Passed but with warnings
  | 'error';           // 💥 Execution error (network, timeout)
```

---

## 10. AssertionResult

The result of a single assertion within a test result.

```typescript
interface AssertionResult {
  // ═══ Identity ═══
  id: string;                    // nanoid
  resultId: string;              // FK → TestResult
  
  // ═══ Assertion ═══
  type: AssertionType;
  description: string;           // "Status code should be 400"
  
  // ═══ Result ═══
  passed: boolean;
  
  // ═══ Details ═══
  expected: any;                 // What we expected
  actual: any;                   // What we got
  message: string | null;        // Error/success message
  
  // ═══ Severity ═══
  severity: 'critical' | 'major' | 'minor' | 'info';
}

type AssertionType =
  | 'status_code'          // HTTP status code check
  | 'status_code_range'    // Status code in range
  | 'body_schema'          // JSON schema validation
  | 'body_contains'        // Body contains key/value
  | 'body_not_contains'    // Body does NOT contain value
  | 'body_exact'           // Exact body match
  | 'header_exists'        // Response header exists
  | 'header_value'         // Response header has specific value
  | 'response_time'        // Response time within threshold
  | 'not_empty'            // Response body is not empty
  | 'is_array'             // Response is an array
  | 'array_length'         // Array has expected length
  | 'business_logic'       // Cross-request business assertion
  | 'security'             // Security-specific assertion
  | 'content_type';        // Response content-type check
```

---

## 11. Report

A generated test report from a test run.

```typescript
interface Report {
  // ═══ Identity ═══
  id: string;                    // nanoid
  runId: string;                 // FK → TestRun
  projectId: string;             // FK → Project
  
  // ═══ Summary ═══
  healthScore: number;           // 0-100
  grade: ReportGrade;            // A, B, C, D, F
  summary: string;               // AI-generated summary
  
  // ═══ Statistics ═══
  stats: {
    totalEndpoints: number;
    testedEndpoints: number;
    totalScenarios: number;
    passed: number;
    failed: number;
    skipped: number;
    warnings: number;
    passRate: number;            // percentage
    avgResponseTime: number;     // ms
    maxResponseTime: number;     // ms
  };
  
  // ═══ Coverage ═══
  coverage: {
    // Per-endpoint, per-category matrix
    matrix: CoverageCell[];
    
    // Per-category summary
    byCategory: {
      category: ScenarioCategory;
      total: number;
      passed: number;
      failed: number;
      passRate: number;
    }[];
    
    // Per-endpoint summary
    byEndpoint: {
      endpointId: string;
      method: HttpMethod;
      path: string;
      total: number;
      passed: number;
      failed: number;
      passRate: number;
    }[];
  };
  
  // ═══ Findings ═══
  findings: Finding[];
  
  // ═══ Recommendations ═══
  recommendations: string[];     // AI-generated recommendations
  
  // ═══ Comparison ═══
  previousRunId: string | null;  // For regression comparison
  regressions: Regression[];     // Tests that were passing before but failing now
  improvements: Improvement[];   // Tests that were failing before but passing now
  
  // ═══ Export ═══
  format: ReportFormat;
  filePath: string | null;       // Path to exported file
  
  // ═══ Timestamps ═══
  generatedAt: string;
}

interface CoverageCell {
  endpointId: string;
  method: HttpMethod;
  path: string;
  category: ScenarioCategory;
  total: number;
  passed: number;
  failed: number;
  status: 'full' | 'partial' | 'none' | 'failing';
}

interface Finding {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  category: 'bug' | 'security' | 'performance' | 'validation' | 'design';
  title: string;                 // "Missing email format validation on POST /register"
  description: string;           // Detailed description
  endpointId: string;
  scenarioId: string;
  reproduction: {               // Steps to reproduce
    request: ScenarioRequest;
    expectedBehavior: string;
    actualBehavior: string;
  };
  recommendation: string;       // How to fix this
}

interface Regression {
  scenarioId: string;
  scenarioName: string;
  endpointPath: string;
  previousStatus: TestStatus;    // "passed"
  currentStatus: TestStatus;     // "failed"
  possibleCause: string;         // AI-analyzed possible cause
}

interface Improvement {
  scenarioId: string;
  scenarioName: string;
  endpointPath: string;
  previousStatus: TestStatus;    // "failed"
  currentStatus: TestStatus;     // "passed"
}

type ReportGrade = 'A+' | 'A' | 'B+' | 'B' | 'C+' | 'C' | 'D' | 'F';
type ReportFormat = 'html' | 'markdown' | 'json' | 'pdf' | 'junit';
```

---

## 12. ManualRequest

A single manual request sent through the Postman-like interface.

```typescript
interface ManualRequest {
  // ═══ Identity ═══
  id: string;                    // nanoid
  projectId: string;             // FK → Project
  
  // ═══ Request ═══
  name: string | null;           // Optional saved name
  method: HttpMethod;
  url: string;                   // Full URL
  headers: Record<string, string>;
  query: Record<string, string>;
  body: any;
  contentType: ContentType;
  
  // ═══ Auth ═══
  authConfig: AuthConfig | null; // null = use project auth
  
  // ═══ Response ═══
  response: {
    statusCode: number;
    statusText: string;
    headers: Record<string, string>;
    body: any;
    rawBody: string;
    bodySize: number;
    duration: number;            // ms
  } | null;
  
  // ═══ Metadata ═══
  savedToCollection: boolean;    // Whether user saved this request
  
  // ═══ Timestamps ═══
  sentAt: string;
  createdAt: string;
}
```

---

## 13. Settings

Application-level settings stored in the database.

```typescript
interface Settings {
  // ═══ LLM Configuration ═══
  llm: {
    provider: LLMProvider;       // "gemini" | "openai" | "claude" | "ollama"
    model: string;               // "gemini-2.5-flash", "gpt-4o", etc.
    apiKey: string;              // Encrypted API key
    baseUrl: string | null;      // Custom base URL (for Ollama, proxies)
    temperature: number;         // 0.0 - 1.0
    maxTokens: number;
  };
  
  // ═══ Testing Defaults ═══
  testing: {
    timeout: number;
    retries: number;
    rateLimit: number;
    parallelism: number;
    cleanupAfterRun: boolean;
    securityEnabled: boolean;
    locale: string;
  };
  
  // ═══ Reporting ═══
  reporting: {
    defaultFormat: ReportFormat;
    includeRequestBodies: boolean;
    includeResponseBodies: boolean;
  };
  
  // ═══ UI Preferences ═══
  ui: {
    theme: 'light' | 'dark' | 'system';
    language: 'en' | 'ar';
    showRequestBodies: boolean;
    showResponseBodies: boolean;
  };
}

type LLMProvider = 'gemini' | 'openai' | 'claude' | 'ollama' | 'custom';
```

---

## 14. Enums

All enum types consolidated:

```typescript
// ═══ HTTP ═══
type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

// ═══ Project ═══
type ProjectSourceType = 'url' | 'openapi' | 'postman' | 'graphql' | 'code' | 'blueprint' | 'natural_language';
type ProjectStatus = 'created' | 'scanning' | 'scanned' | 'analyzing' | 'ready' | 'testing' | 'completed' | 'error';
type DomainType = 'ecommerce' | 'saas' | 'social' | 'banking' | 'healthcare' | 'cms' | 'education' | 'logistics' | 'custom';

// ═══ Auth ═══
type AuthType = 'none' | 'bearer' | 'api_key' | 'basic' | 'oauth2' | 'login_endpoint';

// ═══ Field ═══
type FieldLocation = 'body' | 'query' | 'path' | 'header' | 'cookie' | 'response';
type FieldType = 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object' | 'null' | 'file';

// ═══ Validation ═══
type ValidationType = 'required' | 'type' | 'format' | 'minLength' | 'maxLength' | 'pattern' | 'min' | 'max' | 'enum' | 'unique' | 'foreignKey' | 'email' | 'url' | 'date' | 'boolean' | 'integer' | 'positive' | 'nonEmpty' | 'arrayMinItems' | 'arrayMaxItems' | 'fileType' | 'fileSize' | 'conditional' | 'custom';

// ═══ Scenario ═══
type ScenarioCategory = 'happy' | 'validation' | 'edge' | 'security' | 'auth' | 'business' | 'performance' | 'idempotency' | 'pagination' | 'filtering' | 'error_handling';
type ScenarioPriority = 'critical' | 'high' | 'medium' | 'low';

// ═══ Test ═══
type TestStatus = 'passed' | 'failed' | 'skipped' | 'warning' | 'error';
type RunScope = 'full' | 'endpoint' | 'flow' | 'category' | 'manual' | 'rerun_failed';
type RunStatus = 'pending' | 'running' | 'completed' | 'cancelled' | 'error';

// ═══ Report ═══
type ReportGrade = 'A+' | 'A' | 'B+' | 'B' | 'C+' | 'C' | 'D' | 'F';
type ReportFormat = 'html' | 'markdown' | 'json' | 'pdf' | 'junit';

// ═══ LLM ═══
type LLMProvider = 'gemini' | 'openai' | 'claude' | 'ollama' | 'custom';
```

---

## 15. Database Schema (SQL)

SQLite schema via Drizzle ORM:

```sql
-- ══════════════════════════════════════════
-- Argus Database Schema (SQLite)
-- ══════════════════════════════════════════

-- Projects
CREATE TABLE projects (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  description     TEXT,
  base_url        TEXT NOT NULL,
  source_type     TEXT NOT NULL DEFAULT 'url',
  source_value    TEXT,
  auth_config     TEXT,              -- JSON
  domain          TEXT,
  status          TEXT NOT NULL DEFAULT 'created',
  last_scan_at    TEXT,
  last_test_at    TEXT,
  endpoint_count  INTEGER NOT NULL DEFAULT 0,
  scenario_count  INTEGER NOT NULL DEFAULT 0,
  last_health_score INTEGER,
  config          TEXT,              -- JSON
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Endpoints
CREATE TABLE endpoints (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  path            TEXT NOT NULL,
  method          TEXT NOT NULL,
  operation_id    TEXT,
  summary         TEXT,
  description     TEXT,
  tags            TEXT,              -- JSON array
  deprecated      INTEGER NOT NULL DEFAULT 0,
  auth_required   INTEGER NOT NULL DEFAULT 0,
  auth_type       TEXT,
  content_type    TEXT DEFAULT 'application/json',
  success_status  INTEGER NOT NULL DEFAULT 200,
  response_schema TEXT,              -- JSON
  discovered_by   TEXT NOT NULL,
  confidence      REAL NOT NULL DEFAULT 1.0,
  depends_on      TEXT,              -- JSON array
  field_count     INTEGER NOT NULL DEFAULT 0,
  validation_count INTEGER NOT NULL DEFAULT 0,
  scenario_count  INTEGER NOT NULL DEFAULT 0,
  last_test_status TEXT,
  discovered_at   TEXT NOT NULL DEFAULT (datetime('now')),
  last_probed_at  TEXT,
  last_tested_at  TEXT,
  
  UNIQUE(project_id, path, method)
);

CREATE INDEX idx_endpoints_project ON endpoints(project_id);

-- Fields
CREATE TABLE fields (
  id              TEXT PRIMARY KEY,
  endpoint_id     TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  location        TEXT NOT NULL,
  name            TEXT NOT NULL,
  path            TEXT NOT NULL,
  parent_path     TEXT,
  depth           INTEGER NOT NULL DEFAULT 0,
  type            TEXT NOT NULL DEFAULT 'string',
  format          TEXT,
  required        INTEGER NOT NULL DEFAULT 0,
  nullable        INTEGER NOT NULL DEFAULT 0,
  min_length      INTEGER,
  max_length      INTEGER,
  pattern         TEXT,
  minimum         REAL,
  maximum         REAL,
  exclusive_min   INTEGER NOT NULL DEFAULT 0,
  exclusive_max   INTEGER NOT NULL DEFAULT 0,
  multiple_of     REAL,
  min_items       INTEGER,
  max_items       INTEGER,
  unique_items    INTEGER NOT NULL DEFAULT 0,
  enum_values     TEXT,              -- JSON array
  is_unique       INTEGER NOT NULL DEFAULT 0,
  is_foreign_key  INTEGER NOT NULL DEFAULT 0,
  foreign_key_ref TEXT,
  description     TEXT,
  example         TEXT,              -- JSON
  default_value   TEXT,              -- JSON
  discovered_by   TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_fields_endpoint ON fields(endpoint_id);

-- Validation Rules
CREATE TABLE validation_rules (
  id              TEXT PRIMARY KEY,
  field_id        TEXT NOT NULL REFERENCES fields(id) ON DELETE CASCADE,
  endpoint_id     TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  type            TEXT NOT NULL,
  params          TEXT,              -- JSON
  error_http_status INTEGER,
  error_message   TEXT,
  error_code      TEXT,
  error_path      TEXT,
  discovered_by   TEXT NOT NULL,
  verified        INTEGER NOT NULL DEFAULT 0,
  verified_at     TEXT,
  description     TEXT,
  severity        TEXT NOT NULL DEFAULT 'medium',
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_validations_field ON validation_rules(field_id);
CREATE INDEX idx_validations_endpoint ON validation_rules(endpoint_id);

-- Business Flows
CREATE TABLE business_flows (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  description     TEXT,
  domain          TEXT,
  priority        INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'discovered',
  last_run_at     TEXT,
  last_run_passed INTEGER,
  discovered_by   TEXT NOT NULL,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_flows_project ON business_flows(project_id);

-- Flow Steps
CREATE TABLE flow_steps (
  id              TEXT PRIMARY KEY,
  flow_id         TEXT NOT NULL REFERENCES business_flows(id) ON DELETE CASCADE,
  endpoint_id     TEXT NOT NULL REFERENCES endpoints(id),
  step_order      INTEGER NOT NULL,
  action          TEXT NOT NULL,
  input_mapping   TEXT,              -- JSON
  output_capture  TEXT,              -- JSON
  body_overrides  TEXT,              -- JSON
  query_overrides TEXT,              -- JSON
  header_overrides TEXT,             -- JSON
  skip_if         TEXT,
  fail_if         TEXT,
  expected_status INTEGER NOT NULL DEFAULT 200
);

CREATE INDEX idx_steps_flow ON flow_steps(flow_id);

-- Test Scenarios
CREATE TABLE test_scenarios (
  id              TEXT PRIMARY KEY,
  endpoint_id     TEXT NOT NULL REFERENCES endpoints(id) ON DELETE CASCADE,
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  flow_id         TEXT REFERENCES business_flows(id),
  flow_step_id    TEXT REFERENCES flow_steps(id),
  category        TEXT NOT NULL,
  subcategory     TEXT,
  priority        TEXT NOT NULL DEFAULT 'medium',
  tags            TEXT,              -- JSON array
  name            TEXT NOT NULL,
  description     TEXT NOT NULL,
  request         TEXT NOT NULL,     -- JSON (ScenarioRequest)
  expected        TEXT NOT NULL,     -- JSON (ScenarioExpectation)
  depends_on      TEXT,              -- JSON array
  requires_state  TEXT,              -- JSON
  produces_state  TEXT,              -- JSON
  generated_by    TEXT NOT NULL,
  enabled         INTEGER NOT NULL DEFAULT 1,
  last_status     TEXT,
  last_run_at     TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_scenarios_endpoint ON test_scenarios(endpoint_id);
CREATE INDEX idx_scenarios_project ON test_scenarios(project_id);
CREATE INDEX idx_scenarios_category ON test_scenarios(category);

-- Test Runs
CREATE TABLE test_runs (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  scope           TEXT NOT NULL DEFAULT 'full',
  scope_target_id TEXT,
  status          TEXT NOT NULL DEFAULT 'pending',
  started_at      TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at    TEXT,
  duration        INTEGER,
  config          TEXT NOT NULL,     -- JSON (RunConfig snapshot)
  total_scenarios INTEGER NOT NULL DEFAULT 0,
  executed        INTEGER NOT NULL DEFAULT 0,
  passed          INTEGER NOT NULL DEFAULT 0,
  failed          INTEGER NOT NULL DEFAULT 0,
  skipped         INTEGER NOT NULL DEFAULT 0,
  warnings        INTEGER NOT NULL DEFAULT 0,
  errors          INTEGER NOT NULL DEFAULT 0,
  pass_rate       REAL,
  health_score    INTEGER,
  bugs_found      INTEGER NOT NULL DEFAULT 0,
  security_issues INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_runs_project ON test_runs(project_id);
CREATE INDEX idx_runs_status ON test_runs(status);

-- Test Results
CREATE TABLE test_results (
  id              TEXT PRIMARY KEY,
  run_id          TEXT NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
  scenario_id     TEXT NOT NULL REFERENCES test_scenarios(id),
  endpoint_id     TEXT NOT NULL,
  status          TEXT NOT NULL,
  request_data    TEXT NOT NULL,     -- JSON (sent request)
  response_data   TEXT,             -- JSON (received response)
  duration        INTEGER NOT NULL,
  assertions_data TEXT,             -- JSON (AssertionResult[])
  assertions_passed INTEGER NOT NULL DEFAULT 0,
  assertions_failed INTEGER NOT NULL DEFAULT 0,
  error_data      TEXT,             -- JSON (error details)
  retry_count     INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_results_run ON test_results(run_id);
CREATE INDEX idx_results_scenario ON test_results(scenario_id);
CREATE INDEX idx_results_status ON test_results(status);

-- Reports
CREATE TABLE reports (
  id              TEXT PRIMARY KEY,
  run_id          TEXT NOT NULL REFERENCES test_runs(id) ON DELETE CASCADE,
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  health_score    INTEGER NOT NULL,
  grade           TEXT NOT NULL,
  summary         TEXT NOT NULL,
  stats           TEXT NOT NULL,     -- JSON
  coverage        TEXT NOT NULL,     -- JSON
  findings        TEXT NOT NULL,     -- JSON
  recommendations TEXT NOT NULL,     -- JSON array
  previous_run_id TEXT,
  regressions     TEXT,             -- JSON
  improvements    TEXT,             -- JSON
  format          TEXT NOT NULL DEFAULT 'html',
  file_path       TEXT,
  generated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_reports_run ON reports(run_id);
CREATE INDEX idx_reports_project ON reports(project_id);

-- Manual Requests
CREATE TABLE manual_requests (
  id              TEXT PRIMARY KEY,
  project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name            TEXT,
  method          TEXT NOT NULL,
  url             TEXT NOT NULL,
  headers         TEXT,              -- JSON
  query           TEXT,              -- JSON
  body            TEXT,
  content_type    TEXT,
  auth_config     TEXT,              -- JSON
  response_data   TEXT,              -- JSON
  saved           INTEGER NOT NULL DEFAULT 0,
  sent_at         TEXT NOT NULL DEFAULT (datetime('now')),
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_manual_project ON manual_requests(project_id);

-- Settings (key-value store)
CREATE TABLE settings (
  key             TEXT PRIMARY KEY,
  value           TEXT NOT NULL,     -- JSON
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
```

---

*Created: 2026-11-19*
*Author: Sora*

