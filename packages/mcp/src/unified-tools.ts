import { createQawireSdk, type QawireApiClient } from '@qawire/sdk';

interface UnifiedDomainDef {
  name: string;
  description: string;
  actions: readonly string[];
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
}

const UNIFIED_DEFS: UnifiedDomainDef[] = [
  {
    name: 'qawire_projects',
    description: 'Projects & environments: list, get, create, update, delete, activateEnvironment.',
    actions: ['list', 'get', 'create', 'update', 'delete', 'activateEnvironment'],
    destructiveHint: true,
  },
  {
    name: 'qawire_discovery',
    description:
      'API discovery & drift: scan, importBlueprint, analyze, listEndpoints, listAllEndpoints, getResponseFields, getDrift.',
    actions: ['scan', 'importBlueprint', 'analyze', 'listEndpoints', 'listAllEndpoints', 'getResponseFields', 'getDrift'],
  },
  {
    name: 'qawire_scenarios',
    description:
      'Test scenarios & assertions: list, listAll, add, update, batchUpsert, delete, composeAssertions.',
    actions: ['list', 'listAll', 'add', 'update', 'batchUpsert', 'delete', 'composeAssertions'],
    destructiveHint: true,
  },
  {
    name: 'qawire_runs',
    description:
      'Execution, refine & reports: runTests, runScenario, fullPipeline, getResults, autoRefine, executeAndRefine, getReport, compare, getExecutiveReport.',
    actions: [
      'runTests',
      'runScenario',
      'fullPipeline',
      'getResults',
      'autoRefine',
      'executeAndRefine',
      'getReport',
      'compare',
      'getExecutiveReport',
    ],
  },
  {
    name: 'qawire_flows',
    description: 'Multi-step business flows: list, create, run, delete.',
    actions: ['list', 'create', 'run', 'delete'],
    destructiveHint: true,
  },
  {
    name: 'qawire_protocols',
    description:
      'WebSocket/SignalR & gRPC: discover, getCatalog, listTests, saveTest, deleteTest, runWebSocketTest, inspectGrpcServices, runGrpcTest, listRuns.',
    actions: [
      'discover',
      'getCatalog',
      'listTests',
      'saveTest',
      'deleteTest',
      'runWebSocketTest',
      'inspectGrpcServices',
      'runGrpcTest',
      'listRuns',
    ],
    destructiveHint: true,
  },
  {
    name: 'qawire_load',
    description: 'HTTP load testing: run, getRun, runAndWait.',
    actions: ['run', 'getRun', 'runAndWait'],
  },
  {
    name: 'qawire_guide',
    description: 'Frontend integration guides: generate, get.',
    actions: ['generate', 'get'],
  },
  {
    name: 'qawire_http',
    description: 'Standalone ad-hoc HTTP request sender: sendRequest.',
    actions: ['sendRequest'],
  },
  {
    name: 'qawire_webhooks',
    description: 'Standalone webhook delivery tester: test.',
    actions: ['test'],
  },
  {
    name: 'qawire_platform',
    description: 'Read-only platform settings & license: getSettings, getLicense.',
    actions: ['getSettings', 'getLicense'],
    readOnlyHint: true,
    destructiveHint: false,
  },
];

export const UNIFIED_DOMAIN_TOOLS = UNIFIED_DEFS.map((d) => ({
  name: d.name,
  description: d.description,
  inputSchema: {
    type: 'object',
    properties: {
      action: { type: 'string', enum: [...d.actions] },
      params: {
        type: 'object',
        description: 'Action-specific parameters object (call `qawire_sdk_docs` for exact signatures).',
      },
    },
    required: ['action'],
  },
  annotations: {
    readOnlyHint: Boolean(d.readOnlyHint),
    destructiveHint: Boolean(d.destructiveHint),
    idempotentHint: Boolean(d.readOnlyHint),
    openWorldHint: false,
  },
}));

export const UNIFIED_DOMAIN_TOOL_NAMES = new Set<string>(UNIFIED_DOMAIN_TOOLS.map((t) => t.name));

export async function handleUnifiedDomainTool(
  name: string,
  args: Record<string, any> | undefined,
  client: QawireApiClient
) {
  const sdk = createQawireSdk(client);
  const action = String(args?.action || '');
  const p = (args?.params || {}) as Record<string, any>;

  const requireParam = (key: string) => {
    const val = p[key];
    if (val === undefined || val === null || val === '') {
      throw new Error(`Missing required parameter "${key}" for ${name}.${action}`);
    }
    return val;
  };

  let result: unknown;
  switch (`${name}.${action}`) {
    // 1. projects
    case 'qawire_projects.list':
      result = await sdk.projects.list();
      break;
    case 'qawire_projects.get':
      result = await sdk.projects.get(requireParam('projectId'));
      break;
    case 'qawire_projects.create':
      result = await sdk.projects.create(p as any);
      break;
    case 'qawire_projects.update': {
      const { projectId, ...updates } = p;
      result = await sdk.projects.update(requireParam('projectId'), updates);
      break;
    }
    case 'qawire_projects.delete':
      result = await sdk.projects.delete(requireParam('projectId'));
      break;
    case 'qawire_projects.activateEnvironment':
      result = await sdk.projects.activateEnvironment(
        requireParam('projectId'),
        p.environment ?? p.env
      );
      break;

    // 2. discovery
    case 'qawire_discovery.scan': {
      const { projectId, ...opts } = p;
      result = await sdk.discovery.scan(requireParam('projectId'), opts);
      break;
    }
    case 'qawire_discovery.importBlueprint':
      result = await sdk.discovery.importBlueprint(requireParam('projectId'), requireParam('blueprint'));
      break;
    case 'qawire_discovery.analyze': {
      const { projectId, ...opts } = p;
      result = await sdk.discovery.analyze(requireParam('projectId'), opts);
      break;
    }
    case 'qawire_discovery.listEndpoints': {
      const { projectId, ...filter } = p;
      result = await sdk.discovery.listEndpoints(requireParam('projectId'), filter);
      break;
    }
    case 'qawire_discovery.listAllEndpoints': {
      const { projectId, ...filter } = p;
      result = await sdk.discovery.listAllEndpoints(requireParam('projectId'), filter);
      break;
    }
    case 'qawire_discovery.getResponseFields':
      result = await sdk.discovery.getResponseFields(
        requireParam('projectId'),
        requireParam('endpointId')
      );
      break;
    case 'qawire_discovery.getDrift':
      result = await sdk.discovery.getDrift(requireParam('projectId'), p.base, p.target);
      break;

    // 3. scenarios
    case 'qawire_scenarios.list': {
      const { projectId, ...filter } = p;
      result = await sdk.scenarios.list(requireParam('projectId'), filter);
      break;
    }
    case 'qawire_scenarios.listAll': {
      const { projectId, ...filter } = p;
      result = await sdk.scenarios.listAll(requireParam('projectId'), filter);
      break;
    }
    case 'qawire_scenarios.add': {
      const { projectId, scenario, ...rest } = p;
      result = await sdk.scenarios.add(requireParam('projectId'), scenario ?? rest);
      break;
    }
    case 'qawire_scenarios.update': {
      const { projectId, scenarioId, updates, ...rest } = p;
      result = await sdk.scenarios.update(
        requireParam('projectId'),
        requireParam('scenarioId'),
        updates ?? rest
      );
      break;
    }
    case 'qawire_scenarios.batchUpsert':
      result = await sdk.scenarios.batchUpsert(
        requireParam('projectId'),
        requireParam('scenarios')
      );
      break;
    case 'qawire_scenarios.delete':
      result = await sdk.scenarios.delete(requireParam('projectId'), requireParam('scenarioId'));
      break;
    case 'qawire_scenarios.composeAssertions': {
      const { projectId, ...payload } = p;
      result = await sdk.scenarios.composeAssertions(requireParam('projectId'), payload as any);
      break;
    }

    // 4. runs
    case 'qawire_runs.runTests': {
      const { projectId, ...opts } = p;
      result = await sdk.runs.runTests(requireParam('projectId'), opts);
      break;
    }
    case 'qawire_runs.runScenario':
      result = await sdk.runs.runScenario(requireParam('projectId'), requireParam('scenarioId'));
      break;
    case 'qawire_runs.fullPipeline': {
      const { projectId, ...opts } = p;
      result = await sdk.runs.fullPipeline(requireParam('projectId'), opts);
      break;
    }
    case 'qawire_runs.getResults':
      result = await sdk.runs.getResults(requireParam('runId'));
      break;
    case 'qawire_runs.autoRefine':
      result = await sdk.runs.autoRefine(requireParam('projectId'), p.runId);
      break;
    case 'qawire_runs.executeAndRefine': {
      const { projectId, ...opts } = p;
      result = await sdk.runs.executeAndRefine(requireParam('projectId'), opts);
      break;
    }
    case 'qawire_runs.getReport':
      result = await sdk.runs.getReport(requireParam('runId'), p.format || 'markdown');
      break;
    case 'qawire_runs.compare':
      result = await sdk.runs.compare(
        requireParam('projectId'),
        p.baseId ?? p.baseRunId,
        p.targetId ?? p.targetRunId
      );
      break;
    case 'qawire_runs.getExecutiveReport': {
      const { projectId, ...opts } = p;
      result = await sdk.runs.getExecutiveReport(requireParam('projectId'), opts);
      break;
    }

    // 5. flows
    case 'qawire_flows.list': {
      const { projectId, ...opts } = p;
      result = await sdk.flows.list(requireParam('projectId'), opts);
      break;
    }
    case 'qawire_flows.create': {
      const { projectId, ...payload } = p;
      result = await sdk.flows.create(requireParam('projectId'), payload);
      break;
    }
    case 'qawire_flows.run':
      result = await sdk.flows.run(requireParam('projectId'), requireParam('flowId'), p.env);
      break;
    case 'qawire_flows.delete':
      result = await sdk.flows.delete(requireParam('projectId'), requireParam('flowId'));
      break;

    // 6. protocols
    case 'qawire_protocols.discover': {
      const { projectId, ...opts } = p;
      result = await sdk.protocols.discover(requireParam('projectId'), opts);
      break;
    }
    case 'qawire_protocols.getCatalog':
      result = await sdk.protocols.getCatalog(requireParam('projectId'));
      break;
    case 'qawire_protocols.listTests':
      result = await sdk.protocols.listTests(requireParam('projectId'), p.protocol);
      break;
    case 'qawire_protocols.saveTest': {
      const { projectId, ...payload } = p;
      result = await sdk.protocols.saveTest(requireParam('projectId'), payload as any);
      break;
    }
    case 'qawire_protocols.deleteTest':
      result = await sdk.protocols.deleteTest(
        requireParam('projectId'),
        requireParam('testId')
      );
      break;
    case 'qawire_protocols.runWebSocketTest': {
      const { projectId, ...opts } = p;
      result = await sdk.protocols.runWebSocketTest(requireParam('projectId'), opts as any);
      break;
    }
    case 'qawire_protocols.inspectGrpcServices': {
      const { projectId, ...opts } = p;
      result = await sdk.protocols.inspectGrpcServices(requireParam('projectId'), opts);
      break;
    }
    case 'qawire_protocols.runGrpcTest': {
      const { projectId, ...opts } = p;
      result = await sdk.protocols.runGrpcTest(requireParam('projectId'), opts as any);
      break;
    }
    case 'qawire_protocols.listRuns':
      result = await sdk.protocols.listRuns(
        requireParam('projectId'),
        p.protocol,
        typeof p.limit === 'number' ? p.limit : 30
      );
      break;

    // 7. load
    case 'qawire_load.run': {
      const { projectId, ...cfg } = p;
      result = await sdk.load.run(requireParam('projectId'), cfg as any);
      break;
    }
    case 'qawire_load.getRun':
      result = await sdk.load.getRun(requireParam('projectId'), requireParam('runId'));
      break;
    case 'qawire_load.runAndWait': {
      const { projectId, pollIntervalMs, maxWaitMs, ...cfg } = p;
      result = await sdk.load.runAndWait(requireParam('projectId'), cfg as any, {
        pollIntervalMs,
        maxWaitMs,
      });
      break;
    }

    // 8. guide
    case 'qawire_guide.generate': {
      const { projectId, ...opts } = p;
      result = await sdk.guide.generate(requireParam('projectId'), opts);
      break;
    }
    case 'qawire_guide.get': {
      const { projectId, ...opts } = p;
      result = await sdk.guide.get(requireParam('projectId'), opts);
      break;
    }

    // 9. http (standalone)
    case 'qawire_http.sendRequest':
      result = await sdk.http.sendRequest(p as any);
      break;

    // 10. webhooks (standalone)
    case 'qawire_webhooks.test':
      result = await sdk.webhooks.test(requireParam('projectId'), p.webhookId);
      break;

    // 11. platform (read-only)
    case 'qawire_platform.getSettings':
      result = await sdk.platform.getSettings();
      break;
    case 'qawire_platform.getLicense':
      result = await sdk.platform.getLicense();
      break;

    default:
      throw new Error(`Unknown unified tool action: ${name}.${action}`);
  }

  return {
    content: [
      {
        type: 'text',
        text: typeof result === 'string' ? result : JSON.stringify(result, null, 2),
      },
    ],
  };
}
