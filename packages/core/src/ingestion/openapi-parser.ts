import { 
  ApiBlueprint, 
  BlueprintEndpoint, 
  BlueprintField, 
  BlueprintValidationRule, 
  HttpMethod, 
  ParamLocation,
  createId,
  isPublicBootstrapEndpoint,
} from '@qawire/shared';

export interface ParseOpenApiOptions {
  projectId: string;
  specContent?: string | object;
  specUrl?: string;
  defaultBaseUrl?: string;
}

export class OpenApiParser {
  /**
   * Parse an OpenAPI 3.x or Swagger 2.0 specification into an Qawire ApiBlueprint.
   */
  async parse(options: ParseOpenApiOptions): Promise<ApiBlueprint> {
    let spec: any;

    if (options.specContent) {
      if (typeof options.specContent === 'string') {
        spec = JSON.parse(options.specContent);
      } else {
        spec = options.specContent;
      }
    } else if (options.specUrl) {
      const res = await fetch(options.specUrl);
      if (!res.ok) {
        throw new Error(`Failed to fetch OpenAPI spec from ${options.specUrl}: HTTP ${res.status}`);
      }
      spec = await res.json();
    } else {
      throw new Error('Either specContent or specUrl must be provided to OpenApiParser');
    }

    const isOpenApi3 = Boolean(spec.openapi);
    const isSwagger2 = Boolean(spec.swagger);

    if (!isOpenApi3 && !isSwagger2) {
      throw new Error('Unsupported specification format: expected openapi: 3.x or swagger: 2.0');
    }

    // 1. Resolve Base URL
    let baseUrl = options.defaultBaseUrl || '';
    if (!baseUrl) {
      if (isOpenApi3 && spec.servers && spec.servers.length > 0) {
        baseUrl = spec.servers[0].url;
      } else if (isSwagger2 && spec.host) {
        const scheme = (spec.schemes && spec.schemes[0]) || 'https';
        const basePath = spec.basePath || '';
        baseUrl = `${scheme}://${spec.host}${basePath}`;
      }
    }

    const title = spec.info?.title || 'Imported API Spec';
    const version = spec.info?.version || '1.0.0';
    const description = spec.info?.description || '';

    const endpoints: BlueprintEndpoint[] = [];
    const paths = spec.paths || {};

    // 2. Iterate paths and methods
    for (const [pathStr, pathItem] of Object.entries<any>(paths)) {
      if (!pathItem || typeof pathItem !== 'object') continue;

      const pathLevelParams = pathItem.parameters || [];

      for (const [methodRaw, opItem] of Object.entries<any>(pathItem)) {
        const method = methodRaw.toUpperCase();
        if (!['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'].includes(method)) {
          continue;
        }

        const operation = opItem;
        const endpointId = createId('ep');
        const summary = operation.summary || `${method} ${pathStr}`;
        const opDescription = operation.description || '';
        const tags = operation.tags || [];

        // Collect all parameters (path-level + operation-level)
        const allParams = [...pathLevelParams, ...(operation.parameters || [])];
        const fields: BlueprintField[] = [];

        // Process URL Parameters (path, query, header)
        for (const rawParam of allParams) {
          const param = this.resolveRef(rawParam, spec);
          if (!param || !param.name) continue;

          const location: ParamLocation = 
            param.in === 'path' ? 'path' :
            param.in === 'query' ? 'query' :
            param.in === 'header' ? 'header' : 'body';

          if (location !== 'body') {
            const schema = param.schema || param;
            const field = this.mapSchemaToField(param.name, location, schema, Boolean(param.required), spec);
            fields.push(field);
          }
        }

        // Process Request Body
        if (isOpenApi3 && operation.requestBody) {
          const reqBody = this.resolveRef(operation.requestBody, spec);
          const content = reqBody.content || {};
          const jsonContent = content['application/json'] || content['*/*'] || Object.values(content)[0];

          if (jsonContent && jsonContent.schema) {
            const bodyFields = this.extractFieldsFromSchema(jsonContent.schema, 'body', spec);
            fields.push(...bodyFields);
          }
        } else if (isSwagger2) {
          const bodyParam = allParams.find((p: any) => p.in === 'body');
          if (bodyParam && bodyParam.schema) {
            const bodyFields = this.extractFieldsFromSchema(bodyParam.schema, 'body', spec);
            fields.push(...bodyFields);
          }
        }

        // Extract Expected Responses & Primary JSON Response Schema
        const expectedResponses = Object.entries(operation.responses || {}).map(([code, resp]: [string, any]) => {
          const resolvedResp = this.resolveRef(resp, spec);
          return {
            statusCode: parseInt(code, 10) || 200,
            description: resolvedResp?.description || '',
          };
        });

        const responseSchema = this.extractSuccessResponseSchema(operation.responses, spec);

        // Determine Auth requirements
        // If security is only inherited from global spec.security (common in Swashbuckle/.NET),
        // avoid misclassifying public bootstrap routes (login/register/health) as protected.
        const hasExplicitOpSecurity = Array.isArray(operation.security);
        const security = hasExplicitOpSecurity ? operation.security : (spec.security || []);
        const isPublic =
          security.length === 0 ||
          (!hasExplicitOpSecurity && isPublicBootstrapEndpoint(pathStr, method));

        endpoints.push({
          id: endpointId,
          path: pathStr,
          method: method as HttpMethod,
          summary,
          description: opDescription,
          tags,
          isPublic,
          fields,
          responseSchema,
          expectedResponses,
        });
      }
    }

    return {
      version: '1.0.0',
      metadata: {
        title,
        version,
        description,
        baseUrl,
        source: 'openapi',
        extractedAt: new Date().toISOString(),
      },
      endpoints,
    };
  }

  private normalizeSchemaType(rawType: unknown): string | undefined {
    if (typeof rawType === 'string') return rawType;
    if (Array.isArray(rawType)) {
      const nonNull = rawType.find((t) => typeof t === 'string' && t !== 'null');
      if (typeof nonNull === 'string') return nonNull;
      const firstStr = rawType.find((t) => typeof t === 'string');
      return typeof firstStr === 'string' ? firstStr : undefined;
    }
    return undefined;
  }

  private extractFieldsFromSchema(
    rawSchema: any,
    location: ParamLocation,
    spec: any,
    prefix = '',
    depth = 0,
    visitedRefs: Set<string> = new Set(),
    visitedObjects: Set<object> = new Set()
  ): BlueprintField[] {
    const MAX_DEPTH = 6;
    if (!rawSchema || typeof rawSchema !== 'object' || depth >= MAX_DEPTH) return [];

    const rawRef = typeof rawSchema.$ref === 'string' ? rawSchema.$ref : null;
    if (rawRef && visitedRefs.has(rawRef)) return [];

    const schema = this.resolveRef(rawSchema, spec);
    if (!schema || typeof schema !== 'object') return [];
    if (visitedObjects.has(schema)) return [];

    // Clone per-branch ancestor sets so non-cyclic sibling properties sharing a DTO still expand.
    const nextVisitedRefs = new Set(visitedRefs);
    if (rawRef) nextVisitedRefs.add(rawRef);
    const nextVisitedObjects = new Set(visitedObjects);
    nextVisitedObjects.add(schema);

    const fields: BlueprintField[] = [];
    const requiredList: string[] = Array.isArray(schema.required) ? schema.required : [];

    if (Array.isArray(schema.allOf) && depth + 1 < MAX_DEPTH) {
      for (const subSchema of schema.allOf) {
        fields.push(
          ...this.extractFieldsFromSchema(
            subSchema,
            location,
            spec,
            prefix,
            depth + 1,
            nextVisitedRefs,
            nextVisitedObjects
          )
        );
      }
    }

    const schemaType = this.normalizeSchemaType(schema.type);
    if (schemaType === 'object' || schema.properties) {
      const properties = schema.properties || {};
      for (const [propName, propSchema] of Object.entries<any>(properties)) {
        const fullFieldName = prefix ? `${prefix}.${propName}` : propName;
        const propRef = typeof propSchema?.$ref === 'string' ? propSchema.$ref : null;
        const resolvedProp = this.resolveRef(propSchema, spec);
        if (!resolvedProp || typeof resolvedProp !== 'object') continue;

        const propType = this.normalizeSchemaType(resolvedProp.type);
        const isRequired = requiredList.includes(propName);
        const isNestedObject =
          (propType === 'object' || Boolean(resolvedProp.properties) || Array.isArray(resolvedProp.allOf)) &&
          (Boolean(resolvedProp.properties) || Array.isArray(resolvedProp.allOf));
        const isCyclicOrTooDeep =
          (propRef !== null && nextVisitedRefs.has(propRef)) ||
          nextVisitedObjects.has(resolvedProp) ||
          depth + 1 >= MAX_DEPTH;

        if (isNestedObject && !isCyclicOrTooDeep) {
          const nestedFields = this.extractFieldsFromSchema(
            propSchema,
            location,
            spec,
            fullFieldName,
            depth + 1,
            nextVisitedRefs,
            nextVisitedObjects
          );
          if (nestedFields.length > 0) {
            fields.push(...nestedFields);
          } else {
            fields.push(this.mapSchemaToField(fullFieldName, location, resolvedProp, isRequired, spec));
          }
        } else if (propType === 'array' && resolvedProp.items && !isCyclicOrTooDeep) {
          fields.push(
            ...this.extractFieldsFromSchema(
              propSchema,
              location,
              spec,
              fullFieldName,
              depth + 1,
              nextVisitedRefs,
              nextVisitedObjects
            )
          );
        } else {
          fields.push(this.mapSchemaToField(fullFieldName, location, resolvedProp, isRequired, spec));
        }
      }
    } else if (schemaType === 'array' && schema.items) {
      const itemRef = typeof schema.items?.$ref === 'string' ? schema.items.$ref : null;
      const resolvedItems = this.resolveRef(schema.items, spec);
      const itemType = this.normalizeSchemaType(resolvedItems?.type);
      const isCyclicOrTooDeep =
        (itemRef !== null && nextVisitedRefs.has(itemRef)) ||
        (resolvedItems && typeof resolvedItems === 'object' && nextVisitedObjects.has(resolvedItems)) ||
        depth + 1 >= MAX_DEPTH;

      if (
        resolvedItems &&
        typeof resolvedItems === 'object' &&
        (itemType === 'object' || resolvedItems.properties || Array.isArray(resolvedItems.allOf)) &&
        !isCyclicOrTooDeep
      ) {
        fields.push(
          ...this.extractFieldsFromSchema(
            schema.items,
            location,
            spec,
            `${prefix}[]`,
            depth + 1,
            nextVisitedRefs,
            nextVisitedObjects
          )
        );
      } else {
        fields.push(this.mapSchemaToField(prefix || 'items', location, schema, false, spec));
      }
    }

    return fields;
  }

  private mapSchemaToField(
    name: string,
    location: ParamLocation,
    schema: any,
    isRequired: boolean,
    spec: any
  ): BlueprintField {
    const resolved = this.resolveRef(schema, spec);
    const validations: BlueprintValidationRule[] = [];

    const normalizedType = this.normalizeSchemaType(resolved.type);
    const fieldType = (normalizedType || (resolved.enum ? 'string' : 'string')) as any;
    const formatStr = typeof resolved.format === 'string' ? resolved.format : undefined;
    const descriptionStr = typeof resolved.description === 'string' ? resolved.description : undefined;

    if (isRequired) {
      validations.push({
        type: 'required',
        rule: 'required',
        expectedError: `${name} is required`,
      });
    }

    if (resolved.minLength !== undefined) {
      validations.push({
        type: 'min_length',
        rule: `min_length:${resolved.minLength}`,
        value: resolved.minLength,
        expectedError: `${name} must have at least ${resolved.minLength} characters`,
      });
    }

    if (resolved.maxLength !== undefined) {
      validations.push({
        type: 'max_length',
        rule: `max_length:${resolved.maxLength}`,
        value: resolved.maxLength,
        expectedError: `${name} must have at most ${resolved.maxLength} characters`,
      });
    }

    if (resolved.minimum !== undefined) {
      validations.push({
        type: 'min_value',
        rule: `min_value:${resolved.minimum}`,
        value: resolved.minimum,
        expectedError: `${name} must be >= ${resolved.minimum}`,
      });
    }

    if (resolved.maximum !== undefined) {
      validations.push({
        type: 'max_value',
        rule: `max_value:${resolved.maximum}`,
        value: resolved.maximum,
        expectedError: `${name} must be <= ${resolved.maximum}`,
      });
    }

    if (resolved.pattern) {
      validations.push({
        type: 'regex',
        rule: `regex:${resolved.pattern}`,
        value: resolved.pattern,
        expectedError: `${name} does not match required pattern`,
      });
    }

    if (formatStr) {
      validations.push({
        type: 'format',
        rule: `format:${formatStr}`,
        value: formatStr,
        expectedError: `${name} must be a valid ${formatStr}`,
      });
    }

    if (resolved.enum) {
      validations.push({
        type: 'enum',
        rule: `enum:${resolved.enum.join(',')}`,
        value: resolved.enum,
        expectedError: `${name} must be one of [${resolved.enum.join(', ')}]`,
      });
    }

    return {
      name,
      location,
      type: fieldType,
      format: formatStr as any,
      isRequired,
      description: descriptionStr,
      defaultValue: resolved.default,
      exampleValue: resolved.example || (resolved.examples && Object.values(resolved.examples)[0]),
      validations,
    };
  }

  private resolveRef(obj: any, spec: any, visitedRefs: Set<string> = new Set()): any {
    if (!obj || typeof obj !== 'object') return obj;
    if (!obj.$ref) return obj;

    const ref = obj.$ref as string;
    if (visitedRefs.has(ref)) return { type: 'object' };
    if (!ref.startsWith('#/')) return obj; // External ref not yet inlined

    const parts = ref
      .substring(2)
      .split('/')
      .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
    let current = spec;

    for (const part of parts) {
      if (current && typeof current === 'object' && part in current) {
        current = current[part];
      } else {
        return obj; // Unresolvable ref, return as is
      }
    }

    if (current && typeof current === 'object' && current.$ref) {
      const nextVisited = new Set(visitedRefs);
      nextVisited.add(ref);
      return this.resolveRef(current, spec, nextVisited);
    }
    return current;
  }

  private extractSuccessResponseSchema(responses: any, spec: any): any | undefined {
    if (!responses || typeof responses !== 'object') return undefined;
    const preferredCodes = ['200', '201', '202', 'default'];
    const successCode =
      preferredCodes.find((c) => responses[c]) ||
      Object.keys(responses).find((c) => c.startsWith('2'));
    if (!successCode) return undefined;

    const resolvedResp = this.resolveRef(responses[successCode], spec);
    if (!resolvedResp) return undefined;

    const rawSchema =
      resolvedResp.content?.['application/json']?.schema ||
      resolvedResp.content?.['*/*']?.schema ||
      (resolvedResp.content ? (Object.values(resolvedResp.content)[0] as any)?.schema : undefined) ||
      resolvedResp.schema;

    if (!rawSchema) return undefined;
    return this.inlineSchemaRefs(rawSchema, spec, 0, new Set<string>());
  }

  private inlineSchemaRefs(rawSchema: any, spec: any, depth: number, visited: Set<string>): any {
    if (!rawSchema || typeof rawSchema !== 'object' || depth > 5) return rawSchema;
    if (rawSchema.$ref) {
      if (visited.has(rawSchema.$ref)) {
        return { type: 'object' };
      }
      const nextVisited = new Set(visited);
      nextVisited.add(rawSchema.$ref);
      const resolved = this.resolveRef(rawSchema, spec);
      return this.inlineSchemaRefs(resolved, spec, depth + 1, nextVisited);
    }

    const normalized: Record<string, any> = { ...rawSchema };
    if (Array.isArray(normalized.type)) {
      if (normalized.type.includes('null')) {
        normalized.nullable = true;
      }
      normalized.type = this.normalizeSchemaType(normalized.type) || 'object';
    }
    if (normalized.properties && typeof normalized.properties === 'object') {
      const nextProps: Record<string, any> = {};
      for (const [k, v] of Object.entries(normalized.properties)) {
        nextProps[k] = this.inlineSchemaRefs(v, spec, depth + 1, visited);
      }
      normalized.properties = nextProps;
    }
    if (normalized.items) {
      normalized.items = this.inlineSchemaRefs(normalized.items, spec, depth + 1, visited);
    }
    return normalized;
  }
}

