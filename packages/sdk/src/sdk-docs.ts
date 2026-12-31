/**
 * Compact TypeScript signatures for @qawire/sdk (< 2.8 KB) returned by `qawire_sdk_docs`.
 * [RO]=readonly+full, [RW]=full only.
 */
export const QAWIRE_SDK_NAMESPACE_DOCS: Record<string, string> = {
  projects: `projects: { list():any[]; get(pid):any; create(p):any; update(pid,u):any; delete(pid):any; activateEnvironment(pid,env?):any; }; // [RO]:list,get | [RW]:rest`,
  discovery: `discovery: { listEndpoints(pid,f?):any; listAllEndpoints(pid,f?):any[]; getResponseFields(pid,eid):any; getDrift(pid,b?,t?):any; scan(pid,o?):any; importBlueprint(pid,bp):any; analyze(pid,o?):any; }; // [RO]:list*,get* | [RW]:scan,import*,analyze`,
  scenarios: `scenarios: { list(pid,f?):any; listAll(pid,f?):any[]; composeAssertions(pid,p):any; add(pid,s):any; update(pid,sid,u):any; batchUpsert(pid,arr):any; delete(pid,sid):any; }; // [RO]:list*,compose* | [RW]:add,update,batch*,delete`,
  runs: `runs: { getResults(rid):any; getReport(rid,fmt?):any; compare(pid,b?,t?):any; getExecutiveReport(pid,o?):any; runTests(pid,o?):any; runScenario(pid,sid):any; fullPipeline(pid,o?):any; autoRefine(pid,rid?):any; executeAndRefine(pid,o?):any; }; // [RO]:get*,compare | [RW]:run*,full*,auto*,execute*`,
  flows: `flows: { list(pid,o?):any; create(pid,p):any; run(pid,fid,env?):any; delete(pid,fid):any; }; // [RO]:list | [RW]:create,run,delete`,
  protocols: `protocols: { getCatalog(pid):any; listTests(pid,proto?):any; listRuns(pid,proto?,lim?):any; inspectGrpcServices(pid,o):any; discover(pid,o?):any; saveTest(pid,p):any; deleteTest(pid,tid):any; runWebSocketTest(pid,o):any; runGrpcTest(pid,o):any; catalog:{get,listTests,listRuns,discover,saveTest,deleteTest}; ws:{run}; grpc:{inspect,run}; };`,
  load: `load: { getRun(pid,rid):any; run(pid,cfg):any; runAndWait(pid,cfg,o?):any; }; // [RO]:getRun | [RW]:run*`,
  guide: `guide: { get(pid,o?):any; generate(pid,o?):any; }; // [RO]:get | [RW]:generate`,
  http: `http: { sendRequest(p:{method,url,headers?,body?}):any; }; // [RW]`,
  webhooks: `webhooks: { test(pid,wid?):any; }; // [RW]`,
  platform: `platform: { getSettings():any; getLicense():any; }; // [RO]`,
};

export const QAWIRE_SDK_DOCS_DTS = `// @qawire/sdk (47/47 tools, 11 namespaces, async/await; pid=projectId, rid=runId, eid=endpointId, sid=scenarioId, fid=flowId, tid=testId)
// Helpers: discovery.listAllEndpoints, scenarios.listAll, load.runAndWait, runs.executeAndRefine
declare const qawire: {
${Object.values(QAWIRE_SDK_NAMESPACE_DOCS).map((s) => `  ${s}`).join('\n')}
};`;

export function getSdkDocs(namespace?: string): string {
  if (!namespace) return QAWIRE_SDK_DOCS_DTS;
  const key = namespace.trim().toLowerCase();
  const block = QAWIRE_SDK_NAMESPACE_DOCS[key];
  if (!block) {
    return `Unknown namespace "${namespace}". Available: ${Object.keys(QAWIRE_SDK_NAMESPACE_DOCS).join(', ')}`;
  }
  return `// @qawire/sdk — ${key}\ndeclare const ${block}`;
}
