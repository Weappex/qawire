import type { QawireApiClient } from '../client.js';

export function createWebhooksNamespace(client: QawireApiClient) {
  return {
    test: (projectId: string, webhookId?: string) =>
      client.testWebhook(projectId, webhookId),
  };
}
