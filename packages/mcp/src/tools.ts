export const QAWIRE_TOOLS = [
  {
    name: 'qawire_create_project',
    description:
      'Create a new Qawire API testing project from a base URL, OpenAPI/Swagger spec URL, local codebase path, or Postman collection, including optional authConfig, headers, and state variables (e.g. __tenant__).',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Project name (e.g. "SuppliersPortal Live E2E")',
        },
        baseUrl: {
          type: 'string',
          description: 'Target API base URL (e.g. "http://127.0.0.1:5262")',
        },
        sourceType: {
          type: 'string',
          enum: ['url', 'openapi', 'postman', 'code', 'blueprint'],
          description: 'API source definition type (default: openapi)',
        },
        sourceValue: {
          type: 'string',
          description: 'URL to OpenAPI/Swagger JSON, local codebase directory path, or raw spec',
        },
        codebasePath: {
          type: 'string',
          description: 'Optional local codebase directory path for Hybrid Scan mode (OpenAPI + SignalR/gRPC discovery)',
        },
        domain: {
          type: 'string',
          description: 'Business domain (e.g. ecommerce, fintech, auth, crm, education, general)',
        },
        authConfig: {
          type: 'object',
          description:
            'Optional authentication configuration: { type: "none"|"bearer"|"api_key"|"basic"|"login_endpoint", token?, apiKey?, apiKeyHeader?, username?, password?, loginEndpoint? }',
        },
        headers: {
          type: 'object',
          description:
            'Optional default HTTP headers to attach to every request (persisted into project config.customHeaders)',
        },
        variables: {
          type: 'object',
          description:
            'Optional initial state variables for path/body interpolation (e.g. { "__tenant__": "acme-tenant-1" })',
        },
        personas: {
          type: 'array',
          items: { type: 'object' },
          description:
            'Optional real role-based user personas for multi-role scenarios/flows: [{ key: "customer", name: "Customer", authConfig: { type: "login_endpoint"|"bearer", ... }, customHeaders?: {} }]',
        },
        config: {
          type: 'object',
          description:
            'Optional full project config object (personas, environments, slo, webhooks, secondaryAuthConfig, variables)',
        },
      },
      required: ['name', 'baseUrl'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_list_projects',
    description: 'List all existing projects in Qawire with their endpoints count, scenarios count, and latest health score',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_get_project',
    description: 'Get full configuration, auth settings, variables, and health status for a specific Qawire project',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_update_project',
    description:
      'Update an existing Qawire project (baseUrl, sourceType, sourceValue, authConfig, default headers, or state variables like __tenant__)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        name: { type: 'string', description: 'Updated project name' },
        baseUrl: { type: 'string', description: 'Updated target API base URL' },
        sourceType: {
          type: 'string',
          enum: ['url', 'openapi', 'postman', 'code', 'blueprint'],
          description: 'Updated source type',
        },
        sourceValue: {
          type: 'string',
          description: 'Updated OpenAPI URL or local codebase path',
        },
        codebasePath: {
          type: 'string',
          description: 'Optional local codebase directory path for Hybrid Scan mode (stored in config.codebasePath)',
        },
        domain: { type: 'string', description: 'Updated business domain' },
        authConfig: {
          type: 'object',
          description: 'Updated auth configuration (e.g. { type: "bearer", token: "..." })',
        },
        headers: {
          type: 'object',
          description: 'Updated default HTTP headers (merged into project config.customHeaders)',
        },
        variables: {
          type: 'object',
          description: 'Variables to merge into project config.variables (e.g. { "__tenant__": "acme-tenant-1" })',
        },
        personas: {
          type: 'array',
          items: { type: 'object' },
          description:
            'Optional list of project personas to save into config.personas: [{ key, name, description?, authConfig, customHeaders? }]',
        },
        config: {
          type: 'object',
          description: 'Optional partial config object to merge into project.config (environments, slo, webhooks, personas, etc.)',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_scan_api',
    description:
      'Discover and map REST endpoints/fields (OpenAPI/codebase/URL) AND auto-discover gRPC services (.proto / live Reflection) and WebSocket/SignalR hubs. Detects payload drift and optionally prunes stale endpoints.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        pruneStale: {
          type: 'boolean',
          description: 'When true, remove previously scanned endpoints no longer present in the API spec (preserves manual/flow_step endpoints)',
        },
        codebasePath: {
          type: 'string',
          description: 'Optional local codebase path for Hybrid Scan mode (OpenAPI endpoints + SignalR/gRPC discovery)',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_list_endpoints',
    description:
      'List discovered endpoints for a project with Context Shield pagination, filtering, and compact summaryOnly mode',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        page: { type: 'number', description: '1-based page number' },
        pageSize: { type: 'number', description: 'Items per page (max 200)' },
        controllerFilter: { type: 'string', description: 'Filter by controller/tag name substring' },
        tag: { type: 'string', description: 'Exact tag name filter' },
        method: { type: 'string', description: 'HTTP method filter (GET, POST, PUT, PATCH, DELETE)' },
        search: { type: 'string', description: 'Substring filter on endpoint path or summary' },
        summaryOnly: { type: 'boolean', description: 'When true, omit heavy responseSchema and description fields' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_analyze_api',
    description:
      'Run fast deterministic Zero-LLM analysis to cluster endpoints, discover business flows, wire dynamic entity IDs ({{$uuid}} & {{state:ENTITY_<X>_ID}}), and build DAG-ordered baseline test scenarios in <1s (even for 300+ endpoints). Use controllerFilter or endpointFilter to scope large APIs.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        specUrl: {
          type: 'string',
          description: 'Optional OpenAPI/Swagger JSON URL to ingest and analyze',
        },
        codebasePath: {
          type: 'string',
          description: 'Optional local filesystem directory path to analyze source code directly',
        },
        probeLive: {
          type: 'boolean',
          description: 'Whether to probe the live API to dynamically uncover hidden validation constraints',
        },
        controllerFilter: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of controller/tag names to scope analysis on large APIs',
        },
        endpointFilter: {
          type: 'string',
          description: 'Optional substring filter on endpoint path/summary to scope analysis',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_run_tests',
    description:
      'Execute automated test scenarios against the target live API in DAG dependency order, compute health score, and persist a Precedence-Ordered Controller -> Endpoint -> Operations report',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        categories: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional filter to run only specific scenario categories (e.g. ["happy"] for a fast smoke run, or omit to run all categories: happy, business, validation, edge, security)',
        },
        endpointFilter: {
          type: 'string',
          description:
            'Optional substring filter on endpoint path or controller name (e.g. "DiscretePO" or "/api/v1/students") to test a specific controller/resource',
        },
        excludeFlowSteps: {
          type: 'boolean',
          description:
            'When true, exclude flow_step scenarios (flow_id IS NOT NULL) so filtered runs only execute standalone scenarios',
        },
        standaloneOnly: {
          type: 'boolean',
          description: 'Alias for excludeFlowSteps: run only standalone scenarios without flow steps',
        },
        includeDependencies: {
          type: 'boolean',
          description:
            'When true, transitively pull missing dependsOn prerequisite scenarios into filtered runs instead of skipping dependents',
        },
        scenarioIds: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional explicit list of scenario IDs to execute',
        },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of scenario tags to filter execution',
        },
        skipUnresolvedState: {
          type: 'boolean',
          description:
            'When true, skip scenarios with unresolved {{state:*}} placeholders or missing requiresState keys instead of sending fake 11111111-... UUIDs or literal templates',
        },
        isolatedState: {
          type: 'boolean',
          description:
            'When true, isolate runtime state strictly to this run (do not seed stale persisted entity IDs and do not merge runtime variables back into project.config.variables)',
        },
        variables: {
          type: 'object',
          description:
            'Optional runtime state variables (e.g. { "__tenant__": "acme-tenant-1" }) merged into the state machine',
        },
        defaultHeaders: {
          type: 'object',
          description: 'Optional extra HTTP headers for this run',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_auto_refine',
    description:
      'Run deterministic Pass 1 mechanical self-healing (RefineAgent, zero LLM calls) on failed scenarios from the latest (or specified) run. Automatically patches missing required fields, uniqueness conflicts, foreign-key state bindings ({{state:ENTITY_<X>_ID}}), DAG dependsOn ordering, and baseline fieldTypes, and returns grouped unresolvedClusters + unresolvedFailures so the calling Agent can fix complex domain/business failures via qawire_batch_upsert_scenarios.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        runId: {
          type: 'string',
          description: 'Optional specific Run ID to refine from (defaults to the latest run for the project)',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_full_pipeline',
    description:
      'Execute the complete end-to-end Qawire pipeline (1. Scan API -> 2. Fast Zero-LLM Deterministic Analyze -> 3. Execute Live Tests -> 4. Persist Report) in a single call',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        probeLive: {
          type: 'boolean',
          description: 'Whether to probe the live API during analysis',
        },
        defaultHeaders: {
          type: 'object',
          description: 'Optional default headers for the test run',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_get_results',
    description:
      'Get execution results, status codes, request/response payloads, and assertion logs for a test run (supports filtering by status="failed"|"passed" and category to focus on failures)',
    inputSchema: {
      type: 'object',
      properties: {
        runId: {
          type: 'string',
          description: 'Qawire Test Run ID (e.g. run_pBcHZlHbJq)',
        },
        status: {
          type: 'string',
          enum: ['all', 'failed', 'passed'],
          description: 'Filter results by status (default: failed when total > 50, or all)',
        },
        category: {
          type: 'string',
          description: 'Optional scenario category filter (happy, business, validation, edge, security)',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of detailed result records to return (default: 50)',
        },
      },
      required: ['runId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_get_report',
    description:
      'Retrieve a generated Precedence-Ordered (Controller -> Endpoint -> Operations) test report in Markdown, HTML, JSON, or JUnit XML format',
    inputSchema: {
      type: 'object',
      properties: {
        runId: {
          type: 'string',
          description: 'Qawire Test Run ID',
        },
        format: {
          type: 'string',
          enum: ['markdown', 'html', 'json', 'junit'],
          description: 'Desired report format (default: markdown)',
        },
      },
      required: ['runId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_compare_runs',
    description:
      'Compare two test runs to detect regressions (passed->failed), fixes (failed->passed), contract drift, and latency degradation',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        baseRunId: {
          type: 'string',
          description: 'Baseline Run ID to compare against (defaults to previous run)',
        },
        targetRunId: {
          type: 'string',
          description: 'Target Run ID (defaults to latest run)',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_send_request',
    description: 'Send an ad-hoc manual HTTP request through Qawire proxy',
    inputSchema: {
      type: 'object',
      properties: {
        method: {
          type: 'string',
          enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
          description: 'HTTP Method',
        },
        url: {
          type: 'string',
          description: 'Target endpoint URL',
        },
        headers: {
          type: 'object',
          description: 'Key-value headers',
        },
        body: {
          description: 'Request payload',
        },
      },
      required: ['method', 'url'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_import_blueprint',
    description:
      'Import an Qawire Blueprint (endpoints, fields, validations, and initial scenarios) directly extracted from codebase analysis',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        blueprint: {
          type: 'object',
          description: 'Qawire Blueprint object containing endpoints and optional scenarios',
        },
      },
      required: ['projectId', 'blueprint'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_list_scenarios',
    description: 'List test scenarios configured for a project with Context Shield pagination, filtering, and compact summaryOnly mode',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        category: {
          type: 'string',
          description: 'Optional category filter (happy, business, validation, edge, security)',
        },
        controllerFilter: { type: 'string', description: 'Filter by controller/tag name or path substring' },
        tag: { type: 'string', description: 'Filter by scenario tag' },
        method: { type: 'string', description: 'Filter by HTTP method' },
        search: { type: 'string', description: 'Substring filter on scenario name/description' },
        excludeFlowSteps: { type: 'boolean', description: 'Exclude flow_step scenarios' },
        page: { type: 'number', description: '1-based page number' },
        pageSize: { type: 'number', description: 'Items per page (max 200)' },
        summaryOnly: { type: 'boolean', description: 'When true, omit full request bodies and assertions for compact responses' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_add_scenario',
    description: 'Add a custom scenario to a project',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        name: {
          type: 'string',
          description: 'Scenario title / summary',
        },
        endpointPath: {
          type: 'string',
          description: 'Endpoint path (e.g. /api/cart/checkout)',
        },
        method: {
          type: 'string',
          enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
          description: 'HTTP method',
        },
        category: {
          type: 'string',
          description: 'Category (happy, validation, edge, security, auth, business)',
        },
        request: {
          type: 'object',
          description: 'HTTP request definition: { path, method, headers?, body?, query?, persona? }',
        },
        expected: {
          type: 'object',
          description:
            'Expected response assertions: { statusCode?, statusCodes?: number[], statusCodeRange?: [min, max], fieldTypes?: [{ path, expectedType, nonEmpty?, nullable? }], expressions?: [{ expression, description?, tolerance? }], businessAssertions?: [{ type, checkEndpoint, checkPath, expected, description }], bodyContains?, maxDuration? }',
        },
        dependsOn: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of prerequisite scenario IDs that must run before this scenario',
        },
        requiresState: {
          type: 'object',
          description: 'Optional map of state variables required by this scenario',
        },
        producesState: {
          type: 'object',
          description: 'Optional map of state variables extracted from the response (e.g. { "ENTITY_ORDER_ID": "$.id" })',
        },
      },
      required: ['projectId', 'name'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_update_scenario',
    description:
      'Update/improve an existing test scenario (modify request body/path/headers, expected status codes, DAG dependsOn, producesState/requiresState, or enabled flag)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        scenarioId: {
          type: 'string',
          description: 'Scenario ID to update',
        },
        name: { type: 'string', description: 'Updated scenario name' },
        description: { type: 'string', description: 'Updated scenario description' },
        category: { type: 'string', description: 'Updated category' },
        request: {
          type: 'object',
          description: 'Updated request object: { method, path, headers?, body?, query?, persona? }',
        },
        expected: {
          type: 'object',
          description:
            'Updated expected assertions: { statusCode?, statusCodes?: number[], statusCodeRange?: [min, max], fieldTypes?: [...], expressions?: [...], businessAssertions?: [...], maxDuration?, bodyContains? }',
        },
        dependsOn: {
          type: 'array',
          items: { type: 'string' },
          description: 'Updated list of prerequisite scenario IDs',
        },
        requiresState: { type: 'object', description: 'Updated required state variables' },
        producesState: { type: 'object', description: 'Updated produced state variables' },
        enabled: { type: 'boolean', description: 'Enable or disable the scenario' },
      },
      required: ['projectId', 'scenarioId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_batch_upsert_scenarios',
    description:
      'Bulk create or update up to 200 test scenarios in a single call. Ideal for Agent-driven scenario generation with deep assertions (statusCodes, fieldTypes, expressions, businessAssertions) and Pass 2 smart refinement after qawire_auto_refine.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        scenarios: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              scenarioId: { type: 'string', description: 'Existing Scenario ID to update (omit to create new)' },
              id: { type: 'string', description: 'Alias for scenarioId' },
              endpointId: { type: 'string', description: 'Optional Qawire Endpoint ID' },
              endpointPath: { type: 'string', description: 'Endpoint path (used to match endpoint when creating)' },
              method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'], description: 'HTTP method' },
              name: { type: 'string', description: 'Scenario title (required when creating new scenario)' },
              description: { type: 'string', description: 'Scenario description' },
              category: { type: 'string', description: 'happy | business | validation | edge | security | auth' },
              priority: { type: 'string', description: 'high | medium | low' },
              tags: { type: 'array', items: { type: 'string' } },
              request: { type: 'object', description: '{ method, path, headers?, body?, query?, persona? }' },
              expected: { type: 'object', description: '{ statusCode?, statusCodes?, statusCodeRange?, fieldTypes?, expressions?, businessAssertions?, maxDuration?, bodyContains? }' },
              dependsOn: { type: 'array', items: { type: 'string' } },
              requiresState: { type: 'object' },
              producesState: { type: 'object' },
              enabled: { type: 'boolean' },
            },
          },
          description: 'Array of up to 200 scenarios to create or update',
        },
      },
      required: ['projectId', 'scenarios'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_delete_scenario',
    description: 'Delete a test scenario from a project',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        scenarioId: {
          type: 'string',
          description: 'Scenario ID to delete',
        },
      },
      required: ['projectId', 'scenarioId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_run_scenario',
    description:
      'Execute a single test scenario independently against the live API and persist any captured state variables (e.g. AUTH_TOKEN, ENTITY_<X>_ID) to the project',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: {
          type: 'string',
          description: 'Qawire Project ID',
        },
        scenarioId: {
          type: 'string',
          description: 'Scenario ID to execute',
        },
      },
      required: ['projectId', 'scenarioId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_get_response_fields',
    description:
      'Deterministically discover ground-truth response & request ($req.*) JSONPath fields for an endpoint from live observed 2xx responses and Swagger/OpenAPI responseSchema (zero LLM calls)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        endpointId: { type: 'string', description: 'Qawire Endpoint ID' },
      },
      required: ['projectId', 'endpointId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_list_flows',
    description: 'List multi-step Business Flows configured for a project with pagination, filtering, and summaryOnly mode',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        page: { type: 'number', description: '1-based page number' },
        pageSize: { type: 'number', description: 'Items per page (max 200)' },
        domain: { type: 'string', description: 'Filter by flow domain' },
        search: { type: 'string', description: 'Substring filter on flow name or description' },
        summaryOnly: { type: 'boolean', description: 'When true, omit heavy body/header/expected overrides' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_create_flow',
    description:
      'Create a multi-step / multi-persona Business Flow with ordered steps, state chaining (outputCapture + {{state:VAR}}), payloads, and deep assertions (statusCodes, fieldTypes, expressions)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        name: { type: 'string', description: 'Flow title' },
        description: { type: 'string', description: 'Flow description' },
        domain: { type: 'string', description: 'Optional domain tag (ecommerce, fintech, custom...)' },
        steps: {
          type: 'array',
          description:
            'Ordered flow steps: [{ endpointId?, method, path, action, persona?, bodyOverrides?, outputCapture?, expectedStatus?, expected?: { statusCodes?, fieldTypes?, expressions? } }]',
          items: { type: 'object' },
        },
      },
      required: ['projectId', 'name', 'steps'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_run_flow',
    description: 'Execute a Business Flow end-to-end with isolated per-persona auth and state chaining, returning runId, report URL, and health score',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        flowId: { type: 'string', description: 'Business Flow ID' },
        env: { type: 'string', description: 'Optional environment profile name (e.g. staging)' },
      },
      required: ['projectId', 'flowId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_generate_frontend_guide',
    description:
      'Deterministically generate a Post-Test Frontend Implementation Blueprint grounded 100% in live test results (screens, UI bindings with verified JSONPaths, buttons/actions matrix, forms with probed validations & FK lookups, persona permissions, blocked backend API warnings, and stack-specific code snippets; zero LLM calls)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        runId: { type: 'string', description: 'Optional Test Run ID (defaults to latest completed run)' },
        targetStack: {
          type: 'string',
          enum: ['agnostic', 'nextjs', 'flutter', 'vue'],
          description: 'Target frontend stack for generated code snippets (default: agnostic)',
        },
        language: {
          type: 'string',
          enum: ['en', 'ar', 'bilingual'],
          description: 'Guide label language mode (default: bilingual)',
        },
        controllerFilter: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional list of controller names to scope large APIs',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_get_frontend_guide',
    description:
      'Retrieve a persisted Frontend Implementation Guide in JSON, Markdown, or copyable AI Coding Prompt format (supports screenFilter to keep agent context lean)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        guideId: { type: 'string', description: 'Optional Guide ID (defaults to latest generated guide)' },
        format: {
          type: 'string',
          enum: ['json', 'markdown', 'prompt'],
          description: 'Output format (default: json; use "prompt" for compact coding agent instructions)',
        },
        stack: {
          type: 'string',
          enum: ['agnostic', 'nextjs', 'flutter', 'vue'],
          description: 'Optional stack override for Markdown export',
        },
        screenFilter: {
          type: 'string',
          description: 'Optional substring filter on screen title, controller, or routePath (JSON mode)',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_discover_protocols',
    description:
      'Scan a local codebase directory (MapHub / SignalR Hubs / NestJS gateways / FastAPI websockets / .proto files), an inline Hub code snippet, and/or live gRPC Reflection (v1 with v1alpha fallback) and persist the discovered schemas into the project catalog',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        codebasePath: { type: 'string', description: 'Optional local directory path to scan for Hubs & .proto files' },
        hubSourceCode: { type: 'string', description: 'Optional inline SignalR/WS Hub source snippet to parse' },
        probeGrpcReflection: { type: 'boolean', description: 'Probe live gRPC Reflection if target/baseUrl available (default: true)' },
        grpcTarget: { type: 'string', description: 'Optional explicit gRPC host:port for live Reflection' },
        grpcTls: { type: 'boolean', description: 'Use TLS for live gRPC Reflection probe' },
        insecureSkipVerify: { type: 'boolean', description: 'Allow self-signed TLS dev certificates (default: true)' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_get_protocol_catalog',
    description:
      'Retrieve the persisted gRPC Service/RPC tree and WebSocket/SignalR Hub/Method tree for a project (Zero-LLM; avoids re-probing Reflection on every turn)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        protocol: {
          type: 'string',
          enum: ['all', 'grpc', 'websocket'],
          description: 'Filter catalog to grpc, websocket, or all (default: all)',
        },
        filter: {
          type: 'string',
          description: 'Optional case-insensitive substring filter on service/hub/method names',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_list_protocol_tests',
    description: 'List saved WebSocket/SignalR and gRPC protocol test specs for a project',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        protocol: {
          type: 'string',
          enum: ['websocket', 'grpc'],
          description: 'Optional protocol filter',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_save_protocol_test',
    description:
      'Create or update a saved WebSocket/SignalR or gRPC test spec in Qawire (including full SignalR framing, headers/metadata, and JSONPath/expression assertions)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        testId: { type: 'string', description: 'If provided, updates this existing test (ws_* or grpc_*)' },
        protocol: { type: 'string', enum: ['websocket', 'grpc'], description: 'Required when creating a new test' },
        name: { type: 'string', description: 'Test name (e.g. "ChatHub JoinSession")' },
        description: { type: 'string', description: 'Optional description' },
        tags: { type: 'array', items: { type: 'string' }, description: 'Optional tags' },
        spec: { type: 'object', description: 'WebSocketTestSpec or GrpcTestSpec' },
      },
      required: ['projectId', 'spec'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_list_protocol_runs',
    description: 'List recent WebSocket/SignalR and gRPC protocol execution runs and pass/fail summaries',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        protocol: {
          type: 'string',
          enum: ['websocket', 'grpc'],
          description: 'Optional protocol filter',
        },
        limit: { type: 'number', description: 'Max runs to return (default: 30)' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_run_websocket_test',
    description:
      'Execute a scripted WebSocket or ASP.NET Core SignalR (framing="signalr" with \\x1E delimiter) test session (connect, headers/subprotocols, send, expect with JSONPath/expression assertions & variable capture, ping, wait, disconnect) and persist the frame timeline',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        testId: { type: 'string', description: 'Saved WebSocket protocol test ID (ws_*)' },
        spec: {
          type: 'object',
          description:
            'Inline WebSocketTestSpec: { url, framing?: "raw|signalr", insecureSkipVerify?: boolean, headers?, subprotocols?, variables?, steps: [{ action: "send|expect|ping|wait|disconnect", payload?, timeoutMs?, assertions?, capture? }] }',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_inspect_grpc_services',
    description:
      'Discover gRPC services, methods, call patterns (unary/server_stream/client_stream/bidi_stream), and sample request payloads from inline .proto content, local protoPath, or live gRPC Server Reflection (v1 with automatic v1alpha fallback) and persist the service tree into project catalog',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        protoContent: { type: 'string', description: 'Inline .proto schema text (<=512KB)' },
        protoPath: { type: 'string', description: 'Local filesystem path to .proto file' },
        target: { type: 'string', description: 'gRPC host:port when useReflection=true' },
        useReflection: { type: 'boolean', description: 'Probe live grpc.reflection.v1 / v1alpha ServerReflection' },
        tls: { type: 'boolean', description: 'Use TLS channel credentials for reflection' },
        insecureSkipVerify: { type: 'boolean', description: 'Allow self-signed TLS certs (e.g. dotnet dev-certs https)' },
        metadata: { type: 'object', description: 'Optional gRPC metadata headers' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_run_grpc_test',
    description:
      'Invoke a gRPC service method (unary, server_stream, client_stream, or bidi_stream) using .proto or Server Reflection (v1/v1alpha) and assert gRPC status code, metadata, and response payload JSONPaths/expressions',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        testId: { type: 'string', description: 'Saved gRPC protocol test ID (grpc_*)' },
        spec: {
          type: 'object',
          description:
            'Inline GrpcTestSpec: { target, service, method, callType?, protoContent?, protoPath?, useReflection?, tls?, insecureSkipVerify?, metadata?, request?, requests?, expectedCode?, assertions? }',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_run_load_test',
    description:
      'Launch a high-concurrency Load/Performance test (staged_vus or constant_rps) with O(1) latency histogram (P50/P90/P95/P99) and pass/fail threshold budgets. Returns runId immediately or waits up to 45s when waitForCompletion=true.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        profileId: { type: 'string', description: 'Saved Load Profile ID (lprof_*)' },
        config: {
          type: 'object',
          description:
            'Inline LoadProfileConfig: { mode: "staged_vus|constant_rps", targetProtocol: "http|websocket|grpc", stages: [{ durationSec, target }], maxVus?, targets: [{ method, url, weight?, headers?, body? }] }',
        },
        thresholds: {
          type: 'object',
          description: '{ maxP95Ms?, maxP99Ms?, maxErrorRatePct?, minRps? }',
        },
        waitForCompletion: {
          type: 'boolean',
          description: 'If true, polls up to 45s until the load test completes and returns the full summary',
        },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_get_load_run',
    description: 'Fetch a Load Test Run status, P50/P90/P95/P99 latency summary, threshold verdicts, status codes, and 1Hz timeseries ticks',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        runId: { type: 'string', description: 'Load Run ID (lrun_*)' },
      },
      required: ['projectId', 'runId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  // ── Parity Tools (Issue #3) ──
  {
    name: 'qawire_delete_project',
    description: 'Permanently delete a Qawire project and all associated endpoints, scenarios, flows, and runs',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID to delete' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_delete_flow',
    description: 'Delete a Business Flow and detach/disable its generated step scenarios',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        flowId: { type: 'string', description: 'Business Flow ID to delete' },
      },
      required: ['projectId', 'flowId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_delete_protocol_test',
    description: 'Delete a saved WebSocket or gRPC protocol test',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        testId: { type: 'string', description: 'Protocol Test ID to delete' },
      },
      required: ['projectId', 'testId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_get_drift',
    description: 'Inspect OpenAPI/blueprint snapshots and breaking-change contract drift (optionally comparing two snapshots)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        base: { type: 'string', description: 'Optional baseline snapshot ID' },
        target: { type: 'string', description: 'Optional target snapshot ID' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_activate_environment',
    description: 'Quick-switch the active environment profile for a project (or pass null/empty to reset to default)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        environment: { type: 'string', description: 'Environment name/ID to activate (omit to clear)' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_test_webhook',
    description: 'Send a live test notification payload to configured webhook(s) for a project',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        webhookId: { type: 'string', description: 'Optional specific webhook ID to test' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  {
    name: 'qawire_compose_assertions',
    description: 'Compose structured assertions from a natural-language prompt (Arabic or English) grounded in discovered endpoint schemas',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        prompt: { type: 'string', description: 'Natural-language assertion requirement' },
        endpointId: { type: 'string', description: 'Optional endpoint ID' },
        method: { type: 'string', description: 'Optional HTTP method' },
        path: { type: 'string', description: 'Optional endpoint path' },
        sampleResponse: { description: 'Optional sample response payload to ground assertions' },
      },
      required: ['projectId', 'prompt'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_get_executive_report',
    description: 'Fetch the print-ready Executive HTML/PDF Audit Report for a project (requires Pro/Trial license)',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Qawire Project ID' },
        clientName: { type: 'string', description: 'Optional client name header' },
        auditorName: { type: 'string', description: 'Optional auditor name header' },
        reportTitle: { type: 'string', description: 'Optional report title' },
        accentColor: { type: 'string', description: 'Optional hex accent color' },
      },
      required: ['projectId'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_get_settings',
    description: 'Retrieve Qawire server settings (execution defaults, LLM settings with secrets masked)',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_get_license',
    description: 'Retrieve current Qawire license plan, feature flags, and load-testing limits',
    inputSchema: {
      type: 'object',
      properties: {},
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

