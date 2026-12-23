# Argus — The All-Seeing AI API Tester

> **Argus Panoptes** — العملاق اليوناني ذو المئة عين. يشوف كل endpoint، كل validation، كل سيناريو.

---

## 1. الرؤية (Vision)

أداة **AI-Driven API Testing** تختلف جذرياً عن Swagger/Postman/TestSprite بأنها:

1. **لا تحتاج كتابة كود اختبارات** — الـ AI Agent يفهم الـ API ويختبرها مثل مهندس QA بشري
2. **تختبر على بيانات حقيقية** — مش mock data، تسجّل حساب حقيقي، تسجّل دخول حقيقي، تضيف للسلة حقيقي
3. **تفهم Business Flow** — ترتّب العمليات منطقياً (Register → Login → Browse → Add to Cart → Checkout)
4. **تكتشف كل validation لكل حقل** — اسم موجود مسبقاً، تجاوز الحد الأقصى، حقل مطلوب، تنسيق خاطئ...
5. **تختبر كل احتمال** — Happy path + كل Edge case + كل Error scenario

---

## 2. ليش هذا مختلف عن الموجود؟ (Gap Analysis)

### المنافسون الحاليون وقصورهم

| الأداة | إيش تسوي | إيش ينقصها (وArgus يسدّه) |
|--------|----------|--------------------------|
| **Postman** | إرسال requests يدوي + AI مساعد | لا يختبر تلقائي، لا يفهم business flow، يحتاج setup يدوي |
| **Swagger UI** | عرض endpoints + تجربة يدوية | صفر أتمتة، صفر ذكاء، مجرد توثيق |
| **Kusho AI** | توليد tests من OpenAPI spec | يعتمد على spec (لو الـ spec ناقص يفوت حاجات)، ما يختبر business flow حقيقي |
| **TestSprite** | اختبار كود AI-generated في sandbox | مركز على code-generated bugs مش business logic، يشتغل في sandbox مش live |
| **Roost.ai** | توليد tests + mocks من schema | يولد mock data مش real data، ما يفهم ترتيب العمليات |

### الفجوة اللي Argus يسدّها

```
الموجود: "أعطني OpenAPI spec وأنا أولّد tests"
Argus:    "أعطني الـ base URL والأنا أفهم كل شي وأختبر كل شي ببيانات حقيقية"
```

> [!IMPORTANT]
> **Argus لا يحتاج OpenAPI spec.** يقدر يبدأ من:
> - Base URL فقط (يكتشف الـ endpoints)
> - OpenAPI/Swagger spec (يقرأه ويفهمه)
> - Postman Collection (يستورده)
> - كود المشروع مباشرة (يحلل الـ routes)
> - أو حتى وصف بالعربي لإيش المشروع يسوي

---

## 3. البنية المعمارية (Architecture)

### 3.1 النظرة العامة (High-Level Architecture)

```
┌─────────────────────────────────────────────────────────────────┐
│                        Argus Platform                           │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────────┐   │
│  │   Ingestion   │    │  AI Brain    │    │   Execution      │   │
│  │   Layer       │───▶│  (LLM Agent) │───▶│   Engine         │   │
│  │              │    │              │    │                  │   │
│  │ • URL Crawl  │    │ • Understand │    │ • HTTP Client    │   │
│  │ • OpenAPI    │    │ • Plan Tests │    │ • State Manager  │   │
│  │ • Postman    │    │ • Sequence   │    │ • Data Factory   │   │
│  │ • Code Scan  │    │ • Validate   │    │ • Auth Handler   │   │
│  └──────────────┘    └──────────────┘    └──────────────────┘   │
│           │                  │                     │             │
│           ▼                  ▼                     ▼             │
│  ┌─────────────────────────────────────────────────────────┐    │
│  │              Report & Dashboard Engine                   │    │
│  │                                                         │    │
│  │  • Test Results Matrix    • Coverage Heatmap            │    │
│  │  • Validation Report      • Business Flow Diagram       │    │
│  │  • API Health Score       • Regression Comparison       │    │
│  └─────────────────────────────────────────────────────────┘    │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### 3.2 المكونات التفصيلية

#### Layer 1: Ingestion Layer (طبقة الاستيعاب)

المسؤولة عن فهم الـ API المُستهدفة من أي مصدر:

```
┌─────────────────────────────────────────────────┐
│              Ingestion Layer                     │
├─────────────────────────────────────────────────┤
│                                                 │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────┐ │
│  │ URL Crawler  │  │ Spec Parser │  │ Code    │ │
│  │             │  │             │  │ Analyzer│ │
│  │ • Brute-    │  │ • OpenAPI   │  │         │ │
│  │   force     │  │   3.x      │  │ • AST   │ │
│  │   discovery │  │ • Swagger   │  │   Parse │ │
│  │ • Response  │  │   2.0      │  │ • Route │ │
│  │   analysis  │  │ • GraphQL  │  │   Extract│ │
│  │ • Auth      │  │   SDL      │  │ • Model │ │
│  │   detection │  │ • Postman  │  │   Detect│ │
│  └─────────────┘  │   JSON     │  └─────────┘ │
│                   └─────────────┘               │
│                       │                         │
│                       ▼                         │
│         ┌──────────────────────────┐            │
│         │   Unified API Blueprint  │            │
│         │   (Internal Schema)      │            │
│         │                          │            │
│         │   • Endpoints List       │            │
│         │   • Methods & Params     │            │
│         │   • Auth Requirements    │            │
│         │   • Request/Response     │            │
│         │     Schemas              │            │
│         │   • Detected Relations   │            │
│         └──────────────────────────┘            │
└─────────────────────────────────────────────────┘
```

**Output:** `API Blueprint` — خريطة كاملة لكل endpoint بكل تفاصيله.

---

#### Layer 2: AI Brain (العقل — الـ LLM Agent)

هذا قلب المشروع. الـ Agent اللي يفكر مثل مهندس QA خبير:

```
┌──────────────────────────────────────────────────────────────┐
│                     AI Brain (LLM Agent)                      │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │              1. Schema Analyzer Agent                   │  │
│  │                                                        │  │
│  │  Input: API Blueprint                                  │  │
│  │  Output: Per-field validation matrix                   │  │
│  │                                                        │  │
│  │  For each endpoint:                                    │  │
│  │    For each field:                                     │  │
│  │      • Data type (string, int, email, phone, etc.)     │  │
│  │      • Required / Optional                             │  │
│  │      • Min/Max length                                  │  │
│  │      • Pattern (regex)                                 │  │
│  │      • Unique constraint (duplicate detection)         │  │
│  │      • Foreign key (references another entity)         │  │
│  │      • Enum values                                     │  │
│  │      • Default value                                   │  │
│  │      • Custom business rules                           │  │
│  └────────────────────────────────────────────────────────┘  │
│                           │                                  │
│                           ▼                                  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │              2. Flow Orchestrator Agent                 │  │
│  │                                                        │  │
│  │  Input: Endpoint list + detected relations             │  │
│  │  Output: Ordered execution plan (DAG)                  │  │
│  │                                                        │  │
│  │  Builds a Directed Acyclic Graph:                      │  │
│  │                                                        │  │
│  │    Register ──▶ Login ──▶ Get Token                    │  │
│  │                             │                          │  │
│  │                    ┌────────┼────────┐                 │  │
│  │                    ▼        ▼        ▼                 │  │
│  │                 Profile  Products  Categories          │  │
│  │                    │        │                          │  │
│  │                    │        ▼                          │  │
│  │                    │    Add to Cart                    │  │
│  │                    │        │                          │  │
│  │                    ▼        ▼                          │  │
│  │               Update    Checkout                      │  │
│  │               Profile      │                          │  │
│  │                            ▼                          │  │
│  │                      Order History                    │  │
│  └────────────────────────────────────────────────────────┘  │
│                           │                                  │
│                           ▼                                  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │              3. Test Scenario Generator Agent           │  │
│  │                                                        │  │
│  │  For each endpoint + each field:                       │  │
│  │                                                        │  │
│  │  POST /api/auth/register                               │  │
│  │  ├── Field: "username"                                 │  │
│  │  │   ├── ✅ Happy: valid unique username               │  │
│  │  │   ├── ❌ Empty: ""                                  │  │
│  │  │   ├── ❌ Null: null                                 │  │
│  │  │   ├── ❌ Too short: "ab"                            │  │
│  │  │   ├── ❌ Too long: "a" × 256                        │  │
│  │  │   ├── ❌ Duplicate: existing username               │  │
│  │  │   ├── ❌ Special chars: "<script>alert(1)</script>"  │  │
│  │  │   ├── ❌ SQL injection: "'; DROP TABLE users;--"     │  │
│  │  │   ├── ❌ Unicode: "𝕌𝕤𝕖𝕣𝕟𝕒𝕞𝕖"                      │  │
│  │  │   └── ❌ Whitespace only: "   "                     │  │
│  │  ├── Field: "email"                                    │  │
│  │  │   ├── ✅ Happy: valid unique email                  │  │
│  │  │   ├── ❌ Invalid format: "not-an-email"             │  │
│  │  │   ├── ❌ Duplicate: existing email                  │  │
│  │  │   ├── ❌ Missing @: "userexample.com"               │  │
│  │  │   └── ...                                           │  │
│  │  └── Field: "password"                                 │  │
│  │      ├── ✅ Happy: strong password                     │  │
│  │      ├── ❌ Too weak: "123"                            │  │
│  │      ├── ❌ No uppercase: "password123"                │  │
│  │      └── ...                                           │  │
│  │                                                        │  │
│  │  Scenario Combinations:                                │  │
│  │  ├── All valid fields → 201 Created                    │  │
│  │  ├── One invalid field → 400 + specific error message  │  │
│  │  ├── Multiple invalid → 400 + all error messages       │  │
│  │  ├── Missing auth → 401 Unauthorized                   │  │
│  │  ├── Wrong method (GET instead of POST) → 405          │  │
│  │  └── Rate limiting → 429 Too Many Requests             │  │
│  └────────────────────────────────────────────────────────┘  │
│                           │                                  │
│                           ▼                                  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │              4. Data Intelligence Agent                 │  │
│  │                                                        │  │
│  │  Generates REAL, contextual test data:                 │  │
│  │                                                        │  │
│  │  • Names: "Ahmed Al-Sanani", not "Test User 1"        │  │
│  │  • Emails: real format, unique per run                 │  │
│  │  • Phones: valid format per locale                     │  │
│  │  • Addresses: contextually valid                       │  │
│  │  • Prices: realistic ranges                            │  │
│  │  • Quantities: business-valid numbers                  │  │
│  │                                                        │  │
│  │  Data Strategies:                                      │  │
│  │  ├── Fresh Generation (new unique data per run)        │  │
│  │  ├── Seeded Deterministic (repeatable runs)            │  │
│  │  ├── Locale-Aware (Arabic, English, mixed)             │  │
│  │  └── Edge-Case Factory (boundary values)               │  │
│  └────────────────────────────────────────────────────────┘  │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

#### Layer 3: Execution Engine (محرك التنفيذ)

ينفّذ كل السيناريوهات فعلياً على الـ API الحقيقية:

```
┌──────────────────────────────────────────────────────────────┐
│                    Execution Engine                            │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │                   State Machine                        │  │
│  │                                                        │  │
│  │  Tracks the full lifecycle of a test run:              │  │
│  │                                                        │  │
│  │  Session State:                                        │  │
│  │  ├── auth_token: "eyJhbG..."                           │  │
│  │  ├── user_id: "usr_abc123"                             │  │
│  │  ├── cart_id: "cart_xyz789"                             │  │
│  │  ├── created_entities: [user, product, order]           │  │
│  │  └── cleanup_queue: [delete_order, delete_user]         │  │
│  │                                                        │  │
│  │  Flow Control:                                         │  │
│  │  ├── Dependency resolution (B waits for A)             │  │
│  │  ├── Parallel where possible                           │  │
│  │  ├── Retry with backoff on transient failures          │  │
│  │  ├── Circuit breaker on repeated failures              │  │
│  │  └── Cleanup/teardown after test run                   │  │
│  └────────────────────────────────────────────────────────┘  │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │                   HTTP Client                          │  │
│  │                                                        │  │
│  │  • Configurable timeouts                               │  │
│  │  • Auto cookie/session handling                        │  │
│  │  • Request/Response logging                            │  │
│  │  • TLS certificate handling                            │  │
│  │  • Proxy support                                       │  │
│  │  • Rate limiting respect                               │  │
│  └────────────────────────────────────────────────────────┘  │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │                   Assertion Engine                     │  │
│  │                                                        │  │
│  │  Multi-layer validation:                               │  │
│  │                                                        │  │
│  │  Layer 1: Status Code                                  │  │
│  │    └── Expected vs Actual (200, 201, 400, 401, 404..)  │  │
│  │                                                        │  │
│  │  Layer 2: Response Schema                              │  │
│  │    └── JSON structure matches expected shape            │  │
│  │                                                        │  │
│  │  Layer 3: Business Logic                               │  │
│  │    └── "created user ID appears in GET /users"          │  │
│  │    └── "deleted item no longer in cart"                 │  │
│  │    └── "order total = sum(items × quantities)"          │  │
│  │                                                        │  │
│  │  Layer 4: Side Effects                                 │  │
│  │    └── "email was sent" (if webhooks configured)        │  │
│  │    └── "DB state changed correctly"                     │  │
│  │                                                        │  │
│  │  Layer 5: Security                                     │  │
│  │    └── "Cannot access other user's data"                │  │
│  │    └── "Injection payloads are sanitized"               │  │
│  │    └── "Rate limiting is enforced"                      │  │
│  └────────────────────────────────────────────────────────┘  │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

#### Layer 4: Report & Dashboard Engine (التقارير)

```
┌──────────────────────────────────────────────────────────────┐
│                 Report & Dashboard Engine                      │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  📊 Test Results Matrix                                      │
│  ┌────────────────┬────────┬────────┬─────────┬───────────┐  │
│  │ Endpoint       │ Happy  │ Edge   │ Security│ Total     │  │
│  ├────────────────┼────────┼────────┼─────────┼───────────┤  │
│  │ POST /register │ ✅ 1/1 │ ⚠️ 7/9│ ✅ 3/3  │ 11/13(84%)│  │
│  │ POST /login    │ ✅ 1/1 │ ✅ 5/5│ ✅ 2/2  │ 8/8 (100%)│  │
│  │ GET /products  │ ✅ 1/1 │ ✅ 3/3│ ✅ 1/1  │ 5/5 (100%)│  │
│  │ POST /cart     │ ✅ 1/1 │ ❌ 2/4│ ⚠️ 1/2  │ 4/7 (57%) │  │
│  │ POST /checkout │ ✅ 1/1 │ ❌ 1/6│ ❌ 0/3  │ 2/10 (20%)│  │
│  └────────────────┴────────┴────────┴─────────┴───────────┘  │
│                                                              │
│  🏥 API Health Score: 72/100                                 │
│                                                              │
│  📈 Business Flow Coverage:                                  │
│  ├── Registration Flow:  ████████░░  80%                     │
│  ├── Shopping Flow:      ██████░░░░  60%                     │
│  ├── Checkout Flow:      ███░░░░░░░  30%                     │
│  └── Admin Flow:         █░░░░░░░░░  10%                     │
│                                                              │
│  🔍 Detailed per-field validation report                     │
│  🐛 Bug reports with reproduction steps                      │
│  📋 Exportable as: JSON, HTML, PDF, Markdown                 │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

---

## 4. كيف يشتغل (User Workflow)

### Scenario 1: أبسط استخدام (URL فقط)

```
User: "Test this API: https://api.mystore.com"

Argus:
  1. 🔍 Crawling https://api.mystore.com...
     ├── Found: /api/v1/auth/register   (POST)
     ├── Found: /api/v1/auth/login      (POST)
     ├── Found: /api/v1/products        (GET)
     ├── Found: /api/v1/products/:id    (GET)
     ├── Found: /api/v1/cart            (GET, POST, DELETE)
     ├── Found: /api/v1/checkout        (POST)
     └── Found: /api/v1/orders          (GET)

  2. 🧠 Analyzing endpoints...
     ├── Detected: Auth-first architecture
     ├── Detected: E-commerce domain
     ├── Business Flow: Register → Login → Browse → Cart → Checkout
     └── Total test scenarios: 247

  3. 🧪 Executing test plan...
     [████████████████████████████████████████] 247/247

  4. 📊 Results:
     ├── ✅ Passed: 219 (88.7%)
     ├── ❌ Failed: 18 (7.3%)
     ├── ⚠️ Warnings: 10 (4.0%)
     ├── 🐛 Bugs Found: 5
     └── 🔒 Security Issues: 2
```

### Scenario 2: مع Swagger spec

```
User: "Test this: https://api.mystore.com/swagger.json"

Argus:
  1. 📄 Parsed OpenAPI 3.0 spec
     ├── 23 endpoints found
     ├── 156 parameters mapped
     └── 12 schemas detected

  2. 🧠 AI Enhancement:
     ├── Discovered 3 undocumented validations
     ├── Detected business rules not in spec
     └── Generated 489 test scenarios

  3-4. [Same execution & reporting]
```

### Scenario 3: مع وصف بالعربي

```
User: "عندي متجر إلكتروني فيه تسجيل وتسجيل دخول ومنتجات وسلة وطلبات.
       الـ base URL: https://api.mystore.com/v1"

Argus:
  1. 🧠 Understood: E-commerce platform
  2. 🔍 Probing common e-commerce patterns...
  3. [Discovers, plans, executes, reports]
```

---

## 5. الـ AI Agents التفصيلية

### Agent 1: API Explorer Agent

```yaml
Name: Explorer
Role: Endpoint Discovery & Schema Extraction
Input: URL / Spec / Code path
Output: Unified API Blueprint (JSON)

Capabilities:
  - Crawl common API patterns (/api, /v1, /graphql)
  - Parse OpenAPI 3.x, Swagger 2.0, GraphQL SDL
  - Import Postman Collections
  - Detect authentication schemes (Bearer, API Key, OAuth, Session)
  - Identify rate limiting headers
  - Map response schemas from live responses
  - Discover undocumented endpoints via common pattern matching

Intelligence:
  - Understands RESTful conventions (plural nouns, nested resources)
  - Detects CRUD patterns automatically
  - Identifies pagination patterns (offset, cursor, page)
  - Recognizes filter/sort query parameters
```

### Agent 2: Validation Analyst Agent

```yaml
Name: Analyst
Role: Field-level validation discovery & mapping
Input: API Blueprint + live API access
Output: Per-field validation matrix

Process:
  For each endpoint:
    For each field:
      1. Send valid request → record baseline
      2. Remove field → check if required
      3. Send empty string → check empty validation
      4. Send null → check null handling
      5. Send wrong type → check type validation
      6. Send boundary values → check min/max
      7. Send duplicate values → check uniqueness
      8. Send special characters → check sanitization
      9. Analyze error messages → extract validation rules
     10. Cross-reference with other endpoints → find relations

Output Example:
  POST /api/auth/register:
    username:
      type: string
      required: true
      minLength: 3
      maxLength: 50
      unique: true
      pattern: "^[a-zA-Z0-9_]+$"
      validations:
        - rule: "required"
          errorMessage: "Username is required"
          errorCode: "VALIDATION_ERROR"
        - rule: "minLength:3"
          errorMessage: "Username must be at least 3 characters"
        - rule: "maxLength:50"
          errorMessage: "Username cannot exceed 50 characters"
        - rule: "unique"
          errorMessage: "Username already exists"
        - rule: "pattern"
          errorMessage: "Username can only contain letters, numbers, and underscores"
```

### Agent 3: Flow Orchestrator Agent

```yaml
Name: Orchestrator
Role: Business flow sequencing & dependency resolution
Input: API Blueprint + domain understanding
Output: Directed Acyclic Graph (DAG) of test execution

Intelligence:
  - Understands domain patterns:
    - E-commerce: Register → Login → Browse → Cart → Checkout → Orders
    - SaaS: Register → Verify Email → Login → Create Org → Invite Members
    - Social: Register → Login → Create Profile → Post → Comment → Like
    - Banking: Register → KYC → Login → Accounts → Transfer → Statement

  - Dependency Detection:
    - "POST /orders requires auth_token from POST /login"
    - "DELETE /cart/:id requires cart_id from POST /cart"
    - "GET /orders/:id requires order_id from POST /checkout"

  - Parallel Optimization:
    - "GET /products and GET /categories can run in parallel"
    - "Profile update and Cart operations are independent"

  - Cleanup Planning:
    - Reverse order: delete created resources after testing
    - Handle cascading deletes
    - Respect referential integrity
```

### Agent 4: Security Probe Agent

```yaml
Name: SecurityProbe
Role: OWASP API Top 10 vulnerability scanning
Input: API Blueprint + auth tokens
Output: Security vulnerability report

Tests:
  BOLA (Broken Object Level Authorization):
    - Access User A's data with User B's token
    - Modify resource IDs in URLs
    - IDOR enumeration

  Broken Authentication:
    - Brute force resistance
    - Token expiration
    - Session fixation
    - Password reset flow

  Injection:
    - SQL injection payloads
    - NoSQL injection
    - Command injection
    - XSS via API responses

  Mass Assignment:
    - Send extra fields (role: "admin", isVerified: true)
    - Check if server accepts unauthorized fields

  Rate Limiting:
    - Burst request testing
    - Per-endpoint limits
    - Per-user limits

  SSRF:
    - URL parameters with internal addresses
    - Redirect following

Severity Levels:
  🔴 Critical: Data breach possible
  🟠 High: Authentication bypass
  🟡 Medium: Information disclosure
  🔵 Low: Best practice violation
```

### Agent 5: Report Generator Agent

```yaml
Name: Reporter
Role: Comprehensive test report generation
Input: All test results + execution metadata
Output: Multi-format reports

Report Sections:
  1. Executive Summary (API Health Score)
  2. Endpoint Coverage Matrix
  3. Business Flow Results
  4. Per-Field Validation Report
  5. Security Findings
  6. Performance Metrics (response times)
  7. Bug Reports (with reproduction steps)
  8. Recommendations & Fixes
  9. Regression Comparison (vs previous run)

Formats:
  - Interactive HTML Dashboard
  - Markdown Report
  - JSON (machine-readable)
  - PDF (shareable)
  - CI/CD compatible (JUnit XML)
```

---

## 6. Data Model الداخلي

### API Blueprint Schema

```typescript
interface APIBlueprint {
  baseUrl: string;
  version: string;
  authScheme: AuthScheme;
  endpoints: Endpoint[];
  schemas: Schema[];
  businessFlows: BusinessFlow[];
}

interface Endpoint {
  id: string;
  path: string;
  method: HttpMethod;
  summary: string;
  tags: string[];
  auth: AuthRequirement;
  parameters: Parameter[];
  requestBody?: RequestBody;
  responses: Response[];
  dependencies: string[];        // endpoint IDs this depends on
  validations: FieldValidation[];
}

interface FieldValidation {
  fieldPath: string;             // "body.username" or "query.page"
  fieldType: DataType;
  required: boolean;
  constraints: Constraint[];
  discoveredRules: ValidationRule[];
}

interface ValidationRule {
  rule: string;                  // "minLength:3", "unique", "pattern:^[a-z]+$"
  errorMessage: string;          // "Username must be at least 3 characters"
  errorCode?: string;            // "VALIDATION_ERROR"
  httpStatus: number;            // 400, 422, 409
  discoveredBy: 'spec' | 'probe' | 'inference';
}

interface TestScenario {
  id: string;
  endpointId: string;
  category: 'happy' | 'validation' | 'edge' | 'security' | 'business';
  name: string;
  description: string;
  request: TestRequest;
  expectedResult: ExpectedResult;
  dependencies: string[];        // scenario IDs that must run first
  actualResult?: ActualResult;
  status: 'pending' | 'passed' | 'failed' | 'skipped' | 'warning';
}

interface BusinessFlow {
  id: string;
  name: string;                  // "Complete Purchase Flow"
  domain: string;                // "e-commerce"
  steps: FlowStep[];
  dataCarry: DataMapping[];      // how data flows between steps
}

interface FlowStep {
  order: number;
  endpointId: string;
  purpose: string;               // "Create user account"
  inputMapping: Record<string, string>;  // { "token": "$.login.response.token" }
  outputCapture: Record<string, string>; // { "userId": "$.response.data.id" }
}
```

---

## 7. الـ Tech Stack المقترح

### الخيارات والتوصيات

| المكون | التقنية | السبب |
|--------|---------|-------|
| **Language** | TypeScript (Node.js) | Type safety + سرعة تطوير + نظام بيئي غني |
| **LLM Integration** | Gemini API / OpenAI API | مرونة في اختيار الـ model + tool calling |
| **HTTP Client** | `undici` / `got` | أداء عالي + HTTP/2 support |
| **CLI Framework** | `commander` + `inquirer` | تجربة مستخدم ممتازة في الـ terminal |
| **Web Dashboard** | Next.js + shadcn/ui | لو نشتي واجهة ويب بعدين |
| **Report Engine** | Custom HTML templates + Chart.js | تقارير تفاعلية |
| **State Management** | SQLite (embedded) | بدون dependencies خارجية |
| **Configuration** | YAML / JSON | سهل القراءة والتعديل |
| **Agent Framework** | Custom (أو LangGraph) | تحكم كامل في الـ flow |
| **Test Runner** | Custom execution engine | مرونة + state management |

### بنية المشروع المقترحة

```
argus/
├── docs/
│   ├── PLAN.md                  # (أنت هنا)
│   ├── ARCHITECTURE.md          # تفاصيل معمارية أعمق
│   └── API-BLUEPRINT-SPEC.md    # مواصفات الـ Internal Schema
│
├── packages/
│   ├── core/                    # المحرك الأساسي
│   │   ├── src/
│   │   │   ├── agents/          # AI Agents
│   │   │   │   ├── explorer.ts
│   │   │   │   ├── analyst.ts
│   │   │   │   ├── orchestrator.ts
│   │   │   │   ├── security.ts
│   │   │   │   └── reporter.ts
│   │   │   ├── engine/          # Execution Engine
│   │   │   │   ├── executor.ts
│   │   │   │   ├── state.ts
│   │   │   │   ├── http-client.ts
│   │   │   │   └── assertions.ts
│   │   │   ├── ingestion/       # Ingestion Layer
│   │   │   │   ├── crawler.ts
│   │   │   │   ├── openapi-parser.ts
│   │   │   │   ├── postman-parser.ts
│   │   │   │   └── code-analyzer.ts
│   │   │   ├── models/          # Data Models
│   │   │   │   ├── blueprint.ts
│   │   │   │   ├── scenario.ts
│   │   │   │   └── report.ts
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   ├── cli/                     # Command Line Interface
│   │   ├── src/
│   │   │   ├── commands/
│   │   │   │   ├── scan.ts      # argus scan <url>
│   │   │   │   ├── test.ts      # argus test <url>
│   │   │   │   ├── report.ts    # argus report
│   │   │   │   └── config.ts    # argus config
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   └── web/                     # Web Dashboard (Phase 2)
│       ├── src/
│       └── package.json
│
├── configs/
│   ├── default.yaml             # Default configuration
│   └── domains/                 # Domain-specific configs
│       ├── ecommerce.yaml
│       ├── saas.yaml
│       └── social.yaml
│
├── templates/
│   └── reports/                 # Report HTML templates
│
├── package.json                 # Monorepo root
├── turbo.json                   # Turborepo config
└── README.md
```

---

## 8. خطة التنفيذ المرحلية

### Phase 1: Foundation (الأساس) — 2-3 أسابيع

```
الأولوية: بناء الـ Core Engine + CLI البسيط

✅ Tasks:
  ├── Setup monorepo (Turborepo + TypeScript)
  ├── Implement API Blueprint data model
  ├── Build OpenAPI/Swagger parser
  ├── Build basic URL crawler
  ├── Implement HTTP Client with state management
  ├── Build basic Assertion Engine
  ├── Create CLI skeleton (argus scan, argus test)
  └── Integration: scan URL → parse → show endpoints

🎯 Deliverable:
  $ argus scan https://api.example.com/swagger.json
  → Shows all endpoints with their params
```

### Phase 2: AI Brain (الذكاء) — 3-4 أسابيع

```
الأولوية: الـ AI Agents اللي تخلي الأداة ذكية

✅ Tasks:
  ├── Implement Schema Analyzer Agent (validation discovery)
  ├── Implement Flow Orchestrator Agent (business flow DAG)
  ├── Implement Test Scenario Generator Agent
  ├── Implement Data Intelligence Agent (smart test data)
  ├── Build LLM integration layer (Gemini / OpenAI)
  ├── Implement state machine for test execution
  └── Build dependency resolver for test ordering

🎯 Deliverable:
  $ argus test https://api.example.com
  → Discovers validations, generates scenarios, executes in order
```

### Phase 3: Security & Reports — 2-3 أسابيع

```
✅ Tasks:
  ├── Implement Security Probe Agent (OWASP Top 10)
  ├── Build Report Generator (HTML + Markdown + JSON)
  ├── Build Coverage Heatmap
  ├── Implement regression comparison
  ├── Add CI/CD integration (JUnit XML output)
  └── Add configuration system (YAML)

🎯 Deliverable:
  $ argus test https://api.example.com --report html
  → Full security scan + beautiful HTML report
```

### Phase 4: Web Dashboard + Polish — 3-4 أسابيع

```
✅ Tasks:
  ├── Build Next.js web dashboard
  ├── Real-time test execution viewer
  ├── Interactive endpoint explorer
  ├── Historical run comparison
  ├── Team collaboration features
  ├── Scheduled automated runs
  └── Webhook integrations (Slack, Discord, etc.)

🎯 Deliverable:
  Web-based Argus dashboard with real-time monitoring
```

### Phase 5: Advanced Features — مستمر

```
✅ Tasks:
  ├── GraphQL support
  ├── gRPC support
  ├── WebSocket testing
  ├── Load/Performance testing integration
  ├── Multi-environment support (dev/staging/prod)
  ├── Plugin system for custom validators
  ├── API change detection & breaking change alerts
  └── MCP Server (for integration with AI assistants)
```

---

## 9. مقارنة شاملة مع المنافسين

```
                    Postman    Swagger   Kusho AI  TestSprite  Argus
                    ───────    ───────   ────────  ──────────  ─────
No-code testing      ❌         ❌        ✅         ✅         ✅
Real data testing    Manual     ❌        ❌         ❌         ✅
Business flow        ❌         ❌        Partial    ❌         ✅
Auto-discovery       ❌         ❌        ❌         Partial    ✅
Validation mining    ❌         ❌        From spec  ❌         ✅ (live)
Security scanning    ❌         ❌        ❌         ❌         ✅
Smart data gen       ❌         ❌        ❌         ❌         ✅
Multi-source input   Partial    ❌        Spec only  Code+Spec  ✅ All
Domain awareness     ❌         ❌        ❌         ❌         ✅
Self-healing         ❌         ❌        Partial    ✅         ✅
```

---

## 10. المخاطر والتحديات

### تحديات تقنية

| التحدي | الحل المقترح |
|--------|-------------|
| **LLM Hallucination** — الـ AI يتخيل endpoints مش موجودة | Verify everything with actual HTTP requests. الـ AI يقترح، الـ Engine يتحقق |
| **Non-determinism** — نتائج مختلفة كل مرة | Seeded data generation + deterministic assertion engine. الـ AI للتخطيط فقط |
| **Rate Limiting** — الـ API المُختبرة تحظرنا | Configurable delays + respect Retry-After headers + backoff strategy |
| **Auth Complexity** — OAuth2, MFA, CAPTCHA | Plugin-based auth handlers + manual override for complex flows |
| **Destructive Operations** — DELETE endpoints | Sandboxing mode + confirmation prompts + cleanup strategy |
| **Large APIs** — آلاف الـ endpoints | Progressive testing + priority scoring + parallel execution |
| **Cost** — LLM API calls مكلفة | Cache AI decisions + local models option + smart batching |

### تحديات منتج

| التحدي | الحل المقترح |
|--------|-------------|
| **Chicken & Egg** — تحتاج API شغالة للاختبار | Support for mock mode + staging environment targeting |
| **False Positives** — تقارير bugs مش حقيقية | Confidence scoring + human review workflow |
| **Enterprise Adoption** — حساسية البيانات | On-premise deployment option + zero data retention mode |

---

## 11. ملخص القيمة المضافة

```
Before Argus:
  Developer writes code → Writes tests manually → Misses edge cases
  → Bug goes to production → Customer reports it → Hotfix cycle

After Argus:
  Developer writes code → Runs `argus test` → Gets complete coverage
  → Finds bugs before deployment → Fixes proactively → Ships confidently

Time saved per API: ~40-60 hours of manual testing
Bugs caught early: ~80% more than manual testing
Security issues found: OWASP Top 10 coverage out of the box
```

---

> [!TIP]
> **الاسم "Argus"** مستوحى من **Argus Panoptes** في الميثولوجيا اليونانية — العملاق ذو المئة عين اللي ما ينام، يراقب كل شي. مثل ما الأداة تشوف كل endpoint، كل field، كل validation، كل سيناريو.

---

*Created: 2026-11-19*
*Author: Sora*
*Status: Planning Phase — Awaiting Ahmed's Approval*

