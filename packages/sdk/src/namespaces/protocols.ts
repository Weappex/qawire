import type { QawireApiClient } from '../client.js';

export function createProtocolsReadonlyNamespace(client: QawireApiClient) {
  const getCatalog = (projectId: string) => client.getProtocolCatalog(projectId);
  const listTests = (projectId: string, protocol?: 'websocket' | 'grpc') =>
    client.listProtocolTests(projectId, protocol);
  const listRuns = (
    projectId: string,
    protocol?: 'websocket' | 'grpc',
    limit: number = 30
  ) => client.listProtocolRuns(projectId, protocol, limit);
  const inspectGrpcServices = (projectId: string, options: any) =>
    client.inspectGrpcServices(projectId, options);

  return {
    getCatalog,
    listTests,
    listRuns,
    inspectGrpcServices,
    catalog: {
      get: getCatalog,
      listTests,
      listRuns,
    },
    grpc: {
      inspect: inspectGrpcServices,
    },
  };
}

export function createProtocolsNamespace(client: QawireApiClient) {
  const readonlyNs = createProtocolsReadonlyNamespace(client);
  const discover = (projectId: string, options: any = {}) =>
    client.discoverProtocols(projectId, options);
  const saveTest = (
    projectId: string,
    payload: Parameters<QawireApiClient['saveProtocolTest']>[1]
  ) => client.saveProtocolTest(projectId, payload);
  const deleteTest = (projectId: string, testId: string) =>
    client.deleteProtocolTest(projectId, testId);
  const runWebSocketTest = (
    projectId: string,
    options: Parameters<QawireApiClient['runWebSocketTest']>[1]
  ) => client.runWebSocketTest(projectId, options);
  const runGrpcTest = (
    projectId: string,
    options: Parameters<QawireApiClient['runGrpcTest']>[1]
  ) => client.runGrpcTest(projectId, options);

  return {
    ...readonlyNs,
    discover,
    saveTest,
    deleteTest,
    runWebSocketTest,
    runGrpcTest,
    catalog: {
      ...readonlyNs.catalog,
      discover,
      saveTest,
      deleteTest,
    },
    ws: {
      run: runWebSocketTest,
    },
    grpc: {
      ...readonlyNs.grpc,
      run: runGrpcTest,
    },
  };
}
