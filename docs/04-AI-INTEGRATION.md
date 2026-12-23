# Argus — AI Integration & Code Analysis

> How the AI brain works — every prompt, every agent, every integration method.
> How to get Claude Code / Gemini / any AI to extract API details for Argus.

---

## Table of Contents

1. [AI Architecture Overview](#1-ai-architecture-overview)
2. [LLM Client Layer](#2-llm-client-layer)
3. [Agent 1: Explorer Agent](#3-agent-1-explorer-agent)
4. [Agent 2: Analyzer Agent](#4-agent-2-analyzer-agent)
5. [Agent 3: Flow Orchestrator Agent](#5-agent-3-flow-orchestrator-agent)
6. [Agent 4: Scenario Generator Agent](#6-agent-4-scenario-generator-agent)
7. [Agent 5: Data Intelligence Agent](#7-agent-5-data-intelligence-agent)
8. [Agent 6: Security Probe Agent](#8-agent-6-security-probe-agent)
9. [Source Code Analysis](#9-source-code-analysis)
10. [External AI Integration (Claude Code / Gemini CLI)](#10-external-ai-integration)
11. [MCP Server Integration](#11-mcp-server-integration)
12. [Argus Blueprint Format](#12-argus-blueprint-format)
13. [Prompt Caching & Cost Optimization](#13-prompt-caching--cost-optimization)

---

## 1. AI Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                    AI Agent Orchestrator                      │
│                                                             │
│  Coordinates all agents in sequence:                        │
│                                                             │
│  1. Explorer    → Understand the API landscape              │
│  2. Analyzer    → Discover field validations                │
│  3. Flow Agent  → Build business flow DAG                   │
│  4. Scenario    → Generate test scenarios                   │
│  5. Data Agent  → Generate intelligent test data            │
│  6. Security    → Generate security test scenarios          │
│                                                             │
│  Each agent:                                                │
│  ├── Receives structured input (API Blueprint + context)    │
│  ├── Builds a prompt using templates                        │
│  ├── Calls LLM with tool/function calling                   │
│  ├── Parses structured JSON output                          │
│  ├── Validates output with Zod schemas                      │
│  └── Returns typed result to orchestrator                   │
│                                                             │
└─────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│                     LLM Client Layer                         │
│                                                             │
│  Wraps Vercel AI SDK (`ai` package):                        │
│  ├── Multi-provider: Gemini, OpenAI, Claude, Ollama         │
│  ├── Structured output (JSON mode / tool calling)           │
│  ├── Streaming for long responses                           │
│  ├── Automatic retry on rate limits                         │
│  ├── Token usage tracking                                   │
│  └── Response caching                                       │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### Agent Pipeline Flow

```
Input (API spec / URL / code)
    │
    ▼
┌──────────┐     ┌──────────┐     ┌──────────┐
│ Explorer │────▶│ Analyzer │────▶│  Flow    │
│ Agent    │     │ Agent    │     │  Agent   │
│          │     │          │     │          │
│ Output:  │     │ Output:  │     │ Output:  │
│ Endpoint │     │ Field    │     │ Business │
│ List +   │     │ Validat- │     │ Flow DAG │
│ Schema   │     │ ions     │     │          │
└──────────┘     └──────────┘     └──────────┘
                                       │
    ┌──────────────────────────────────┘
    │
    ▼
┌──────────┐     ┌──────────┐     ┌──────────┐
│ Scenario │────▶│ Data     │────▶│ Security │
│ Generator│     │ Agent    │     │ Probe    │
│          │     │          │     │          │
│ Output:  │     │ Output:  │     │ Output:  │
│ Test     │     │ Test     │     │ Security │
│ Scenarios│     │ Data     │     │ Scenarios│
└──────────┘     └──────────┘     └──────────┘
                                       │
                                       ▼
                                  All scenarios
                                  saved to DB
                                  → Ready for
                                  Execution Engine
```

---

## 2. LLM Client Layer

### File: `packages/core/src/agents/llm-client.ts`

```typescript
// ═══════════════════════════════════════════════════════════
// LLM Client — Multi-provider wrapper using Vercel AI SDK
// ═══════════════════════════════════════════════════════════

import { generateObject, generateText, streamText } from 'ai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOllama } from 'ollama-ai-provider';
import { z } from 'zod';

interface LLMClientConfig {
  provider: 'gemini' | 'openai' | 'claude' | 'ollama';
  model: string;
  apiKey: string;
  baseUrl?: string;
  temperature?: number;      // Default: 0.1 (low for deterministic analysis)
  maxTokens?: number;        // Default: 8192
}

class LLMClient {
  private model: LanguageModel;
  private cache: PromptCache;
  private tokenTracker: TokenTracker;

  constructor(config: LLMClientConfig) {
    this.model = this.createModel(config);
    this.cache = new PromptCache();
    this.tokenTracker = new TokenTracker();
  }

  /**
   * Generate a structured JSON object from a prompt.
   * Uses Zod schema for type-safe output validation.
   */
  async generateStructured<T>(params: {
    system: string;
    prompt: string;
    schema: z.ZodType<T>;
    schemaName: string;
    cacheKey?: string;        // Optional cache key
    temperature?: number;
  }): Promise<T> {
    // Check cache first
    if (params.cacheKey) {
      const cached = this.cache.get(params.cacheKey);
      if (cached) return cached as T;
    }

    const result = await generateObject({
      model: this.model,
      system: params.system,
      prompt: params.prompt,
      schema: params.schema,
      schemaName: params.schemaName,
      temperature: params.temperature ?? 0.1,
    });

    // Track tokens
    this.tokenTracker.track(result.usage);

    // Cache result
    if (params.cacheKey) {
      this.cache.set(params.cacheKey, result.object);
    }

    return result.object;
  }

  /**
   * Generate free-form text (for summaries, descriptions).
   */
  async generateText(params: {
    system: string;
    prompt: string;
  }): Promise<string> {
    const result = await generateText({
      model: this.model,
      system: params.system,
      prompt: params.prompt,
      temperature: 0.3,
    });
    this.tokenTracker.track(result.usage);
    return result.text;
  }

  /**
   * Stream text for real-time UI updates.
   */
  async *streamText(params: {
    system: string;
    prompt: string;
  }): AsyncIterable<string> {
    const result = streamText({
      model: this.model,
      system: params.system,
      prompt: params.prompt,
    });
    for await (const chunk of result.textStream) {
      yield chunk;
    }
  }

  getTokenUsage(): TokenUsage {
    return this.tokenTracker.getTotal();
  }
}
```

### Provider Configuration Examples

```typescript
// Gemini (recommended — good balance of quality and cost)
{
  provider: 'gemini',
  model: 'gemini-2.5-flash',       // Fast, cheap, good for analysis
  apiKey: process.env.GEMINI_API_KEY!
}

// OpenAI
{
  provider: 'openai',
  model: 'gpt-4o-mini',            // Good quality, reasonable cost
  apiKey: process.env.OPENAI_API_KEY!
}

// Claude
{
  provider: 'claude',
  model: 'claude-sonnet-4-20250514', // Strong reasoning
  apiKey: process.env.ANTHROPIC_API_KEY!
}

// Ollama (local, free, offline)
{
  provider: 'ollama',
  model: 'llama3.1:8b',            // Runs locally
  baseUrl: 'http://localhost:11434'
}
```

---

## 3. Agent 1: Explorer Agent

### Purpose
Takes raw API input (spec, URL, etc.) and produces a clean, structured understanding of the API.

### File: `packages/core/src/agents/explorer-agent.ts`

### System Prompt

```typescript
// File: packages/core/src/agents/prompts/explorer.ts

export const EXPLORER_SYSTEM_PROMPT = `
You are Argus Explorer — an expert API analyst.

Your job is to analyze an API and produce a structured understanding of it.

Given information about an API (OpenAPI spec, endpoint list, or description), you must:

1. CLASSIFY the API domain (e-commerce, SaaS, social, banking, healthcare, CMS, etc.)
2. IDENTIFY all endpoints with their HTTP methods, parameters, and schemas
3. DETECT authentication requirements and patterns
4. MAP relationships between endpoints (which endpoints depend on others)
5. IDENTIFY the content type and response patterns

Rules:
- Be thorough — don't skip endpoints
- Be accurate — don't invent endpoints that aren't there
- Detect patterns — RESTful conventions, pagination, filtering
- Note authentication — which endpoints need auth, which don't
- Find dependencies — POST /orders depends on POST /auth/login for a token

Output must be valid JSON matching the provided schema exactly.
`;
```

### Input/Output

```typescript
// ═══ Explorer Agent Input ═══
interface ExplorerInput {
  // Raw data from ingestion layer
  endpoints: RawEndpoint[];        // Parsed from spec/crawl
  baseUrl: string;
  specMetadata?: {                 // If from OpenAPI spec
    title: string;
    version: string;
    description: string;
  };
  naturalLanguageHint?: string;    // If user described the API
}

interface RawEndpoint {
  path: string;
  method: HttpMethod;
  summary?: string;
  description?: string;
  tags?: string[];
  parameters?: RawParameter[];
  requestBody?: RawRequestBody;
  responses?: Record<string, RawResponse>;
  security?: any[];
}

// ═══ Explorer Agent Output ═══
const ExplorerOutputSchema = z.object({
  domain: z.enum([
    'ecommerce', 'saas', 'social', 'banking',
    'healthcare', 'cms', 'education', 'logistics', 'custom'
  ]),
  domainConfidence: z.number().min(0).max(1),
  
  authScheme: z.object({
    type: z.enum(['none', 'bearer', 'api_key', 'basic', 'oauth2', 'login_endpoint']),
    loginEndpointPath: z.string().nullable(),
    tokenResponsePath: z.string().nullable(),
    description: z.string(),
  }),
  
  endpoints: z.array(z.object({
    path: z.string(),
    method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
    summary: z.string(),
    tags: z.array(z.string()),
    authRequired: z.boolean(),
    purpose: z.string(),              // "Create new user account"
    dependsOn: z.array(z.string()),   // ["POST /auth/login"]
    successStatusCode: z.number(),
    isListEndpoint: z.boolean(),       // Returns array of items
    supportsPagination: z.boolean(),
    supportsFiltering: z.boolean(),
    supportsSorting: z.boolean(),
  })),
  
  endpointGroups: z.array(z.object({
    name: z.string(),                  // "Authentication", "Products", etc.
    tag: z.string(),
    endpointPaths: z.array(z.string()),
  })),
  
  suggestedFlows: z.array(z.object({
    name: z.string(),
    description: z.string(),
    steps: z.array(z.string()),       // ["POST /auth/register", "POST /auth/login", ...]
  })),
});
```

### Example Prompt Construction

```typescript
// File: packages/core/src/agents/explorer-agent.ts

class ExplorerAgent {
  async analyze(input: ExplorerInput): Promise<ExplorerOutput> {
    const prompt = this.buildPrompt(input);
    
    return this.llm.generateStructured({
      system: EXPLORER_SYSTEM_PROMPT,
      prompt,
      schema: ExplorerOutputSchema,
      schemaName: 'ExplorerOutput',
      cacheKey: `explorer:${hashInput(input)}`,
    });
  }

  private buildPrompt(input: ExplorerInput): string {
    return `
Analyze this API and produce a structured understanding.

Base URL: ${input.baseUrl}
${input.specMetadata ? `
API Title: ${input.specMetadata.title}
API Version: ${input.specMetadata.version}
Description: ${input.specMetadata.description}
` : ''}
${input.naturalLanguageHint ? `
User Description: ${input.naturalLanguageHint}
` : ''}

Endpoints found (${input.endpoints.length} total):

${input.endpoints.map(ep => `
${ep.method} ${ep.path}
  Summary: ${ep.summary || 'N/A'}
  Tags: ${ep.tags?.join(', ') || 'N/A'}
  Parameters: ${JSON.stringify(ep.parameters || [])}
  Request Body: ${JSON.stringify(ep.requestBody || null)}
  Responses: ${Object.keys(ep.responses || {}).join(', ')}
  Security: ${ep.security ? 'Required' : 'None'}
`).join('\n')}

Analyze the above API:
1. What domain is this API for?
2. What authentication scheme does it use?
3. For each endpoint: what does it do, does it need auth, what does it depend on?
4. Group the endpoints by feature area
5. Suggest logical business flows (ordered sequences of operations)
    `;
  }
}
```

---

## 4. Agent 2: Analyzer Agent

### Purpose
For each endpoint and each field, discovers all validation rules by:
1. Reading the spec constraints
2. AI-predicting likely validations based on field names/types
3. Actually PROBING the live API to verify

### System Prompt

```typescript
export const ANALYZER_SYSTEM_PROMPT = `
You are Argus Analyzer — an expert at discovering API validation rules.

Given an endpoint's fields and their types, you must predict ALL possible validation rules.

Think like a thorough QA engineer:
- Required fields: Which fields must be present?
- Type validation: What happens if you send a string instead of a number?
- Format validation: Is this an email? A UUID? A phone number?
- Length validation: What's the minimum and maximum length?
- Range validation: What's the minimum and maximum value for numbers?
- Pattern validation: Does this field have a specific format (regex)?
- Uniqueness: Must this value be unique (emails, usernames)?
- Foreign keys: Does this reference another entity?
- Enum validation: Is this limited to specific values?
- Business rules: Password must have uppercase + number, etc.

For each validation, predict:
- The HTTP status code the API would return when violated
- The likely error message
- How to test it (what payload to send)

IMPORTANT: Be comprehensive but realistic. Only predict validations that are
genuinely likely for the field type and name. Don't fabricate unlikely rules.
`;
```

### Input/Output

```typescript
// ═══ Analyzer Input ═══
interface AnalyzerInput {
  endpoint: {
    path: string;
    method: HttpMethod;
    summary: string;
  };
  fields: {
    name: string;
    location: FieldLocation;
    type: FieldType;
    format: FieldFormat | null;
    required: boolean;             // From spec
    description: string | null;
    example: any;
    specConstraints: {             // From spec
      minLength?: number;
      maxLength?: number;
      minimum?: number;
      maximum?: number;
      pattern?: string;
      enum?: string[];
    };
  }[];
  domain: DomainType;              // For context
  existingProbeResults?: ProbeResult[];  // If we've already probed
}

// ═══ Analyzer Output ═══
const AnalyzerOutputSchema = z.object({
  fields: z.array(z.object({
    fieldName: z.string(),
    predictedValidations: z.array(z.object({
      type: z.string(),             // "required", "minLength", etc.
      params: z.record(z.any()),
      expectedHttpStatus: z.number(),
      expectedErrorMessage: z.string(),
      confidence: z.number().min(0).max(1),
      testPayload: z.any(),        // What to send to test this
      description: z.string(),
    })),
  })),
});
```

### Probing Logic

```typescript
// File: packages/core/src/agents/analyzer-agent.ts

class AnalyzerAgent {
  /**
   * Full analysis: AI prediction + live probing + verification
   */
  async analyzeEndpoint(input: AnalyzerInput): Promise<AnalyzerOutput> {
    // Step 1: AI predicts validations
    const predictions = await this.predictValidations(input);
    
    // Step 2: Probe the live API to verify each prediction
    const verified = await this.probeAndVerify(input.endpoint, predictions);
    
    // Step 3: Discover additional validations from probe responses
    const discovered = await this.discoverFromProbes(input.endpoint, verified);
    
    return this.mergeResults(predictions, verified, discovered);
  }

  /**
   * Probing process for a single field's single validation:
   * 
   * Example: Testing "username is required" on POST /register
   * 
   * 1. Send request WITHOUT the field:
   *    POST /register { "email": "test@test.com", "password": "Test123!" }
   *    (username is missing)
   * 
   * 2. Check response:
   *    - If 400 with error message → validation EXISTS, extract error message
   *    - If 200/201 → validation does NOT exist
   *    - If 500 → server crash (also a finding!)
   * 
   * 3. Record the result:
   *    {
   *      type: "required",
   *      verified: true,
   *      errorHttpStatus: 400,
   *      errorMessage: "Username is required",
   *      errorCode: "VALIDATION_ERROR"
   *    }
   */
  private async probeSingleValidation(
    endpoint: EndpointInfo,
    field: FieldInfo,
    validation: PredictedValidation,
    validPayload: Record<string, any>,   // Known-good payload
    authToken: string | null
  ): Promise<ProbeResult> {
    
    // Build the probe payload by modifying the valid payload
    const probePayload = this.buildProbePayload(
      validPayload,
      field,
      validation
    );
    
    // Send the actual HTTP request
    const response = await this.httpClient.send({
      method: endpoint.method,
      url: endpoint.fullPath,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {}),
      },
      body: probePayload,
    });
    
    // Analyze the response
    return this.analyzeProbeResponse(response, validation);
  }

  /**
   * Builds a probe payload that intentionally violates one validation.
   */
  private buildProbePayload(
    validPayload: Record<string, any>,
    field: FieldInfo,
    validation: PredictedValidation
  ): Record<string, any> {
    const payload = { ...validPayload };
    
    switch (validation.type) {
      case 'required':
        // Remove the field entirely
        delete payload[field.name];
        break;
        
      case 'minLength':
        // Send a string shorter than minimum
        payload[field.name] = 'a'.repeat(Math.max(0, (validation.params.value || 1) - 1));
        break;
        
      case 'maxLength':
        // Send a string longer than maximum
        payload[field.name] = 'a'.repeat((validation.params.value || 50) + 10);
        break;
        
      case 'type':
        // Send wrong type (string instead of number, number instead of string)
        payload[field.name] = field.type === 'string' ? 12345 : 'not-a-number';
        break;
        
      case 'format':
        // Send invalid format
        if (validation.params.format === 'email') {
          payload[field.name] = 'not-an-email';
        } else if (validation.params.format === 'uuid') {
          payload[field.name] = 'not-a-uuid';
        } else if (validation.params.format === 'url') {
          payload[field.name] = 'not a url';
        }
        break;
        
      case 'unique':
        // Send a value that already exists (requires a previous successful request)
        // This is handled specially — we first create a record, then try to create another with same value
        payload[field.name] = validation.testPayload;
        break;
        
      case 'pattern':
        // Send a value that violates the regex pattern
        payload[field.name] = '!!!invalid!!!';
        break;
        
      case 'enum':
        // Send a value not in the allowed list
        payload[field.name] = '__INVALID_ENUM_VALUE__';
        break;
        
      case 'min':
        // Send a number below minimum
        payload[field.name] = (validation.params.value || 0) - 1;
        break;
        
      case 'max':
        // Send a number above maximum
        payload[field.name] = (validation.params.value || 100) + 1;
        break;
        
      case 'nonEmpty':
        // Send empty string
        payload[field.name] = '';
        break;
        
      default:
        // Use AI-suggested test payload
        payload[field.name] = validation.testPayload;
    }
    
    return payload;
  }
}
```

### Probing Sequence for `POST /register`

```
Step 1: Send a VALID request to establish baseline
  → POST /register { username: "probeuser_1", email: "probe1@test.com", password: "Test123!" }
  → Response: 201 { id: "usr_x", ... }
  → ✅ Baseline established. Capture valid response schema.

Step 2: Probe "username required"
  → POST /register { email: "probe2@test.com", password: "Test123!" }
  → Response: 400 { error: "Username is required" }
  → ✅ Validation confirmed: required, status 400, message "Username is required"

Step 3: Probe "username minLength"
  → POST /register { username: "ab", email: "probe3@test.com", password: "Test123!" }
  → Response: 400 { error: "Username must be at least 3 characters" }
  → ✅ Validation confirmed: minLength(3), status 400

Step 4: Probe "username maxLength"
  → POST /register { username: "a"×256, email: "probe4@test.com", password: "Test123!" }
  → Response: 400 { error: "Username cannot exceed 50 characters" }
  → ✅ Validation confirmed: maxLength(50), status 400

Step 5: Probe "username unique"
  → POST /register { username: "probeuser_1", email: "probe5@test.com", password: "Test123!" }
  → Response: 409 { error: "Username already exists" }
  → ✅ Validation confirmed: unique, status 409

Step 6: Probe "username pattern"
  → POST /register { username: "user name!@#", email: "probe6@test.com", password: "Test123!" }
  → Response: 400 { error: "Username can only contain letters, numbers, and underscores" }
  → ✅ Validation confirmed: pattern, status 400

Step 7: Probe "email required"
  → POST /register { username: "probeuser_7", password: "Test123!" }
  → Response: 400 { error: "Email is required" }
  → ✅ Validation confirmed

... (repeat for all fields × all predicted validations)

Step N: Probe "SQL injection in username" (security)
  → POST /register { username: "'; DROP TABLE users;--", email: "sqli@test.com", password: "Test123!" }
  → Response: 201 (!!!)
  → 🚨 FINDING: SQL injection payload accepted!

Step N+1: Probe "XSS in username"
  → POST /register { username: "<script>alert(1)</script>", ... }
  → Response: 201 (!!!)
  → 🚨 FINDING: XSS payload accepted!

Cleanup: Delete test-created users
  → DELETE /users/usr_x (if endpoint exists)
  → Or flag for manual cleanup
```

---

## 5. Agent 3: Flow Orchestrator Agent

### Purpose
Builds a Directed Acyclic Graph (DAG) of business flows — the logical order of operations.

### System Prompt

```typescript
export const FLOW_SYSTEM_PROMPT = `
You are Argus Flow Orchestrator — an expert at understanding business workflows.

Given a list of API endpoints and their purposes, you must:

1. IDENTIFY all logical business flows (sequences of operations)
2. ORDER the operations correctly (what must happen first)
3. MAP data dependencies (which endpoint's output feeds into another's input)
4. DETECT parallel opportunities (which operations can run simultaneously)

Common patterns by domain:

E-COMMERCE:
  Register → Login → Browse Products → View Product → Add to Cart → Checkout → View Orders

SAAS:
  Register → Verify Email → Login → Create Organization → Invite Members → Configure Settings

SOCIAL:
  Register → Login → Create Profile → Post Content → Comment → Like → Follow

BANKING:
  Register → KYC Verification → Login → List Accounts → Transfer → View Statement

For each flow step, specify:
- Which endpoint to call
- What data to extract from the response (outputCapture)
- What data from previous steps this step needs (inputMapping)
- The expected success status code

IMPORTANT: Be practical. Only suggest flows that make logical business sense.
Data mappings must use JSONPath notation for extraction.
`;
```

### Output Schema

```typescript
const FlowOutputSchema = z.object({
  flows: z.array(z.object({
    name: z.string(),
    description: z.string(),
    domain: z.string(),
    priority: z.number(),
    steps: z.array(z.object({
      order: z.number(),
      endpointMethod: z.string(),     // "POST"
      endpointPath: z.string(),       // "/auth/register"
      action: z.string(),             // "Register new user account"
      
      // Data to extract from this step's response
      outputCapture: z.record(z.string()),
      // Example: { "userId": "$.data.id", "token": "$.data.accessToken" }
      
      // Data from previous steps needed for this step's request
      inputMapping: z.record(z.string()),
      // Example: { "Authorization": "Bearer {{step:2.token}}" }
      // Example: { "body.productId": "{{step:4.firstProductId}}" }
      
      // Static body values for this step
      bodyOverrides: z.record(z.any()).nullable(),
      // Example: { "quantity": 1 }
      
      expectedStatus: z.number(),
      
      // Can this step run in parallel with others?
      canParallelWith: z.array(z.number()),  // step order numbers
    })),
  })),
  
  // Execution DAG (global dependency graph)
  dag: z.object({
    nodes: z.array(z.object({
      id: z.string(),                  // "POST:/auth/register"
      dependsOn: z.array(z.string()),  // []
    })),
  }),
});
```

### Example Generated Flow

```json
{
  "flows": [
    {
      "name": "Complete Purchase Flow",
      "description": "Full customer journey: register, login, browse, buy",
      "domain": "ecommerce",
      "priority": 1,
      "steps": [
        {
          "order": 1,
          "endpointMethod": "POST",
          "endpointPath": "/auth/register",
          "action": "Register new test user",
          "outputCapture": {
            "userId": "$.data.id",
            "userEmail": "$.data.email"
          },
          "inputMapping": {},
          "bodyOverrides": {
            "username": "{{generated:username}}",
            "email": "{{generated:email}}",
            "password": "ArgusTest123!"
          },
          "expectedStatus": 201,
          "canParallelWith": []
        },
        {
          "order": 2,
          "endpointMethod": "POST",
          "endpointPath": "/auth/login",
          "action": "Login with registered credentials",
          "outputCapture": {
            "token": "$.data.accessToken",
            "refreshToken": "$.data.refreshToken"
          },
          "inputMapping": {
            "body.email": "{{step:1.userEmail}}",
            "body.password": "ArgusTest123!"
          },
          "bodyOverrides": null,
          "expectedStatus": 200,
          "canParallelWith": []
        },
        {
          "order": 3,
          "endpointMethod": "GET",
          "endpointPath": "/products",
          "action": "Browse product catalog",
          "outputCapture": {
            "firstProductId": "$.data[0].id",
            "firstProductPrice": "$.data[0].price"
          },
          "inputMapping": {
            "header.Authorization": "Bearer {{step:2.token}}"
          },
          "bodyOverrides": null,
          "expectedStatus": 200,
          "canParallelWith": []
        },
        {
          "order": 4,
          "endpointMethod": "POST",
          "endpointPath": "/cart/items",
          "action": "Add first product to cart",
          "outputCapture": {
            "cartItemId": "$.data.id",
            "cartId": "$.data.cartId"
          },
          "inputMapping": {
            "header.Authorization": "Bearer {{step:2.token}}",
            "body.productId": "{{step:3.firstProductId}}"
          },
          "bodyOverrides": {
            "quantity": 1
          },
          "expectedStatus": 201,
          "canParallelWith": []
        },
        {
          "order": 5,
          "endpointMethod": "POST",
          "endpointPath": "/checkout",
          "action": "Complete checkout",
          "outputCapture": {
            "orderId": "$.data.orderId",
            "orderTotal": "$.data.total"
          },
          "inputMapping": {
            "header.Authorization": "Bearer {{step:2.token}}",
            "body.cartId": "{{step:4.cartId}}"
          },
          "bodyOverrides": {
            "paymentMethod": "cash_on_delivery",
            "shippingAddress": {
              "street": "123 Test St",
              "city": "Sanaa",
              "country": "YE"
            }
          },
          "expectedStatus": 201,
          "canParallelWith": []
        },
        {
          "order": 6,
          "endpointMethod": "GET",
          "endpointPath": "/orders/{{step:5.orderId}}",
          "action": "Verify order was created",
          "outputCapture": {
            "orderStatus": "$.data.status"
          },
          "inputMapping": {
            "header.Authorization": "Bearer {{step:2.token}}",
            "pathParam.id": "{{step:5.orderId}}"
          },
          "bodyOverrides": null,
          "expectedStatus": 200,
          "canParallelWith": []
        }
      ]
    }
  ]
}
```

---

## 6. Agent 4: Scenario Generator Agent

### Purpose
For each endpoint + its discovered validations, generates comprehensive test scenarios.

### System Prompt

```typescript
export const SCENARIO_SYSTEM_PROMPT = `
You are Argus Scenario Generator — an expert QA engineer.

Given an endpoint with its fields and discovered validations, generate ALL test scenarios.

Categories of tests to generate:

1. HAPPY PATH (category: "happy")
   - Valid request with all required fields → expected success
   - Valid request with all fields (required + optional) → expected success
   - Minimum valid request (only required fields) → expected success

2. VALIDATION TESTS (category: "validation")
   - For EACH field × EACH validation rule:
     - Missing required field → 400
     - Invalid type → 400
     - Invalid format → 400
     - Below minimum length → 400
     - Above maximum length → 400
     - Pattern violation → 400
     - Duplicate unique value → 409
     - Invalid enum value → 400
   - Multiple invalid fields → 400 (check if all errors reported)

3. EDGE CASES (category: "edge")
   - Empty string for string fields → check behavior
   - Null for each field → check behavior
   - Whitespace-only string → check behavior
   - Very long string (10,000 chars) → check behavior
   - Negative number for positive-only fields
   - Zero for quantity-like fields
   - Unicode characters (Arabic, Chinese, emoji)
   - Special characters in strings
   - Empty array for array fields
   - Empty object for object fields

4. AUTHENTICATION (category: "auth")
   - Request without auth token → 401
   - Request with expired token → 401
   - Request with invalid token → 401
   - Request with wrong user's token (BOLA) → 403

5. BUSINESS LOGIC (category: "business")
   - Cross-request validations (create then verify exists)
   - Delete then verify gone
   - Update then verify changed
   - Ordering logic (can't checkout empty cart)

For each scenario, specify:
- Exact request payload to send
- Exact expected status code
- Key assertions to check in response
- Dependencies (other scenarios that must run first)
- Priority (critical/high/medium/low)

Be thorough but practical. Avoid redundant tests.
`;
```

### Example Output (for POST /register)

```json
{
  "scenarios": [
    {
      "category": "happy",
      "priority": "critical",
      "name": "Successful registration with all required fields",
      "description": "Register with valid unique username, valid email, and strong password",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "body": {
          "username": "{{generated:username}}",
          "email": "{{generated:email}}",
          "password": "StrongPass123!"
        }
      },
      "expected": {
        "statusCode": 201,
        "bodyContains": { "success": true },
        "bodySchema": {
          "type": "object",
          "required": ["success", "data"],
          "properties": {
            "data": {
              "type": "object",
              "required": ["id", "username", "email"]
            }
          }
        }
      },
      "dependsOn": [],
      "producesState": {
        "registeredUserId": "$.data.id",
        "registeredEmail": "$.data.email",
        "registeredUsername": "$.data.username"
      },
      "tags": ["registration", "critical-path"]
    },
    {
      "category": "validation",
      "priority": "high",
      "name": "Register without username (required field)",
      "description": "Should return 400 when username is missing",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "body": {
          "email": "{{generated:email}}",
          "password": "StrongPass123!"
        }
      },
      "expected": {
        "statusCode": 400,
        "bodyContains": { "success": false }
      },
      "dependsOn": [],
      "producesState": {},
      "tags": ["validation", "required-field"]
    },
    {
      "category": "validation",
      "priority": "high",
      "name": "Register with duplicate username",
      "description": "Should return 409 when username already exists",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "body": {
          "username": "{{state:registeredUsername}}",
          "email": "{{generated:email}}",
          "password": "StrongPass123!"
        }
      },
      "expected": {
        "statusCode": 409
      },
      "dependsOn": ["successful-registration"],
      "requiresState": { "registeredUsername": true },
      "producesState": {},
      "tags": ["validation", "unique-constraint"]
    },
    {
      "category": "validation",
      "priority": "high",
      "name": "Register with username too short (< 3 chars)",
      "description": "Should return 400 when username is shorter than 3 characters",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "body": {
          "username": "ab",
          "email": "{{generated:email}}",
          "password": "StrongPass123!"
        }
      },
      "expected": {
        "statusCode": 400
      },
      "dependsOn": [],
      "tags": ["validation", "minLength"]
    },
    {
      "category": "edge",
      "priority": "medium",
      "name": "Register with empty string username",
      "description": "Should return 400 when username is empty string",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "body": {
          "username": "",
          "email": "{{generated:email}}",
          "password": "StrongPass123!"
        }
      },
      "expected": {
        "statusCode": 400
      },
      "dependsOn": [],
      "tags": ["edge-case", "empty-string"]
    },
    {
      "category": "edge",
      "priority": "medium",
      "name": "Register with Unicode username (Arabic)",
      "description": "Test Arabic characters in username field",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "body": {
          "username": "مستخدم_تجريبي",
          "email": "{{generated:email}}",
          "password": "StrongPass123!"
        }
      },
      "expected": {
        "statusCode": 400
      },
      "dependsOn": [],
      "tags": ["edge-case", "unicode", "i18n"]
    },
    {
      "category": "security",
      "priority": "critical",
      "name": "SQL injection in username",
      "description": "Username field should reject SQL injection payloads",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "body": {
          "username": "'; DROP TABLE users; --",
          "email": "{{generated:email}}",
          "password": "StrongPass123!"
        }
      },
      "expected": {
        "statusCode": 400
      },
      "dependsOn": [],
      "tags": ["security", "sql-injection", "owasp"]
    },
    {
      "category": "security",
      "priority": "critical",
      "name": "XSS payload in username",
      "description": "Username field should sanitize XSS payloads",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "body": {
          "username": "<script>alert('xss')</script>",
          "email": "{{generated:email}}",
          "password": "StrongPass123!"
        }
      },
      "expected": {
        "statusCode": 400
      },
      "dependsOn": [],
      "tags": ["security", "xss", "owasp"]
    },
    {
      "category": "security",
      "priority": "high",
      "name": "Mass assignment — inject admin role",
      "description": "Should not accept unauthorized fields like role or isAdmin",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "body": {
          "username": "{{generated:username}}",
          "email": "{{generated:email}}",
          "password": "StrongPass123!",
          "role": "admin",
          "isAdmin": true,
          "isVerified": true
        }
      },
      "expected": {
        "statusCode": 201,
        "bodyNotContains": ["admin"]
      },
      "dependsOn": [],
      "tags": ["security", "mass-assignment", "owasp"]
    },
    {
      "category": "auth",
      "priority": "medium",
      "name": "Register endpoint should not require authentication",
      "description": "POST /register should be publicly accessible",
      "request": {
        "method": "POST",
        "path": "/api/auth/register",
        "headers": {},
        "body": {
          "username": "{{generated:username}}",
          "email": "{{generated:email}}",
          "password": "StrongPass123!"
        }
      },
      "expected": {
        "statusCode": 201
      },
      "dependsOn": [],
      "tags": ["auth", "public-endpoint"]
    }
  ]
}
```

---

## 7. Agent 5: Data Intelligence Agent

### Purpose
Generates realistic, contextual test data instead of "test123" garbage.

### System Prompt

```typescript
export const DATA_AGENT_SYSTEM_PROMPT = `
You are Argus Data Agent — an expert at generating realistic test data.

Given a list of fields with their types and constraints, generate realistic test data
that would look like real-world usage.

Rules:
- Names should look real: "Ahmed Al-Sanani", not "Test User 1"
- Emails should be unique per test run: use a unique suffix
- Phones should match locale format
- Addresses should be realistic for the specified locale
- Prices should be realistic for the domain
- Dates should be valid and contextually appropriate
- Generated data must PASS all known validations

Output a data factory configuration that can generate unlimited unique instances.
`;
```

### Data Generation Strategies

```typescript
// File: packages/core/src/engine/data-factory.ts

class DataFactory {
  /**
   * Generates a value for a field based on its type, format, and constraints.
   * Uses a combination of:
   * 1. Deterministic generation (seed-based for repeatable runs)
   * 2. AI-suggested realistic values
   * 3. Constraint-aware generation (respects min/max/pattern/unique)
   */
  
  generate(field: Field, context: GenerationContext): any {
    // Add unique suffix to ensure uniqueness across runs
    const suffix = context.seed 
      ? deterministicSuffix(context.seed, context.index)
      : randomSuffix();
    
    switch (field.format || field.type) {
      case 'email':
        return `argus_${suffix}@argus-test.com`;
        
      case 'username':
        return `testuser_${suffix}`;
        
      case 'password':
        return 'ArgusTest123!';  // Meets common password requirements
        
      case 'phone':
        return context.locale === 'ar' 
          ? `+9677${randomDigits(8)}` 
          : `+1${randomDigits(10)}`;
        
      case 'string':
        if (field.name.includes('name')) {
          return pickRandom(REALISTIC_NAMES[context.locale]);
        }
        if (field.name.includes('address') || field.name.includes('street')) {
          return pickRandom(REALISTIC_ADDRESSES[context.locale]);
        }
        return `test_${suffix}`;
        
      case 'number':
      case 'integer':
        const min = field.minimum ?? 1;
        const max = field.maximum ?? 1000;
        return randomInt(min, max);
        
      case 'boolean':
        return true;
        
      case 'date':
        return new Date().toISOString().split('T')[0];
        
      case 'date-time':
        return new Date().toISOString();
        
      case 'uuid':
        return crypto.randomUUID();
        
      case 'url':
        return `https://example.com/${suffix}`;
        
      default:
        return `test_${suffix}`;
    }
  }
}
```

---

## 8. Agent 6: Security Probe Agent

### Purpose
Generates security-focused test scenarios targeting OWASP API Top 10.

### Security Test Categories

```typescript
// File: packages/core/src/agents/security-agent.ts

const SECURITY_TESTS = {
  // ═══ 1. BOLA (Broken Object Level Authorization) ═══
  bola: {
    description: "Access another user's resources by changing IDs",
    tests: [
      {
        name: "Access other user's profile",
        // Login as User A, try to GET /users/{UserB_ID}
        technique: "Change resource ID in URL to another user's ID",
      },
      {
        name: "Modify other user's data",
        // Login as User A, try to PUT /users/{UserB_ID}
        technique: "Change resource ID in URL for write operations",
      },
      {
        name: "IDOR enumeration",
        // Try sequential IDs: /users/1, /users/2, /users/3
        technique: "Enumerate sequential or predictable IDs",
      },
    ],
  },

  // ═══ 2. Broken Authentication ═══
  brokenAuth: {
    description: "Authentication bypass and weakness testing",
    tests: [
      { name: "No auth token", technique: "Send request without Authorization header" },
      { name: "Empty auth token", technique: "Send Authorization: Bearer " },
      { name: "Malformed token", technique: "Send Authorization: Bearer invalid_token" },
      { name: "Expired token", technique: "Send a known expired JWT" },
      { name: "Token from different API", technique: "Send a valid JWT from another service" },
      { name: "Brute force login", technique: "Send 100+ login attempts rapidly" },
    ],
  },

  // ═══ 3. Injection ═══
  injection: {
    description: "SQL, NoSQL, Command injection attacks",
    payloads: {
      sql: [
        "' OR '1'='1",
        "'; DROP TABLE users; --",
        "1' UNION SELECT * FROM users--",
        "admin'--",
        "1; UPDATE users SET role='admin' WHERE id=1--",
      ],
      nosql: [
        '{"$gt":""}',
        '{"$ne":""}',
        '{"$regex":".*"}',
      ],
      xss: [
        '<script>alert("XSS")</script>',
        '"><img src=x onerror=alert(1)>',
        "javascript:alert('XSS')",
        '<svg onload=alert(1)>',
      ],
      commandInjection: [
        '; ls -la',
        '| cat /etc/passwd',
        '$(whoami)',
        '`id`',
      ],
    },
  },

  // ═══ 4. Mass Assignment ═══
  massAssignment: {
    description: "Inject unauthorized fields to escalate privileges",
    extraFields: [
      { "role": "admin" },
      { "isAdmin": true },
      { "isVerified": true },
      { "permissions": ["*"] },
      { "accountType": "premium" },
      { "balance": 999999 },
      { "discount": 100 },
    ],
  },

  // ═══ 5. Rate Limiting ═══
  rateLimiting: {
    description: "Test if API enforces rate limits",
    tests: [
      { name: "Burst 50 requests", count: 50, intervalMs: 0 },
      { name: "Burst 100 requests", count: 100, intervalMs: 0 },
      { name: "Login brute force", endpoint: "/auth/login", count: 20, intervalMs: 100 },
    ],
  },

  // ═══ 6. Excessive Data Exposure ═══
  dataExposure: {
    description: "Check if API returns sensitive data it shouldn't",
    sensitiveFields: [
      "password", "passwordHash", "password_hash",
      "secret", "apiKey", "api_key",
      "token", "refreshToken", "sessionId",
      "ssn", "socialSecurityNumber",
      "creditCard", "cardNumber", "cvv",
      "internalId", "debug", "stackTrace",
    ],
  },
};
```

---

## 9. Source Code Analysis

### Purpose
Analyze the target project's source code to extract precise API definitions, validation rules, and business logic.

### Supported Frameworks

```
┌─────────────────────────────────────────────────────────────┐
│                   Source Code Analyzers                       │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  Framework         │ What We Extract                        │
│  ──────────────────┼────────────────────────────────────    │
│  Express.js        │ app.get/post/put routes, middleware    │
│  NestJS            │ @Controller, @Get/@Post decorators     │
│  FastAPI (Python)  │ @app.get/post, Pydantic models        │
│  ASP.NET           │ [ApiController], [HttpGet] attributes  │
│  Django REST       │ ViewSet, Serializer, URL patterns      │
│  Spring Boot       │ @RestController, @RequestMapping       │
│                                                             │
│  For ALL frameworks:                                        │
│  ├── Route paths and HTTP methods                          │
│  ├── Request/Response DTOs/models                          │
│  ├── Validation decorators/attributes                      │
│  ├── Authentication middleware/decorators                  │
│  ├── Database model constraints (unique, required, FK)     │
│  └── Business logic rules                                  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

### Express.js Analyzer Example

```typescript
// File: packages/core/src/ingestion/code-analyzers/express.ts

class ExpressAnalyzer implements CodeAnalyzer {
  /**
   * Analyzes an Express.js project to extract API definitions.
   * 
   * Looks for patterns like:
   *   router.post('/register', validate(registerSchema), authController.register)
   *   app.get('/products', auth, productController.list)
   * 
   * Also reads:
   *   - Joi/Zod/Yup validation schemas
   *   - Mongoose/Sequelize/Prisma models
   *   - Middleware chains
   */
  
  async analyze(projectPath: string): Promise<CodeAnalysisResult> {
    // 1. Find all route files
    const routeFiles = await this.findRouteFiles(projectPath);
    // Looks for: routes/, controllers/, app.js, server.js, index.js
    
    // 2. Parse route definitions
    const routes = await this.parseRoutes(routeFiles);
    // Regex + AST parsing for router.get(), app.post(), etc.
    
    // 3. Find validation schemas
    const schemas = await this.findValidationSchemas(projectPath);
    // Looks for: Joi.object(), z.object(), yup.object()
    
    // 4. Find database models
    const models = await this.findDatabaseModels(projectPath);
    // Looks for: mongoose.Schema(), Prisma schema, Sequelize models
    
    // 5. Map validations to routes
    const mappedRoutes = this.mapValidationsToRoutes(routes, schemas, models);
    
    return {
      endpoints: mappedRoutes,
      models: models,
      validationSchemas: schemas,
    };
  }
}
```

### ASP.NET Analyzer Example

```typescript
// File: packages/core/src/ingestion/code-analyzers/aspnet.ts

class AspNetAnalyzer implements CodeAnalyzer {
  /**
   * Analyzes an ASP.NET Core project.
   * 
   * Looks for:
   *   [ApiController]
   *   [Route("api/[controller]")]
   *   public class UsersController : ControllerBase
   *   {
   *       [HttpPost("register")]
   *       public async Task<IActionResult> Register([FromBody] RegisterDto dto)
   *   }
   * 
   * Also reads:
   *   - FluentValidation validators
   *   - Data annotation attributes ([Required], [MaxLength], etc.)
   *   - Entity Framework models (unique indexes, FK constraints)
   */
  
  async analyze(projectPath: string): Promise<CodeAnalysisResult> {
    // 1. Find Controller files
    const controllers = await glob(`${projectPath}/**/*Controller.cs`);
    
    // 2. Parse controller attributes and action methods
    // Regex patterns for C# attributes:
    //   [HttpGet("{id}")]
    //   [HttpPost]
    //   [Authorize(Roles = "Admin")]
    //   [FromBody] RegisterDto
    
    // 3. Find DTO/Model files
    const dtos = await glob(`${projectPath}/**/*Dto.cs`);
    const models = await glob(`${projectPath}/**/Models/**/*.cs`);
    
    // 4. Parse Data Annotations
    // [Required]
    // [MaxLength(50)]
    // [EmailAddress]
    // [RegularExpression(@"^[a-zA-Z0-9]+$")]
    // [Range(1, 9999)]
    
    // 5. Parse FluentValidation rules
    // RuleFor(x => x.Username).NotEmpty().MaximumLength(50);
    
    // 6. Parse EF Core model configurations
    // HasIndex(e => e.Email).IsUnique();
    // IsRequired();
    // HasMaxLength(100);
    
    return { endpoints, models, validationSchemas };
  }
}
```

---

## 10. External AI Integration

### How to Get Claude Code / Gemini CLI / Any AI to Generate an Argus Blueprint

This is the key feature: you can use ANY AI coding assistant to analyze a codebase and produce an Argus Blueprint that Argus can directly import.

### Method 1: Prompt Template (Copy-Paste into Any AI)

```markdown
# Argus API Blueprint Extraction Prompt

Analyze the codebase in this project and extract a complete Argus Blueprint JSON.

For EVERY API endpoint in this project, extract:

1. **Route Information:**
   - HTTP method (GET, POST, PUT, PATCH, DELETE)
   - Full path (e.g., "/api/v1/auth/register")
   - Operation summary
   - Tags/groups

2. **Authentication:**
   - Is auth required? (true/false)
   - What type? (bearer, api_key, basic, oauth2)
   - Which middleware/decorator enforces it?

3. **Request Fields (for each field in the request body, query, path, headers):**
   - Field name and location (body/query/path/header)
   - Data type (string, number, integer, boolean, array, object)
   - Format (email, uuid, date, phone, url, etc.)
   - Required or optional
   - Validation rules with EXACT constraints:
     - minLength / maxLength
     - minimum / maximum
     - regex pattern
     - enum allowed values
     - unique constraint
     - foreign key reference
     - custom business rules
   - Error messages (from validation framework)

4. **Response Schema:**
   - Success status code
   - Response body structure (JSON schema)

5. **Database Constraints (from ORM/models):**
   - Unique indexes
   - Required/NOT NULL columns
   - Foreign key relationships
   - Default values

Output the result as JSON in this exact format:

```json
{
  "argusVersion": "1.0",
  "generatedBy": "claude-code",
  "generatedAt": "ISO-8601-timestamp",
  "project": {
    "name": "Project Name",
    "description": "Project description",
    "framework": "express|nestjs|fastapi|aspnet|django",
    "language": "typescript|javascript|python|csharp|java",
    "baseUrl": "inferred or from config"
  },
  "auth": {
    "type": "bearer|api_key|basic|oauth2|login_endpoint",
    "loginEndpoint": {
      "path": "/auth/login",
      "method": "POST",
      "bodyFields": ["email", "password"],
      "tokenResponsePath": "$.data.token"
    }
  },
  "endpoints": [
    {
      "path": "/api/auth/register",
      "method": "POST",
      "summary": "Register new user",
      "tags": ["auth"],
      "authRequired": false,
      "contentType": "application/json",
      "successStatusCode": 201,
      "fields": [
        {
          "name": "username",
          "location": "body",
          "type": "string",
          "required": true,
          "validations": [
            { "type": "required", "errorMessage": "Username is required" },
            { "type": "minLength", "value": 3 },
            { "type": "maxLength", "value": 50 },
            { "type": "pattern", "regex": "^[a-zA-Z0-9_]+$" },
            { "type": "unique", "errorMessage": "Username already exists" }
          ]
        },
        {
          "name": "email",
          "location": "body",
          "type": "string",
          "format": "email",
          "required": true,
          "validations": [
            { "type": "required" },
            { "type": "format", "format": "email" },
            { "type": "unique" }
          ]
        }
      ],
      "responseSchema": {
        "type": "object",
        "properties": {
          "success": { "type": "boolean" },
          "data": {
            "type": "object",
            "properties": {
              "id": { "type": "string" },
              "username": { "type": "string" },
              "email": { "type": "string" }
            }
          }
        }
      }
    }
  ],
  "businessFlows": [
    {
      "name": "User Registration & Login",
      "steps": [
        { "method": "POST", "path": "/auth/register" },
        { "method": "POST", "path": "/auth/login" },
        { "method": "GET", "path": "/users/me" }
      ]
    }
  ]
}
```

IMPORTANT:
- Extract from ACTUAL CODE, not documentation
- Include ALL endpoints, not just common ones
- Extract EXACT validation rules from validators/decorators/attributes
- Include database constraints (unique indexes, FK)
- Don't fabricate validations — only include what's actually in the code
```

### Method 2: Argus CLI Export Command

```bash
# Point Argus at a codebase to auto-analyze
argus import --source code --path /path/to/project --framework express

# Or specify the framework explicitly
argus import --source code --path /path/to/project --framework aspnet

# Output the blueprint without creating a project
argus blueprint --path /path/to/project --output blueprint.json
```

### Method 3: MCP Tool Call (for AI agents)

Any AI agent with MCP can call Argus tools directly:

```json
{
  "tool": "argus_analyze_codebase",
  "arguments": {
    "projectPath": "/path/to/project",
    "framework": "express",
    "outputFormat": "blueprint"
  }
}
```

---

## 11. MCP Server Integration

### File: `packages/mcp/src/index.ts`

Argus exposes an MCP server so AI coding assistants can use it programmatically.

### Available MCP Tools

```typescript
// ═══════════════════════════════════════════
// Argus MCP Server Tools
// ═══════════════════════════════════════════

const tools = {
  // ── Project Management ──
  argus_create_project: {
    description: "Create a new Argus API testing project",
    parameters: {
      name: { type: "string", description: "Project name" },
      baseUrl: { type: "string", description: "Target API base URL" },
      sourceType: { type: "string", enum: ["url", "openapi", "postman", "code", "blueprint"] },
      sourceValue: { type: "string", description: "URL to spec, file path, or blueprint JSON" },
    },
  },

  argus_import_blueprint: {
    description: "Import an Argus Blueprint JSON into a project",
    parameters: {
      projectId: { type: "string" },
      blueprint: { type: "object", description: "Argus Blueprint JSON" },
    },
  },

  // ── Scanning & Analysis ──
  argus_scan_api: {
    description: "Discover endpoints in a target API",
    parameters: {
      projectId: { type: "string" },
    },
  },

  argus_analyze_api: {
    description: "Run AI analysis to discover validations and generate test scenarios",
    parameters: {
      projectId: { type: "string" },
    },
  },

  argus_analyze_codebase: {
    description: "Analyze source code to extract API definitions and validations",
    parameters: {
      projectPath: { type: "string", description: "Path to the project source code" },
      framework: { type: "string", enum: ["express", "nestjs", "fastapi", "aspnet", "django"] },
    },
  },

  // ── Testing ──
  argus_run_tests: {
    description: "Run all test scenarios for a project",
    parameters: {
      projectId: { type: "string" },
      scope: { type: "string", enum: ["full", "endpoint", "flow", "category"], default: "full" },
      scopeTargetId: { type: "string", description: "Target ID for scoped runs" },
    },
  },

  argus_run_single_test: {
    description: "Run a single test scenario",
    parameters: {
      projectId: { type: "string" },
      scenarioId: { type: "string" },
    },
  },

  // ── Results & Reports ──
  argus_get_results: {
    description: "Get test results for a run",
    parameters: {
      runId: { type: "string" },
      status: { type: "string", enum: ["passed", "failed", "all"], default: "all" },
    },
  },

  argus_get_report: {
    description: "Get a generated test report",
    parameters: {
      runId: { type: "string" },
      format: { type: "string", enum: ["json", "markdown", "html"], default: "json" },
    },
  },

  // ── Manual Testing ──
  argus_send_request: {
    description: "Send a manual HTTP request through Argus",
    parameters: {
      method: { type: "string" },
      url: { type: "string" },
      headers: { type: "object" },
      body: { type: "object" },
    },
  },
};
```

### Usage from Claude Code

```
Human: "Test the API at https://api.mystore.com using Argus"

Claude Code:
1. Calls argus_create_project({ name: "MyStore", baseUrl: "https://api.mystore.com" })
2. Calls argus_scan_api({ projectId: "prj_abc" })
3. Calls argus_analyze_api({ projectId: "prj_abc" })
4. Calls argus_run_tests({ projectId: "prj_abc" })
5. Calls argus_get_report({ runId: "run_xyz", format: "markdown" })
6. Presents the report to the user
```

### Usage from Gemini CLI / Antigravity

```
Human: "Analyze my Express project and test its API"

Antigravity:
1. Calls argus_analyze_codebase({ projectPath: "/home/user/myproject", framework: "express" })
   → Returns blueprint JSON
2. Calls argus_create_project({ name: "MyProject", baseUrl: "http://localhost:3000" })
3. Calls argus_import_blueprint({ projectId: "prj_abc", blueprint: {...} })
4. Calls argus_run_tests({ projectId: "prj_abc" })
5. Calls argus_get_report({ runId: "run_xyz" })
```

---

## 12. Argus Blueprint Format

The universal interchange format for API definitions.

```typescript
interface ArgusBlueprint {
  // ═══ Metadata ═══
  argusVersion: "1.0";
  generatedBy: string;           // "claude-code", "argus-scanner", "manual"
  generatedAt: string;           // ISO 8601
  
  // ═══ Project ═══
  project: {
    name: string;
    description: string;
    framework?: string;          // "express", "nestjs", "aspnet", etc.
    language?: string;           // "typescript", "python", "csharp", etc.
    baseUrl: string;
  };
  
  // ═══ Authentication ═══
  auth: {
    type: AuthType;
    loginEndpoint?: {
      path: string;
      method: HttpMethod;
      bodyFields: string[];
      tokenResponsePath: string;
      tokenHeader?: string;
      tokenPrefix?: string;
    };
    apiKeyHeader?: string;
    apiKeyValue?: string;
  };
  
  // ═══ Endpoints ═══
  endpoints: BlueprintEndpoint[];
  
  // ═══ Business Flows ═══
  businessFlows?: BlueprintFlow[];
  
  // ═══ Database Schema (optional) ═══
  databaseSchema?: {
    tables: {
      name: string;
      columns: {
        name: string;
        type: string;
        nullable: boolean;
        unique: boolean;
        primaryKey: boolean;
        foreignKey?: { table: string; column: string };
        defaultValue?: any;
      }[];
    }[];
  };
}

interface BlueprintEndpoint {
  path: string;
  method: HttpMethod;
  summary: string;
  tags: string[];
  authRequired: boolean;
  contentType: string;
  successStatusCode: number;
  fields: BlueprintField[];
  responseSchema?: JSONSchema;
}

interface BlueprintField {
  name: string;
  location: FieldLocation;
  type: FieldType;
  format?: FieldFormat;
  required: boolean;
  validations: {
    type: string;
    value?: any;
    regex?: string;
    format?: string;
    values?: string[];
    errorMessage?: string;
    errorCode?: string;
    errorHttpStatus?: number;
  }[];
  description?: string;
  example?: any;
}

interface BlueprintFlow {
  name: string;
  description?: string;
  steps: {
    method: HttpMethod;
    path: string;
    action?: string;
  }[];
}
```

---

## 13. Prompt Caching & Cost Optimization

### Cost Estimation

```
Per project analysis (assuming ~20 endpoints, ~100 fields):

Agent           │ Calls │ Input Tokens │ Output Tokens │ Est. Cost (Gemini Flash)
────────────────┼───────┼──────────────┼───────────────┼────────────────────────
Explorer        │   1   │    2,000     │     1,500     │  ~$0.001
Analyzer        │  20   │   40,000     │    30,000     │  ~$0.015
Flow Agent      │   1   │    3,000     │     2,000     │  ~$0.001
Scenario Gen    │  20   │   60,000     │    80,000     │  ~$0.030
Data Agent      │   1   │    2,000     │     3,000     │  ~$0.001
Security Agent  │  20   │   30,000     │    40,000     │  ~$0.015
Report Summary  │   1   │    5,000     │     2,000     │  ~$0.002
────────────────┼───────┼──────────────┼───────────────┼────────────────────────
TOTAL           │  64   │  142,000     │   158,500     │  ~$0.065
```

### Caching Strategy

```typescript
class PromptCache {
  /**
   * Caching strategy to minimize LLM costs:
   * 
   * 1. ANALYSIS CACHE (long-lived, 24h TTL)
   *    - Explorer output: Cached per project + spec hash
   *    - Analyzer output: Cached per endpoint + field hash
   *    - Flow output: Cached per project + endpoint list hash
   *    
   * 2. SCENARIO CACHE (medium-lived, 4h TTL)
   *    - Generated scenarios: Cached per endpoint + validation hash
   *    - Only regenerated when validations change
   *    
   * 3. NO CACHE (always fresh)
   *    - Security agent (should always use latest payloads)
   *    - Report summary (must reflect latest run data)
   *    - Probe results (actual HTTP responses)
   */
  
  private store: Map<string, { data: any; expiresAt: number }>;
  
  get(key: string): any | null {
    const entry = this.store.get(key);
    if (!entry || Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.data;
  }
  
  set(key: string, data: any, ttlMs: number = 86400000): void {
    this.store.set(key, { data, expiresAt: Date.now() + ttlMs });
  }
}
```

---

*Created: 2026-11-19*
*Author: Sora*

