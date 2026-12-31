import { eq, and, inArray, desc } from 'drizzle-orm';
import { db, sqliteClient } from '../db/index.js';
import {
  settings,
  projects,
  endpoints,
  fields,
  validationRules,
  businessFlows,
  flowSteps,
  testScenarios,
  testRuns,
  testResults,
  blueprintSnapshots,
} from '../db/schema.js';
import {
  SpecDriftAnalyzer,
  type SpecDriftReport,
  type PayloadDriftWarning,
  type LLMConfig,
  type OrchestrationResult,
  type ExecutionSummary,
  type HealthScoreBreakdown,
} from '@qawire/core';
import { createId, type ApiBlueprint, type BlueprintEndpoint, type Settings } from '@qawire/shared';
import { reportService } from './report.service.js';
import { dispatchProjectWebhooks } from './webhook.service.js';

/**
 * Resolve active LLM configuration from persisted SQLite settings,
 * falling back cleanly to environment variables.
 */
import { decryptSettingsSecrets } from './secrets.js';

export async function getActiveLLMConfig(): Promise<LLMConfig> {
  try {
    const record = await db.query.settings.findFirst({
      where: eq(settings.key, 'global'),
    });
    const saved = record?.value ? decryptSettingsSecrets(record.value as Settings) : undefined;
    if (saved?.llm) {
      return {
        provider: saved.llm.provider,
        model: saved.llm.model,
        apiKey: saved.llm.apiKey || undefined,
        baseUrl: saved.llm.baseUrl || undefined,
        temperature: saved.llm.temperature,
        maxTokens: saved.llm.maxTokens,
      };
    }
  } catch {
    // Fall back to environment defaults if settings table is not yet seeded
  }
  return {};
}

/**
 * Resolve active test execution defaults from persisted SQLite settings merged with project config.
 */
export async function getActiveExecutionSettings(projectConfig?: Record<string, any> | null): Promise<{
  timeoutMs: number;
  retries: number;
  rateLimitPerSec: number;
  cleanupAfterRun: boolean;
}> {
  let defaults = {
    timeoutMs: 15000,
    retries: 1,
    rateLimitPerSec: 10,
    cleanupAfterRun: false,
  };

  try {
    const record = await db.query.settings.findFirst({
      where: eq(settings.key, 'global'),
    });
    const saved = record?.value as Settings | undefined;
    if (saved?.testing) {
      defaults = {
        timeoutMs: saved.testing.timeout ?? defaults.timeoutMs,
        retries: saved.testing.retries ?? defaults.retries,
        rateLimitPerSec: saved.testing.rateLimit ?? defaults.rateLimitPerSec,
        cleanupAfterRun: saved.testing.cleanupAfterRun ?? defaults.cleanupAfterRun,
      };
    }
  } catch {
    // Ignore fallback
  }

  return {
    timeoutMs: projectConfig?.timeout ?? defaults.timeoutMs,
    retries: projectConfig?.retries ?? defaults.retries,
    rateLimitPerSec: projectConfig?.rateLimit ?? defaults.rateLimitPerSec,
    cleanupAfterRun: projectConfig?.cleanupAfterRun ?? defaults.cleanupAfterRun,
  };
}

/**
 * Reconstruct an ApiBlueprint from persisted endpoints, fields, and validation rules.
 */
export async function buildProjectBlueprint(project: {
  id: string;
  name: string;
  baseUrl: string;
  sourceType: string;
}): Promise<{ blueprint: ApiBlueprint; endpointCount: number }> {
  const projectEndpoints = await db.query.endpoints.findMany({
    where: eq(endpoints.projectId, project.id),
  });

  if (projectEndpoints.length === 0) {
    return {
      endpointCount: 0,
      blueprint: {
        metadata: {
          title: project.name,
          version: '1.0.0',
          baseUrl: project.baseUrl,
          source: project.sourceType,
          extractedAt: new Date().toISOString(),
        },
        endpoints: [],
      },
    };
  }

  const endpointIds = projectEndpoints.map((e) => e.id);
  const [allFields, allRules] = await Promise.all([
    db.query.fields.findMany({
      where: inArray(fields.endpointId, endpointIds),
    }),
    db.query.validationRules.findMany({
      where: inArray(validationRules.endpointId, endpointIds),
    }),
  ]);

  const rulesByField = new Map<string, typeof allRules>();
  for (const rule of allRules) {
    const list = rulesByField.get(rule.fieldId) || [];
    list.push(rule);
    rulesByField.set(rule.fieldId, list);
  }

  const fieldsByEndpoint = new Map<string, typeof allFields>();
  for (const field of allFields) {
    const list = fieldsByEndpoint.get(field.endpointId) || [];
    list.push(field);
    fieldsByEndpoint.set(field.endpointId, list);
  }

  const blueprint: ApiBlueprint = {
    metadata: {
      title: project.name,
      version: '1.0.0',
      baseUrl: project.baseUrl,
      source: project.sourceType,
      extractedAt: new Date().toISOString(),
    },
    endpoints: projectEndpoints.map((ep) => {
      const epFields = fieldsByEndpoint.get(ep.id) || [];
      return {
        id: ep.id,
        path: ep.path,
        method: ep.method as any,
        summary: ep.summary || `${ep.method} ${ep.path}`,
        tags: (ep.tags as string[]) || [],
        isPublic: !ep.authRequired,
        responseSchema: ep.responseSchema || undefined,
        fields: epFields.map((f) => {
          const fRules = rulesByField.get(f.id) || [];
          return {
            name: f.name,
            location: f.location as any,
            type: f.type as any,
            format: f.format || undefined,
            required: f.required,
            isRequired: f.required,
            minLength: f.minLength ?? undefined,
            maxLength: f.maxLength ?? undefined,
            pattern: f.pattern ?? undefined,
            minimum: f.minimum ?? undefined,
            maximum: f.maximum ?? undefined,
            enumValues: (f.enumValues as string[]) ?? undefined,
            validations: fRules.map((r) => {
              const params = (r.params as Record<string, any>) || {};
              return {
                type: r.type,
                rule: params.rule,
                value: params.value,
                errorMessage: r.errorMessage || undefined,
                expectedError: r.errorMessage || undefined,
              };
            }),
          };
        }),
      };
    }),
  };

  return { blueprint, endpointCount: projectEndpoints.length };
}

/**
 * Persist newly analyzed business flows, flow steps, and scenarios while
 * strictly preserving all historical test_runs, test_results, and manual scenarios.
 */
const PRESERVED_SCENARIO_SOURCES = new Set(['manual', 'flow_derived', 'mcp_agent', 'ai_composer']);
const REPLACEABLE_FLOW_SOURCES = new Set(['flow_agent', 'heuristic', 'ai_inference']);

export async function replaceProjectAnalysisSafely(
  projectId: string,
  result: OrchestrationResult,
  options: { preserveExisting?: boolean } = {}
): Promise<{ savedFlows: number; savedScenarios: number; activeScenarioCount: number }> {
  const preserveExisting = options.preserveExisting === true;

  // 1. Identify scenarios referenced by historical test_results so FK integrity & run history stay intact
  const referencedRows = await sqliteClient.execute({
    sql: `SELECT DISTINCT scenario_id FROM test_results
          WHERE scenario_id IN (SELECT id FROM test_scenarios WHERE project_id = ?)`,
    args: [projectId],
  });
  const referencedScenarioIds = new Set(
    referencedRows.rows.map((r: any) => String(r.scenario_id ?? r[0]))
  );

  const existingScenarios = await db.query.testScenarios.findMany({
    where: eq(testScenarios.projectId, projectId),
  });
  const existingFlows = await db.query.businessFlows.findMany({
    where: eq(businessFlows.projectId, projectId),
  });

  // Determine which flows can be replaced vs preserved (manual, ai_composer, console_import, or all when preserveExisting)
  const replaceableFlowIds = preserveExisting
    ? []
    : existingFlows
        .filter((f) => REPLACEABLE_FLOW_SOURCES.has(f.discoveredBy))
        .map((f) => f.id);
  const replaceableFlowIdSet = new Set(replaceableFlowIds);

  // 2. Detach only scenarios linked to replaceable flows (never detach scenarios from manual/composed flows)
  if (replaceableFlowIds.length > 0) {
    for (let i = 0; i < replaceableFlowIds.length; i += 100) {
      const chunk = replaceableFlowIds.slice(i, i + 100);
      await db
        .update(testScenarios)
        .set({ flowId: null, flowStepId: null })
        .where(inArray(testScenarios.flowId, chunk));
    }
  }

  const idsToDelete: string[] = [];
  const idsToArchive: string[] = [];

  if (!preserveExisting) {
    for (const sc of existingScenarios) {
      // Keep manually authored, flow-derived, and MCP-authored scenarios active and untouched
      if (PRESERVED_SCENARIO_SOURCES.has(sc.generatedBy)) continue;
      if (sc.flowId && !replaceableFlowIdSet.has(sc.flowId)) continue;

      if (referencedScenarioIds.has(sc.id)) {
        idsToArchive.push(sc.id);
      } else {
        idsToDelete.push(sc.id);
      }
    }
  }

  // Archive historical auto-generated scenarios (disable so they don't re-run, keep for run/diff history)
  if (idsToArchive.length > 0) {
    for (let i = 0; i < idsToArchive.length; i += 100) {
      const chunk = idsToArchive.slice(i, i + 100);
      await db
        .update(testScenarios)
        .set({ enabled: false, updatedAt: new Date().toISOString() })
        .where(inArray(testScenarios.id, chunk));
    }
  }

  // Delete unreferenced auto-generated scenarios
  if (idsToDelete.length > 0) {
    for (let i = 0; i < idsToDelete.length; i += 100) {
      const chunk = idsToDelete.slice(i, i + 100);
      await db.delete(testScenarios).where(inArray(testScenarios.id, chunk));
    }
  }

  // 3. Replace only auto-discovered flows & their steps; preserve manual / composed flows
  if (replaceableFlowIds.length > 0) {
    for (let i = 0; i < replaceableFlowIds.length; i += 100) {
      const chunk = replaceableFlowIds.slice(i, i + 100);
      await db.delete(flowSteps).where(inArray(flowSteps.flowId, chunk));
      await db.delete(businessFlows).where(inArray(businessFlows.id, chunk));
    }
  }

  const preservedFlowNames = new Set(
    existingFlows
      .filter((f) => !replaceableFlowIdSet.has(f.id))
      .map((f) => f.name.trim().toLowerCase())
  );

  let savedFlows = 0;
  const skippedFlowIds = new Set<string>();
  for (const flow of result.flows) {
    const normalizedFlowName = (flow.name || '').trim().toLowerCase();
    if (preserveExisting && preservedFlowNames.has(normalizedFlowName)) {
      skippedFlowIds.add(flow.id);
      continue;
    }
    preservedFlowNames.add(normalizedFlowName);

    await db.insert(businessFlows).values({
      id: flow.id,
      projectId,
      name: flow.name,
      description: flow.description || '',
      domain: flow.domain || 'general',
      priority: flow.priority ?? 1,
      status: flow.status || 'discovered',
      discoveredBy: flow.discoveredBy || 'flow_agent',
    });
    savedFlows++;

    for (const step of flow.steps || []) {
      await db.insert(flowSteps).values({
        id: step.id,
        flowId: flow.id,
        endpointId: step.endpointId,
        stepOrder: step.order,
        action: step.action,
        inputMapping: step.inputMapping,
        outputCapture: step.outputCapture,
        expectedStatus: step.expectedStatus ?? 200,
      });
    }
  }

  // 4. Insert newly generated scenarios in batches (deduplicated when preserveExisting is true)
  const deletedOrArchivedSet = new Set([...idsToDelete, ...idsToArchive]);
  const existingScenarioKeys = new Set(
    existingScenarios
      .filter((sc) => sc.enabled && !deletedOrArchivedSet.has(sc.id))
      .map((sc) => `${sc.endpointId || ''}::${(sc.name || '').trim().toLowerCase()}`)
  );

  let savedScenarios = 0;
  if (result.scenarios.length > 0) {
    const rows = result.scenarios
      .filter((sc) => {
        if (!preserveExisting) return true;
        const key = `${sc.endpointId || ''}::${(sc.name || '').trim().toLowerCase()}`;
        if (existingScenarioKeys.has(key)) return false;
        existingScenarioKeys.add(key);
        return true;
      })
      .map((sc) => ({
        id: sc.id,
        projectId,
        endpointId: sc.endpointId,
        flowId: sc.flowId && !skippedFlowIds.has(sc.flowId) ? sc.flowId : null,
        flowStepId: sc.flowId && !skippedFlowIds.has(sc.flowId) ? sc.flowStepId || null : null,
        category: sc.category,
        subcategory: sc.subcategory || null,
        priority: sc.priority || 'medium',
        tags: sc.tags || [],
        name: sc.name,
        description: sc.description || sc.name,
        request: sc.request,
        expected: sc.expected,
        dependsOn: sc.dependsOn || [],
        requiresState: sc.requiresState || {},
        producesState: sc.producesState || {},
        generatedBy: sc.generatedBy || 'scenario_agent',
        enabled: sc.enabled ?? true,
      }));

    for (let i = 0; i < rows.length; i += 100) {
      await db.insert(testScenarios).values(rows.slice(i, i + 100));
    }
    savedScenarios = rows.length;
  }

  const activeScenarios = await db.query.testScenarios.findMany({
    where: and(eq(testScenarios.projectId, projectId), eq(testScenarios.enabled, true)),
  });

  // Sync per-endpoint scenario_count column in SQLite
  await sqliteClient.execute({
    sql: `UPDATE endpoints SET scenario_count = (
            SELECT COUNT(*) FROM test_scenarios
            WHERE test_scenarios.endpoint_id = endpoints.id AND test_scenarios.enabled = 1
          ) WHERE project_id = ?`,
    args: [projectId],
  });

  return {
    savedFlows,
    savedScenarios,
    activeScenarioCount: activeScenarios.length,
  };
}

export function isEphemeralEntityVariable(key: string): boolean {
  const k = key.trim();
  const upper = k.toUpperCase();
  if (upper === 'AUTH_TOKEN' || upper === 'ACCESS_TOKEN' || upper === 'REFRESH_TOKEN' || upper.endsWith('_TOKEN')) {
    return false;
  }
  if (k === '__tenant__' || upper === 'TENANT' || upper === 'TENANT_ID' || upper === 'TENANTID') {
    return false;
  }
  if (upper.startsWith('ENTITY_') && upper.endsWith('_ID')) return true;
  if (upper === 'LAST_ID' || (upper.startsWith('LAST_') && upper.endsWith('_ID'))) return true;
  if (upper.endsWith('_ID') || upper.endsWith('ID')) return true;
  return false;
}

/**
 * Filter runtime variables so only persistent auth/tenant/explicit config keys are written back
 * to `project.config.variables` — prevents ephemeral entity UUIDs from polluting future runs.
 */
export function filterPersistentVariables(
  runtimeVars?: Record<string, any> | null,
  existingVars?: Record<string, any> | null
): Record<string, any> {
  const result: Record<string, any> = {};
  const existing = existingVars || {};
  if (!runtimeVars || typeof runtimeVars !== 'object') return result;

  for (const [k, v] of Object.entries(runtimeVars)) {
    if (v === undefined || v === null) continue;
    const upper = k.toUpperCase();
    const isAuthOrToken =
      upper === 'AUTH_TOKEN' ||
      upper === 'ACCESS_TOKEN' ||
      upper === 'REFRESH_TOKEN' ||
      upper.endsWith('_TOKEN');
    const isTenant =
      k === '__tenant__' || upper === 'TENANT' || upper === 'TENANT_ID' || upper === 'TENANTID';
    const isExplicitExistingConfig =
      Object.prototype.hasOwnProperty.call(existing, k) && !isEphemeralEntityVariable(k);

    if (isAuthOrToken || isTenant || isExplicitExistingConfig) {
      result[k] = v;
    }
  }
  return result;
}

/**
 * Shared blueprint scan upserter used by both POST /scan and POST /full-pipeline.
 * Replaces existing endpoint fields & validations atomically so repeated scans never duplicate rows.
 */
export async function upsertScannedBlueprint(
  projectId: string,
  blueprint: ApiBlueprint,
  options?: { pruneStale?: boolean }
): Promise<{
  totalEndpoints: number;
  endpointsSaved: number;
  newEndpoints: number;
  updatedEndpoints: number;
  prunedEndpoints: number;
  fieldsDiscovered: number;
  snapshotId: string;
  drift: SpecDriftReport | null;
  payloadDrift: PayloadDriftWarning[];
}> {
  const asNullableString = (v: unknown): string | null => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) {
      const nonNull = v.find((item) => typeof item === 'string' && item !== 'null');
      const picked = nonNull ?? v[0];
      return picked === undefined || picked === null ? null : String(picked);
    }
    return String(v);
  };
  const asNullableNumber = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

  const existingEndpoints = await db.query.endpoints.findMany({
    where: eq(endpoints.projectId, projectId),
  });
  const existingMap = new Map(
    existingEndpoints.map((e) => [`${e.method.toUpperCase()}:${e.path}`, e])
  );

  const endpointsToInsert: any[] = [];
  const updatedEndpointIdSet = new Set<string>();
  const fieldsToInsert: any[] = [];
  const rulesToInsert: any[] = [];
  const sourceLabel = asNullableString(blueprint.metadata?.source) || 'openapi_spec';

  // Deduplicate incoming blueprint endpoints by canonical (METHOD:path) so duplicate
  // Postman/OpenAPI entries never violate SQLite UNIQUE(project_id, path, method).
  const dedupedMap = new Map<string, typeof blueprint.endpoints[number]>();
  for (const rawEp of blueprint.endpoints) {
    const normalizedMethod = String(rawEp.method).toUpperCase();
    const key = `${normalizedMethod}:${String(rawEp.path)}`;
    const prev = dedupedMap.get(key);
    if (!prev) {
      dedupedMap.set(key, {
        ...rawEp,
        method: normalizedMethod as any,
        fields: Array.isArray(rawEp.fields) ? rawEp.fields : [],
        tags: Array.isArray(rawEp.tags) ? rawEp.tags : [],
      });
    } else {
      const prevFields = Array.isArray(prev.fields) ? prev.fields : [];
      const nextFields = Array.isArray(rawEp.fields) ? rawEp.fields : [];
      const mergedTags = Array.from(
        new Set([...(Array.isArray(prev.tags) ? prev.tags : []), ...(Array.isArray(rawEp.tags) ? rawEp.tags : [])])
      );
      dedupedMap.set(key, {
        ...prev,
        summary: asNullableString(prev.summary) ? prev.summary : rawEp.summary,
        description: asNullableString(prev.description) ? prev.description : rawEp.description,
        responseSchema: prev.responseSchema || rawEp.responseSchema,
        tags: mergedTags,
        fields: nextFields.length > prevFields.length ? nextFields : prevFields,
      });
    }
  }
  const dedupedEndpoints = Array.from(dedupedMap.values());
  const dedupedWithIds: Array<BlueprintEndpoint & { id?: string }> = [];

  for (const bpEp of dedupedEndpoints) {
    const methodUpper = String(bpEp.method).toUpperCase();
    const methodKey = `${methodUpper}:${bpEp.path}`;
    const existing = existingMap.get(methodKey);
    const epId = existing ? existing.id : bpEp.id || createId('ep');
    dedupedWithIds.push({ ...bpEp, id: epId });

    if (existing) {
      updatedEndpointIdSet.add(epId);
      await db
        .update(endpoints)
        .set({
          summary: asNullableString(bpEp.summary),
          description: asNullableString(bpEp.description),
          tags: Array.isArray(bpEp.tags) ? bpEp.tags : [],
          authRequired: !bpEp.isPublic,
          responseSchema: bpEp.responseSchema || null,
          discoveredBy: sourceLabel,
          fieldCount: bpEp.fields.length,
        })
        .where(eq(endpoints.id, epId));
    } else {
      endpointsToInsert.push({
        id: epId,
        projectId,
        path: String(bpEp.path),
        method: methodUpper,
        summary: asNullableString(bpEp.summary),
        description: asNullableString(bpEp.description),
        tags: Array.isArray(bpEp.tags) ? bpEp.tags : [],
        authRequired: !bpEp.isPublic,
        responseSchema: bpEp.responseSchema || null,
        discoveredBy: sourceLabel,
        fieldCount: bpEp.fields.length,
      });
    }

    for (const bpField of bpEp.fields) {
      const fldId = createId('fld');
      fieldsToInsert.push({
        id: fldId,
        endpointId: epId,
        name: String(bpField.name),
        path: String(bpField.path || bpField.name),
        location: asNullableString(bpField.location) || 'body',
        type: asNullableString(bpField.type) || 'string',
        format: asNullableString(bpField.format),
        required: Boolean(bpField.isRequired || bpField.required),
        minLength: asNullableNumber(bpField.minLength),
        maxLength: asNullableNumber(bpField.maxLength),
        pattern: asNullableString(bpField.pattern),
        minimum: asNullableNumber(bpField.minimum),
        maximum: asNullableNumber(bpField.maximum),
        enumValues: bpField.enumValues ?? null,
        description: asNullableString(bpField.description),
        discoveredBy: sourceLabel,
      });

      for (const valRule of bpField.validations || []) {
        rulesToInsert.push({
          id: createId('val'),
          fieldId: fldId,
          endpointId: epId,
          type: asNullableString(valRule.type) || 'custom',
          params: { rule: valRule.rule, value: valRule.value },
          errorMessage: asNullableString(valRule.expectedError || valRule.errorMessage),
          discoveredBy: sourceLabel,
          severity: 'medium',
        });
      }
    }
  }

  // Delete previous fields for updated endpoints before inserting fresh ones (prevents duplication)
  const updatedEndpointIds = Array.from(updatedEndpointIdSet);
  for (let i = 0; i < updatedEndpointIds.length; i += 100) {
    await db
      .delete(fields)
      .where(inArray(fields.endpointId, updatedEndpointIds.slice(i, i + 100)));
  }

  for (let i = 0; i < endpointsToInsert.length; i += 50) {
    await db.insert(endpoints).values(endpointsToInsert.slice(i, i + 50));
  }

  for (let i = 0; i < fieldsToInsert.length; i += 50) {
    await db.insert(fields).values(fieldsToInsert.slice(i, i + 50));
  }

  for (let i = 0; i < rulesToInsert.length; i += 50) {
    await db.insert(validationRules).values(rulesToInsert.slice(i, i + 50));
  }

  let prunedEndpoints = 0;
  if (options?.pruneStale) {
    const staleIds: string[] = [];
    for (const ex of existingEndpoints) {
      if (ex.discoveredBy === 'manual' || ex.discoveredBy === 'flow_step') continue;
      const key = `${ex.method.toUpperCase()}:${ex.path}`;
      if (!dedupedMap.has(key)) {
        staleIds.push(ex.id);
      }
    }
    for (let i = 0; i < staleIds.length; i += 100) {
      const batch = staleIds.slice(i, i + 100);
      await db.delete(validationRules).where(inArray(validationRules.endpointId, batch));
      await db.delete(fields).where(inArray(fields.endpointId, batch));
      await db.delete(endpoints).where(inArray(endpoints.id, batch));
    }
    prunedEndpoints = staleIds.length;
  }

  const totalEndpoints = Math.max(0, existingEndpoints.length - prunedEndpoints + endpointsToInsert.length);
  const now = new Date().toISOString();

  await db
    .update(projects)
    .set({
      status: 'scanned',
      endpointCount: totalEndpoints,
      lastScanAt: now,
      updatedAt: now,
    })
    .where(eq(projects.id, projectId));

  // Snapshot blueprint and compute OpenAPI/Contract Spec Drift against latest previous snapshot
  const previousSnapshot = await db.query.blueprintSnapshots.findFirst({
    where: eq(blueprintSnapshots.projectId, projectId),
    orderBy: [desc(blueprintSnapshots.createdAt)],
  });

  let drift: SpecDriftReport | null = null;
  if (previousSnapshot && Array.isArray(previousSnapshot.blueprintData)) {
    drift = SpecDriftAnalyzer.diff(
      previousSnapshot.blueprintData as BlueprintEndpoint[],
      dedupedEndpoints
    );
  }

  const snapshotId = createId('snap');
  await db.insert(blueprintSnapshots).values({
    id: snapshotId,
    projectId,
    versionLabel: blueprint.metadata?.version || '1.0.0',
    sourceType: sourceLabel,
    endpointsCount: dedupedEndpoints.length,
    blueprintData: dedupedEndpoints,
    driftSummary: drift,
    createdAt: now,
  });

  if (drift?.hasBreakingChanges) {
    const projectRow = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
    });
    if (projectRow) {
      dispatchProjectWebhooks(projectRow.config as any, 'drift_detected', {
        projectId,
        projectName: projectRow.name,
        breakingDriftCount: drift.summary.breaking,
        summaryText: `Detected ${drift.summary.breaking} breaking API contract change(s) during scan (${drift.changes
          .filter((c) => c.severity === 'breaking')
          .slice(0, 3)
          .map((c) => c.message)
          .join('; ')}).`,
      }).catch(() => {});
    }
  }

  // Detect payload drift against existing enabled scenarios & flow steps
  const [projectScenarios, projectFlows] = await Promise.all([
    db.query.testScenarios.findMany({
      where: and(eq(testScenarios.projectId, projectId), eq(testScenarios.enabled, true)),
    }),
    db.query.businessFlows.findMany({ where: eq(businessFlows.projectId, projectId) }),
  ]);
  const projectFlowIds = projectFlows.map((f) => f.id);
  const projectFlowSteps =
    projectFlowIds.length > 0
      ? await db.query.flowSteps.findMany({ where: inArray(flowSteps.flowId, projectFlowIds) })
      : [];
  const payloadDrift = SpecDriftAnalyzer.detectPayloadDrift(
    dedupedWithIds,
    projectScenarios as any[],
    projectFlowSteps as any[]
  );

  return {
    totalEndpoints,
    endpointsSaved: endpointsToInsert.length + updatedEndpointIds.length,
    newEndpoints: endpointsToInsert.length,
    updatedEndpoints: updatedEndpointIds.length,
    prunedEndpoints,
    fieldsDiscovered: fieldsToInsert.length,
    snapshotId,
    drift,
    payloadDrift,
  };
}

/**
 * Shared test-run result persistence used by POST /test, GET /test/stream, POST /full-pipeline, and POST /flows/:fid/run.
 * Batch-inserts results, backfills scenario.lastStatus & endpoint.lastTestStatus, updates variables, and persists report.
 */
export async function persistRunExecutionResults(opts: {
  project: { id: string; name?: string; config?: any; authConfig?: any };
  runId: string;
  summary: ExecutionSummary;
  healthBreakdown: HealthScoreBreakdown;
  finalStatus: 'completed' | 'cancelled' | 'failed';
  environmentName?: string | null;
  updateProjectScore?: boolean;
  isolatedState?: boolean;
  persistRuntimeVariables?: boolean;
  extraProjectSets?: Record<string, any>;
}): Promise<{ reportId: string | null; executedCount: number; passRate: number }> {
  const { project, runId, summary, healthBreakdown, finalStatus, environmentName } = opts;
  const now = new Date().toISOString();
  const executedCount = summary.results.length;
  const passRate = executedCount > 0 ? (summary.passed / executedCount) * 100 : 0;

  // 1. Batch-insert test_results in chunks of 100
  if (summary.results.length > 0) {
    const rows = summary.results.map((res) => ({
      id: res.id,
      runId,
      scenarioId: res.scenarioId,
      endpointId: res.endpointId,
      status: res.status,
      requestData: res.request,
      responseData: res.response,
      duration: res.duration,
      assertionsData: res.assertions,
      assertionsPassed: res.assertionsPassed,
      assertionsFailed: res.assertionsFailed,
      errorData: res.error || null,
      retryCount: res.retryCount || 0,
    }));

    for (let i = 0; i < rows.length; i += 100) {
      await db.insert(testResults).values(rows.slice(i, i + 100));
    }

    // 2. Backfill lastStatus on test_scenarios and aggregate lastTestStatus on endpoints
    const passedScenarioIds: string[] = [];
    const failedScenarioIds: string[] = [];
    const epStatusMap = new Map<string, 'passed' | 'failed'>();

    for (const res of summary.results) {
      if (res.status === 'passed') {
        passedScenarioIds.push(res.scenarioId);
        if (!epStatusMap.has(res.endpointId)) {
          epStatusMap.set(res.endpointId, 'passed');
        }
      } else {
        failedScenarioIds.push(res.scenarioId);
        epStatusMap.set(res.endpointId, 'failed');
      }
    }

    for (let i = 0; i < passedScenarioIds.length; i += 100) {
      await db
        .update(testScenarios)
        .set({ lastStatus: 'passed', lastRunAt: now, updatedAt: now })
        .where(inArray(testScenarios.id, passedScenarioIds.slice(i, i + 100)));
    }
    for (let i = 0; i < failedScenarioIds.length; i += 100) {
      await db
        .update(testScenarios)
        .set({ lastStatus: 'failed', lastRunAt: now, updatedAt: now })
        .where(inArray(testScenarios.id, failedScenarioIds.slice(i, i + 100)));
    }

    const passedEndpointIds: string[] = [];
    const failedEndpointIds: string[] = [];
    for (const [epId, st] of epStatusMap.entries()) {
      if (st === 'passed') passedEndpointIds.push(epId);
      else failedEndpointIds.push(epId);
    }

    for (let i = 0; i < passedEndpointIds.length; i += 100) {
      await db
        .update(endpoints)
        .set({ lastTestStatus: 'passed', lastTestedAt: now })
        .where(inArray(endpoints.id, passedEndpointIds.slice(i, i + 100)));
    }
    for (let i = 0; i < failedEndpointIds.length; i += 100) {
      await db
        .update(endpoints)
        .set({ lastTestStatus: 'failed', lastTestedAt: now })
        .where(inArray(endpoints.id, failedEndpointIds.slice(i, i + 100)));
    }
  }

  // 3. Update TestRun record
  const runConfig = (project.config as any) ? { ...(project.config as any) } : {};
  if (environmentName) runConfig.environment = environmentName;
  if (summary.sloReport) runConfig.sloReport = summary.sloReport;

  await db
    .update(testRuns)
    .set({
      status: finalStatus,
      completedAt: now,
      duration: summary.durationMs,
      config: runConfig,
      executed: executedCount,
      passed: summary.passed,
      failed: summary.failed,
      skipped: summary.skipped,
      passRate,
      healthScore: healthBreakdown.score,
    })
    .where(eq(testRuns.id, runId));

  // 4. Persist project variables, latest AUTH_TOKEN, and healthScore
  const existingConfig = (project.config as any) ? { ...(project.config as any) } : {};
  const nextEnvs = Array.isArray(existingConfig.environments)
    ? existingConfig.environments.map((e: any) => ({ ...e }))
    : undefined;

  let nextConfig = { ...existingConfig };
  let nextAuthConfig = (project.authConfig as any) ? { ...(project.authConfig as any) } : {};

  if (!opts.isolatedState) {
    const varsToPersist = opts.persistRuntimeVariables
      ? summary.variables || {}
      : filterPersistentVariables(
          summary.variables,
          environmentName && nextEnvs
            ? nextEnvs.find(
                (e: any) =>
                  e.name?.toLowerCase() === environmentName.toLowerCase() || e.id === environmentName
              )?.variables
            : existingConfig.variables
        );

    if (environmentName && nextEnvs) {
      const matchedIdx = nextEnvs.findIndex(
        (e: any) => e.name?.toLowerCase() === environmentName.toLowerCase() || e.id === environmentName
      );
      if (matchedIdx >= 0) {
        nextEnvs[matchedIdx].variables = {
          ...(nextEnvs[matchedIdx].variables || {}),
          ...varsToPersist,
        };
        nextConfig.environments = nextEnvs;
      }
    } else {
      const initialVariables = existingConfig.variables || {};
      nextConfig.variables = {
        ...initialVariables,
        ...varsToPersist,
      };
      if (summary.variables?.['AUTH_TOKEN']) {
        nextAuthConfig.token = summary.variables['AUTH_TOKEN'];
      }
    }
  }

  const projectSets: Record<string, any> = {
    lastTestAt: now,
    config: nextConfig,
    authConfig: Object.keys(nextAuthConfig).length > 0 ? nextAuthConfig : null,
    updatedAt: now,
    ...(opts.extraProjectSets || {}),
  };
  if (opts.updateProjectScore !== false) {
    projectSets.lastHealthScore = healthBreakdown.score;
  }

  await db.update(projects).set(projectSets).where(eq(projects.id, project.id));

  // 5. Generate & persist categorized Report
  const persistedReport = await reportService.persistReportForRun(runId);

  // 6. Dispatch non-blocking Webhook alerts for completed/failed runs and SLO breaches
  const webhookBasePayload = {
    projectId: project.id,
    projectName: project.name || project.id,
    environment: environmentName || null,
    runId,
    healthScore: healthBreakdown.score,
    passed: summary.passed,
    failed: summary.failed,
    skipped: summary.skipped,
    durationMs: summary.durationMs,
    p95DurationMs: summary.sloReport?.p95DurationMs,
    sloBreachesCount: summary.sloReport?.breaches?.length ?? 0,
    summaryText: `Run \`${runId}\` finished (${finalStatus}): ${summary.passed}/${summary.total} passed (${summary.failed} failed, ${summary.skipped} skipped) • Health Score ${healthBreakdown.score}/100 • P95 ${summary.sloReport?.p95DurationMs ?? 0}ms.`,
  };

  dispatchProjectWebhooks(existingConfig, 'run_completed', webhookBasePayload).catch(() => {});
  if (summary.failed > 0) {
    dispatchProjectWebhooks(existingConfig, 'run_failed', webhookBasePayload).catch(() => {});
  }
  if (summary.sloReport?.breachedP95 || (summary.sloReport?.breaches?.length ?? 0) > 0) {
    dispatchProjectWebhooks(existingConfig, 'slo_breached', {
      ...webhookBasePayload,
      summaryText: `Latency SLO breached on \`${project.name || project.id}\` (${environmentName || 'default'}): P95 ${summary.sloReport?.p95DurationMs ?? 0}ms, ${summary.sloReport?.breaches?.length ?? 0} endpoint breach(es).`,
    }).catch(() => {});
  }

  return {
    reportId: persistedReport?.id || null,
    executedCount,
    passRate,
  };
}

