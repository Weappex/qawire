import type { QawireApiClient } from '../client.js';

export function createProjectsReadonlyNamespace(client: QawireApiClient) {
  return {
    list: () => client.listProjects(),
    get: (projectId: string) => client.getProject(projectId),
  };
}

export function createProjectsNamespace(client: QawireApiClient) {
  return {
    ...createProjectsReadonlyNamespace(client),
    create: (params: Parameters<QawireApiClient['createProject']>[0]) =>
      client.createProject(params),
    update: (projectId: string, updates: Parameters<QawireApiClient['updateProject']>[1]) =>
      client.updateProject(projectId, updates),
    delete: (projectId: string) => client.deleteProject(projectId),
    activateEnvironment: (projectId: string, environment?: string | null) =>
      client.activateEnvironment(projectId, environment),
  };
}
