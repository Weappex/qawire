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
}
