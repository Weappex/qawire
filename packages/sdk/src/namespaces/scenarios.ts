import type { QawireApiClient } from '../client.js';

export interface ScenarioFilter {
  category?: string;
  controllerFilter?: string;
  tag?: string;
  method?: string;
  search?: string;
  excludeFlowSteps?: boolean;
  summaryOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export function createScenariosReadonlyNamespace(client: QawireApiClient) {
  const list = (projectId: string, filter?: ScenarioFilter) =>
    client.listScenariosPaged(projectId, {
      category: filter?.category,
      controllerFilter: filter?.controllerFilter,
      tag: filter?.tag,
      method: filter?.method,
      search: filter?.search,
      excludeFlowSteps: filter?.excludeFlowSteps,
      summaryOnly: filter?.summaryOnly,
      page: filter?.page,
      pageSize: filter?.pageSize,
    });

  const listAll = async (
    projectId: string,
    filter?: Omit<ScenarioFilter, 'page' | 'pageSize'>,
    maxPages = 50
  ): Promise<any[]> => {
    const pageSize = 100;
    const all: any[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const env = await list(projectId, {
        ...filter,
        summaryOnly: filter?.summaryOnly ?? false,
        page,
        pageSize,
      });
      const items = Array.isArray(env?.data) ? env.data : [];
      all.push(...items);
      const pag = env?.pagination;
      const hasMore = Boolean(
        pag?.hasMore === true ||
          (typeof pag?.totalPages === 'number' && page < pag.totalPages) ||
          (typeof pag?.total === 'number' && all.length < pag.total)
      );
      if (!hasMore || items.length === 0) break;
    }
    return all;
  };

  return {
    list,
    listAll,
    composeAssertions: (
      projectId: string,
      payload: Parameters<QawireApiClient['composeAssertions']>[1]
    ) => client.composeAssertions(projectId, payload),
  };
}

export function createScenariosNamespace(client: QawireApiClient) {
  return {
    ...createScenariosReadonlyNamespace(client),
    add: (projectId: string, scenario: any) => client.addScenario(projectId, scenario),
    update: (projectId: string, scenarioId: string, updates: any) =>
      client.updateScenario(projectId, scenarioId, updates),
    batchUpsert: (projectId: string, scenarios: any[]) =>
      client.batchUpsertScenarios(projectId, scenarios),
    delete: (projectId: string, scenarioId: string) =>
      client.deleteScenario(projectId, scenarioId),
  };
}
