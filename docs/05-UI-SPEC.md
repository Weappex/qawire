# Argus — Web UI Specification

> Every page, every component, every interaction.

---

## Table of Contents

1. [Design System](#1-design-system)
2. [Layout Structure](#2-layout-structure)
3. [Page 1: Dashboard](#3-page-1-dashboard)
4. [Page 2: New Project Wizard](#4-page-2-new-project-wizard)
5. [Page 3: Project Overview](#5-page-3-project-overview)
6. [Page 4: Endpoint Explorer](#6-page-4-endpoint-explorer)
7. [Page 5: Endpoint Detail](#7-page-5-endpoint-detail)
8. [Page 6: Manual Tester](#8-page-6-manual-tester)
9. [Page 7: Business Flows](#9-page-7-business-flows)
10. [Page 8: Test Runner](#10-page-8-test-runner)
11. [Page 9: Run Detail](#11-page-9-run-detail)
12. [Page 10: Reports](#12-page-10-reports)
13. [Page 11: Report Viewer](#13-page-11-report-viewer)
14. [Page 12: Settings](#14-page-12-settings)

---

## 1. Design System

### Theme

```
Brand Color:  #6366F1 (Indigo 500 — "Argus Purple")
Success:      #22C55E (Green 500)
Failure:      #EF4444 (Red 500)
Warning:      #F59E0B (Amber 500)
Info:         #3B82F6 (Blue 500)

Background:   #0F172A (Slate 900 — dark mode default)
Surface:      #1E293B (Slate 800)
Border:       #334155 (Slate 700)
Text Primary: #F8FAFC (Slate 50)
Text Secondary: #94A3B8 (Slate 400)
Text Muted:   #64748B (Slate 500)
```

### HTTP Method Colors

```
GET:     #22C55E (Green)   — badge bg: green-500/10, text: green-400
POST:    #3B82F6 (Blue)    — badge bg: blue-500/10, text: blue-400
PUT:     #F59E0B (Amber)   — badge bg: amber-500/10, text: amber-400
PATCH:   #A855F7 (Purple)  — badge bg: purple-500/10, text: purple-400
DELETE:  #EF4444 (Red)     — badge bg: red-500/10, text: red-400
```

### Test Status Colors

```
✅ Passed:  #22C55E (Green)
❌ Failed:  #EF4444 (Red)
⚠️ Warning: #F59E0B (Amber)
⏭️ Skipped: #64748B (Slate 500)
💥 Error:   #DC2626 (Red 600)
```

### Typography

```
Font:         Inter (sans-serif)
Mono:         JetBrains Mono (code, JSON, URLs)
Heading 1:    text-2xl font-bold
Heading 2:    text-xl font-semibold
Heading 3:    text-lg font-medium
Body:         text-sm
Code:         text-sm font-mono
```

---

## 2. Layout Structure

```
┌────────────────────────────────────────────────────────────┐
│ ┌──────┐                                                   │
│ │      │  ┌──────────────────────────────────────────────┐ │
│ │  S   │  │  Header (breadcrumb + actions)               │ │
│ │  I   │  ├──────────────────────────────────────────────┤ │
│ │  D   │  │                                              │ │
│ │  E   │  │                                              │ │
│ │  B   │  │            Main Content Area                 │ │
│ │  A   │  │                                              │ │
│ │  R   │  │                                              │ │
│ │      │  │                                              │ │
│ │  64px│  │                                              │ │
│ │ wide │  │                                              │ │
│ │      │  │                                              │ │
│ │      │  │                                              │ │
│ └──────┘  └──────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────┘
```

### Sidebar (`components/layout/sidebar.tsx`)

```
┌────────┐
│  🔱    │  Argus logo/icon
│        │
│  📊    │  Dashboard          /
│  ➕    │  New Project        /projects/new
│        │
│ ─────  │  (separator)
│        │
│  📁    │  Project 1          /projects/:id
│  📁    │  Project 2          /projects/:id
│  📁    │  Project 3          /projects/:id
│        │
│ ─────  │  (separator)
│        │
│  ⚙️    │  Settings           /settings
│  🌙    │  Theme Toggle
│        │
└────────┘

Collapsed: 64px (icons only)
Expanded: 240px (icons + labels, on hover)
```

### Project Sub-Navigation (Tabs)

```
When inside a project, show tab bar below header:

┌────────────────────────────────────────────────────────────┐
│  Overview │ Endpoints │ Manual │ Flows │ Runs │ Reports   │
└────────────────────────────────────────────────────────────┘
```

---

## 3. Page 1: Dashboard

**Route:** `/`
**Purpose:** Show all projects at a glance.

```
┌──────────────────────────────────────────────────────────────┐
│ Dashboard                                        [+ New Project]│
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌──────────── Stats Bar ────────────────────────────────┐   │
│  │  🔗 3 Projects  │  📡 67 Endpoints  │  🧪 1,245 Tests │   │
│  │  ✅ 89.2% Pass  │  🐛 12 Bugs      │  🔒 3 Security  │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌── Project Card ──────────────────────────────────────┐   │
│  │  📁 My E-Commerce API                    Score: 72   │   │
│  │  https://api.mystore.com/v1               ████████░░  │   │
│  │                                                      │   │
│  │  23 endpoints │ 489 scenarios │ Last: 2h ago          │   │
│  │  ✅ 442  ❌ 35  ⚠️ 7  ⏭️ 5                           │   │
│  │                                                      │   │
│  │  [Scan] [Test] [View] [⋮ More]                       │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌── Project Card ──────────────────────────────────────┐   │
│  │  📁 Payment Gateway API                   Score: 95   │   │
│  │  https://pay.mycompany.com/api            ██████████  │   │
│  │                                                      │   │
│  │  12 endpoints │ 198 scenarios │ Last: 1d ago          │   │
│  │  ✅ 195  ❌ 2  ⚠️ 1  ⏭️ 0                            │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌── Recent Runs Table ─────────────────────────────────┐   │
│  │  Run         │ Project     │ Status   │ Pass │ Time   │   │
│  │ ─────────────┼─────────────┼──────────┼──────┼─────── │   │
│  │  run_xyz789  │ E-Commerce  │ ✅ Done  │ 90%  │ 4m 32s │   │
│  │  run_abc456  │ Payment     │ ✅ Done  │ 98%  │ 1m 15s │   │
│  │  run_def123  │ E-Commerce  │ ❌ Error │  —   │   —    │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

### Components

| Component | File | Description |
|---|---|---|
| `StatsBar` | `components/dashboard/stats-bar.tsx` | Aggregate stats across all projects |
| `ProjectCard` | `components/dashboard/project-card.tsx` | Project summary with health score, quick actions |
| `RecentRuns` | `components/dashboard/recent-runs.tsx` | Table of latest test runs across all projects |

### API Calls

| Action | Endpoint | Trigger |
|---|---|---|
| Load projects | `GET /api/projects` | Page load |
| Load recent runs | `GET /api/projects/:id/runs?limit=5` for each project | Page load |
| New project | Navigate to `/projects/new` | Click "+ New Project" |
| Quick scan | `POST /api/projects/:id/scan` | Click "Scan" on card |
| Quick test | `POST /api/projects/:id/test` | Click "Test" on card |

---

## 4. Page 2: New Project Wizard

**Route:** `/projects/new`
**Purpose:** Step-by-step project creation.

```
┌──────────────────────────────────────────────────────────────┐
│ New Project                                                  │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  Step 1 of 3: Source                                         │
│  ○────●────○                                                 │
│                                                              │
│  How do you want to import your API?                         │
│                                                              │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐           │
│  │  🔗 URL     │ │  📄 Spec   │ │  📮 Postman │           │
│  │  Enter base │ │  OpenAPI/   │ │  Import     │           │
│  │  URL        │ │  Swagger    │ │  Collection │           │
│  └─────────────┘ └─────────────┘ └─────────────┘           │
│                                                              │
│  ┌─────────────┐ ┌─────────────┐ ┌─────────────┐           │
│  │  💻 Code    │ │  📋 Blueprint│ │  💬 Describe│           │
│  │  Analyze    │ │  Import JSON │ │  Natural    │           │
│  │  source code│ │              │ │  language   │           │
│  └─────────────┘ └─────────────┘ └─────────────┘           │
│                                                              │
│  ─── Selected: OpenAPI Spec ───                              │
│                                                              │
│  Spec URL or file:                                           │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ https://api.mystore.com/v1/swagger.json              │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  Or drag & drop a file: [Browse Files]                       │
│                                                              │
│                                              [Next →]        │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  Step 2 of 3: Configuration                                  │
│                                                              │
│  Project Name:                                               │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ My E-Commerce API                                    │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  Base URL:                                                   │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ https://api.mystore.com/v1                           │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  Authentication:                                             │
│  ┌──────────────────────────────────────────────────────┐   │
│  │ [▼ Login Endpoint                                  ] │   │
│  │                                                      │   │
│  │ Login Path:  /auth/login                             │   │
│  │ Method:      POST                                    │   │
│  │ Email:       test@example.com                        │   │
│  │ Password:    ••••••••                                │   │
│  │ Token Path:  $.data.accessToken                      │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│                                   [← Back]  [Next →]         │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  Step 3 of 3: Review & Create                                │
│                                                              │
│  Name:   My E-Commerce API                                   │
│  URL:    https://api.mystore.com/v1                          │
│  Source: OpenAPI Spec                                         │
│  Auth:   Login Endpoint (/auth/login)                        │
│                                                              │
│  ☑ Scan endpoints immediately after creation                 │
│  ☑ Run AI analysis after scan                                │
│  ☐ Run tests after analysis                                  │
│                                                              │
│                           [← Back]  [Create Project]         │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

## 5. Page 3: Project Overview

**Route:** `/projects/:id`
**Purpose:** Project summary with health score and quick actions.

```
┌──────────────────────────────────────────────────────────────┐
│ My E-Commerce API                        [Scan] [Test] [⋮]  │
│ https://api.mystore.com/v1                                   │
├──────────────────────────────────────────────────────────────┤
│ Overview │ Endpoints │ Manual │ Flows │ Runs │ Reports       │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌─── Health Score ───┐  ┌─── Quick Stats ──────────────┐   │
│  │                    │  │                                │   │
│  │      ┌────┐        │  │  📡 23 Endpoints              │   │
│  │      │ 72 │        │  │  📝 489 Test Scenarios         │   │
│  │      │ C+ │        │  │  ✅ 442 Passed (90.4%)         │   │
│  │      └────┘        │  │  ❌ 35 Failed                  │   │
│  │   ██████████░░░░   │  │  🐛 8 Bugs Found              │   │
│  │                    │  │  🔒 2 Security Issues           │   │
│  │  Last test: 2h ago │  │  ⏱️ Avg Response: 312ms        │   │
│  └────────────────────┘  └──────────────────────────────┘   │
│                                                              │
│  ┌─── Coverage by Category (Pie Chart) ─────────────────┐   │
│  │                                                      │   │
│  │   Happy Path:   ████████████████████  100% (23/23)   │   │
│  │   Validation:   ████████████████░░░░   90% (141/156) │   │
│  │   Security:     ███████████████░░░░░   88% (78/89)   │   │
│  │   Edge Cases:   ████████████████░░░░   93% (125/134) │   │
│  │   Auth:         ████████████████████  100% (45/45)   │   │
│  │   Business:     ██████████████░░░░░░   85% (34/40)   │   │
│  │                                                      │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌─── Top Failing Endpoints ────────────────────────────┐   │
│  │  ❌ POST /auth/register     — 7 failures (security)  │   │
│  │  ❌ POST /checkout          — 5 failures (validation) │   │
│  │  ❌ POST /cart/items        — 3 failures (edge case)  │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌─── Recent Runs ──────────────────────────────────────┐   │
│  │  Run ID     │ Scope │ Status │ Pass Rate │ Duration  │   │
│  │  run_xyz789 │ Full  │ ✅     │ 90.4%     │ 4m 32s    │   │
│  │  run_abc456 │ Full  │ ✅     │ 88.1%     │ 4m 50s    │   │
│  │  run_prev   │ Flow  │ ✅     │ 100%      │ 0m 45s    │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

## 6. Page 4: Endpoint Explorer

**Route:** `/projects/:id/endpoints`
**Purpose:** Browse all endpoints — like Swagger UI but smarter.

```
┌──────────────────────────────────────────────────────────────┐
│ Endpoints (23)                              [🔍 Search...]   │
│                                                              │
│ Filter: [All Methods ▼] [All Tags ▼] [All Status ▼]         │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ── auth (4 endpoints) ──────────────────────────────────    │
│                                                              │
│  ┌── Endpoint Card (collapsed) ─────────────────────────┐   │
│  │ POST  /api/auth/register        🔓 No auth           │   │
│  │ Register new user               ❌ 7 failures         │   │
│  │ 5 fields │ 18 validations │ 42 scenarios              │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌── Endpoint Card (expanded) ──────────────────────────┐   │
│  │ POST  /api/auth/login           🔓 No auth    [Test] │   │
│  │ Login and get access token      ✅ All passed         │   │
│  │ 2 fields │ 8 validations │ 24 scenarios               │   │
│  │                                                      │   │
│  │ Request Body:                                        │   │
│  │ ┌──────────────────────────────────────────────────┐ │   │
│  │ │ {                                                │ │   │
│  │ │   "email": "string (email, required, unique)"    │ │   │
│  │ │   "password": "string (required, min:8)"         │ │   │
│  │ │ }                                                │ │   │
│  │ └──────────────────────────────────────────────────┘ │   │
│  │                                                      │   │
│  │ Validations:                                         │   │
│  │  email:    [required] [format:email] [unique]        │   │
│  │  password: [required] [minLength:8] [custom:strong]  │   │
│  │                                                      │   │
│  │ [View Detail →]  [Send Request]  [Run Tests]         │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ── products (3 endpoints) ──────────────────────────────    │
│                                                              │
│  GET   /api/products               🔒 Bearer    ✅ All ok   │
│  GET   /api/products/:id           🔒 Bearer    ✅ All ok   │
│  POST  /api/products               🔒 Admin     ✅ All ok   │
│                                                              │
│  ── cart (4 endpoints) ──────────────────────────────────    │
│                                                              │
│  GET    /api/cart                   🔒 Bearer    ✅ All ok   │
│  POST   /api/cart/items            🔒 Bearer    ❌ 3 fails  │
│  PUT    /api/cart/items/:id        🔒 Bearer    ✅ All ok   │
│  DELETE /api/cart/items/:id        🔒 Bearer    ✅ All ok   │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

## 7. Page 5: Endpoint Detail

**Route:** `/projects/:id/endpoints/:eid`
**Purpose:** Deep dive into a single endpoint — fields, validations, scenarios, results.

```
┌──────────────────────────────────────────────────────────────┐
│ POST /api/auth/register                                      │
│ Register new user                    [Probe] [Test] [Send]   │
├──────────────────────────────────────────────────────────────┤
│ Fields │ Validations │ Scenarios │ Results │ History          │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ── Fields Tab ──────────────────────────────────────────    │
│                                                              │
│  ┌── Field Table ───────────────────────────────────────┐   │
│  │ Field     │ Location│ Type   │ Required│ Validations │   │
│  │───────────┼─────────┼────────┼─────────┼─────────────│   │
│  │ username  │ body    │ string │ ✅ Yes  │ 5 rules     │   │
│  │ email     │ body    │ email  │ ✅ Yes  │ 3 rules     │   │
│  │ password  │ body    │ string │ ✅ Yes  │ 3 rules     │   │
│  │ firstName │ body    │ string │ ❌ No   │ 1 rule      │   │
│  │ lastName  │ body    │ string │ ❌ No   │ 1 rule      │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ── Validations Tab (expanded for "username") ───────────    │
│                                                              │
│  Field: username (string)                                    │
│                                                              │
│  ┌── Validation List ───────────────────────────────────┐   │
│  │  ✅ required                                         │   │
│  │     Status: 400 │ "Username is required"              │   │
│  │     Verified: ✅ Probed at 2026-11-18 22:30           │   │
│  │                                                      │   │
│  │  ✅ minLength: 3                                     │   │
│  │     Status: 400 │ "Must be at least 3 characters"    │   │
│  │     Verified: ✅ Probed                               │   │
│  │                                                      │   │
│  │  ✅ maxLength: 50                                    │   │
│  │     Status: 400 │ "Cannot exceed 50 characters"      │   │
│  │     Verified: ✅ Probed                               │   │
│  │                                                      │   │
│  │  ✅ unique                                           │   │
│  │     Status: 409 │ "Username already exists"           │   │
│  │     Verified: ✅ Probed                               │   │
│  │                                                      │   │
│  │  ✅ pattern: ^[a-zA-Z0-9_]+$                        │   │
│  │     Status: 400 │ "Only letters, numbers, underscore"│   │
│  │     Verified: ✅ Probed                               │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ── Scenarios Tab ───────────────────────────────────────    │
│                                                              │
│  Filter: [All ▼] Group by: [Category ▼]                      │
│                                                              │
│  Happy (3):                                                  │
│  │  ✅ Successful registration with valid data               │
│  │  ✅ Registration with all optional fields                 │
│  │  ✅ Minimum valid registration (required only)            │
│                                                              │
│  Validation (15):                                            │
│  │  ✅ Register without username                             │
│  │  ✅ Register without email                                │
│  │  ❌ Register with duplicate email ← Expected 409, got 200 │
│  │  ✅ Register with short username (< 3)                    │
│  │  ...                                                      │
│                                                              │
│  Security (8):                                               │
│  │  ❌ SQL injection in username ← Accepted! Expected 400    │
│  │  ❌ XSS in username ← Not sanitized!                     │
│  │  ✅ Mass assignment rejected                              │
│  │  ...                                                      │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

## 8. Page 6: Manual Tester

**Route:** `/projects/:id/manual`
**Purpose:** Postman-like manual request sender.

```
┌──────────────────────────────────────────────────────────────┐
│ Manual Tester                                                │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│ ┌── Request Panel (Left 50%) ──┐ ┌── Response Panel (50%) ──┐│
│ │                              │ │                           ││
│ │ [POST ▼] [https://api.my...] │ │  Status: 201 Created     ││
│ │                    [Send ▶]  │ │  Time: 234ms  Size: 156B ││
│ │                              │ │                           ││
│ │ ┌─ Tabs ──────────────────┐  │ │ ┌─ Tabs ──────────────┐  ││
│ │ │Params│Headers│Body│Auth │  │ │ │ Body │ Headers │ Raw │  ││
│ │ └─────────────────────────┘  │ │ └────────────────────┘  ││
│ │                              │ │                           ││
│ │ Body (JSON):                 │ │ {                         ││
│ │ ┌──────────────────────────┐ │ │   "success": true,       ││
│ │ │ {                        │ │ │   "data": {              ││
│ │ │   "username": "ahmed",   │ │ │     "id": "usr_abc",    ││
│ │ │   "email": "a@test.com", │ │ │     "username": "ahmed",││
│ │ │   "password": "Test123!" │ │ │     "email": "a@t.com"  ││
│ │ │ }                        │ │ │   }                      ││
│ │ └──────────────────────────┘ │ │ }                         ││
│ │                              │ │                           ││
│ │ Auth: [Project Default ▼]    │ │                           ││
│ │ ☑ Bearer: eyJhbG...         │ │                           ││
│ │                              │ │                           ││
│ └──────────────────────────────┘ └───────────────────────────┘│
│                                                              │
│ ┌── Request History ────────────────────────────────────┐    │
│ │  POST /auth/register  │ 201 │ 234ms │ 2 min ago       │    │
│ │  POST /auth/login     │ 200 │ 189ms │ 5 min ago       │    │
│ │  GET  /products       │ 200 │ 312ms │ 8 min ago       │    │
│ │  POST /cart/items     │ 400 │  45ms │ 10 min ago      │    │
│ └──────────────────────────────────────────────────────┘    │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

### Component Details

| Component | File | Description |
|---|---|---|
| `RequestEditor` | `components/manual/request-editor.tsx` | URL bar + method selector + send button |
| `ParamsEditor` | `components/manual/params-editor.tsx` | Key-value table for query/path params |
| `HeadersEditor` | `components/manual/headers-editor.tsx` | Key-value table for headers |
| `BodyEditor` | `components/manual/body-editor.tsx` | JSON editor with syntax highlighting (CodeMirror / Monaco) |
| `AuthConfig` | `components/manual/auth-config.tsx` | Auth type selector + config fields |
| `ResponseViewer` | `components/manual/response-viewer.tsx` | Status + timing + body + headers |
| `HistoryPanel` | `components/manual/history-panel.tsx` | Scrollable request history list |

### Interactions

- Clicking an endpoint in the Explorer auto-fills the request URL and method
- Response body has syntax highlighting and collapsible JSON nodes
- History items can be re-sent with one click
- "Save to Collection" button to save frequent requests

---

## 9. Page 7: Business Flows

**Route:** `/projects/:id/flows`

```
┌──────────────────────────────────────────────────────────────┐
│ Business Flows (4)                           [+ Add Flow]    │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌── Flow: Complete Purchase (priority: 1) ─────────────┐   │
│  │  Status: ✅ Last run passed                           │   │
│  │                                                      │   │
│  │  ┌────────┐    ┌────────┐    ┌────────┐              │   │
│  │  │Register│───▶│ Login  │───▶│Products│              │   │
│  │  │POST    │    │POST    │    │GET     │              │   │
│  │  │  ✅    │    │  ✅    │    │  ✅    │              │   │
│  │  └────────┘    └────────┘    └────┬───┘              │   │
│  │                                   │                  │   │
│  │                              ┌────▼───┐              │   │
│  │                              │Add Cart│              │   │
│  │                              │POST    │              │   │
│  │                              │  ✅    │              │   │
│  │                              └────┬───┘              │   │
│  │                                   │                  │   │
│  │                              ┌────▼───┐  ┌────────┐  │   │
│  │                              │Checkout│─▶│ Verify │  │   │
│  │                              │POST    │  │GET     │  │   │
│  │                              │  ✅    │  │  ✅    │  │   │
│  │                              └────────┘  └────────┘  │   │
│  │                                                      │   │
│  │  Data Flow:                                          │   │
│  │  Step 1 → userId, email                              │   │
│  │  Step 2 → token (used in steps 3-6)                  │   │
│  │  Step 3 → productId                                  │   │
│  │  Step 4 → cartId                                     │   │
│  │  Step 5 → orderId                                    │   │
│  │                                                      │   │
│  │  [Run Flow ▶]  [Edit]  [Disable]                     │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

## 10. Page 8: Test Runner

**Route:** `/projects/:id/runs` (run list) + live runner overlay
**Purpose:** Start tests and watch them execute in real-time.

```
┌──────────────────────────────────────────────────────────────┐
│ Test Runner                                                  │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌── Run Configuration ─────────────────────────────────┐   │
│  │                                                      │   │
│  │  Scope:    [● Full  ○ Endpoint  ○ Flow  ○ Category]  │   │
│  │  Security: [☑ Enabled]                                │   │
│  │  Cleanup:  [☑ Delete test data after run]             │   │
│  │  Rate:     [10 req/s ▼]                               │   │
│  │                                                      │   │
│  │  Scenarios: 489 total │ Estimated time: ~5 minutes    │   │
│  │                                                      │   │
│  │  [▶ Start Test Run]                                   │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ═══ LIVE RUN: run_xyz789 ══════════════════════════════     │
│                                                              │
│  Progress: ████████████████░░░░░░░░░░░░░░░  156/489 (32%)   │
│  Elapsed: 1m 34s │ Remaining: ~3m 20s                        │
│  ✅ 141  ❌ 11  ⚠️ 2  ⏭️ 2                                  │
│                                                              │
│  ┌── Live Results Stream ───────────────────────────────┐   │
│  │                                                      │   │
│  │  ✅ 234ms  POST /register  "Valid registration"      │   │
│  │  ✅ 189ms  POST /register  "Missing username → 400"  │   │
│  │  ✅ 201ms  POST /register  "Short username → 400"    │   │
│  │  ❌ 178ms  POST /register  "SQL injection accepted!" │   │
│  │  ❌ 165ms  POST /register  "XSS not sanitized"      │   │
│  │  ✅ 312ms  POST /login     "Valid login"             │   │
│  │  ✅ 198ms  POST /login     "Wrong password → 401"    │   │
│  │  ⏳ ...    GET  /products  "Browse catalog"           │   │
│  │                                                      │   │
│  │  [Auto-scroll ☑]  [Show only failures ☐]             │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  [⏸ Pause]  [⏹ Cancel]                                      │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

### Real-Time Updates

The runner subscribes to SSE at `GET /api/runs/:rid/stream` and updates the UI in real-time:

```typescript
// File: src/hooks/use-sse.ts

function useRunSSE(runId: string) {
  const [results, setResults] = useState<LiveResult[]>([]);
  const [progress, setProgress] = useState({ current: 0, total: 0 });
  const [status, setStatus] = useState<RunStatus>('pending');

  useEffect(() => {
    const source = new EventSource(`/api/runs/${runId}/stream`);

    source.addEventListener('test_completed', (e) => {
      const data = JSON.parse(e.data);
      setResults(prev => [...prev, data]);
      setProgress({ current: data.progress, total: data.total });
    });

    source.addEventListener('run_completed', (e) => {
      const data = JSON.parse(e.data);
      setStatus('completed');
      // Navigate to report
    });

    return () => source.close();
  }, [runId]);

  return { results, progress, status };
}
```

---

## 11. Page 9: Run Detail

**Route:** `/projects/:id/runs/:rid`

```
┌──────────────────────────────────────────────────────────────┐
│ Run: run_xyz789                           [Re-run] [Export]  │
│ Full Run │ Completed 2h ago │ Duration: 4m 32s               │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌── Summary ───────────────────────────────────────────┐   │
│  │  Total: 489 │ ✅ 442 │ ❌ 35 │ ⚠️ 7 │ ⏭️ 5          │   │
│  │  Pass Rate: 90.4% │ Health Score: 72 (C+)             │   │
│  │  Avg Response: 312ms │ Max: 4,821ms                   │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  Filter: [All ▼] [All Endpoints ▼] [All Categories ▼]       │
│  [Show only: ○ All  ● Failures  ○ Passed]                    │
│                                                              │
│  ┌── Results Table ─────────────────────────────────────┐   │
│  │ Status│ Time │ Endpoint          │ Scenario           │   │
│  │───────┼──────┼───────────────────┼────────────────────│   │
│  │  ❌   │ 178ms│ POST /register    │ SQL injection in   │   │
│  │       │      │                   │ username           │   │
│  │  ❌   │ 165ms│ POST /register    │ XSS in username    │   │
│  │  ❌   │ 234ms│ POST /register    │ Duplicate email    │   │
│  │       │      │                   │ not rejected       │   │
│  │  ❌   │ 445ms│ POST /checkout    │ Empty cart checkout │   │
│  │  ...  │      │                   │                    │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌── Expanded Result Detail ────────────────────────────┐   │
│  │ ❌ SQL injection in username                         │   │
│  │ POST /api/auth/register                               │   │
│  │                                                      │   │
│  │ Request:                     Response:                │   │
│  │ {                            Status: 201 Created      │   │
│  │   "username": "'; DROP...",  {                        │   │
│  │   "email": "sqli@test.com",    "success": true,      │   │
│  │   "password": "Test123!"       "data": {             │   │
│  │ }                                "id": "usr_oops"    │   │
│  │                                }                      │   │
│  │                              }                        │   │
│  │                                                      │   │
│  │ Assertions:                                          │   │
│  │  ❌ Status code: expected 400, got 201                │   │
│  │                                                      │   │
│  │ 🔴 CRITICAL SECURITY ISSUE                           │   │
│  │ SQL injection payload was accepted by the server!     │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

## 12. Page 10: Reports

**Route:** `/projects/:id/reports`

Report list with historical health score trend.

```
┌──────────────────────────────────────────────────────────────┐
│ Reports                                                      │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌── Health Score Trend (Line Chart) ───────────────────┐   │
│  │  100 │                                                │   │
│  │   80 │          ╭──╮    ╭────╮                        │   │
│  │   60 │    ╭────╯  ╰──╯    ╰──────── 72              │   │
│  │   40 │───╯                                            │   │
│  │   20 │                                                │   │
│  │    0 │──────────────────────────────────────────────── │   │
│  │      Nov 1    Nov 5    Nov 10   Nov 15   Nov 18       │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
│  ┌── Report List ───────────────────────────────────────┐   │
│  │ Date        │ Score │ Grade │ Passed │ Failed│ Export │   │
│  │─────────────┼───────┼───────┼────────┼───────┼────── │   │
│  │ Nov 18 22:31│  72   │  C+   │  442   │  35   │ [📄]  │   │
│  │ Nov 15 14:00│  68   │  D    │  420   │  52   │ [📄]  │   │
│  │ Nov 10 09:15│  55   │  F    │  380   │  89   │ [📄]  │   │
│  └──────────────────────────────────────────────────────┘   │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

## 13. Page 11: Report Viewer

**Route:** `/projects/:id/reports/:rid`
**Purpose:** Full interactive report with all findings.

Embeds the generated HTML report in an iframe or renders it natively with:
- Executive summary + health score gauge
- Coverage matrix (endpoint × category heatmap)
- Findings list sorted by severity
- Bug reports with reproduction steps
- Recommendations
- Export buttons (HTML, PDF, Markdown, JSON, JUnit)

---

## 14. Page 12: Settings

**Route:** `/settings`

```
┌──────────────────────────────────────────────────────────────┐
│ Settings                                                     │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ── LLM Configuration ──────────────────────────────────     │
│                                                              │
│  Provider:  [● Gemini  ○ OpenAI  ○ Claude  ○ Ollama]         │
│  Model:     [gemini-2.5-flash ▼]                             │
│  API Key:   [••••••••••••••••••••] [Show]                     │
│                                                              │
│  [Test Connection]  → ✅ Connected (1,234ms)                 │
│                                                              │
│  ── Testing Defaults ───────────────────────────────────     │
│                                                              │
│  Timeout:        [30000] ms                                  │
│  Rate Limit:     [10] requests/second                        │
│  Retries:        [2]                                         │
│  Security Tests: [☑ Enabled]                                 │
│  Cleanup:        [☑ Delete test data after run]              │
│  Data Locale:    [English ▼]                                 │
│                                                              │
│  ── Appearance ─────────────────────────────────────────     │
│                                                              │
│  Theme:    [● Dark  ○ Light  ○ System]                       │
│  Language: [● English  ○ العربية]                             │
│                                                              │
│  ── About ──────────────────────────────────────────────     │
│                                                              │
│  Argus v1.0.0                                                │
│  🔱 The All-Seeing API Tester                                │
│                                                              │
│                                              [Save Changes]  │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

*Created: 2026-11-19*
*Author: Sora*

