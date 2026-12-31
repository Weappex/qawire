import type { QawireApiClient } from '../client.js';

export function createGuideReadonlyNamespace(client: QawireApiClient) {
  return {
    get: (
      projectId: string,
      opts?: Parameters<QawireApiClient['getFrontendGuide']>[1]
    ) => client.getFrontendGuide(projectId, opts),
  };
}

export function createGuideNamespace(client: QawireApiClient) {
  return {
    ...createGuideReadonlyNamespace(client),
    generate: (
      projectId: string,
      opts?: Parameters<QawireApiClient['generateFrontendGuide']>[1]
    ) => client.generateFrontendGuide(projectId, opts),
  };
}
