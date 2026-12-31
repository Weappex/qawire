import type { QawireApiClient } from '../client.js';

export interface EndpointFilter {
  method?: string;
  tag?: string;
  controllerFilter?: string;
  search?: string;
  summaryOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export function createDiscoveryReadonlyNamespace(client: QawireApiClient) {
  const listEndpoints = (projectId: string, filter?: EndpointFilter) =>
    client.getEndpointsPaged(projectId, {
      method: filter?.method,
      tag: filter?.tag,
      controllerFilter: filter?.controllerFilter,
      search: filter?.search,
      summaryOnly: filter?.summaryOnly,
      page: filter?.page,
      pageSize: filter?.pageSize,
    });

  const listAllEndpoints = async (
    projectId: string,
    filter?: Omit<EndpointFilter, 'page' | 'pageSize'>,
    maxPages = 50
  ): Promise<any[]> => {
    const pageSize = 100;
    const all: any[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const env = await listEndpoints(projectId, {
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
    listEndpoints,
    listAllEndpoints,
    getResponseFields: (projectId: string, endpointId: string) =>
      client.getEndpointResponseFields(projectId, endpointId),
    getDrift: (projectId: string, base?: string, target?: string) =>
      client.getDrift(projectId, base, target),
  };
}

export function createDiscoveryNamespace(client: QawireApiClient) {
  return {
    ...createDiscoveryReadonlyNamespace(client),
    scan: (projectId: string, options?: Parameters<QawireApiClient['scanApi']>[1]) =>
      client.scanApi(projectId, options),
    importBlueprint: (projectId: string, blueprint: any) =>
      client.importBlueprint(projectId, blueprint),
    analyze: (projectId: string, options?: Parameters<QawireApiClient['analyzeApi']>[1]) =>
      client.analyzeApi(projectId, options),
  };
}
