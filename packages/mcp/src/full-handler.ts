import type { QawireApiClient } from '@qawire/sdk';
import { QAWIRE_TOOLS } from './tools.js';

export async function handleFullTool(
  name: string,
  args: Record<string, any> = {},
  client: QawireApiClient
) {
  const toolDef = QAWIRE_TOOLS.find((t) => t.name === name);
  const requiredFields = ((toolDef?.inputSchema as any)?.required || []) as string[];
  for (const field of requiredFields) {
    const val = (args as any)?.[field];
    if (
      val === undefined ||
      val === null ||
      (typeof val === 'string' && (!val.trim() || val === 'undefined' || val === 'null'))
    ) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: `Validation error for ${name}: required parameter "${field}" is missing or invalid.`,
          },
        ],
      };
    }
  }

  try {
    switch (name) {
      case 'qawire_create_project': {
        const project = await client.createProject(args as any);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `Project "${project.name}" created successfully.`,
                  projectId: project.id,
                  project,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_list_projects': {
        const projects = await client.listProjects();
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                projects.map((p) => ({
                  id: p.id,
                  name: p.name,
                  baseUrl: p.baseUrl,
                  sourceType: p.sourceType,
                  sourceValue: p.sourceValue,
                  domain: p.domain,
                  endpointCount: p.endpointCount,
                  scenarioCount: p.scenarioCount,
                  lastHealthScore: p.lastHealthScore,
                  updatedAt: p.updatedAt,
                })),
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_get_project': {
        const project = await client.getProject((args as any).projectId);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(project, null, 2),
            },
          ],
        };
      }

      case 'qawire_update_project': {
        const { projectId, ...updates } = args as any;
        const updated = await client.updateProject(projectId, updates);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `Project "${updated.name}" (${projectId}) updated successfully.`,
                  project: updated,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_scan_api': {
        const result = await client.scanApi((args as any).projectId, {
          pruneStale: (args as any).pruneStale,
          codebasePath: (args as any).codebasePath,
        });
        const savedCount =
          result.endpointsSaved ?? result.endpointsFound ?? result.endpointsCount ?? result.length ?? 0;
        const protoSuffix = result.protocols
          ? ` (Protocols: ${result.protocols.grpcServices ?? 0} gRPC service(s), ${result.protocols.wsHubs ?? 0} WS/SignalR hub(s))`
          : '';
        const driftCount = Array.isArray(result.payloadDrift) ? result.payloadDrift.length : 0;
        const driftSuffix = driftCount > 0 ? ` [${driftCount} payload drift warning(s)]` : '';
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `API scanned successfully. ${savedCount} endpoints mapped.${protoSuffix}${driftSuffix}`,
                  endpoints: result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_list_endpoints': {
        const {
          projectId,
          page,
          pageSize,
          controllerFilter,
          tag,
          method,
          search,
          summaryOnly,
        } = args as any;
        const env = await client.getEndpointsPaged(projectId, {
          page,
          pageSize,
          controllerFilter,
          tag,
          method,
          search,
          summaryOnly,
        });
        let endpoints: any[] = env.data || [];
        let pagination = env.pagination;
        const hasClientFilter =
          controllerFilter !== undefined ||
          tag !== undefined ||
          method !== undefined ||
          search !== undefined ||
          page !== undefined ||
          pageSize !== undefined ||
          summaryOnly === true;

        // Fallback for older Qawire servers (e.g. v1.1.1) that ignore query filters/pagination/summaryOnly
        if (!pagination && hasClientFilter) {
          if (method) {
            const targetMethod = String(method).trim().toUpperCase();
            endpoints = endpoints.filter((ep) => String(ep.method || '').toUpperCase() === targetMethod);
          }
          if (tag) {
            const targetTag = String(tag).trim().toLowerCase();
            endpoints = endpoints.filter(
              (ep) => Array.isArray(ep.tags) && ep.tags.some((t: string) => String(t).toLowerCase() === targetTag)
            );
          }
          if (controllerFilter && String(controllerFilter).trim()) {
            const targetCtrl = String(controllerFilter).trim().toLowerCase();
            const exact = endpoints.filter(
              (ep) => Array.isArray(ep.tags) && ep.tags.some((t: string) => String(t).toLowerCase() === targetCtrl)
            );
            endpoints =
              exact.length > 0
                ? exact
                : endpoints.filter((ep) => {
                    const tagMatch =
                      Array.isArray(ep.tags) &&
                      ep.tags.some((t: string) => String(t).toLowerCase().includes(targetCtrl));
                    return tagMatch || String(ep.path || '').toLowerCase().includes(targetCtrl);
                  });
          }
          if (search && String(search).trim()) {
            const needle = String(search).trim().toLowerCase();
            endpoints = endpoints.filter(
              (ep) =>
                String(ep.path || '').toLowerCase().includes(needle) ||
                String(ep.summary || '').toLowerCase().includes(needle)
            );
          }

          const total = endpoints.length;
          if (page !== undefined || pageSize !== undefined) {
            const effPage = Math.max(1, Number(page) || 1);
            const effPageSize = Math.min(200, Math.max(1, Number(pageSize) || 50));
            endpoints = endpoints.slice((effPage - 1) * effPageSize, effPage * effPageSize);
            pagination = {
              page: effPage,
              pageSize: effPageSize,
              total,
              totalPages: Math.max(1, Math.ceil(total / effPageSize)),
              hasMore: effPage * effPageSize < total,
            };
          }

          if (summaryOnly === true) {
            endpoints = endpoints.map((ep) => ({
              id: ep.id,
              method: ep.method,
              path: ep.path,
              summary: ep.summary,
              tags: ep.tags,
              authRequired: ep.authRequired,
              fieldCount: ep.fieldCount,
              lastTestStatus: ep.lastTestStatus,
            }));
          }
        }

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  totalEndpoints: pagination?.total ?? endpoints.length,
                  returnedCount: endpoints.length,
                  ...(pagination ? { pagination } : {}),
                  endpoints,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_analyze_api': {
        const result = await client.analyzeApi((args as any).projectId, {
          probeLive: (args as any).probeLive ?? false,
          specUrl: (args as any).specUrl,
          codebasePath: (args as any).codebasePath,
          controllerFilter: (args as any).controllerFilter,
          endpointFilter: (args as any).endpointFilter,
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: 'Deterministic Zero-LLM Analysis completed.',
                  analysisMode: result.analysisMode || 'deterministic',
                  endpointsAnalyzed: result.endpointsAnalyzed,
                  scenariosGenerated: result.scenariosGenerated || result.scenariosCount || 0,
                  flowsGenerated: result.flowsGenerated || result.flowsCount || 0,
                  validationsDiscovered: result.validationsDiscovered || 0,
                  data: result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_run_tests': {
        const {
          projectId,
          categories,
          endpointFilter,
          excludeFlowSteps,
          standaloneOnly,
          includeDependencies,
          scenarioIds,
          tags,
          skipUnresolvedState,
          isolatedState,
          variables,
          defaultHeaders,
        } = args as any;
        const result = await client.runTests(projectId, {
          categories,
          endpointFilter,
          excludeFlowSteps,
          standaloneOnly,
          includeDependencies,
          scenarioIds,
          tags,
          skipUnresolvedState,
          isolatedState,
          variables,
          defaultHeaders,
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: result.backgroundContinuing
                    ? `Large test suite is still executing in the background (runId: ${result.runId}). Call qawire_get_results with runId="${result.runId}" to wait for completion and retrieve results.`
                    : 'Automated test suite execution completed.',
                  runId: result.runId,
                  reportId: result.reportId,
                  htmlReportUrl: result.runId
                    ? `${client.getBaseUrl()}/api/runs/${result.runId}/report?format=html`
                    : undefined,
                  markdownReportUrl: result.runId
                    ? `${client.getBaseUrl()}/api/runs/${result.runId}/report?format=markdown`
                    : undefined,
                  status: result.status,
                  healthScore: result.healthScore,
                  passed: result.passed,
                  failed: result.failed,
                  skipped: result.skipped,
                  totalScenarios: result.totalScenarios,
                  durationMs: result.durationMs,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_auto_refine': {
        const { projectId, runId } = args as any;
        const result = await client.autoRefine(projectId, runId);
        const unresolvedCount = result.unresolvedCount || 0;
        const hint =
          unresolvedCount > 0
            ? ` ${unresolvedCount} unresolved failure(s) remain — inspect unresolvedClusters/unresolvedFailures and patch via qawire_batch_upsert_scenarios.`
            : ' All failures resolved!';
        const learnedSuffix =
          result.schemasLearned && result.schemasLearned > 0
            ? `, ${result.schemasLearned} passed schema(s) learned`
            : '';
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `Deterministic Pass 1 Refinement completed (${result.scenariosRefined || 0} failed scenario(s) patched${learnedSuffix}, ${result.fieldsUpdated || 0} field(s) updated).${hint}`,
                  ...result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_full_pipeline': {
        const { projectId, probeLive, defaultHeaders } = args as any;
        const result = await client.fullPipeline(projectId, { probeLive, defaultHeaders });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: result.backgroundContinuing
                    ? `Full pipeline test suite is still executing in the background (runId: ${result.runId}). Call qawire_get_results with runId="${result.runId}" to wait for completion and retrieve results.`
                    : 'Full Qawire Pipeline (Scan -> Deterministic Analyze -> Test -> Report) completed.',
                  htmlReportUrl:
                    result.test?.runId || result.runId
                      ? `${client.getBaseUrl()}/api/runs/${result.test?.runId || result.runId}/report?format=html`
                      : undefined,
                  ...result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_get_results': {
        const { runId, status, category, limit = 50 } = args as any;
        const runData = await client.waitForRunCompletion(runId, 45000);
        const runMeta = runData?.run || runData || {};
        const allResults: any[] = runData?.results || [];
        let scenariosMap = new Map<string, any>();
        if (runMeta.projectId) {
          const projectScenarios = await client.listScenarios(runMeta.projectId).catch(() => []);
          const list = Array.isArray(projectScenarios)
            ? projectScenarios
            : (projectScenarios as any)?.items || [];
          scenariosMap = new Map(list.map((s: any) => [s.id, s]));
        }

        const effectiveStatus =
          status || (allResults.length > 50 ? 'failed' : 'all');

        const filtered = allResults
          .map((r) => {
            const sc = scenariosMap.get(r.scenarioId) || {};
            return {
              id: r.id,
              scenarioId: r.scenarioId,
              scenarioName: sc.name || r.scenarioId,
              category: sc.category || 'unknown',
              status: r.status,
              durationMs: r.duration,
              request: r.requestData,
              response: {
                statusCode: r.responseData?.statusCode,
                body: r.responseData?.body,
              },
              error: r.errorData,
              assertionsFailed: r.assertionsFailed,
              assertions: Array.isArray(r.assertionsData) ? r.assertionsData : undefined,
            };
          })
          .filter((item) => {
            if (effectiveStatus !== 'all' && item.status !== effectiveStatus) return false;
            if (category && item.category.toLowerCase() !== String(category).toLowerCase()) return false;
            return true;
          });

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  runId: runMeta.id || runId,
                  projectId: runMeta.projectId,
                  status: runMeta.status,
                  totalScenarios: runMeta.totalScenarios ?? allResults.length,
                  passed: runMeta.passed ?? allResults.filter((r) => r.status === 'passed').length,
                  failed: runMeta.failed ?? allResults.filter((r) => r.status === 'failed').length,
                  healthScore: runMeta.healthScore,
                  filterApplied: { status: effectiveStatus, category: category || 'all', limit },
                  matchingCount: filtered.length,
                  results: filtered.slice(0, limit),
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_get_report': {
        const format = (args as any).format || 'markdown';
        const report = await client.getReport((args as any).runId, format);
        return {
          content: [
            {
              type: 'text',
              text: report,
            },
          ],
        };
      }

      case 'qawire_compare_runs': {
        const result = await client.compareRuns(
          (args as any).projectId,
          (args as any).baseRunId,
          (args as any).targetRunId
        );
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'qawire_send_request': {
        const result = await client.sendRequest(args as any);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'qawire_import_blueprint': {
        const result = await client.importBlueprint(
          (args as any).projectId,
          (args as any).blueprint
        );
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: 'Qawire Blueprint imported successfully.',
                  data: result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_list_scenarios': {
        const {
          projectId,
          category,
          controllerFilter,
          tag,
          method,
          search,
          excludeFlowSteps,
          page,
          pageSize,
          summaryOnly,
        } = args as any;
        const env = await client.listScenariosPaged(projectId, {
          category,
          controllerFilter,
          tag,
          method,
          search,
          excludeFlowSteps,
          page,
          pageSize,
          summaryOnly,
        });
        const rawScenarios = env.data;
        const scenarios = Array.isArray(rawScenarios)
          ? rawScenarios
          : (rawScenarios as any)?.items || [];
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                summaryOnly
                  ? {
                      totalScenarios: env.pagination?.total ?? scenarios.length,
                      returnedCount: scenarios.length,
                      ...(env.pagination ? { pagination: env.pagination } : {}),
                      scenarios,
                    }
                  : scenarios.map((s: any) => ({
                      id: s.id,
                      name: s.name,
                      category: s.category,
                      enabled: s.enabled,
                      endpointMethod: s.request?.method,
                      endpointPath: s.request?.path,
                      persona: s.request?.persona || null,
                      requestBody: s.request?.body,
                      expectedStatus: s.expected?.statusCode,
                      expectedStatusCodes: s.expected?.statusCodes,
                      expectedRange: s.expected?.statusCodeRange,
                      fieldTypes: s.expected?.fieldTypes,
                      expressions: s.expected?.expressions,
                      businessAssertions: s.expected?.businessAssertions,
                      dependsOn: s.dependsOn,
                      requiresState: s.requiresState,
                      producesState: s.producesState,
                      lastStatus: s.lastStatus,
                      description: s.description,
                    })),
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_add_scenario': {
        const result = await client.addScenario(
          (args as any).projectId,
          args as any
        );
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `Scenario "${result.name}" added successfully.`,
                  scenarioId: result.id,
                  scenario: result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_update_scenario': {
        const { projectId, scenarioId, ...updates } = args as any;
        const result = await client.updateScenario(projectId, scenarioId, updates);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `Scenario "${result.name}" (${scenarioId}) updated successfully.`,
                  scenario: result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_batch_upsert_scenarios': {
        const { projectId, scenarios } = args as any;
        const result = await client.batchUpsertScenarios(projectId, scenarios);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `Batch scenario upsert completed (${result.created || 0} created, ${result.updated || 0} updated, ${result.failed || 0} failed).`,
                  ...result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_delete_scenario': {
        const { projectId, scenarioId } = args as any;
        const result = await client.deleteScenario(projectId, scenarioId);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'qawire_run_scenario': {
        const { projectId, scenarioId } = args as any;
        const result = await client.runScenario(projectId, scenarioId);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'qawire_get_response_fields': {
        const { projectId, endpointId } = args as any;
        const result = await client.getEndpointResponseFields(projectId, endpointId);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'qawire_list_flows': {
        const { projectId, page, pageSize, domain, search, summaryOnly } = args as any;
        const env = await client.listFlowsPaged(projectId, {
          page,
          pageSize,
          domain,
          search,
          summaryOnly,
        });
        const flows = env.data || [];
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  totalFlows: env.pagination?.total ?? flows.length,
                  returnedCount: flows.length,
                  ...(env.pagination ? { pagination: env.pagination } : {}),
                  flows,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_create_flow': {
        const { projectId, ...payload } = args as any;
        const result = await client.createFlow(projectId, payload);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `Business Flow "${result.name}" created successfully.`,
                  flowId: result.id,
                  flow: result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_run_flow': {
        const { projectId, flowId, env } = args as any;
        const result = await client.runFlow(projectId, flowId, env);
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `Business Flow "${result.flowName || flowId}" completed (${result.passed}/${result.totalSteps} passed).`,
                  htmlReportUrl: result.runId
                    ? `${client.getBaseUrl()}/api/runs/${result.runId}/report?format=html`
                    : undefined,
                  ...result,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_generate_frontend_guide': {
        const { projectId, runId, targetStack, language, controllerFilter } = args as any;
        const guide = await client.generateFrontendGuide(projectId, {
          runId,
          targetStack,
          language,
          controllerFilter,
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  message: `Frontend Guide "${guide.id}" generated (${guide.summary.totalScreens} screens, ${guide.summary.verifiedEndpoints} verified${guide.summary.authVerifiedEndpoints ? `, ${guide.summary.authVerifiedEndpoints} auth-verified` : ''}, ${guide.summary.blockedEndpoints} blocked).`,
                  guideId: guide.id,
                  htmlExportUrl: `${client.getBaseUrl()}/api/projects/${projectId}/frontend-guide/${guide.id}/export?format=html&stack=${guide.targetStack}`,
                  summary: guide.summary,
                  blockedEndpoints: guide.blockedEndpoints,
                  navigation: guide.navigation,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_get_frontend_guide': {
        const { projectId, guideId, format = 'json', stack, screenFilter } = args as any;
        const result = await client.getFrontendGuide(projectId, { guideId, format, stack });
        if (!result) {
          return {
            content: [
              {
                type: 'text',
                text: `No frontend guide found for project "${projectId}". Call qawire_generate_frontend_guide first.`,
              },
            ],
          };
        }

        if (format === 'markdown') {
          return { content: [{ type: 'text', text: String(result) }] };
        }
        if (format === 'prompt') {
          return { content: [{ type: 'text', text: String(result.aiCodingPrompt || '') }] };
        }

        let payload = result;
        if (screenFilter && Array.isArray(result.screens)) {
          const term = String(screenFilter).toLowerCase();
          payload = {
            ...result,
            screens: result.screens.filter(
              (s: any) =>
                s.title?.toLowerCase().includes(term) ||
                s.controller?.toLowerCase().includes(term) ||
                s.routePath?.toLowerCase().includes(term)
            ),
          };
        }

        return {
          content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
        };
      }

      case 'qawire_discover_protocols': {
        const { projectId, ...rest } = args as any;
        const result = await client.discoverProtocols(projectId, rest);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_get_protocol_catalog': {
        const { projectId, protocol = 'all', filter } = args as any;
        const catalog = await client.getProtocolCatalog(projectId);
        const q = filter ? String(filter).toLowerCase() : '';
        const filterGrpc = (g: any) => {
          if (!g || !Array.isArray(g.services) || !q) return g;
          return {
            ...g,
            services: g.services.filter(
              (s: any) =>
                s.name?.toLowerCase().includes(q) ||
                s.fullName?.toLowerCase().includes(q) ||
                s.methods?.some((m: any) => m.name?.toLowerCase().includes(q))
            ),
          };
        };
        const filterWs = (w: any) => {
          if (!w || !Array.isArray(w.hubs) || !q) return w;
          return {
            ...w,
            hubs: w.hubs.filter(
              (h: any) =>
                h.name?.toLowerCase().includes(q) ||
                h.route?.toLowerCase().includes(q) ||
                h.methods?.some((m: any) => m.name?.toLowerCase().includes(q))
            ),
          };
        };
        const out: any = {};
        if (protocol === 'all' || protocol === 'grpc') out.grpc = filterGrpc(catalog.grpc);
        if (protocol === 'all' || protocol === 'websocket') out.websocket = filterWs(catalog.websocket);
        return { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] };
      }

      case 'qawire_list_protocol_tests': {
        const { projectId, protocol } = args as any;
        const result = await client.listProtocolTests(projectId, protocol);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_save_protocol_test': {
        const { projectId, ...rest } = args as any;
        const result = await client.saveProtocolTest(projectId, rest);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_list_protocol_runs': {
        const { projectId, protocol, limit } = args as any;
        const result = await client.listProtocolRuns(projectId, protocol, limit);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_run_websocket_test': {
        const { projectId, testId, spec } = args as any;
        const result = await client.runWebSocketTest(projectId, { testId, spec });
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_inspect_grpc_services': {
        const { projectId, ...rest } = args as any;
        const result = await client.inspectGrpcServices(projectId, rest);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_run_grpc_test': {
        const { projectId, testId, spec } = args as any;
        const result = await client.runGrpcTest(projectId, { testId, spec });
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_run_load_test': {
        const { projectId, profileId, config, thresholds, waitForCompletion } = args as any;
        const result = await client.runLoadTest(projectId, {
          profileId,
          config,
          thresholds,
          waitForCompletion,
        });
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_get_load_run': {
        const { projectId, runId } = args as any;
        const result = await client.getLoadRun(projectId, runId);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_delete_project': {
        const { projectId } = args as any;
        const result = await client.deleteProject(projectId);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_delete_flow': {
        const { projectId, flowId } = args as any;
        const result = await client.deleteFlow(projectId, flowId);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_delete_protocol_test': {
        const { projectId, testId } = args as any;
        const result = await client.deleteProtocolTest(projectId, testId);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_get_drift': {
        const { projectId, base, target } = args as any;
        const result = await client.getDrift(projectId, base, target);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_activate_environment': {
        const { projectId, environment } = args as any;
        const result = await client.activateEnvironment(projectId, environment);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_test_webhook': {
        const { projectId, webhookId } = args as any;
        const result = await client.testWebhook(projectId, webhookId);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_compose_assertions': {
        const { projectId, prompt, endpointId, method, path: reqPath, sampleResponse } = args as any;
        const result = await client.composeAssertions(projectId, {
          prompt,
          endpointId,
          method,
          path: reqPath,
          sampleResponse,
        });
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_get_executive_report': {
        const { projectId, clientName, auditorName, reportTitle, accentColor } = args as any;
        const result = await client.getExecutiveReport(projectId, {
          clientName,
          auditorName,
          reportTitle,
          accentColor,
        });
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  exportUrl: result.url,
                  htmlLength: result.html.length,
                  html: result.html,
                },
                null,
                2
              ),
            },
          ],
        };
      }

      case 'qawire_get_settings': {
        const result = await client.getSettings();
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      case 'qawire_get_license': {
        const result = await client.getLicense();
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err: any) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `Error executing ${name}: ${err.message}`,
        },
      ],
    };
  }
}
