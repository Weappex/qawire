# Argus — Local-First REST, gRPC, WebSocket/SignalR & Load Testing Platform

> **One local-first workbench for contract discovery, stateful multi-persona security testing, gRPC (`v1`/`v1alpha`), WebSocket/SignalR (`0x1E`), high-concurrency load benchmarks, post-test frontend integration guides, and 37 Zero-LLM MCP tools for AI coding agents.**

[![Node >= 22](https://img.shields.io/badge/node-%3E%3D22.0.0-brightgreen.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue.svg)](https://www.typescriptlang.org/)
[![MCP Tools](https://img.shields.io/badge/MCP%20Tools-37%20Zero--LLM-0284c7.svg)](#mcp-server-37-zero-llm-tools)
[![License](https://img.shields.io/badge/License-AGPL--3.0%20%2F%20Commercial-slate.svg)](./COMMERCIAL-LICENSE.md)

**Zero cloud account required.** Your OpenAPI specs, `.proto` files, bearer tokens, and test histories stay inside a local SQLite database on your machine or private Docker network.

---

## Screenshots

| Dark Nebula Dashboard | Porcelain Precision Light Theme |
| :---: | :---: |
| ![Argus Dark Dashboard](./docs/assets/dashboard-dark.png) | ![Argus Light Dashboard](./docs/assets/dashboard-light.png) |

| WebSocket & SignalR Hub Tree Studio | Real-Time Load Testing & SLA Gates |
| :---: | :---: |
| ![Argus Protocols Studio](./docs/assets/protocols-studio.png) | ![Argus Load Testing Studio](./docs/assets/load-testing.png) |

---

## Why Argus?

Most teams juggle 3–4 disconnected tools: a REST client, a separate gRPC tool, custom scripts for SignalR/WebSockets, and a CLI load generator — and none of them expose a clean MCP surface for coding agents or generate a frontend integration guide from live responses.

- **Works with any backend stack:** OpenAPI/Swagger, Postman Collections, GraphQL, gRPC Server Reflection / `.proto`, Raw WebSocket, and ASP.NET Core SignalR (`\x1E` record-separator framing). Built-in source analyzers also scan **ASP.NET Core, NestJS, Express, FastAPI, and Django REST**.
- **Stateful multi-persona & security testing:** Define personas (e.g., `customer`, `manager`, `admin`), chain extracted IDs/tokens across DAG flows, run RBAC/IDOR checks, validate response schemas, and auto-refine flaky assertions.
- **Built-in gRPC & SignalR Studios:** Automatic `grpc.reflection.v1` + `v1alpha` fallback, transitive `.proto` dependency resolution, self-signed TLS toggle (`dotnet dev-certs`), searchable controller/service trees, and 1-click SignalR presets.
- **High-concurrency Load Testing:** `staged_vus` and `constant_rps` modes with live 1Hz SSE telemetry charts (`P50 / P90 / P95 / P99`, Peak RPS, Error Rate) and automated threshold gates.
- **Post-Test Frontend Integration Guide + Live Prototype:** Turn verified API runs into actionable Next.js, Flutter, Vue, or framework-agnostic integration docs with an interactive light/dark preview sandbox.
- **Agent-Native (37 Zero-LLM MCP Tools):** Let Cursor, Claude Code, Windsurf, or Antigravity inspect endpoints, run gRPC/SignalR probes, trigger load tests, and read real response schemas without burning LLM tokens inside the server.
- **Dark Nebula & Porcelain Precision Light UI:** Zero-FOUC theme toggle synced with local storage and settings.

---

## Honest Comparison

| Capability | Argus (Open-Core) | Postman | Bruno | k6 |
| :--- | :---: | :---: | :---: | :---: |
| 100% Local-First (No Cloud Sync Required) | Yes (SQLite) | Cloud-first | Yes (Git files) | CLI |
| REST + OpenAPI / Postman / GraphQL | Yes | Yes | Yes | Scripted |
| gRPC Reflection (`v1`/`v1alpha`) + Service Tree | Yes | Partial | Beta | Plugin/JS |
| ASP.NET Core SignalR (`0x1E`) Framing | Native | Manual | No | Scripted |
| Built-in Load Testing (`P50/P95/P99` + SSE UI) | Yes (Pro > 15 VUs) | Cloud Add-on | No | Yes (Best-in-class CLI) |
| Multi-Persona Stateful Flow Chaining | Yes | Manual Scripts | Manual Scripts | Scripted |
| Post-Test Frontend Guide & Live Prototype | Yes | No | No | No |
| Zero-LLM MCP Server for AI Agents | **37 tools** | Limited | No | No |
| Print-Ready Executive Audit Report | Pro / Trial | No | No | External |

*Note: If you only need distributed cloud load generation across dozens of regions, k6 is purpose-built for that. Argus shines when one team wants functional QA, security, gRPC, SignalR, local load testing, and AI-agent tooling in one self-hosted platform.*

---

## 30-Second Quick Start

### Option A: Instant Docker Run (No Clone, No Build)

Native multi-arch image (`linux/amd64` + `linux/arm64` for Apple Silicon Macs):

```bash
docker run -d --name argus \
  -p 3005:3005 -p 4700:4700 \
  -v argus-data:/app/data \
  --add-host=host.docker.internal:host-gateway \
  ghcr.io/weappex/argus:latest
```

Open **`http://localhost:3005`** (API runs on **`http://localhost:4700`**) and click **`Launch Live Demo`** on the dashboard to seed and scan the built-in interactive e-commerce sandbox in one click.

*(To test an API running on your host machine from inside Docker, target `http://host.docker.internal:<port>` instead of `localhost`. Download compose files & CI templates from [GitHub Releases](https://github.com/Weappex/argus/releases). For production/team servers, pass `-e ARGUS_ALLOW_UNAUTHENTICATED=false -e ARGUS_API_KEY=<strong-key> -e ARGUS_SECRET_KEY=<strong-secret>`.)*

### Option B: Docker Compose (Standalone, No Build Required)

Download `docker-compose.yml` from [GitHub Releases](https://github.com/Weappex/argus/releases) (or use the one in this repo) and run:

```bash
docker compose up -d
```

This pulls `ghcr.io/weappex/argus:latest` directly with `extra_hosts` preconfigured for `host.docker.internal`. *(To build from source instead, uncomment `build: .` in `docker-compose.yml` and run `docker compose up --build -d`.)*

- **Web UI:** `http://localhost:3005`
- **API Server:** `http://localhost:4700`
- **Health Check:** `http://localhost:4700/api/health`

### Option C: Local Stack (Node 22+ & pnpm)

```bash
git clone https://github.com/Weappex/argus.git argus
cd argus
pnpm install
cp .env.example .env
pnpm build
pnpm argus serve
```

*(For hot-reload development, run `pnpm dev` instead of `pnpm argus serve`.)*

---

## CLI Reference

```bash
# Scaffold .argus/config.json with {{env:...}} secret templates
pnpm argus init --base-url http://127.0.0.1:5000 --source http://127.0.0.1:5000/swagger/v1/swagger.json

# Discover endpoints from OpenAPI, Postman, GraphQL, or local source directory
pnpm argus scan ./path/to/backend --type code --save blueprint.json

# Run full REST suite with auth, auto-refine, report export & CI health gate
pnpm argus test \
  --config .argus/config.json \
  --auth-token "{{env:ARGUS_AUTH_TOKEN}}" \
  -H "X-Tenant-Id: default" \
  --auto-refine \
  --fail-under 85 \
  --report html \
  --save-report argus-report.html

# WebSocket / SignalR smoke test
pnpm argus ws wss://localhost:7265/hubs/chat --spec ws-test.json --timeout 10000

# gRPC reflection inspection & unary invocation
pnpm argus grpc 127.0.0.1:50051 --reflect --list
pnpm argus grpc 127.0.0.1:50051 pkg.Service/Method --reflect -d '{"page":1}'

# High-concurrency HTTP load test with SLA threshold gates
pnpm argus load http://127.0.0.1:5000/api/items \
  --vus 25 --duration 30 --ramp-up 5 \
  --p95-max 500 --max-error-rate 1

# Generate a post-test Frontend Implementation Guide
pnpm argus guide <projectId> --stack nextjs --format html --lang bilingual -o guide.html
```

Ready-to-copy CI/CD pipelines:
- **GitHub Actions:** [`docs/ci/github-actions.yml`](./docs/ci/github-actions.yml)
- **Azure DevOps (with JUnit XML test publishing):** [`docs/ci/azure-pipelines.yml`](./docs/ci/azure-pipelines.yml)

---

## MCP Server (37 Zero-LLM Tools)

Register Argus MCP in your AI client (`mcp_config.json`, `.mcp.json`, Claude Desktop, Cursor, or Antigravity):

### Option 1: Docker (No Clone Required)

If the `argus` container is already running (via Option A or Option B above), no `ARGUS_API_KEY` or extra env vars are needed for local use:

```json
{
  "mcpServers": {
    "argus": {
      "command": "docker",
      "args": ["exec", "-i", "argus", "node", "packages/mcp/dist/index.js"]
    }
  }
}
```

### Option 2: Local Node Build

Build `@argus/mcp` via `pnpm build`, then point your AI client to `packages/mcp/dist/index.js`:

```json
{
  "mcpServers": {
    "argus-mcp": {
      "command": "node",
      "args": ["/path/to/argus/packages/mcp/dist/index.js"],
      "env": {
        "ARGUS_SERVER_URL": "http://127.0.0.1:4700"
      }
    }
  }
}
```

*(If connecting to a remote/team Argus server protected with `ARGUS_API_KEY`, set `ARGUS_SERVER_URL` to that server's URL and pass `ARGUS_API_KEY` in `env`.)*

All **37 MCP tools** grouped by workflow:
- **Projects (4):** `argus_create_project`, `argus_list_projects`, `argus_get_project`, `argus_update_project`
- **Discovery & Analysis (4):** `argus_scan_api`, `argus_list_endpoints`, `argus_analyze_api`, `argus_import_blueprint`
- **Scenarios & Assertions (7):** `argus_list_scenarios`, `argus_add_scenario`, `argus_update_scenario`, `argus_batch_upsert_scenarios`, `argus_delete_scenario`, `argus_run_scenario`, `argus_get_response_fields`
- **Execution & Self-Healing (4):** `argus_run_tests`, `argus_auto_refine`, `argus_full_pipeline`, `argus_send_request`
- **Multi-Persona Flows (3):** `argus_list_flows`, `argus_create_flow`, `argus_run_flow`
- **Reports & Regression Diffs (3):** `argus_get_results`, `argus_get_report`, `argus_compare_runs`
- **Frontend Integration Guides (2):** `argus_generate_frontend_guide`, `argus_get_frontend_guide`
- **Protocols — gRPC / WebSocket / SignalR (8):** `argus_discover_protocols`, `argus_get_protocol_catalog`, `argus_list_protocol_tests`, `argus_save_protocol_test`, `argus_list_protocol_runs`, `argus_run_websocket_test`, `argus_inspect_grpc_services`, `argus_run_grpc_test`
- **Load & Performance (2):** `argus_run_load_test`, `argus_get_load_run`

---

## Architecture (Turborepo Monorepo)

| Package | Responsibility |
| :--- | :--- |
| `@argus/shared` | Domain types, Zod schemas, hierarchy builder, licensing types, JSONPath helpers |
| `@argus/core` | Ingestion (`openapi`, `postman`, `graphql`, `proto`, `code` analyzers, `protocol-discovery`), execution engines (HTTP, WebSocket/SignalR, gRPC, Load), reporting (`HTML`, `Markdown`, `JSON`, `JUnit XML`, `Executive Audit`), frontend guide generator, and offline `Ed25519` license verifier |
| `@argus/server` | Fastify 5 API + SSE streaming + SQLite / Drizzle ORM + API-key auth + CORS allowlist + SSRF safety guards |
| `@argus/web` | Next.js 15 App Router UI with Dark Nebula & Porcelain Light themes, Load Studio, gRPC/SignalR Studios, Live Prototype & License Settings |
| `@argus/cli` | `init`, `scan`, `test`, `ws`, `grpc`, `load`, `guide`, `serve` |
| `@argus/mcp` | Stdio MCP server exposing 37 Zero-LLM tools |

---

## Verification & Development

```bash
pnpm build   # Builds all 6 packages cleanly
pnpm test    # Runs Vitest suites across @argus/core (48), @argus/server (26), and @argus/mcp (3)
```

---

## Open-Core Licensing & Commercial Options

Argus uses a transparent **Open-Core / Dual-License** model:

- **Community Edition (`AGPL-3.0-or-later`):** Free forever with no account required — full REST, gRPC, WebSocket/SignalR, Frontend Guide, 37 MCP tools, and load testing up to **15 VUs / 50 RPS**.
- **Pro Trial (14 Days, Offline):** Activate inside **Settings → License & Plan** (`/settings#license`) to evaluate unlimited load concurrency, client-branded **Executive HTML/Print-PDF Audit Reports**, and **CI JUnit XML** export.
- **Pro / Team / Enterprise Commercial Licenses:** Offline **Ed25519-signed** license keys (`ARGUS1....`) — zero phone-home telemetry, safe for air-gapped networks, and commercial closed-source rights without AGPL obligations.

See [`LICENSE`](./LICENSE) and [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) for full details.
