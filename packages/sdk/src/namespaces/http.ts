import type { QawireApiClient } from '../client.js';

export function createHttpNamespace(client: QawireApiClient) {
  return {
    sendRequest: (params: Parameters<QawireApiClient['sendRequest']>[0]) =>
      client.sendRequest(params),
  };
}
