# Argus — Master Plan & Architecture

> **Argus Panoptes** — العملاق اليوناني ذو المئة عين.
> AI-Driven API Testing Platform — يشوف كل endpoint، كل validation، كل سيناريو.

---

## Table of Contents

1. [Vision & Core Concept](#1-vision--core-concept)
2. [System Architecture](#2-system-architecture)
3. [Technology Stack](#3-technology-stack)
4. [Monorepo Structure — Every File](#4-monorepo-structure)
5. [Package Details](#5-package-details)
6. [Configuration & Environment](#6-configuration--environment)
7. [Deployment](#7-deployment)
8. [Implementation Roadmap](#8-implementation-roadmap)

> [!NOTE]
> This is the master plan. For detailed specifications, see:
> - [02-DOMAINS.md](./02-DOMAINS.md) — All domain models, every entity, every field
> - [03-ARGUS-API.md](./03-ARGUS-API.md) — Argus's own REST API specification
> - [04-AI-INTEGRATION.md](./04-AI-INTEGRATION.md) — AI agents, prompts, LLM integration, code analysis
> - [05-UI-SPEC.md](./05-UI-SPEC.md) — Web UI specification, every page, every component
> - [06-TESTING-PIPELINE.md](./06-TESTING-PIPELINE.md) — How the testing engine works step-by-step

---

## 1. Vision & Core Concept

### 1.1 What Is Argus?

Argus is an **AI-powered API testing platform** that:

1. **Discovers** every endpoint in a target API (from URL, OpenAPI spec, Postman collection, or source code)
2. **Analyzes** every field in every endpoint — extracts all validation rules by actually probing the API
3. **Orchestrates** test execution in business-logical order (Register → Login → Browse → Cart → Checkout)
4. **Generates** comprehensive test scenarios covering happy paths, edge cases, security, and business logic
5. **Executes** all tests against the REAL API with REAL data (no mocks)
6. **Reports** results with detailed coverage matrices, health scores, and actionable bug reports

### 1.2 What Makes Argus Different?

```
Traditional tools:  "Here's my spec, generate some tests"
Argus:              "Here's my URL, understand everything, test everything, report everything"
```

| Capability | Postman | Swagger | Kusho AI | TestSprite | **Argus** |
|---|---|---|---|---|---|
| No-code testing | ❌ | ❌ | ✅ | ✅ | ✅ |
| Real data testing | Manual | ❌ | ❌ | Sandbox | **✅ Live** |
| Business flow orchestration | ❌ | ❌ | Partial | ❌ | **✅ DAG** |
| Auto endpoint discovery | ❌ | ❌ | ❌ | Partial | **✅ Multi-source** |
| Live validation mining | ❌ | ❌ | From spec | ❌ | **✅ Probing** |
| Security scanning (OWASP) | ❌ | ❌ | ❌ | ❌ | **✅ Built-in** |
| Source code analysis | ❌ | ❌ | ❌ | ✅ | **✅ Multi-framework** |
| AI agent integration (MCP) | ❌ | ❌ | ❌ | MCP | **✅ Full MCP** |
| Web UI + Manual testing | ✅ | ✅ | Dashboard | ❌ | **✅ Full UI** |
| Domain-aware intelligence | ❌ | ❌ | ❌ | ❌ | **✅ 6 domains** |

### 1.3 Input Methods (How You Feed Argus)

```
┌─────────────────────────────────────────────────────────────┐
│                    Argus Input Methods                       │
├─────────────────────────────────────────────────────────────┤
│                                                             │
│  Method 1: Base URL only                                    │
│  ─────────────────────                                      │
│  Input:  https://api.mystore.com                            │
│  Argus:  Crawls, discovers, probes, tests                   │
│                                                             │
│  Method 2: OpenAPI / Swagger spec                           │
│  ────────────────────────────────                           │
│  Input:  https://api.mystore.com/swagger.json               │
│  Argus:  Parses spec + enhances with live probing           │
│                                                             │
│  Method 3: Postman Collection                               │
│  ────────────────────────────                               │
│  Input:  collection.json (exported from Postman)            │
│  Argus:  Imports endpoints + variables + examples           │
│                                                             │
│  Method 4: Source Code Analysis                             │
│  ───────────────────────────                                │
│  Input:  /path/to/project (or git URL)                      │
│  Argus:  Parses routes, controllers, validators             │
│  Supports: Express, NestJS, FastAPI, ASP.NET, Django REST   │
│                                                             │
│  Method 5: AI Agent Blueprint                               │
│  ────────────────────────────                               │
│  Input:  Argus Blueprint JSON (from Claude Code / AI)       │
│  Argus:  Direct import of pre-analyzed API structure         │
│                                                             │
│  Method 6: Natural Language Description                     │
│  ──────────────────────────────────────                     │
│  Input:  "E-commerce API with auth, products, cart, orders" │
│  Argus:  AI generates expected structure + probes to verify  │
│                                                             │
└─────────────────────────────────────────────────────────────┘
```

---

## 2. System Architecture

### 2.1 High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           Argus Platform                                │
│                                                                         │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────┐  ┌────────────┐  │
│  │  Web UI      │  │  CLI Client  │  │  MCP Server  │  │  REST API  │  │
│  │  (Next.js)   │  │  (Commander) │  │  (for AI     │  │  (for      │  │
│  │              │  │              │  │   agents)    │  │   ext.)    │  │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘  └─────┬──────┘  │
│         │                 │                 │                │          │
│         └────────┬────────┴────────┬────────┘                │          │
│                  │                 │                          │          │
│                  ▼                 ▼                          │          │
│  ┌──────────────────────────────────────────────────────┐    │          │
│  │               API Server (Express/Fastify)            │◄───┘          │
│  │                                                      │               │
│  │  Routes:                                             │               │
│  │  ├── /api/projects     — Project management          │               │
│  │  ├── /api/endpoints    — Endpoint operations         │               │
│  │  ├── /api/scenarios    — Test scenario management    │               │
│  │  ├── /api/runs         — Test execution              │               │
│  │  ├── /api/reports      — Report generation           │               │
│  │  ├── /api/manual       — Manual request sender       │               │
│  │  └── /api/settings     — Configuration               │               │
│  └──────────────────────┬───────────────────────────────┘               │
│                         │                                               │
│                         ▼                                               │
│  ┌──────────────────────────────────────────────────────────────────┐   │
│  │                        Core Engine                                │   │
│  │                                                                  │   │
│  │  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌───────────┐  │   │
│  │  │ Ingestion  │  │  AI Agent  │  │ Execution  │  │ Reporting │  │   │
│  │  │ Layer      │  │  Layer     │  │ Engine     │  │ Engine    │  │   │
│  │  │            │  │            │  │            │  │           │  │   │
│  │  │ •URL Crawl │  │ •Analyzer  │  │ •State     │  │ •HTML     │  │   │
│  │  │ •OpenAPI   │  │ •Planner   │  │  Machine   │  │ •JSON     │  │   │
│  │  │ •Postman   │  │ •Generator │  │ •HTTP      │  │ •Markdown │  │   │
│  │  │ •Code Scan │  │ •Security  │  │  Client    │  │ •PDF      │  │   │
│  │  │ •NL Parse  │  │ •DataGen   │  │ •Assertions│  │ •JUnit    │  │   │
│  │  └────────────┘  └────────────┘  │ •Cleanup   │  └───────────┘  │   │
│  │                                  └────────────┘                  │   │
│  └──────────────────────┬───────────────────────────────────────────┘   │
│                         │                                               │
│                         ▼                                               │
│  ┌──────────────────────────────────────────────────────────────────┐   │
│  │                     Data Layer                                    │   │
│  │                                                                  │   │
│  │  ┌────────────────┐  ┌────────────────┐  ┌──────────────────┐   │   │
│  │  │  SQLite DB     │  │  File Storage  │  │  LLM Cache       │   │   │
│  │  │                │  │                │  │                  │   │   │
│  │  │  •Projects     │  │  •Blueprints   │  │  •Prompt cache   │   │   │
│  │  │  •Endpoints    │  │  •Reports      │  │  •Response cache │   │   │
│  │  │  •Scenarios    │  │  •Exports      │  │  •Token tracking │   │   │
│  │  │  •TestRuns     │  │  •Logs         │  │                  │   │   │
│  │  │  •Results      │  │                │  │                  │   │   │
│  │  │  •Settings     │  │                │  │                  │   │   │
│  │  └────────────────┘  └────────────────┘  └──────────────────┘   │   │
│  │                                                                  │   │
│  └──────────────────────────────────────────────────────────────────┘   │
│                                                                         │
│  ┌──────────────────────────────────────────────────────────────────┐   │
│  │                   External Integrations                           │   │
│  │                                                                  │   │
│  │  ┌────────┐  ┌────────┐  ┌────────┐  ┌────────┐  ┌──────────┐  │   │
│  │  │ Gemini │  │ OpenAI │  │ Claude │  │ Ollama │  │ Custom   │  │   │
│  │  │ API    │  │ API    │  │ API    │  │ (Local)│  │ LLM      │  │   │
│  │  └────────┘  └────────┘  └────────┘  └────────┘  └──────────┘  │   │
│  │                                                                  │   │
│  └──────────────────────────────────────────────────────────────────┘   │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

### 2.2 Request Flow Diagram

```
User clicks "Test API" in Web UI
         │
         ▼
┌─────────────────┐
│ POST /api/       │
│ projects/:id/    │
│ test             │
└────────┬────────┘
         │
         ▼
┌─────────────────────────────────────────────┐
│           ProjectService.runFullTest()        │
│                                             │
│  1. Load project + endpoints from DB        │
│  2. Create TestRun record (status: running)  │
│  3. Emit SSE: "run_started"                 │
│                                             │
│  4. ┌─ IngestionLayer.refresh()             │
│     │  ├── Re-scan for new endpoints        │
│     │  └── Update blueprint                 │
│     │                                       │
│  5. ├─ AIAgentLayer.analyze()               │
│     │  ├── Call LLM: identify business flows │
│     │  ├── Call LLM: predict validations     │
│     │  ├── Call LLM: generate scenarios      │
│     │  └── Save scenarios to DB              │
│     │                                       │
│  6. ├─ ExecutionEngine.run()                │
│     │  ├── Build execution DAG              │
│     │  ├── Resolve dependencies             │
│     │  ├── For each scenario (in order):    │
│     │  │   ├── Prepare request              │
│     │  │   ├── Execute HTTP call            │
│     │  │   ├── Run assertions               │
│     │  │   ├── Save result                  │
│     │  │   ├── Emit SSE: "test_completed"   │
│     │  │   └── Carry state to next test     │
│     │  └── Run cleanup (delete test data)   │
│     │                                       │
│  7. └─ ReportEngine.generate()              │
│        ├── Calculate health score            │
│        ├── Build coverage matrix             │
│        ├── Generate HTML report              │
│        ├── Save report to DB                 │
│        └── Emit SSE: "run_completed"        │
│                                             │
│  8. Update TestRun status: completed         │
└─────────────────────────────────────────────┘
         │
         ▼
   SSE stream to Web UI (real-time updates)
```

### 2.3 WebSocket / SSE Real-Time Communication

```
Web UI                           Server
  │                                │
  │── GET /api/runs/:id/stream ──▶│  (SSE connection)
  │                                │
  │◀── event: run_started ────────│
  │    data: { runId, total: 247 } │
  │                                │
  │◀── event: test_started ───────│
  │    data: { scenarioId,         │
  │            endpoint: "POST     │
  │            /register",         │
  │            name: "valid        │
  │            registration" }     │
  │                                │
  │◀── event: test_completed ─────│
  │    data: { scenarioId,         │
  │            status: "passed",   │
  │            duration: 234,      │
  │            progress: "1/247" } │
  │                                │
  │◀── event: test_completed ─────│
  │    data: { scenarioId,         │
  │            status: "failed",   │
  │            error: "Expected    │
  │            400, got 200",      │
  │            progress: "2/247" } │
  │                                │
  │        ... (245 more) ...      │
  │                                │
  │◀── event: run_completed ──────│
  │    data: { runId,              │
  │            passed: 219,        │
  │            failed: 18,         │
  │            warnings: 10,       │
  │            healthScore: 72,    │
  │            duration: "4m 32s"} │
  │                                │
```

---

## 3. Technology Stack

| Layer | Technology | Justification |
|---|---|---|
| **Monorepo** | Turborepo | Fast parallel builds, caching, task orchestration |
| **Language** | TypeScript 5.x | Type safety, shared types across packages, great DX |
| **Runtime** | Node.js 22+ LTS | Stable, performance, native fetch, test runner |
| **API Server** | Fastify 5.x | 2× faster than Express, schema validation, hooks, TypeScript-first |
| **Web UI** | Next.js 15 (App Router) | SSR, RSC, file-based routing, API routes as fallback |
| **UI Components** | shadcn/ui + Tailwind CSS 4 | Beautiful, accessible, customizable, no vendor lock |
| **State (Client)** | TanStack Query v5 | Server state caching, refetching, optimistic updates |
| **Real-time** | Server-Sent Events (SSE) | Simpler than WebSocket for unidirectional updates |
| **Database** | SQLite (via better-sqlite3) | Zero config, embedded, fast, single-file, portable |
| **ORM** | Drizzle ORM | Type-safe, SQL-like, lightweight, great SQLite support |
| **HTTP Client** | undici | Node.js native, HTTP/2, connection pooling, fastest |
| **LLM Client** | Vercel AI SDK (`ai`) | Multi-provider (Gemini, OpenAI, Claude, Ollama), streaming, tool calling |
| **CLI** | Commander.js + Inquirer | Battle-tested, interactive prompts, autocomplete |
| **OpenAPI Parser** | @apidevtools/swagger-parser | Validates and dereferences OpenAPI 2.0/3.x specs |
| **Validation** | Zod | Runtime validation, TypeScript inference, schema export |
| **Testing** | Vitest | Fast, Vite-powered, TypeScript-native, compatible API |
| **Reports** | Custom HTML + Chart.js | Interactive charts, no heavy dependencies |
| **Logging** | Pino | Fastest Node.js logger, structured JSON, pretty print |
| **Process** | tsx | TypeScript execution without build step (dev mode) |
| **Build** | tsup | Fast, zero-config TypeScript bundler |

---

## 4. Monorepo Structure

> [!IMPORTANT]
> Every single file is listed below with a description of what it contains.

```
argus/
│
├── package.json                          # Root package.json (workspaces config)
├── turbo.json                            # Turborepo pipeline configuration
├── tsconfig.base.json                    # Shared TypeScript config
├── .env.example                          # Environment variables template
├── .gitignore                            # Git ignore rules
├── .eslintrc.js                          # ESLint configuration
├── .prettierrc                           # Prettier configuration
├── README.md                             # Project README
├── LICENSE                               # License file
├── docker-compose.yml                    # Docker Compose for full stack
├── Dockerfile                            # Multi-stage Docker build
│
├── docs/                                 # Documentation
│   ├── 01-MASTER-PLAN.md                 # This file — master architecture
│   ├── 02-DOMAINS.md                     # Domain models specification
│   ├── 03-ARGUS-API.md                   # Argus REST API specification
│   ├── 04-AI-INTEGRATION.md              # AI agent integration guide
│   ├── 05-UI-SPEC.md                     # Web UI specification
│   └── 06-TESTING-PIPELINE.md            # Testing pipeline deep dive
│
├── packages/
│   │
│   ├── shared/                           # ══════ Shared Types & Utils ══════
│   │   ├── package.json                  # @argus/shared
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts                  # Barrel export
│   │       │
│   │       ├── types/                    # TypeScript type definitions
│   │       │   ├── index.ts              # Re-exports all types
│   │       │   ├── project.ts            # Project entity types
│   │       │   ├── endpoint.ts           # Endpoint entity types
│   │       │   ├── field.ts              # Field entity types
│   │       │   ├── validation.ts         # Validation rule types
│   │       │   ├── scenario.ts           # Test scenario types
│   │       │   ├── test-run.ts           # Test run types
│   │       │   ├── test-result.ts        # Test result types
│   │       │   ├── business-flow.ts      # Business flow types
│   │       │   ├── report.ts             # Report types
│   │       │   ├── blueprint.ts          # API Blueprint (unified schema)
│   │       │   ├── settings.ts           # App settings types
│   │       │   ├── llm.ts               # LLM provider types
│   │       │   ├── auth.ts              # Auth scheme types
│   │       │   ├── http.ts              # HTTP request/response types
│   │       │   └── events.ts            # SSE event types
│   │       │
│   │       ├── schemas/                  # Zod validation schemas
│   │       │   ├── index.ts              # Re-exports all schemas
│   │       │   ├── project.schema.ts     # Project creation/update schemas
│   │       │   ├── endpoint.schema.ts    # Endpoint schemas
│   │       │   ├── scenario.schema.ts    # Scenario schemas
│   │       │   ├── settings.schema.ts    # Settings schemas
│   │       │   └── blueprint.schema.ts   # Blueprint import schema
│   │       │
│   │       ├── constants/                # Shared constants
│   │       │   ├── index.ts
│   │       │   ├── http-status.ts        # HTTP status code map
│   │       │   ├── domains.ts            # Known domain patterns
│   │       │   ├── security.ts           # Security test payloads
│   │       │   └── defaults.ts           # Default configuration values
│   │       │
│   │       └── utils/                    # Shared utility functions
│   │           ├── index.ts
│   │           ├── id.ts                 # ID generation (nanoid)
│   │           ├── url.ts               # URL parsing/building helpers
│   │           ├── json-path.ts         # JSONPath extraction
│   │           ├── template.ts          # String template engine
│   │           ├── diff.ts              # Object diff for comparisons
│   │           └── timing.ts            # Duration formatting
│   │
│   ├── core/                             # ══════ Core Engine ══════
│   │   ├── package.json                  # @argus/core
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts                  # Barrel export
│   │       │
│   │       ├── ingestion/                # === Ingestion Layer ===
│   │       │   ├── index.ts              # IngestionManager class
│   │       │   ├── crawler.ts            # URL Crawler — discovers endpoints by probing
│   │       │   ├── openapi-parser.ts     # Parses OpenAPI 3.x / Swagger 2.0 specs
│   │       │   ├── postman-parser.ts     # Parses Postman Collection v2.1 JSON
│   │       │   ├── graphql-parser.ts     # Parses GraphQL SDL introspection
│   │       │   ├── code-analyzers/       # Source code analyzers
│   │       │   │   ├── index.ts          # Analyzer factory
│   │       │   │   ├── base.ts           # Base analyzer interface
│   │       │   │   ├── express.ts        # Express.js route analyzer
│   │       │   │   ├── nestjs.ts         # NestJS controller analyzer
│   │       │   │   ├── fastapi.ts        # FastAPI route analyzer
│   │       │   │   ├── aspnet.ts         # ASP.NET Controller analyzer
│   │       │   │   └── django-rest.ts    # Django REST Framework analyzer
│   │       │   ├── nl-parser.ts          # Natural language → endpoint guessing
│   │       │   └── blueprint-builder.ts  # Builds unified API Blueprint
│   │       │
│   │       ├── agents/                   # === AI Agent Layer ===
│   │       │   ├── index.ts              # AgentOrchestrator class
│   │       │   ├── llm-client.ts         # Multi-provider LLM client wrapper
│   │       │   ├── prompt-builder.ts     # Structured prompt construction
│   │       │   ├── response-parser.ts    # LLM response parsing & validation
│   │       │   ├── cache.ts              # Prompt/response caching layer
│   │       │   │
│   │       │   ├── explorer-agent.ts     # Agent 1: Discovers endpoints, maps API
│   │       │   ├── analyzer-agent.ts     # Agent 2: Field validation discovery
│   │       │   ├── flow-agent.ts         # Agent 3: Business flow orchestration
│   │       │   ├── scenario-agent.ts     # Agent 4: Test scenario generation
│   │       │   ├── data-agent.ts         # Agent 5: Intelligent test data generation
│   │       │   ├── security-agent.ts     # Agent 6: Security vulnerability testing
│   │       │   └── prompts/              # LLM Prompt templates
│   │       │       ├── explorer.ts       # Endpoint discovery prompts
│   │       │       ├── analyzer.ts       # Validation analysis prompts
│   │       │       ├── flow.ts           # Business flow prompts
│   │       │       ├── scenario.ts       # Scenario generation prompts
│   │       │       ├── data.ts           # Data generation prompts
│   │       │       ├── security.ts       # Security testing prompts
│   │       │       └── system.ts         # System prompt (Argus identity)
│   │       │
│   │       ├── engine/                   # === Execution Engine ===
│   │       │   ├── index.ts              # ExecutionEngine class
│   │       │   ├── dag-builder.ts        # Builds execution DAG from dependencies
│   │       │   ├── dag-runner.ts         # Walks DAG, executes in order
│   │       │   ├── state-machine.ts      # Tracks auth tokens, IDs, session state
│   │       │   ├── http-client.ts        # HTTP request executor (undici wrapper)
│   │       │   ├── request-builder.ts    # Builds requests from scenarios + state
│   │       │   ├── assertion-engine.ts   # Multi-layer assertion system
│   │       │   ├── assertions/           # Individual assertion implementations
│   │       │   │   ├── status-code.ts    # HTTP status code assertion
│   │       │   │   ├── schema.ts         # JSON schema validation assertion
│   │       │   │   ├── body-contains.ts  # Response body content assertion
│   │       │   │   ├── header.ts         # Response header assertion
│   │       │   │   ├── timing.ts         # Response time assertion
│   │       │   │   ├── business.ts       # Business logic assertion (cross-request)
│   │       │   │   └── security.ts       # Security-specific assertions
│   │       │   ├── data-factory.ts       # Generates contextual test data
│   │       │   ├── auth-handler.ts       # Manages auth (Bearer, API Key, OAuth)
│   │       │   ├── rate-limiter.ts       # Respects target API rate limits
│   │       │   ├── retry-handler.ts      # Retry with exponential backoff
│   │       │   └── cleanup-manager.ts    # Deletes test-created resources
│   │       │
│   │       └── reporting/                # === Report Engine ===
│   │           ├── index.ts              # ReportEngine class
│   │           ├── health-score.ts       # Calculates API health score (0-100)
│   │           ├── coverage-matrix.ts    # Builds endpoint × category matrix
│   │           ├── renderers/            # Report format renderers
│   │           │   ├── html.ts           # Interactive HTML report
│   │           │   ├── markdown.ts       # Markdown report
│   │           │   ├── json.ts           # Machine-readable JSON
│   │           │   ├── pdf.ts            # PDF report (via Puppeteer)
│   │           │   └── junit.ts          # JUnit XML (CI/CD compatible)
│   │           └── templates/            # HTML report templates
│   │               ├── report.html       # Main report template
│   │               ├── styles.css        # Report styles
│   │               └── charts.js         # Chart.js configurations
│   │
│   ├── server/                           # ══════ API Server ══════
│   │   ├── package.json                  # @argus/server
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts                  # Server entry point (Fastify bootstrap)
│   │       ├── app.ts                    # Fastify app factory
│   │       │
│   │       ├── db/                       # Database layer
│   │       │   ├── index.ts              # Database connection (better-sqlite3)
│   │       │   ├── schema.ts             # Drizzle ORM schema definitions
│   │       │   ├── migrations/           # SQL migration files
│   │       │   │   └── 0001_initial.sql  # Initial schema creation
│   │       │   └── seed.ts               # Optional seed data
│   │       │
│   │       ├── routes/                   # API route handlers
│   │       │   ├── index.ts              # Route registration
│   │       │   ├── projects.ts           # /api/projects routes
│   │       │   ├── endpoints.ts          # /api/projects/:id/endpoints routes
│   │       │   ├── fields.ts             # /api/projects/:id/endpoints/:eid/fields
│   │       │   ├── scenarios.ts          # /api/projects/:id/scenarios routes
│   │       │   ├── runs.ts               # /api/projects/:id/runs routes
│   │       │   ├── flows.ts              # /api/projects/:id/flows routes
│   │       │   ├── reports.ts            # /api/projects/:id/reports routes
│   │       │   ├── manual.ts             # /api/manual — manual request sender
│   │       │   ├── settings.ts           # /api/settings routes
│   │       │   └── health.ts             # /api/health — health check
│   │       │
│   │       ├── services/                 # Business logic services
│   │       │   ├── project.service.ts    # Project CRUD + orchestration
│   │       │   ├── endpoint.service.ts   # Endpoint operations
│   │       │   ├── scenario.service.ts   # Scenario management
│   │       │   ├── run.service.ts        # Test run execution
│   │       │   ├── flow.service.ts       # Business flow management
│   │       │   ├── report.service.ts     # Report generation
│   │       │   ├── manual.service.ts     # Manual request execution
│   │       │   └── settings.service.ts   # Settings management
│   │       │
│   │       ├── middleware/               # Fastify middleware
│   │       │   ├── error-handler.ts      # Global error handler
│   │       │   ├── logger.ts             # Request logging
│   │       │   └── cors.ts              # CORS configuration
│   │       │
│   │       └── events/                   # Server-Sent Events
│   │           ├── sse-manager.ts        # SSE connection manager
│   │           └── event-bus.ts          # Internal event bus (EventEmitter)
│   │
│   ├── web/                              # ══════ Web UI (Next.js) ══════
│   │   ├── package.json                  # @argus/web
│   │   ├── tsconfig.json
│   │   ├── next.config.ts                # Next.js configuration
│   │   ├── tailwind.config.ts            # Tailwind CSS configuration
│   │   ├── postcss.config.js             # PostCSS configuration
│   │   ├── components.json               # shadcn/ui configuration
│   │   │
│   │   └── src/
│   │       ├── app/                      # Next.js App Router pages
│   │       │   ├── layout.tsx            # Root layout (sidebar, theme)
│   │       │   ├── page.tsx              # Dashboard (project list)
│   │       │   ├── globals.css           # Global styles + Tailwind
│   │       │   │
│   │       │   ├── projects/
│   │       │   │   ├── new/
│   │       │   │   │   └── page.tsx      # New project wizard
│   │       │   │   └── [id]/
│   │       │   │       ├── page.tsx       # Project overview
│   │       │   │       ├── layout.tsx     # Project sub-layout (tabs)
│   │       │   │       ├── endpoints/
│   │       │   │       │   ├── page.tsx   # Endpoint explorer
│   │       │   │       │   └── [eid]/
│   │       │   │       │       └── page.tsx  # Endpoint detail + tests
│   │       │   │       ├── flows/
│   │       │   │       │   └── page.tsx   # Business flow designer
│   │       │   │       ├── manual/
│   │       │   │       │   └── page.tsx   # Manual tester (Postman-like)
│   │       │   │       ├── runs/
│   │       │   │       │   ├── page.tsx   # Test runs list
│   │       │   │       │   └── [rid]/
│   │       │   │       │       └── page.tsx  # Run detail + live view
│   │       │   │       └── reports/
│   │       │   │           ├── page.tsx   # Reports list
│   │       │   │           └── [rid]/
│   │       │   │               └── page.tsx  # Report viewer
│   │       │   │
│   │       │   └── settings/
│   │       │       └── page.tsx          # App settings
│   │       │
│   │       ├── components/               # React components
│   │       │   ├── ui/                   # shadcn/ui primitives
│   │       │   │   ├── button.tsx
│   │       │   │   ├── card.tsx
│   │       │   │   ├── input.tsx
│   │       │   │   ├── select.tsx
│   │       │   │   ├── dialog.tsx
│   │       │   │   ├── tabs.tsx
│   │       │   │   ├── table.tsx
│   │       │   │   ├── badge.tsx
│   │       │   │   ├── tooltip.tsx
│   │       │   │   ├── toast.tsx
│   │       │   │   ├── dropdown-menu.tsx
│   │       │   │   ├── progress.tsx
│   │       │   │   ├── skeleton.tsx
│   │       │   │   ├── separator.tsx
│   │       │   │   ├── scroll-area.tsx
│   │       │   │   ├── sheet.tsx
│   │       │   │   ├── command.tsx
│   │       │   │   └── textarea.tsx
│   │       │   │
│   │       │   ├── layout/               # Layout components
│   │       │   │   ├── sidebar.tsx        # App sidebar navigation
│   │       │   │   ├── header.tsx         # Page header
│   │       │   │   ├── breadcrumb.tsx     # Breadcrumb navigation
│   │       │   │   └── theme-toggle.tsx   # Dark/light mode toggle
│   │       │   │
│   │       │   ├── dashboard/            # Dashboard components
│   │       │   │   ├── project-card.tsx   # Project summary card
│   │       │   │   ├── stats-bar.tsx      # Quick statistics bar
│   │       │   │   └── recent-runs.tsx    # Recent test runs table
│   │       │   │
│   │       │   ├── project/              # Project page components
│   │       │   │   ├── project-header.tsx # Project title + actions
│   │       │   │   ├── project-tabs.tsx   # Navigation tabs
│   │       │   │   ├── health-score.tsx   # Circular health score widget
│   │       │   │   └── quick-stats.tsx    # Endpoint/scenario/pass counts
│   │       │   │
│   │       │   ├── endpoints/            # Endpoint components
│   │       │   │   ├── endpoint-list.tsx  # Endpoint list (like Swagger)
│   │       │   │   ├── endpoint-card.tsx  # Single endpoint expandable card
│   │       │   │   ├── method-badge.tsx   # GET/POST/PUT/DELETE badge
│   │       │   │   ├── field-table.tsx    # Field list with validations
│   │       │   │   ├── validation-badge.tsx # Validation rule badge
│   │       │   │   └── schema-viewer.tsx  # JSON schema tree viewer
│   │       │   │
│   │       │   ├── manual/               # Manual tester components
│   │       │   │   ├── request-editor.tsx # URL + method + headers + body editor
│   │       │   │   ├── response-viewer.tsx # Response body + headers + timing
│   │       │   │   ├── auth-config.tsx    # Auth configuration panel
│   │       │   │   ├── params-editor.tsx  # Query/Path params editor
│   │       │   │   ├── headers-editor.tsx # Headers key-value editor
│   │       │   │   ├── body-editor.tsx    # Body editor (JSON/form/raw)
│   │       │   │   └── history-panel.tsx  # Request history sidebar
│   │       │   │
│   │       │   ├── flows/                # Business flow components
│   │       │   │   ├── flow-diagram.tsx   # Visual flow diagram (Mermaid/custom)
│   │       │   │   ├── flow-step.tsx      # Individual flow step node
│   │       │   │   └── flow-editor.tsx    # Flow editing panel
│   │       │   │
│   │       │   ├── runner/               # Test runner components
│   │       │   │   ├── run-controls.tsx   # Start/Stop/Pause buttons
│   │       │   │   ├── live-results.tsx   # Real-time result stream
│   │       │   │   ├── progress-bar.tsx   # Overall progress
│   │       │   │   ├── result-row.tsx     # Single test result row
│   │       │   │   └── run-summary.tsx    # Final run summary
│   │       │   │
│   │       │   ├── reports/              # Report components
│   │       │   │   ├── coverage-matrix.tsx # Endpoint × category matrix
│   │       │   │   ├── health-gauge.tsx   # Health score gauge chart
│   │       │   │   ├── category-chart.tsx # Pass/fail by category pie chart
│   │       │   │   ├── timeline-chart.tsx # Historical health score line chart
│   │       │   │   ├── bug-list.tsx       # Found bugs list
│   │       │   │   └── export-button.tsx  # Export report button
│   │       │   │
│   │       │   └── settings/             # Settings components
│   │       │       ├── llm-config.tsx     # LLM provider configuration
│   │       │       ├── general-config.tsx # General settings
│   │       │       └── about.tsx          # About Argus
│   │       │
│   │       ├── hooks/                    # React hooks
│   │       │   ├── use-project.ts        # Project data hook
│   │       │   ├── use-endpoints.ts      # Endpoints data hook
│   │       │   ├── use-scenarios.ts      # Scenarios data hook
│   │       │   ├── use-runs.ts           # Test runs data hook
│   │       │   ├── use-sse.ts            # SSE connection hook
│   │       │   ├── use-manual-request.ts # Manual request hook
│   │       │   └── use-settings.ts       # Settings hook
│   │       │
│   │       └── lib/                      # Client utilities
│   │           ├── api-client.ts         # Fetch wrapper for Argus API
│   │           ├── sse-client.ts         # SSE connection manager
│   │           ├── format.ts             # Formatting utilities
│   │           └── constants.ts          # Client constants
│   │
│   ├── cli/                              # ══════ CLI Client ══════
│   │   ├── package.json                  # @argus/cli (bin: argus)
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts                  # CLI entry point
│   │       ├── commands/
│   │       │   ├── scan.ts               # argus scan <url> — discover endpoints
│   │       │   ├── test.ts               # argus test <url> — full test run
│   │       │   ├── report.ts             # argus report <run-id> — view report
│   │       │   ├── manual.ts             # argus send <method> <url> — manual req
│   │       │   ├── import.ts             # argus import <file> — import spec/collection
│   │       │   ├── export.ts             # argus export <project-id> — export blueprint
│   │       │   ├── config.ts             # argus config — manage settings
│   │       │   └── serve.ts              # argus serve — start web UI server
│   │       └── ui/
│   │           ├── spinner.ts            # Terminal spinner
│   │           ├── table.ts              # Terminal table formatter
│   │           └── colors.ts             # Terminal colors
│   │
│   └── mcp/                              # ══════ MCP Server ══════
│       ├── package.json                  # @argus/mcp
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts                  # MCP server entry point
│           ├── tools/                    # MCP tools
│           │   ├── create-project.ts     # argus_create_project
│           │   ├── import-blueprint.ts   # argus_import_blueprint
│           │   ├── scan-api.ts           # argus_scan_api
│           │   ├── run-tests.ts          # argus_run_tests
│           │   ├── get-results.ts        # argus_get_results
│           │   ├── get-report.ts         # argus_get_report
│           │   ├── send-request.ts       # argus_send_request
│           │   └── analyze-code.ts       # argus_analyze_codebase
│           └── resources/                # MCP resources
│               └── blueprint-schema.ts   # Blueprint JSON schema resource
│
├── configs/                              # ══════ Configuration ══════
│   ├── default.yaml                      # Default Argus configuration
│   └── domains/                          # Domain-specific test configs
│       ├── ecommerce.yaml                # E-commerce patterns & flows
│       ├── saas.yaml                     # SaaS patterns & flows
│       ├── social.yaml                   # Social media patterns & flows
│       ├── banking.yaml                  # Banking/FinTech patterns & flows
│       ├── healthcare.yaml               # Healthcare API patterns
│       └── cms.yaml                      # CMS/Content patterns
│
└── tests/                                # ══════ Tests ══════
    ├── unit/
    │   ├── core/
    │   │   ├── ingestion/
    │   │   │   ├── crawler.test.ts
    │   │   │   ├── openapi-parser.test.ts
    │   │   │   └── postman-parser.test.ts
    │   │   ├── agents/
    │   │   │   ├── explorer-agent.test.ts
    │   │   │   ├── analyzer-agent.test.ts
    │   │   │   └── scenario-agent.test.ts
    │   │   └── engine/
    │   │       ├── dag-builder.test.ts
    │   │       ├── state-machine.test.ts
    │   │       ├── assertion-engine.test.ts
    │   │       └── http-client.test.ts
    │   └── server/
    │       ├── routes/
    │       │   ├── projects.test.ts
    │       │   └── runs.test.ts
    │       └── services/
    │           ├── project.service.test.ts
    │           └── run.service.test.ts
    │
    ├── integration/
    │   ├── full-scan.test.ts             # Full scan → analyze → test flow
    │   ├── manual-request.test.ts        # Manual request sender
    │   └── report-generation.test.ts     # Report generation
    │
    └── fixtures/
        ├── openapi-samples/              # Sample OpenAPI specs for testing
        │   ├── petstore.json
        │   └── ecommerce.json
        ├── postman-samples/              # Sample Postman collections
        │   └── sample-collection.json
        └── blueprints/                   # Sample Argus blueprints
            └── ecommerce-blueprint.json
```

---

## 5. Package Details

### 5.1 Root `package.json`

```jsonc
{
  "name": "argus",
  "private": true,
  "workspaces": [
    "packages/*"
  ],
  "scripts": {
    "dev": "turbo run dev",
    "build": "turbo run build",
    "test": "turbo run test",
    "lint": "turbo run lint",
    "clean": "turbo run clean",
    "db:migrate": "turbo run db:migrate --filter=@argus/server",
    "db:seed": "turbo run db:seed --filter=@argus/server"
  },
  "devDependencies": {
    "turbo": "^2.x",
    "typescript": "^5.x",
    "eslint": "^9.x",
    "prettier": "^3.x",
    "vitest": "^3.x"
  },
  "engines": {
    "node": ">=22.0.0"
  },
  "packageManager": "pnpm@9.x"
}
```

### 5.2 `turbo.json`

```jsonc
{
  "$schema": "https://turbo.build/schema.json",
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**"]
    },
    "dev": {
      "dependsOn": ["^build"],
      "cache": false,
      "persistent": true
    },
    "test": {
      "dependsOn": ["build"]
    },
    "lint": {},
    "clean": {
      "cache": false
    }
  }
}
```

### 5.3 `.env.example`

```bash
# ══════════════════════════════════════════
# Argus Configuration
# ══════════════════════════════════════════

# Server
PORT=4700
HOST=0.0.0.0
NODE_ENV=development

# Database
DATABASE_PATH=./data/argus.db

# LLM Provider (gemini | openai | claude | ollama)
LLM_PROVIDER=gemini
LLM_MODEL=gemini-2.5-flash

# API Keys (set the one matching your LLM_PROVIDER)
GEMINI_API_KEY=
OPENAI_API_KEY=
ANTHROPIC_API_KEY=

# Ollama (if using local model)
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.1

# Logging
LOG_LEVEL=info

# Web UI
NEXT_PUBLIC_API_URL=http://localhost:4700
```

---

## 6. Configuration & Environment

### 6.1 `configs/default.yaml`

```yaml
# Argus Default Configuration

server:
  port: 4700
  host: 0.0.0.0
  cors:
    origins: ["http://localhost:3000"]

database:
  path: ./data/argus.db

llm:
  provider: gemini          # gemini | openai | claude | ollama
  model: gemini-2.5-flash
  temperature: 0.1          # Low temperature for deterministic analysis
  maxTokens: 8192
  cache:
    enabled: true
    ttl: 86400              # 24 hours

testing:
  defaults:
    timeout: 30000          # 30s per request
    retries: 2              # Retry on transient failures
    retryDelay: 1000        # 1s between retries
    parallelism: 1          # Sequential by default (for stateful tests)
    rateLimit: 10           # Max 10 requests per second
    cleanupAfterRun: true   # Delete test-created resources
    
  assertions:
    strictSchema: false     # Warn on extra fields instead of fail
    timingThreshold: 5000   # Flag responses slower than 5s
    
  security:
    enabled: true
    sqlInjection: true
    xss: true
    bola: true
    massAssignment: true
    rateLimiting: true

  dataGeneration:
    locale: en              # Default locale for generated data
    seed: null              # Set for deterministic runs
    uniqueSuffix: true      # Append unique suffix to emails/usernames

reporting:
  defaultFormat: html
  includeRequestBodies: true
  includeResponseBodies: true
  maxResponseBodySize: 10240  # Truncate responses larger than 10KB

logging:
  level: info
  prettyPrint: true         # Pretty print in development
```

### 6.2 `configs/domains/ecommerce.yaml`

```yaml
# E-commerce Domain Configuration

domain: ecommerce
description: "E-commerce platform testing configuration"

# Expected endpoint patterns for auto-discovery
patterns:
  auth:
    - { path: "/auth/register",  method: "POST", priority: 1 }
    - { path: "/auth/login",     method: "POST", priority: 2 }
    - { path: "/auth/logout",    method: "POST", priority: 99 }
    - { path: "/auth/refresh",   method: "POST", priority: 3 }
    - { path: "/auth/forgot-password", method: "POST" }
    - { path: "/auth/reset-password",  method: "POST" }
    
  users:
    - { path: "/users/me",       method: "GET",  priority: 4 }
    - { path: "/users/me",       method: "PUT",  priority: 5 }
    - { path: "/users/:id",      method: "GET" }
    
  products:
    - { path: "/products",       method: "GET",  priority: 6 }
    - { path: "/products/:id",   method: "GET",  priority: 7 }
    - { path: "/products",       method: "POST" }  # Admin
    - { path: "/categories",     method: "GET" }
    
  cart:
    - { path: "/cart",           method: "GET",  priority: 8 }
    - { path: "/cart/items",     method: "POST", priority: 9 }
    - { path: "/cart/items/:id", method: "PUT",  priority: 10 }
    - { path: "/cart/items/:id", method: "DELETE" }
    
  orders:
    - { path: "/checkout",       method: "POST", priority: 11 }
    - { path: "/orders",         method: "GET",  priority: 12 }
    - { path: "/orders/:id",     method: "GET",  priority: 13 }

# Business flows
flows:
  - name: "Customer Registration & Login"
    steps:
      - { endpoint: "POST /auth/register", captures: ["userId"] }
      - { endpoint: "POST /auth/login",    captures: ["token"] }
      - { endpoint: "GET /users/me",       requires: ["token"] }
      
  - name: "Product Browsing"
    steps:
      - { endpoint: "GET /categories" }
      - { endpoint: "GET /products",       params: { category: "$categoryId" } }
      - { endpoint: "GET /products/:id",   params: { id: "$productId" } }
      
  - name: "Complete Purchase"
    steps:
      - { endpoint: "POST /auth/login",    captures: ["token"] }
      - { endpoint: "GET /products",       captures: ["productId"] }
      - { endpoint: "POST /cart/items",    body: { productId: "$productId", quantity: 1 } }
      - { endpoint: "GET /cart" }
      - { endpoint: "POST /checkout",      captures: ["orderId"] }
      - { endpoint: "GET /orders/:id",     params: { id: "$orderId" } }

# Common validation rules for this domain
validations:
  email:
    - required
    - format:email
    - unique
    - maxLength:255
    
  password:
    - required
    - minLength:8
    - pattern:"(?=.*[A-Z])(?=.*[0-9])"  # At least one uppercase + number
    
  username:
    - required
    - minLength:3
    - maxLength:50
    - unique
    - pattern:"^[a-zA-Z0-9_]+$"
    
  price:
    - required
    - type:number
    - min:0
    
  quantity:
    - required
    - type:integer
    - min:1
    - max:9999
```

---

## 7. Deployment

### 7.1 `docker-compose.yml`

```yaml
version: '3.8'

services:
  argus:
    build: .
    ports:
      - "4700:4700"     # API Server
      - "3000:3000"     # Web UI
    volumes:
      - argus-data:/app/data
    environment:
      - NODE_ENV=production
      - LLM_PROVIDER=${LLM_PROVIDER:-gemini}
      - GEMINI_API_KEY=${GEMINI_API_KEY}
      - OPENAI_API_KEY=${OPENAI_API_KEY}
      - ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}
    restart: unless-stopped

volumes:
  argus-data:
```

### 7.2 `Dockerfile`

```dockerfile
# Stage 1: Build
FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable pnpm

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/core/package.json packages/core/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
COPY packages/cli/package.json packages/cli/
COPY packages/mcp/package.json packages/mcp/

RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm turbo run build

# Stage 2: Production
FROM node:22-alpine AS runner
WORKDIR /app
RUN corepack enable pnpm

COPY --from=builder /app/package.json /app/pnpm-lock.yaml ./
COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/packages/shared/package.json packages/shared/
COPY --from=builder /app/packages/core/dist packages/core/dist
COPY --from=builder /app/packages/core/package.json packages/core/
COPY --from=builder /app/packages/server/dist packages/server/dist
COPY --from=builder /app/packages/server/package.json packages/server/
COPY --from=builder /app/packages/web/.next packages/web/.next
COPY --from=builder /app/packages/web/public packages/web/public
COPY --from=builder /app/packages/web/package.json packages/web/
COPY --from=builder /app/configs configs

RUN pnpm install --prod --frozen-lockfile

RUN mkdir -p data

EXPOSE 4700 3000

CMD ["node", "packages/server/dist/index.js"]
```

---

## 8. Implementation Roadmap

### Phase 1: Foundation — أسبوعين

**Goal:** Working monorepo + database + basic API + minimal UI

```
Week 1:
├── ✅ Initialize Turborepo monorepo
├── ✅ Setup @argus/shared with all type definitions
├── ✅ Setup @argus/server with Fastify + Drizzle + SQLite
├── ✅ Implement database schema + migrations
├── ✅ Implement Project CRUD routes
├── ✅ Implement basic Settings routes
└── ✅ Setup @argus/web with Next.js + shadcn/ui

Week 2:
├── ✅ Build Dashboard page (project list)
├── ✅ Build New Project wizard
├── ✅ Build basic Project Overview page
├── ✅ Implement OpenAPI/Swagger parser in @argus/core
├── ✅ Implement Postman collection parser
├── ✅ Wire: Create project → parse spec → save endpoints
└── ✅ Build Endpoint Explorer page (like Swagger UI)
```

**Deliverable:** Create a project from a Swagger spec, browse endpoints in the UI.

### Phase 2: AI Brain — 3 أسابيع

**Goal:** AI-powered validation discovery + scenario generation

```
Week 3:
├── ✅ Implement LLM client (multi-provider via Vercel AI SDK)
├── ✅ Build prompt templates for all agents
├── ✅ Implement Explorer Agent (endpoint analysis)
├── ✅ Implement Analyzer Agent (validation discovery)
└── ✅ Implement probing logic (send real requests to discover validations)

Week 4:
├── ✅ Implement Flow Agent (business flow orchestration)
├── ✅ Implement Scenario Agent (test case generation)
├── ✅ Implement Data Agent (intelligent test data)
├── ✅ Build DAG builder + dependency resolver
└── ✅ Store generated scenarios in database

Week 5:
├── ✅ Build Validation Map page in UI
├── ✅ Build Business Flow Diagram page
├── ✅ Build Scenario List page
├── ✅ Implement URL crawler for auto-discovery
└── ✅ Wire: Import → Analyze → View validations & flows
```

**Deliverable:** Point at an API, see all discovered validations and business flows.

### Phase 3: Execution Engine — 3 أسابيع

**Goal:** Execute all test scenarios, real-time results, manual testing

```
Week 6:
├── ✅ Implement HTTP Client (undici wrapper)
├── ✅ Implement State Machine (auth tokens, IDs)
├── ✅ Implement Auth Handler (Bearer, API Key, OAuth)
├── ✅ Implement Assertion Engine (all 5 layers)
└── ✅ Implement DAG Runner (execute in dependency order)

Week 7:
├── ✅ Implement SSE for real-time test results
├── ✅ Implement Rate Limiter + Retry Handler
├── ✅ Implement Cleanup Manager
├── ✅ Build Test Runner page (live results view)
└── ✅ Build Run Detail page

Week 8:
├── ✅ Build Manual Tester page (Postman-like)
├── ✅ Implement request history
├── ✅ Implement Security Probe Agent
├── ✅ Build CLI commands (scan, test, manual)
└── ✅ Integration testing
```

**Deliverable:** Run full automated tests, see real-time results, send manual requests.

### Phase 4: Reports + Polish — 2 أسابيع

**Goal:** Comprehensive reports, export, CI/CD integration

```
Week 9:
├── ✅ Implement Health Score calculator
├── ✅ Implement Coverage Matrix builder
├── ✅ Build HTML Report renderer
├── ✅ Build Markdown/JSON/JUnit renderers
├── ✅ Build Report Viewer page

Week 10:
├── ✅ Build Historical comparison
├── ✅ Implement MCP Server (@argus/mcp)
├── ✅ Build Settings page
├── ✅ Docker deployment
├── ✅ Documentation
└── ✅ Bug fixes + polish
```

**Deliverable:** Full production-ready platform with reports, MCP, and Docker.

### Phase 5: Advanced — مستمر

```
├── GraphQL testing support
├── gRPC testing support
├── WebSocket testing
├── Load/Performance testing
├── Multi-environment (dev/staging/prod)
├── Team collaboration
├── Scheduled automated runs
├── Webhook notifications (Slack/Discord)
├── Plugin system for custom validators
├── API change detection & alerts
└── Source code analyzers for more frameworks
```

---

*Created: 2026-11-19*
*Author: Sora*
*Status: Comprehensive Plan — Awaiting Ahmed's Review*

