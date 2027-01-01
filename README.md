<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/qawire-lockup-horizontal-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/qawire-lockup-horizontal-light.svg" />
    <img alt="Qawire" src="./docs/assets/qawire-lockup-horizontal-dark.svg" height="64" />
  </picture>
</p>

# Qawire — Local-First REST, gRPC, WebSocket/SignalR & Load Testing Platform

> **One local-first workbench for contract discovery, stateful multi-persona security testing, gRPC (`v1`/`v1alpha`), WebSocket/SignalR (`0x1E`), high-concurrency load benchmarks, post-test frontend integration guides, and 47 Zero-LLM MCP tools for AI coding agents.**

[![Website](https://img.shields.io/badge/Website-qawire.weappex.com-0ea5e9.svg)](https://qawire.weappex.com/)
[![Node >= 22](https://img.shields.io/badge/node-%3E%3D22.0.0-brightgreen.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-blue.svg)](https://www.typescriptlang.org/)
[![MCP Tools](https://img.shields.io/badge/MCP%20Tools-47%20Zero--LLM-0284c7.svg)](#mcp-server-47-zero-llm-tools)
[![License](https://img.shields.io/badge/License-AGPL--3.0%20%2F%20Commercial-slate.svg)](./COMMERCIAL-LICENSE.md)
[![M8ven Score](https://m8ven.ai/badge/mcp/weappex/qawire?v=71d80e9437842084f2b4100ff73a7de4)](https://m8ven.ai/mcp/weappex/qawire?s=readme)

**Zero cloud account required.** Your OpenAPI specs, `.proto` files, bearer tokens, and test histories stay inside a local SQLite database on your machine or private Docker network.

---

## Screenshots

| Dark Carbon Dashboard | Porcelain Light Theme |
| :---: | :---: |
| ![Qawire Dark Dashboard](./docs/assets/dashboard-dark.png) | ![Qawire Light Dashboard](./docs/assets/dashboard-light.png) |

| WebSocket & SignalR Hub Tree Studio | Real-Time Load Testing & SLA Gates |
| :---: | :---: |
| ![Qawire Protocols Studio](./docs/assets/protocols-studio.png) | ![Qawire Load Testing Studio](./docs/assets/load-testing.png) |

---

## Why Qawire?

Most teams juggle 3–4 disconnected tools: a REST client, a separate gRPC tool, custom scripts for SignalR/WebSockets, and a CLI load generator — and none of them expose a clean MCP surface for coding agents or generate a frontend integration guide from live responses.

- **Works with any backend stack:** OpenAPI/Swagger, Postman Collections, GraphQL, gRPC Server Reflection / `.proto`, Raw WebSocket, and ASP.NET Core SignalR (`\x1E` record-separator framing). Built-in source analyzers also scan **ASP.NET Core, NestJS, Express, FastAPI, and Django REST**.
- **Stateful multi-persona & security testing:** Define personas (e.g., `customer`, `manager`, `admin`), chain extracted IDs/tokens across DAG flows, run RBAC/IDOR checks, validate response schemas, and auto-refine flaky assertions.
- **Built-in gRPC & SignalR Studios:** Automatic `grpc.reflection.v1` + `v1alpha` fallback, transitive `.proto` dependency resolution, self-signed TLS toggle (`dotnet dev-certs`), searchable controller/service trees, and 1-click SignalR presets.
- **High-concurrency Load Testing:** `staged_vus` and `constant_rps` modes with live 1Hz SSE telemetry charts (`P50 / P90 / P95 / P99`, Peak RPS, Error Rate) and automated threshold gates.
- **Post-Test Frontend Integration Guide + Live Prototype:** Turn verified API runs into actionable Next.js, Flutter, Vue, or framework-agnostic integration docs with an interactive light/dark preview sandbox.
- **Agent-Native (47 Zero-LLM MCP Tools):** Let Cursor, Claude Code, Windsurf, or Antigravity inspect endpoints, run gRPC/SignalR probes, trigger load tests, and read real response schemas without burning LLM tokens inside the server.
- **Dark Nebula & Porcelain Precision Light UI:** Zero-FOUC theme toggle synced with local storage and settings.

---

## Honest Comparison

| Capability | Qawire (Open-Core) | Postman | Bruno | k6 |
| :--- | :---: | :---: | :---: | :---: |
| 100% Local-First (No Cloud Sync Required) | Yes (SQLite) | Cloud-first | Yes (Git files) | CLI |
| REST + OpenAPI / Postman / GraphQL | Yes | Yes | Yes | Scripted |
| gRPC Reflection (`v1`/`v1alpha`) + Service Tree | Lifetime / Pro (14d Trial) | Partial | Beta | Plugin/JS |
| ASP.NET Core SignalR (`0x1E`) Framing | Native (Lifetime / Pro) | Manual | No | Scripted |
| Built-in Load Testing (`P50/P95/P99` + SSE UI) | Yes (15 Free · 100 Lifetime · 500 Pro) | Cloud Add-on | No | Yes (Best-in-class CLI) |
| Multi-Persona Stateful Flow Chaining | 2 Flows Free · Multi-Persona Pro | Manual Scripts | Manual Scripts | Scripted |
| Post-Test Frontend Guide & Live Prototype | Pro / Trial | No | No | No |
| Zero-LLM MCP Server for AI Agents | **47 tools** + QuickJS Code Mode | Limited | No | No |
| Print-Ready Executive Audit Report | Pro / Trial | No | No | External |

*Note: If you only need distributed cloud load generation across dozens of regions, k6 is purpose-built for that. Qawire shines when one team wants functional QA, security, gRPC, SignalR, local load testing, and AI-agent tooling in one self-hosted platform.*

---

## 30-Second Quick Start

### Option A: Instant Docker Run (No Clone, No Build)

Native multi-arch image (`linux/amd64` + `linux/arm64` for Apple Silicon Macs):

**Linux / macOS:**
```bash
docker run -d --name qawire \
  -p 3005:3005 -p 4700:4700 \
  -v qawire-data:/app/data \
  --add-host=host.docker.internal:host-gateway \
  ghcr.io/weappex/qawire:latest
```

**Windows (PowerShell — 1 line):**
```powershell
docker run -d --name qawire -p 3005:3005 -p 4700:4700 -v qawire-data:/app/data --add-host=host.docker.internal:host-gateway ghcr.io/weappex/qawire:latest; Start-Process http://localhost:3005
```

Open **`http://localhost:3005`** (API runs on **`http://localhost:4700`**) and click **`Launch Live Demo`** on the dashboard to seed and scan the built-in interactive e-commerce sandbox in one click.

*(To test an API running on your host machine from inside Docker, target `http://host.docker.internal:<port>` instead of `localhost`. Download compose files & CI templates from [GitHub Releases](https://github.com/Weappex/qawire/releases). For production/team servers, pass `-e QAWIRE_ALLOW_UNAUTHENTICATED=false -e QAWIRE_API_KEY=<strong-key> -e QAWIRE_SECRET_KEY=<strong-secret>`.)*

### Option B: Docker Compose (Standalone, No Build Required)

Download `docker-compose.yml` from [GitHub Releases](https://github.com/Weappex/qawire/releases) (or use the one in this repo) and run:

```bash
docker compose up -d
```

This pulls `ghcr.io/weappex/qawire:latest` directly with `extra_hosts` preconfigured for `host.docker.internal`. *(To build from source instead, uncomment `build: .` in `docker-compose.yml` and run `docker compose up --build -d`.)*

- **Web UI:** `http://localhost:3005`
- **API Server:** `http://localhost:4700`
- **Health Check:** `http://localhost:4700/api/health`

### Option C: Local Stack (Node 22+ & pnpm)

```bash
git clone https://github.com/Weappex/qawire.git qawire
cd qawire
pnpm install
cp .env.example .env
pnpm build
pnpm qawire serve
```

*(For hot-reload development, run `pnpm dev` instead of `pnpm qawire serve`.)*

> **Database Migration Note (`argus.db` → `qawire.db`):** The default SQLite database path changed from `./data/argus.db` to `./data/qawire.db`. If you are upgrading from an earlier Argus installation and want to keep existing projects, either rename `./data/argus.db` to `./data/qawire.db` (along with `-wal`/`-shm` sidecars if present) or set `DATABASE_PATH=./data/argus.db` in `.env`.

---

## CLI Reference

```bash
# Scaffold .qawire/config.json with {{env:...}} secret templates
pnpm qawire init --base-url http://127.0.0.1:5000 --source http://127.0.0.1:5000/swagger/v1/swagger.json

# Discover endpoints from OpenAPI, Postman, GraphQL, or local source directory
pnpm qawire scan ./path/to/backend --type code --save blueprint.json

# Run full REST suite with auth, auto-refine, report export & CI health gate
pnpm qawire test \
  --config .qawire/config.json \
  --auth-token "{{env:QAWIRE_AUTH_TOKEN}}" \
  -H "X-Tenant-Id: default" \
  --auto-refine \
  --fail-under 85 \
  --report html \
  --save-report qawire-report.html

# WebSocket / SignalR smoke test
pnpm qawire ws wss://localhost:7265/hubs/chat --spec ws-test.json --timeout 10000

# gRPC reflection inspection & unary invocation
pnpm qawire grpc 127.0.0.1:50051 --reflect --list
pnpm qawire grpc 127.0.0.1:50051 pkg.Service/Method --reflect -d '{"page":1}'

# High-concurrency HTTP load test with SLA threshold gates
pnpm qawire load http://127.0.0.1:5000/api/items \
  --vus 25 --duration 30 --ramp-up 5 \
  --p95-max 500 --max-error-rate 1

# Generate a post-test Frontend Implementation Guide
pnpm qawire guide <projectId> --stack nextjs --format html --lang bilingual -o guide.html
```

Ready-to-copy CI/CD pipelines:
- **GitHub Actions:** [`docs/ci/github-actions.yml`](./docs/ci/github-actions.yml)
- **Azure DevOps (with JUnit XML test publishing):** [`docs/ci/azure-pipelines.yml`](./docs/ci/azure-pipelines.yml)

---

## MCP Server (47 Zero-LLM Tools)

Register Qawire MCP in your AI client (`mcp_config.json`, `.mcp.json`, Claude Desktop, Cursor, or Antigravity):

### Option 1: Docker (No Clone Required)

If the `qawire` container is already running (via Option A or Option B above), no `QAWIRE_API_KEY` or extra env vars are needed for local use:

```json
{
  "mcpServers": {
    "qawire": {
      "command": "docker",
      "args": ["exec", "-i", "qawire", "node", "packages/mcp/dist/index.js"]
    }
  }
}
```

### Option 2: Local Node Build

Build `@qawire/mcp` via `pnpm build`, then point your AI client to `packages/mcp/dist/index.js`:

```json
{
  "mcpServers": {
    "qawire-mcp": {
      "command": "node",
      "args": ["/path/to/qawire/packages/mcp/dist/index.js"],
      "env": {
        "QAWIRE_SERVER_URL": "http://127.0.0.1:4700"
      }
    }
  }
}
```

*(If connecting to a remote/team Qawire server protected with `QAWIRE_API_KEY`, set `QAWIRE_SERVER_URL` to that server's URL and pass `QAWIRE_API_KEY` in `env`.)*

All **47 MCP tools** grouped by workflow:
- **Projects, Environments & System (8):** `qawire_create_project`, `qawire_list_projects`, `qawire_get_project`, `qawire_update_project`, `qawire_delete_project`, `qawire_activate_environment`, `qawire_get_settings`, `qawire_get_license`
- **Discovery & Analysis (5):** `qawire_scan_api`, `qawire_list_endpoints`, `qawire_analyze_api`, `qawire_import_blueprint`, `qawire_get_drift`
- **Scenarios & Assertions (8):** `qawire_list_scenarios`, `qawire_add_scenario`, `qawire_update_scenario`, `qawire_batch_upsert_scenarios`, `qawire_delete_scenario`, `qawire_run_scenario`, `qawire_get_response_fields`, `qawire_compose_assertions`
- **Execution, Webhooks & Self-Healing (5):** `qawire_run_tests`, `qawire_auto_refine`, `qawire_full_pipeline`, `qawire_send_request`, `qawire_test_webhook`
- **Multi-Persona Flows (4):** `qawire_list_flows`, `qawire_create_flow`, `qawire_run_flow`, `qawire_delete_flow`
- **Reports & Regression Diffs (4):** `qawire_get_results`, `qawire_get_report`, `qawire_compare_runs`, `qawire_get_executive_report`
- **Frontend Integration Guides (2):** `qawire_generate_frontend_guide`, `qawire_get_frontend_guide`
- **Protocols — gRPC / WebSocket / SignalR (9):** `qawire_discover_protocols`, `qawire_get_protocol_catalog`, `qawire_list_protocol_tests`, `qawire_save_protocol_test`, `qawire_delete_protocol_test`, `qawire_list_protocol_runs`, `qawire_run_websocket_test`, `qawire_inspect_grpc_services`, `qawire_run_grpc_test`
- **Load & Performance (2):** `qawire_run_load_test`, `qawire_get_load_run`

### Tool Exposure Modes (`QAWIRE_MCP_MODE`) & QuickJS-WASM Code Mode

Qawire MCP supports 3 exposure modes via `QAWIRE_MCP_MODE` (default: `full` for 100% backward compatibility):

| Mode | Tools Exposed | Description |
| :--- | :---: | :--- |
| **`full`** *(default)* | 47 | All individual tools across every workflow |
| **`unified`** | 14 | 11 strictly cohesive domain tools (`qawire_projects`, `qawire_discovery`, `qawire_scenarios`, `qawire_runs`, `qawire_flows`, `qawire_protocols`, `qawire_load`, `qawire_guide`, `qawire_http`, `qawire_webhooks`, `qawire_platform`) + 3 Code Mode tools |
| **`code`** | 3 | `qawire_sdk_docs`, `qawire_execute_readonly`, and `qawire_execute` inside a hardened QuickJS-WASM sandbox |

Example single-turn workflow in `unified` or `code` mode (`qawire_execute`):

```js
const p = await qawire.projects.create({ name: 'Audit', baseUrl: 'http://localhost:5073', sourceType: 'openapi', sourceValue: 'http://localhost:5073/swagger/v1/swagger.json' });
try {
  await qawire.discovery.scan(p.id, { pruneStale: true });
  const publicEps = (await qawire.discovery.listAllEndpoints(p.id)).filter(e => !e.authRequired);
  const r1 = await qawire.runs.runTests(p.id, { isolatedState: true });
  return { publicCount: publicEps.length, health: r1.healthScore };
} finally {
  await qawire.projects.delete(p.id);
}
```

Sandbox guardrails (`quickjs-emscripten` WASM): zero host globals (`fs`, `fetch`, `http`, `child_process`, `process`, `require`), 64 MB heap cap, 512 KB stack, 60s CPU interrupt deadline, max 200 SDK calls/script, and 64 KB output truncation. `qawire_execute_readonly` physically omits all mutating methods, `http`, and `webhooks`.

---

## Architecture (Turborepo Monorepo)

| Package | Responsibility |
| :--- | :--- |
| `@qawire/shared` | Domain types, Zod schemas, hierarchy builder, licensing types, JSONPath helpers |
| `@qawire/sdk` | Typed 11-namespace SDK wrapper (`createQawireSdk`, `createReadonlyQawireSdk`), loop helpers, and compact `.d.ts` docs over `QawireApiClient` |
| `@qawire/core` | Ingestion (`openapi`, `postman`, `graphql`, `proto`, `code` analyzers, `protocol-discovery`), execution engines (HTTP, WebSocket/SignalR, gRPC, Load), reporting (`HTML`, `Markdown`, `JSON`, `JUnit XML`, `Executive Audit`), frontend guide generator, and offline `Ed25519` license verifier |
| `@qawire/server` | Fastify 5 API + SSE streaming + SQLite / Drizzle ORM + API-key auth + CORS allowlist + SSRF safety guards |
| `@qawire/web` | Next.js 15 App Router UI with Dark Nebula & Porcelain Light themes, Load Studio, gRPC/SignalR Studios, Live Prototype & License Settings |
| `@qawire/cli` | `init`, `scan`, `test`, `ws`, `grpc`, `load`, `guide`, `serve` |
| `@qawire/mcp` | Stdio MCP server supporting `QAWIRE_MCP_MODE=full|unified|code` with hardened QuickJS-WASM Code Mode |

---

## Verification & Development

```bash
pnpm build   # Builds all 7 packages cleanly
pnpm test    # Runs 136 Vitest tests across @qawire/core (74), @qawire/server (44), @qawire/mcp (15), and @qawire/sdk (3)
```

---

## Open-Core Licensing & Commercial Options

Qawire uses a transparent **Open-Core / Dual-License** model with both a **one-time Lifetime** option and **Monthly / Annual All-Access** plans:

- **Community Edition (`AGPL-3.0-or-later`):** Free forever with no account required — REST discovery (OpenAPI, Postman, GraphQL, Code Scan), single-persona functional tests & auto-refine, up to **2 Business Flows**, **47 Zero-LLM MCP tools** (+ QuickJS-WASM Code Mode), HTML/Markdown/JSON reports, and load testing up to **15 VUs / 50 RPS**.
- **Lifetime (One-Time Perpetual Key):** Pay once, keep forever — unlocks **gRPC & WebSocket/SignalR Studios**, **unlimited Business Flows**, load testing up to **100 VUs / 1,000 RPS**, and commercial rights without AGPL obligations.
- **Pro Monthly / Annual (All-Access) & 14-Day Offline Trial:** Lower recurring price with **every feature unlocked** — high-concurrency load testing (**500 VUs / 10,000 RPS**), **Multi-Persona RBAC/IDOR security**, **Post-Test Frontend Integration Guides & Live Prototype**, client-branded **Executive HTML/Print-PDF Audit Reports**, and **CI/CD JUnit XML** gates. Start a local 14-day Trial inside **Settings → License & Plan** (`/settings#license`) with zero credit card or cloud signup.
- **Team & Enterprise:** Everything in Pro plus `team_on_premise` commercial deployment rights, air-gapped Docker support, and offline **Ed25519-signed** license keys (`QAWIRE1....`) with zero phone-home telemetry.

See [`LICENSE`](./LICENSE) and [`COMMERCIAL-LICENSE.md`](./COMMERCIAL-LICENSE.md) for full details.

Website: [qawire.weappex.com](https://qawire.weappex.com/) · Commercial & licensing inquiries: [sales@qawire.weappex.com](mailto:sales@qawire.weappex.com)
