import { QawireApiClient, type QawireClientConfig } from './client.js';
import { createProjectsNamespace, createProjectsReadonlyNamespace } from './namespaces/projects.js';
import { createDiscoveryNamespace, createDiscoveryReadonlyNamespace } from './namespaces/discovery.js';
import { createScenariosNamespace, createScenariosReadonlyNamespace } from './namespaces/scenarios.js';
import { createRunsNamespace, createRunsReadonlyNamespace } from './namespaces/runs.js';
import { createFlowsNamespace, createFlowsReadonlyNamespace } from './namespaces/flows.js';
import { createProtocolsNamespace, createProtocolsReadonlyNamespace } from './namespaces/protocols.js';
import { createLoadNamespace, createLoadReadonlyNamespace } from './namespaces/load.js';
import { createGuideNamespace, createGuideReadonlyNamespace } from './namespaces/guide.js';
import { createHttpNamespace } from './namespaces/http.js';
import { createWebhooksNamespace } from './namespaces/webhooks.js';
import { createPlatformNamespace, createPlatformReadonlyNamespace } from './namespaces/platform.js';

export { QawireApiClient, type QawireClientConfig };
export { QAWIRE_SDK_DOCS_DTS, QAWIRE_SDK_NAMESPACE_DOCS, getSdkDocs } from './sdk-docs.js';

export const QAWIRE_SDK_NAMESPACE_ORDER = [
  'projects',
  'discovery',
  'scenarios',
  'runs',
  'flows',
  'protocols',
  'load',
  'guide',
  'http',
  'webhooks',
  'platform',
] as const;

export type QawireSdkNamespace = (typeof QAWIRE_SDK_NAMESPACE_ORDER)[number];

/**
 * Exhaustive 1:1 mapping of all 47 Qawire MCP tools to their cohesive SDK namespace method.
 */
export const QAWIRE_TOOL_TO_SDK_MAP: Record<string, { namespace: QawireSdkNamespace; method: string; readOnly: boolean }> = {
  // 1. projects (6)
  qawire_list_projects: { namespace: 'projects', method: 'list', readOnly: true },
  qawire_get_project: { namespace: 'projects', method: 'get', readOnly: true },
  qawire_create_project: { namespace: 'projects', method: 'create', readOnly: false },
  qawire_update_project: { namespace: 'projects', method: 'update', readOnly: false },
  qawire_delete_project: { namespace: 'projects', method: 'delete', readOnly: false },
  qawire_activate_environment: { namespace: 'projects', method: 'activateEnvironment', readOnly: false },

  // 2. discovery (6)
  qawire_scan_api: { namespace: 'discovery', method: 'scan', readOnly: false },
  qawire_import_blueprint: { namespace: 'discovery', method: 'importBlueprint', readOnly: false },
  qawire_analyze_api: { namespace: 'discovery', method: 'analyze', readOnly: false },
  qawire_list_endpoints: { namespace: 'discovery', method: 'listEndpoints', readOnly: true },
  qawire_get_response_fields: { namespace: 'discovery', method: 'getResponseFields', readOnly: true },
  qawire_get_drift: { namespace: 'discovery', method: 'getDrift', readOnly: true },

  // 3. scenarios (6)
  qawire_list_scenarios: { namespace: 'scenarios', method: 'list', readOnly: true },
  qawire_add_scenario: { namespace: 'scenarios', method: 'add', readOnly: false },
  qawire_update_scenario: { namespace: 'scenarios', method: 'update', readOnly: false },
  qawire_batch_upsert_scenarios: { namespace: 'scenarios', method: 'batchUpsert', readOnly: false },
  qawire_delete_scenario: { namespace: 'scenarios', method: 'delete', readOnly: false },
  qawire_compose_assertions: { namespace: 'scenarios', method: 'composeAssertions', readOnly: true },

  // 4. runs (8)
  qawire_run_tests: { namespace: 'runs', method: 'runTests', readOnly: false },
  qawire_run_scenario: { namespace: 'runs', method: 'runScenario', readOnly: false },
  qawire_full_pipeline: { namespace: 'runs', method: 'fullPipeline', readOnly: false },
  qawire_get_results: { namespace: 'runs', method: 'getResults', readOnly: true },
  qawire_auto_refine: { namespace: 'runs', method: 'autoRefine', readOnly: false },
  qawire_get_report: { namespace: 'runs', method: 'getReport', readOnly: true },
  qawire_compare_runs: { namespace: 'runs', method: 'compare', readOnly: true },
  qawire_get_executive_report: { namespace: 'runs', method: 'getExecutiveReport', readOnly: true },

  // 5. flows (4)
  qawire_list_flows: { namespace: 'flows', method: 'list', readOnly: true },
  qawire_create_flow: { namespace: 'flows', method: 'create', readOnly: false },
  qawire_run_flow: { namespace: 'flows', method: 'run', readOnly: false },
  qawire_delete_flow: { namespace: 'flows', method: 'delete', readOnly: false },

  // 6. protocols (9)
  qawire_discover_protocols: { namespace: 'protocols', method: 'discover', readOnly: false },
  qawire_get_protocol_catalog: { namespace: 'protocols', method: 'getCatalog', readOnly: true },
  qawire_list_protocol_tests: { namespace: 'protocols', method: 'listTests', readOnly: true },
  qawire_save_protocol_test: { namespace: 'protocols', method: 'saveTest', readOnly: false },
  qawire_delete_protocol_test: { namespace: 'protocols', method: 'deleteTest', readOnly: false },
  qawire_run_websocket_test: { namespace: 'protocols', method: 'runWebSocketTest', readOnly: false },
  qawire_inspect_grpc_services: { namespace: 'protocols', method: 'inspectGrpcServices', readOnly: true },
  qawire_run_grpc_test: { namespace: 'protocols', method: 'runGrpcTest', readOnly: false },
  qawire_list_protocol_runs: { namespace: 'protocols', method: 'listRuns', readOnly: true },

  // 7. load (2)
  qawire_run_load_test: { namespace: 'load', method: 'run', readOnly: false },
  qawire_get_load_run: { namespace: 'load', method: 'getRun', readOnly: true },

  // 8. guide (2)
  qawire_generate_frontend_guide: { namespace: 'guide', method: 'generate', readOnly: false },
  qawire_get_frontend_guide: { namespace: 'guide', method: 'get', readOnly: true },

  // 9. http (1 — standalone)
  qawire_send_request: { namespace: 'http', method: 'sendRequest', readOnly: false },

  // 10. webhooks (1 — standalone)
  qawire_test_webhook: { namespace: 'webhooks', method: 'test', readOnly: false },

  // 11. platform (2 — read-only)
  qawire_get_settings: { namespace: 'platform', method: 'getSettings', readOnly: true },
  qawire_get_license: { namespace: 'platform', method: 'getLicense', readOnly: true },
};

/**
 * Capability-based read-only SDK surface.
 * Physically omits every mutating method, `http`, and `webhooks`.
 */
export function createReadonlyQawireSdk(client: QawireApiClient) {
  return {
    projects: createProjectsReadonlyNamespace(client),
    discovery: createDiscoveryReadonlyNamespace(client),
    scenarios: createScenariosReadonlyNamespace(client),
    runs: createRunsReadonlyNamespace(client),
    flows: createFlowsReadonlyNamespace(client),
    protocols: createProtocolsReadonlyNamespace(client),
    load: createLoadReadonlyNamespace(client),
    guide: createGuideReadonlyNamespace(client),
    platform: createPlatformReadonlyNamespace(client),
  };
}

/**
 * Full read+write typed SDK surface across all 11 strictly cohesive namespaces.
 */
export function createQawireSdk(client: QawireApiClient) {
  return {
    projects: createProjectsNamespace(client),
    discovery: createDiscoveryNamespace(client),
    scenarios: createScenariosNamespace(client),
    runs: createRunsNamespace(client),
    flows: createFlowsNamespace(client),
    protocols: createProtocolsNamespace(client),
    load: createLoadNamespace(client),
    guide: createGuideNamespace(client),
    http: createHttpNamespace(client),
    webhooks: createWebhooksNamespace(client),
    platform: createPlatformNamespace(client),
  };
}

export type QawireReadonlySdk = ReturnType<typeof createReadonlyQawireSdk>;
export type QawireSdk = ReturnType<typeof createQawireSdk>;
