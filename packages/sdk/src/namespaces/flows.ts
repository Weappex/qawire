import type { QawireApiClient } from '../client.js';

export function createFlowsReadonlyNamespace(client: QawireApiClient) {
  return {
    list: (
      projectId: string,
      opts?: Parameters<QawireApiClient['listFlowsPaged']>[1]
    ) => client.listFlowsPaged(projectId, opts),
  };
}

export function createFlowsNamespace(client: QawireApiClient) {
  return {
    ...createFlowsReadonlyNamespace(client),
    create: (projectId: string, payload: any) => client.createFlow(projectId, payload),
    run: (projectId: string, flowId: string, env?: string) =>
      client.runFlow(projectId, flowId, env),
    delete: (projectId: string, flowId: string) => client.deleteFlow(projectId, flowId),
  };
}
