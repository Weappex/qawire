import type { QawireApiClient } from '../client.js';

export function createPlatformReadonlyNamespace(client: QawireApiClient) {
  return {
    getSettings: () => client.getSettings(),
    getLicense: () => client.getLicense(),
  };
}

export const createPlatformNamespace = createPlatformReadonlyNamespace;
