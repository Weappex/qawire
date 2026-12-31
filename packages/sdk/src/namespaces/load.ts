import type { QawireApiClient } from '../client.js';

export function createLoadReadonlyNamespace(client: QawireApiClient) {
  return {
    getRun: (projectId: string, runId: string) => client.getLoadRun(projectId, runId),
  };
}

export function createLoadNamespace(client: QawireApiClient) {
  const run = (
    projectId: string,
    config: Parameters<QawireApiClient['runLoadTest']>[1]
  ) => client.runLoadTest(projectId, config);

  const getRun = (projectId: string, runId: string) =>
    client.getLoadRun(projectId, runId);

  const runAndWait = async (
    projectId: string,
    config: Parameters<QawireApiClient['runLoadTest']>[1],
    opts?: { pollIntervalMs?: number; maxWaitMs?: number }
  ) => {
    const started: any = await run(projectId, config);
    const runId = started?.id || started?.runId;
    if (!runId) return started;
    if (['completed', 'failed', 'cancelled'].includes(String(started?.status || '').toLowerCase())) {
      return started;
    }

    const pollIntervalMs = Math.max(50, opts?.pollIntervalMs ?? 500);
    const maxWaitMs = Math.max(pollIntervalMs, opts?.maxWaitMs ?? 55_000);
    const deadline = Date.now() + maxWaitMs;

    let current = started;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      current = await getRun(projectId, runId);
      const status = String(current?.status || '').toLowerCase();
      if (['completed', 'failed', 'cancelled'].includes(status)) {
        return current;
      }
    }
    return current;
  };

  return {
    ...createLoadReadonlyNamespace(client),
    run,
    runAndWait,
  };
}
