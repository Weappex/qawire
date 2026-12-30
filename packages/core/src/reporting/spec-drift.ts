import { BlueprintEndpoint, BlueprintField } from '@qawire/shared';

export type SpecDriftChangeType =
  | 'endpoint_removed'
  | 'endpoint_added'
  | 'field_added_required'
  | 'field_removed'
  | 'field_type_changed'
  | 'auth_changed'
  | 'response_schema_changed';

export interface SpecDriftChange {
  type: SpecDriftChangeType;
  severity: 'breaking' | 'warning' | 'info';
  method: string;
  endpoint: string;
  field?: string;
  previousValue?: string;
  currentValue?: string;
  message: string;
}

export interface SpecDriftReport {
  hasDrift: boolean;
  hasBreakingChanges: boolean;
  comparedAt: string;
  summary: {
    breaking: number;
    warnings: number;
    info: number;
    endpointsAdded: number;
    endpointsRemoved: number;
  };
  changes: SpecDriftChange[];
}

export interface PayloadDriftWarning {
  targetType: 'scenario' | 'flow_step';
  targetId: string;
  targetName: string;
  endpointId: string;
  method: string;
  path: string;
  unknownFields: string[];
  missingRequiredFields: string[];
  message: string;
}

function normalizeSchemaFieldPath(rawPath: string): string {
  return String(rawPath || '')
    .replace(/^\$\.?/, '')
    .replace(/\[\d+\]/g, '[]')
    .trim()
    .toLowerCase();
}

function extractPayloadPaths(
  payload: any,
  prefix = ''
): { allPaths: Map<string, string>; nonEmptyArrayPrefixes: Set<string> } {
  const allPaths = new Map<string, string>();
  const nonEmptyArrayPrefixes = new Set<string>();

  const visit = (val: any, cur: string) => {
    if (val === null || val === undefined) return;
    if (Array.isArray(val)) {
      if (cur && val.length > 0 && val.some((item) => item && typeof item === 'object' && !Array.isArray(item))) {
        nonEmptyArrayPrefixes.add(`${cur.toLowerCase()}[]`);
      }
      for (const item of val) {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          visit(item, `${cur}[]`);
        }
      }
      return;
    }
    if (typeof val === 'object') {
      for (const [k, v] of Object.entries(val)) {
        const displayPath = cur ? `${cur}.${k}` : k;
        const normPath = normalizeSchemaFieldPath(displayPath);
        if (!allPaths.has(normPath)) {
          allPaths.set(normPath, displayPath);
        }
        if (v && typeof v === 'object') {
          visit(v, displayPath);
        }
      }
    }
  };

  visit(payload, prefix);
  return { allPaths, nonEmptyArrayPrefixes };
}

function matchPathWithTemplates(
  method: string,
  rawPath: string,
  endpoints: Array<BlueprintEndpoint & { id?: string }>
): (BlueprintEndpoint & { id?: string }) | undefined {
  const upper = method.toUpperCase();
  const clean = String(rawPath || '').split('?')[0].replace(/\/+$/, '') || '/';
  const exact = endpoints.find(
    (e) =>
      e.method.toUpperCase() === upper &&
      ((String(e.path || '').split('?')[0].replace(/\/+$/, '') || '/') === clean)
  );
  if (exact) return exact;

  const stepSegs = clean.split('/').filter(Boolean);
  for (const ep of endpoints) {
    if (ep.method.toUpperCase() !== upper) continue;
    const epSegs = (String(ep.path || '').split('?')[0].replace(/\/+$/, '') || '/').split('/').filter(Boolean);
    if (epSegs.length !== stepSegs.length) continue;
    const ok = epSegs.every((seg, idx) => {
      if (seg.toLowerCase() === stepSegs[idx].toLowerCase()) return true;
      return /^\{[^}]+\}$/.test(seg) || (seg.startsWith(':') && seg.length > 1);
    });
    if (ok) return ep;
  }
  return undefined;
}

function getEndpointKey(ep: Pick<BlueprintEndpoint, 'method' | 'path'>): string {
  return `${ep.method.toUpperCase()} ${ep.path}`;
}

function getFieldKey(f: BlueprintField): string {
  return `${f.location || 'body'}:${f.name}`;
}

function isFieldRequired(f: BlueprintField): boolean {
  return Boolean(f.isRequired ?? f.required);
}

function summarizeResponseProperties(schema: any, prefix = ''): Map<string, string> {
  const props = new Map<string, string>();
  if (!schema || typeof schema !== 'object') return props;

  if (schema.type === 'array' && schema.items) {
    return summarizeResponseProperties(schema.items, `${prefix}[]`);
  }

  if (schema.properties && typeof schema.properties === 'object') {
    for (const [k, v] of Object.entries<any>(schema.properties)) {
      const path = prefix ? `${prefix}.${k}` : k;
      const typeLabel = v?.type || (Array.isArray(v?.enum) ? 'enum' : 'unknown');
      props.set(path, String(typeLabel));
    }
  }

  return props;
}

export class SpecDriftAnalyzer {
  /**
   * Compare a previous blueprint snapshot against the newly scanned blueprint
   * and categorize breaking contract changes, warnings, and non-breaking additions.
   */
  static diff(
    previousEndpoints: BlueprintEndpoint[],
    currentEndpoints: BlueprintEndpoint[]
  ): SpecDriftReport {
    const changes: SpecDriftChange[] = [];
    const prevMap = new Map<string, BlueprintEndpoint>();
    const currMap = new Map<string, BlueprintEndpoint>();

    for (const ep of previousEndpoints) {
      prevMap.set(getEndpointKey(ep), ep);
    }
    for (const ep of currentEndpoints) {
      currMap.set(getEndpointKey(ep), ep);
    }

    let endpointsRemoved = 0;
    let endpointsAdded = 0;

    // 1. Removed endpoints -> breaking
    for (const [key, prevEp] of prevMap.entries()) {
      if (!currMap.has(key)) {
        endpointsRemoved++;
        changes.push({
          type: 'endpoint_removed',
          severity: 'breaking',
          method: prevEp.method.toUpperCase(),
          endpoint: prevEp.path,
          message: `Endpoint ${key} was removed from the API specification.`,
        });
      }
    }

    // 2. Added endpoints -> info
    for (const [key, currEp] of currMap.entries()) {
      if (!prevMap.has(key)) {
        endpointsAdded++;
        changes.push({
          type: 'endpoint_added',
          severity: 'info',
          method: currEp.method.toUpperCase(),
          endpoint: currEp.path,
          message: `New endpoint ${key} added to the API specification.`,
        });
        continue;
      }

      const prevEp = prevMap.get(key)!;

      // 3. Auth tightening (public -> protected) -> breaking
      const prevPublic = Boolean(prevEp.isPublic);
      const currPublic = Boolean(currEp.isPublic);
      if (prevPublic && !currPublic) {
        changes.push({
          type: 'auth_changed',
          severity: 'breaking',
          method: currEp.method.toUpperCase(),
          endpoint: currEp.path,
          previousValue: 'public',
          currentValue: 'protected',
          message: `${key} now requires authentication (previously public).`,
        });
      }

      // 4. Request fields diff
      const prevFields = new Map<string, BlueprintField>();
      for (const f of prevEp.fields || []) {
        prevFields.set(getFieldKey(f), f);
      }

      const currFields = new Map<string, BlueprintField>();
      for (const f of currEp.fields || []) {
        currFields.set(getFieldKey(f), f);
      }

      for (const [fkey, currF] of currFields.entries()) {
        const prevF = prevFields.get(fkey);
        if (!prevF) {
          if (isFieldRequired(currF)) {
            changes.push({
              type: 'field_added_required',
              severity: 'breaking',
              method: currEp.method.toUpperCase(),
              endpoint: currEp.path,
              field: currF.name,
              currentValue: `${currF.type} (required)`,
              message: `New required field '${currF.name}' (${currF.location}) added to ${key}.`,
            });
          }
          continue;
        }

        // Required flag tightened optional -> required
        if (!isFieldRequired(prevF) && isFieldRequired(currF)) {
          changes.push({
            type: 'field_added_required',
            severity: 'breaking',
            method: currEp.method.toUpperCase(),
            endpoint: currEp.path,
            field: currF.name,
            previousValue: 'optional',
            currentValue: 'required',
            message: `Field '${currF.name}' in ${key} changed from optional to required.`,
          });
        }

        // Field type changed
        if (prevF.type && currF.type && prevF.type !== currF.type) {
          changes.push({
            type: 'field_type_changed',
            severity: 'breaking',
            method: currEp.method.toUpperCase(),
            endpoint: currEp.path,
            field: currF.name,
            previousValue: prevF.type,
            currentValue: currF.type,
            message: `Field '${currF.name}' type changed from '${prevF.type}' to '${currF.type}' in ${key}.`,
          });
        }
      }

      for (const [fkey, prevF] of prevFields.entries()) {
        if (!currFields.has(fkey)) {
          changes.push({
            type: 'field_removed',
            severity: 'warning',
            method: currEp.method.toUpperCase(),
            endpoint: currEp.path,
            field: prevF.name,
            previousValue: prevF.type,
            message: `Field '${prevF.name}' (${prevF.location}) was removed from ${key}.`,
          });
        }
      }

      // 5. Response schema breaking changes (removed properties or type change)
      if (prevEp.responseSchema && currEp.responseSchema) {
        const prevRespProps = summarizeResponseProperties(prevEp.responseSchema);
        const currRespProps = summarizeResponseProperties(currEp.responseSchema);

        for (const [propPath, prevType] of prevRespProps.entries()) {
          if (!currRespProps.has(propPath)) {
            changes.push({
              type: 'response_schema_changed',
              severity: 'breaking',
              method: currEp.method.toUpperCase(),
              endpoint: currEp.path,
              field: propPath,
              previousValue: prevType,
              currentValue: 'removed',
              message: `Response property '${propPath}' was removed from ${key}.`,
            });
          } else if (currRespProps.get(propPath) !== prevType) {
            changes.push({
              type: 'response_schema_changed',
              severity: 'breaking',
              method: currEp.method.toUpperCase(),
              endpoint: currEp.path,
              field: propPath,
              previousValue: prevType,
              currentValue: currRespProps.get(propPath),
              message: `Response property '${propPath}' type changed from '${prevType}' to '${currRespProps.get(propPath)}' in ${key}.`,
            });
          }
        }
      }
    }

    const breaking = changes.filter((c) => c.severity === 'breaking').length;
    const warnings = changes.filter((c) => c.severity === 'warning').length;
    const info = changes.filter((c) => c.severity === 'info').length;

    return {
      hasDrift: changes.length > 0,
      hasBreakingChanges: breaking > 0,
      comparedAt: new Date().toISOString(),
      summary: {
        breaking,
        warnings,
        info,
        endpointsAdded,
        endpointsRemoved,
      },
      changes,
    };
  }

  /**
   * Detect schema drift between stored scenarios / flow steps and the current scanned endpoint fields.
   * Reports unknown payload keys and missing required OpenAPI body fields (including nested array items).
   */
  static detectPayloadDrift(
    currentEndpoints: Array<BlueprintEndpoint & { id?: string }>,
    scenarios: Array<{
      id: string;
      endpointId?: string;
      name?: string;
      category?: string | null;
      subcategory?: string | null;
      enabled?: boolean;
      request?: { method?: string; path?: string; body?: any } | null;
    }>,
    flowStepsList: Array<{
      id: string;
      endpointId?: string;
      action?: string | null;
      pathOverride?: string | null;
      bodyOverrides?: any;
    }> = []
  ): PayloadDriftWarning[] {
    const warnings: PayloadDriftWarning[] = [];
    const epById = new Map<string, BlueprintEndpoint & { id?: string }>();
    for (const ep of currentEndpoints) {
      if (ep.id) epById.set(ep.id, ep);
    }

    const inspectPayload = (opts: {
      targetType: 'scenario' | 'flow_step';
      targetId: string;
      targetName: string;
      ep: (BlueprintEndpoint & { id?: string }) | undefined;
      body: any;
      checkMissingRequired: boolean;
    }) => {
      const { targetType, targetId, targetName, ep, body, checkMissingRequired } = opts;
      if (!ep || !body || typeof body !== 'object' || Array.isArray(body)) return;

      const bodyFields = (ep.fields || []).filter(
        (f) => !f.location || f.location === 'body'
      );
      if (bodyFields.length === 0) return;

      const knownDisplayByNorm = new Map<string, string>();
      const knownParentPrefixes = new Set<string>();
      const requiredFields: Array<{ norm: string; display: string }> = [];

      for (const f of bodyFields) {
        const display = String((f as any).path || f.name || '').trim();
        const norm = normalizeSchemaFieldPath(display);
        if (!norm) continue;
        knownDisplayByNorm.set(norm, display);
        // Register ALL dotted ancestor prefixes (e.g. "order", "order.items", "steps")
        const parts = norm.split('.');
        let acc = '';
        for (let i = 0; i < parts.length - 1; i++) {
          acc = acc ? `${acc}.${parts[i]}` : parts[i];
          knownParentPrefixes.add(acc);
          const stripped = acc.replace(/\[\]$/, '');
          if (stripped) knownParentPrefixes.add(stripped);
        }

        if (isFieldRequired(f)) {
          requiredFields.push({ norm, display });
        }
      }

      const { allPaths, nonEmptyArrayPrefixes } = extractPayloadPaths(body);

      const unknownFields: string[] = [];
      for (const [normPath, displayPath] of allPaths.entries()) {
        if (knownDisplayByNorm.has(normPath) || knownParentPrefixes.has(normPath)) continue;
        // Skip nested keys under an open-ended object/dictionary field
        const isUnderUnknownParent = unknownFields.some((u) => {
          const un = normalizeSchemaFieldPath(u);
          return normPath.startsWith(`${un}.`) || normPath.startsWith(`${un}[].`);
        });
        if (!isUnderUnknownParent) {
          unknownFields.push(displayPath);
        }
      }

      const missingRequiredFields: string[] = [];
      if (checkMissingRequired) {
        for (const reqField of requiredFields) {
          if (allPaths.has(reqField.norm)) continue;
          // For nested array fields (e.g. steps[].simulatedRole), only flag when parent array has items
          const arrayIdx = reqField.norm.indexOf('[].');
          if (arrayIdx !== -1) {
            const arrayPrefix = reqField.norm.slice(0, arrayIdx + 2);
            if (!nonEmptyArrayPrefixes.has(arrayPrefix)) continue;
          }
          missingRequiredFields.push(reqField.display);
        }
      }

      if (unknownFields.length > 0 || missingRequiredFields.length > 0) {
        const parts: string[] = [];
        if (unknownFields.length > 0) parts.push(`unknown field(s): ${unknownFields.join(', ')}`);
        if (missingRequiredFields.length > 0) {
          parts.push(`missing required field(s): ${missingRequiredFields.join(', ')}`);
        }
        warnings.push({
          targetType,
          targetId,
          targetName,
          endpointId: ep.id || '',
          method: ep.method.toUpperCase(),
          path: ep.path,
          unknownFields,
          missingRequiredFields,
          message: `${targetType === 'flow_step' ? 'Flow step' : 'Scenario'} "${targetName}" drifted from ${ep.method.toUpperCase()} ${ep.path} (${parts.join('; ')}).`,
        });
      }
    };

    for (const sc of scenarios) {
      if (sc.enabled === false) continue;
      const cat = (sc.category || '').toLowerCase();
      // Skip intentional negative tests for validation/edge/security
      if (['validation', 'edge', 'security'].includes(cat)) continue;
      const req = sc.request || {};
      const ep =
        (sc.endpointId ? epById.get(sc.endpointId) : undefined) ||
        (req.method && req.path ? matchPathWithTemplates(req.method, req.path, currentEndpoints) : undefined);

      inspectPayload({
        targetType: 'scenario',
        targetId: sc.id,
        targetName: sc.name || sc.id,
        ep,
        body: req.body,
        checkMissingRequired: true,
      });
    }

    for (const step of flowStepsList) {
      const ep = step.endpointId ? epById.get(step.endpointId) : undefined;
      inspectPayload({
        targetType: 'flow_step',
        targetId: step.id,
        targetName: step.action || step.id,
        ep,
        body: step.bodyOverrides,
        checkMissingRequired: true,
      });
    }

    return warnings;
  }
}
