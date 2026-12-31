import type { QawireApiClient } from '../client.js';

export function createRunsReadonlyNamespace(client: QawireApiClient) {
  return {
    getResults: (runId: string) => client.getRun(runId),
    getReport: (runId: string, format: string = 'markdown') =>
      client.getReport(runId, format),
    compare: (projectId: string, baseId?: string, targetId?: string) =>
      client.compareRuns(projectId, baseId, targetId),
    getExecutiveReport: (
      projectId: string,
      opts?: Parameters<QawireApiClient['getExecutiveReport']>[1]
    ) => client.getExecutiveReport(projectId, opts),
  };
}

export function createRunsNamespace(client: QawireApiClient) {
  const runTests = (
    projectId: string,
    opts?: Parameters<QawireApiClient['runTests']>[1]
  ) => client.runTests(projectId, opts);

  const autoRefine = (projectId: string, runId?: string) =>
    client.autoRefine(projectId, runId);

  const executeAndRefine = async (
    projectId: string,
    opts?: Parameters<QawireApiClient['runTests']>[1]
  ) => {
    const run = await runTests(projectId, opts);
    const failedCount = Number(run?.failed ?? 0);
    if (failedCount > 0 && run?.runId) {
      const refinement = await autoRefine(projectId, run.runId);
      return { run, refined: true, refinement };
    }
    return { run, refined: false, refinement: null };
  };

  return {
    ...createRunsReadonlyNamespace(client),
    runTests,
    runScenario: (projectId: string, scenarioId: string) =>
      client.runScenario(projectId, scenarioId),
    fullPipeline: (
      projectId: string,
      opts?: Parameters<QawireApiClient['fullPipeline']>[1]
    ) => client.fullPipeline(projectId, opts),
    autoRefine,
    executeAndRefine,
  };
}
