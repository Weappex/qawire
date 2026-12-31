import {
  BlueprintEndpoint,
  TestScenario,
  createId,
  extractFieldsFromResponseSchema,
  type FieldTypeAssertion,
} from '@qawire/shared';
import { DataAgent } from './data-agent.js';
import { SecurityAgent } from './security-agent.js';
import { extractEntityFromEndpointPath, interpolateEndpointPathWithState, configureAuthScenarioState } from '../engine/state-machine.js';

export class ScenarioAgent {
  private dataAgent = new DataAgent();
  private securityAgent = new SecurityAgent();

  /**
   * Generates a complete suite of test scenarios (happy path, validations, edge cases, security)
   * for an endpoint.
   */
  generateForEndpoint(projectId: string, endpoint: BlueprintEndpoint, domain: string = 'general'): TestScenario[] {
    const scenarios: TestScenario[] = [];
    const { valid, queryValid, invalid } = this.dataAgent.generatePayloads(endpoint.fields, domain, {
      path: endpoint.path,
      method: endpoint.method,
    });
    const epEntityInfo = extractEntityFromEndpointPath(endpoint.path, endpoint.method);
    const now = new Date().toISOString();
    const endpointId = endpoint.id || createId('ep');

    const hasBodyFields = endpoint.fields.some((f) => f.location === 'body');
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(endpoint.method.toUpperCase());
    const includeBody = ['POST', 'PUT', 'PATCH'].includes(endpoint.method.toUpperCase()) || hasBodyFields;

    // 1. Happy Path Scenario
    const pathLower = endpoint.path.toLowerCase();
    const happyPayload = { ...valid };
    const producesState: Record<string, string> = {};
    const requiresState: Record<string, any> = {};

    const authConfigResult = configureAuthScenarioState({
      path: endpoint.path,
      method: endpoint.method,
      payload: happyPayload,
      fields: endpoint.fields,
      producesState,
      requiresState,
    });
    const successCode = authConfigResult.suggestedSuccessCode ?? (endpoint.method === 'POST' ? 201 : 200);

    if (!authConfigResult.isAuthEndpoint && endpoint.method === 'POST') {
      producesState['LAST_ID'] = '$.id || $.data.id';
      if (pathLower.includes('student')) {
        producesState['STUDENT_ID'] = '$.id || $.data.id';
        producesState['LAST_STUDENT_ID'] = '$.id || $.data.id';
      } else if (pathLower.includes('section')) {
        producesState['SECTION_ID'] = '$.id || $.data.id';
        producesState['LAST_SECTION_ID'] = '$.id || $.data.id';
      } else if (pathLower.includes('grade')) {
        producesState['GRADE_ID'] = '$.id || $.data.id';
        producesState['LAST_GRADE_ID'] = '$.id || $.data.id';
      } else if (pathLower.includes('year')) {
        producesState['ACADEMIC_YEAR_ID'] = '$.id || $.data.id';
        producesState['LAST_YEAR_ID'] = '$.id || $.data.id';
      } else if (pathLower.includes('stage')) {
        producesState['STAGE_ID'] = '$.id || $.data.id';
        producesState['LAST_STAGE_ID'] = '$.id || $.data.id';
      } else if (pathLower.includes('event')) {
        producesState['EVENT_ID'] = '$.id || $.data.id';
        producesState['LAST_EVENT_ID'] = '$.id || $.data.id';
      } else if (pathLower.includes('department')) {
        producesState['DEPARTMENT_ID'] = '$.id || $.data.id';
        producesState['LAST_DEPARTMENT_ID'] = '$.id || $.data.id';
      } else if (pathLower.includes('room')) {
        producesState['ROOM_ID'] = '$.id || $.data.id';
        producesState['LAST_ROOM_ID'] = '$.id || $.data.id';
      } else if (pathLower.includes('guardian')) {
        producesState['GUARDIAN_ID'] = '$.id || $.data.id';
        producesState['LAST_GUARDIAN_ID'] = '$.id || $.data.id';
      }
      if (
        epEntityInfo.entityKey &&
        (epEntityInfo.operationKind === 'create' || epEntityInfo.operationKind === 'list')
      ) {
        producesState[`ENTITY_${epEntityInfo.entityKey}_ID`] = '$.id || $.data.id || $.items[0].id';
        producesState[`${epEntityInfo.entityKey}_ID`] = '$.id || $.data.id || $.items[0].id';
      }
    } else if (endpoint.method === 'GET' && epEntityInfo.entityKey && epEntityInfo.operationKind === 'list') {
      producesState[`ENTITY_${epEntityInfo.entityKey}_ID`] = '$.items[0].id || $.data[0].id || $[0].id';
      producesState[`${epEntityInfo.entityKey}_ID`] = '$.items[0].id || $.data[0].id || $[0].id';
    }

    // Track any {{state:...}} placeholders in happyPayload or queryValid inside requiresState
    const payloadJson = JSON.stringify({ happyPayload, queryValid });
    const stateRefs = payloadJson.matchAll(/\{\{state:([A-Za-z0-9_]+)\}\}/g);
    for (const m of stateRefs) {
      if (m[1]) {
        requiresState[m[1]] = true;
      }
    }

    const interpolated = interpolateEndpointPathWithState(endpoint.path, endpoint.method);
    const happyPath = interpolated.resolvedPath;
    for (const [reqKey, reqFlag] of Object.entries(interpolated.requiresState)) {
      requiresState[reqKey] = reqFlag;
    }
    const hasQueryParams = Object.keys(queryValid).length > 0;

    // Derive baseline response field type assertions directly from OpenAPI/Swagger responseSchema when available
    const derivedFieldTypes: FieldTypeAssertion[] = endpoint.responseSchema
      ? extractFieldsFromResponseSchema(endpoint.responseSchema, '$', 3)
          .slice(0, 12)
          .map((f) => ({
            path: f.path,
            expectedType: f.expectedType,
            ...(f.nullable ? { nullable: true } : {}),
            ...(f.nonEmpty && f.expectedType === 'string' ? { nonEmpty: true } : {}),
          }))
      : [];

    scenarios.push({
      id: createId('sc'),
      projectId,
      endpointId,
      flowId: null,
      flowStepId: null,
      name: `[Happy Path] ${endpoint.method} ${endpoint.path}`,
      description: `Verify standard successful execution with valid parameters`,
      category: 'happy',
      subcategory: 'baseline',
      priority: 'critical',
      tags: ['happy_path', 'smoke'],
      request: {
        method: endpoint.method,
        path: happyPath,
        headers: includeBody ? { 'Content-Type': 'application/json' } : {},
        ...(hasQueryParams ? { query: { ...queryValid } } : {}),
        body: includeBody ? happyPayload : undefined,
      },
      expected: {
        statusCode: successCode,
        statusCodeRange: [200, 204],
        bodySchema: endpoint.responseSchema ?? null,
        ...(derivedFieldTypes.length > 0 ? { fieldTypes: derivedFieldTypes } : {}),
        maxDuration: 8000,
      },
      dependsOn: [],
      requiresState,
      producesState,
      generatedBy: 'spec_derived',
      enabled: true,
      lastStatus: null,
      lastRunAt: null,
      createdAt: now,
      updatedAt: now,
    });

    // 2. Validation Scenarios (for mutations with fields and query parameter validations)
    for (const inv of invalid) {
      const payload = JSON.parse(JSON.stringify(valid));
      const queryPayload = JSON.parse(JSON.stringify(queryValid));
      const isQueryInvalid = inv.location === 'query';

      if (isQueryInvalid) {
        if (inv.value === undefined) {
          delete queryPayload[inv.fieldName];
        } else {
          queryPayload[inv.fieldName] = inv.value;
        }
      } else if (inv.fieldName.includes('.') && !inv.fieldName.includes('[]')) {
        const parts = inv.fieldName.split('.');
        let curr: Record<string, any> = payload;
        for (let i = 0; i < parts.length - 1; i++) {
          const p = parts[i];
          if (!curr[p] || typeof curr[p] !== 'object') curr[p] = {};
          curr = curr[p];
        }
        const leaf = parts[parts.length - 1];
        if (inv.value === undefined) {
          delete curr[leaf];
        } else {
          curr[leaf] = inv.value;
        }
      } else if (inv.value === undefined) {
        delete payload[inv.fieldName];
      } else {
        payload[inv.fieldName] = inv.value;
      }

      const isGetOrHead = ['GET', 'HEAD'].includes(endpoint.method.toUpperCase());
      let reqPath = endpoint.path;
      let reqBody: any = isGetOrHead ? undefined : payload;
      let reqQuery: Record<string, any> | undefined =
        Object.keys(queryPayload).length > 0 ? queryPayload : undefined;

      if (isGetOrHead) {
        const qParams = new URLSearchParams();
        for (const [k, v] of Object.entries(queryPayload)) {
          if (v !== undefined && v !== null) {
            qParams.append(k, String(v));
          }
        }
        const qs = qParams.toString();
        if (qs) {
          reqPath = reqPath.includes('?') ? `${reqPath}&${qs}` : `${reqPath}?${qs}`;
        }
        reqQuery = undefined;
      }

      scenarios.push({
        id: createId('sc'),
        projectId,
        endpointId,
        flowId: null,
        flowStepId: null,
        name: `[Validation] ${inv.description}: ${endpoint.method} ${endpoint.path}`,
        description: `Verify server validates '${inv.fieldName}' and returns 400 Bad Request or 422 Unprocessable Entity`,
        category: 'validation',
        subcategory: inv.scenarioType,
        priority: 'high',
        tags: ['validation', inv.scenarioType],
        request: {
          method: endpoint.method,
          path: reqPath,
          headers: isGetOrHead ? {} : { 'Content-Type': 'application/json' },
          ...(reqQuery ? { query: reqQuery } : {}),
          body: reqBody,
        },
        expected: {
          statusCode: 400,
          statusCodeRange: [400, 422],
        },
        dependsOn: [],
        requiresState: {},
        producesState: {},
        generatedBy: 'spec_derived',
        enabled: true,
        lastStatus: null,
        lastRunAt: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    // 3. Edge Cases (e.g. Empty Payload on POST)
    if (isMutation && endpoint.fields.some((f) => f.isRequired || f.required)) {
      scenarios.push({
        id: createId('sc'),
        projectId,
        endpointId,
        flowId: null,
        flowStepId: null,
        name: `[Edge Case] Empty Body: ${endpoint.method} ${endpoint.path}`,
        description: `Send completely empty JSON payload '{}' to verify rejection`,
        category: 'edge',
        subcategory: 'empty_payload',
        priority: 'medium',
        tags: ['edge_case'],
        request: {
          method: endpoint.method,
          path: endpoint.path,
          headers: { 'Content-Type': 'application/json' },
          body: {},
        },
        expected: {
          statusCode: 400,
          statusCodeRange: [400, 422],
        },
        dependsOn: [],
        requiresState: {},
        producesState: {},
        generatedBy: 'spec_derived',
        enabled: true,
        lastStatus: null,
        lastRunAt: null,
        createdAt: now,
        updatedAt: now,
      });
    }

    return scenarios;
  }

  /**
   * Generate test suite for entire project and wire automatic cross-entity & CRUD lifecycle
   * DAG dependencies (`Create<Parent>` -> `Create<Child>` / `GetById` / `Update` -> `Delete`).
   */
  generateSuite(projectId: string, endpoints: BlueprintEndpoint[], domain: string = 'general'): TestScenario[] {
    const allScenarios: TestScenario[] = [];

    for (const ep of endpoints) {
      allScenarios.push(...this.generateForEndpoint(projectId, ep, domain));
    }

    // Add OWASP Security Scenarios
    const securityScenarios = this.securityAgent.generateSecurityScenarios(projectId, endpoints);
    allScenarios.push(...securityScenarios);

    // Wire cross-entity and CRUD lifecycle dependencies across Happy Path scenarios
    const happyScenarios = allScenarios.filter((s) => s.category === 'happy');
    const createByEntity = new Map<string, TestScenario>();
    const listByEntity = new Map<string, TestScenario>();
    const infoByScenarioId = new Map<string, ReturnType<typeof extractEntityFromEndpointPath>>();

    for (const sc of happyScenarios) {
      const info = extractEntityFromEndpointPath(sc.request.path, sc.request.method);
      infoByScenarioId.set(sc.id, info);
      if (!info.entityKey) continue;
      if (info.operationKind === 'create' && !createByEntity.has(info.entityKey)) {
        createByEntity.set(info.entityKey, sc);
      } else if (info.operationKind === 'list' && !listByEntity.has(info.entityKey)) {
        listByEntity.set(info.entityKey, sc);
      }
    }

    const getProducerForEntity = (entityKey: string): TestScenario | undefined =>
      createByEntity.get(entityKey) || listByEntity.get(entityKey);

    // Build generic state variable producer lookup (e.g. LAST_EMAIL, LAST_USERNAME, REFRESH_TOKEN)
    const producerByStateVar = new Map<string, TestScenario>();
    for (const sc of happyScenarios) {
      for (const stateKey of Object.keys(sc.producesState || {})) {
        if (!producerByStateVar.has(stateKey)) {
          producerByStateVar.set(stateKey, sc);
        }
      }
    }

    // 1. Wire producer -> consumer dependencies (both cross-entity FKs, auth/state vars, and same-entity operations)
    for (const sc of happyScenarios) {
      const info = infoByScenarioId.get(sc.id)!;
      const deps = new Set<string>(sc.dependsOn || []);

      // State variable dependencies (e.g. login waiting for register's LAST_EMAIL / LAST_USERNAME)
      for (const reqKey of Object.keys(sc.requiresState || {})) {
        const prodSc = producerByStateVar.get(reqKey);
        if (prodSc && prodSc.id !== sc.id && !prodSc.requiresState?.[reqKey]) {
          deps.add(prodSc.id);
        }
      }

      // Same-entity operations (list, get_by_id, get_by_ids, update, action, delete) depend on Create<Entity>
      if (info.entityKey && info.operationKind !== 'create') {
        const sameCreator = createByEntity.get(info.entityKey);
        if (sameCreator && sameCreator.id !== sc.id) {
          deps.add(sameCreator.id);
        } else if (info.operationKind !== 'list') {
          const sameLister = listByEntity.get(info.entityKey);
          if (sameLister && sameLister.id !== sc.id) {
            deps.add(sameLister.id);
          }
        }
      }

      // Within the same entity, state-closing or status-changing actions (Close*, ExpireDate*, Change*)
      // must wait for Update*, Publish*, Read*, Acknowledge*, and child creations (e.g. CreateRFQClarification)
      const isClosingOrChangingAction =
        info.operationKind === 'action' &&
        /\/(Close|ExpireDate|Change)/i.test(sc.request.path);
      if (isClosingOrChangingAction && info.entityKey) {
        for (const other of happyScenarios) {
          if (other.id === sc.id) continue;
          const otherInfo = infoByScenarioId.get(other.id)!;
          const isPreChangeOp =
            (otherInfo.entityKey === info.entityKey &&
              (otherInfo.operationKind === 'update' ||
                (otherInfo.operationKind === 'action' &&
                  !/\/(Close|ExpireDate|Change)/i.test(other.request.path)))) ||
            (otherInfo.parentEntityKey === info.entityKey && otherInfo.operationKind === 'create');
          if (isPreChangeOp) {
            deps.add(other.id);
          }
        }
      }

      // Parent entity dependency for *Line / *Clarification / DynamicField endpoints
      if (info.parentEntityKey) {
        const parentProd = getProducerForEntity(info.parentEntityKey);
        if (parentProd && parentProd.id !== sc.id) {
          deps.add(parentProd.id);
        }
      }

      // Foreign-key state references in request body or path (e.g. {{state:ENTITY_DISCRETEPO_ID}})
      const serialized = `${sc.request.path} ${JSON.stringify(sc.request.body || {})}`;
      const matches = serialized.matchAll(/\{\{state:(?:ENTITY_)?([A-Z0-9_]+)_ID\}\}/g);
      for (const m of matches) {
        const refEntity = m[1];
        if (!refEntity || refEntity === 'LAST') continue;
        // Avoid self-dependency on create scenarios
        if (info.operationKind === 'create' && refEntity === info.entityKey) continue;
        const prod = getProducerForEntity(refEntity);
        if (prod && prod.id !== sc.id) {
          deps.add(prod.id);
        }
        // When a different entity (e.g. CreateAdvanceShipNotice) consumes refEntity (e.g. DISCRETEPO),
        // also wait for same-entity update/action operations on refEntity (e.g. AcknowledgeDiscretePO, UpdateDiscretePO)
        // so cross-entity state transitions don't invalidate same-entity actions.
        if (refEntity !== info.entityKey && info.operationKind !== 'delete') {
          for (const other of happyScenarios) {
            if (other.id === sc.id) continue;
            const otherInfo = infoByScenarioId.get(other.id)!;
            if (
              otherInfo.entityKey === refEntity &&
              (otherInfo.operationKind === 'update' || otherInfo.operationKind === 'action')
            ) {
              deps.add(other.id);
            }
          }
        }
      }

      sc.dependsOn = Array.from(deps);
    }

    // 2. Ensure Delete<Entity> runs AFTER all non-delete scenarios that read, update, or reference <Entity>
    for (const sc of happyScenarios) {
      const info = infoByScenarioId.get(sc.id)!;
      if (info.operationKind !== 'delete' || !info.entityKey) continue;

      const deps = new Set<string>(sc.dependsOn || []);
      const targetStateToken = `ENTITY_${info.entityKey}_ID`;

      for (const other of happyScenarios) {
        if (other.id === sc.id) continue;
        const otherInfo = infoByScenarioId.get(other.id)!;
        if (otherInfo.operationKind === 'delete') continue;

        const usesTargetEntity =
          otherInfo.entityKey === info.entityKey ||
          otherInfo.parentEntityKey === info.entityKey ||
          Boolean(other.requiresState?.[targetStateToken]) ||
          JSON.stringify(other.request.body || {}).includes(targetStateToken);

        if (usesTargetEntity) {
          deps.add(other.id);
        }
      }

      sc.dependsOn = Array.from(deps);
    }

    // 3. Wire BOLA/IDOR cross-user probes to run AFTER userA's create/list producer (and before Delete<Entity>)
    for (const sc of securityScenarios) {
      if (sc.subcategory !== 'bola_idor') continue;
      const secInfo = extractEntityFromEndpointPath(sc.request.path, sc.request.method);
      if (!secInfo.entityKey) continue;
      const producer = getProducerForEntity(secInfo.entityKey);
      if (producer) {
        sc.dependsOn = Array.from(new Set([...(sc.dependsOn || []), producer.id]));
      }
      // Also keep Delete<Entity> after BOLA probe so resource still exists while BOLA tests access
      for (const h of happyScenarios) {
        const hInfo = infoByScenarioId.get(h.id);
        if (hInfo?.operationKind === 'delete' && hInfo.entityKey === secInfo.entityKey) {
          h.dependsOn = Array.from(new Set([...(h.dependsOn || []), sc.id]));
        }
      }
    }

    return allScenarios;
  }
}
