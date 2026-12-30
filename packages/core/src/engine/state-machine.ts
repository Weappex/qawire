import { extractJsonPath } from '@qawire/shared';

export interface StateVariable {
  key: string;
  value: any;
  sourceStepId?: string;
  updatedAt: string;
}

export type EndpointOperationKind =
  | 'create'
  | 'list'
  | 'get_by_id'
  | 'get_by_ids'
  | 'update'
  | 'delete'
  | 'action'
  | 'other';

export interface EndpointEntityInfo {
  entityKey: string;
  operationKind: EndpointOperationKind;
  parentEntityKey?: string;
}

/**
 * Normalize an entity name, path segment, or foreign-key field name (e.g. "DiscretePO",
 * "discretePOId", "DynamicFieldCategories", "initialSectionId") into a canonical uppercase
 * entity key (e.g. "DISCRETEPO", "DYNAMICFIELDCATEGORY", "SECTION").
 */
export function normalizeEntityKey(raw: string): string {
  if (!raw) return '';
  let cleaned = raw.trim();

  // Strip state/entity wrapper prefixes if present
  cleaned = cleaned
    .replace(/^state:/i, '')
    .replace(/^ENTITY_/i, '')
    .replace(/^LAST_/i, '');

  // Strip trailing Id / _id / Ids / _ids when input is a field name like discretePOId or academic_year_id
  if (cleaned.length > 3) {
    cleaned = cleaned.replace(/(_ids|_id|Ids|Id)$/, '');
  }

  // Strip common role prefixes on FK field names (e.g. initialSection -> Section, parentCategory -> Category)
  if (cleaned.length > 7) {
    cleaned = cleaned.replace(/^(initial|current|target|default|primary|new|old)(?=[A-Z_])/i, '');
  }

  let alpha = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!alpha) return '';

  // Singularize common English plural forms
  if (alpha.endsWith('categories')) {
    alpha = alpha.slice(0, -10) + 'category';
  } else if (alpha.endsWith('dictionaries')) {
    alpha = alpha.slice(0, -12) + 'dictionary';
  } else if (alpha.endsWith('matrices')) {
    alpha = alpha.slice(0, -8) + 'matrix';
  } else if (alpha.endsWith('statuses')) {
    alpha = alpha.slice(0, -2);
  } else if (alpha.endsWith('addresses')) {
    alpha = alpha.slice(0, -2);
  } else if (alpha.endsWith('branches')) {
    alpha = alpha.slice(0, -2);
  } else if (alpha.endsWith('classes')) {
    alpha = alpha.slice(0, -2);
  } else if (
    alpha.endsWith('s') &&
    alpha.length > 3 &&
    !alpha.endsWith('status') &&
    !alpha.endsWith('address') &&
    !alpha.endsWith('access') &&
    !alpha.endsWith('bus') &&
    !alpha.endsWith('campus') &&
    !alpha.endsWith('analysis') &&
    !alpha.endsWith('news')
  ) {
    alpha = alpha.slice(0, -1);
  }

  // Canonical domain aliases
  if (alpha === 'academicyear' || alpha === 'year') return 'ACADEMIC_YEAR';
  if (alpha === 'educationalstage' || alpha === 'stage') return 'STAGE';
  if (alpha === 'schoolevent' || alpha === 'event') return 'EVENT';
  if (alpha === 'rfq') return 'REQUESTFORQUOTATION';
  if (alpha === 'rfqline') return 'REQUESTFORQUOTATIONLINE';
  if (alpha === 'rfqclarification') return 'REQUESTFORQUOTATIONCLARIFICATION';
  if (alpha === 'discreteline') return 'DISCRETEPOLINE';
  if (alpha === 'proposedline' || alpha === 'proposeline') return 'PROPOSEDPOLINE';
  if (alpha === 'asn') return 'ADVANCESHIPNOTICE';
  if (alpha === 'asnline') return 'ADVANCESHIPNOTICELINE';
  if (alpha === 'documentscomment') return 'DOCUMENTCOMMENT';
  if (alpha === 'documentsfile') return 'DOCUMENTFILE';
  if (alpha === 'documentsprint') return 'DOCUMENTPRINT';
  if (alpha === 'documentslog') return 'DOCUMENTLOG';

  return alpha.toUpperCase();
}

/**
 * Extract the canonical entity key, CRUD/RPC operation kind, and optional parent entity key
 * from an endpoint path and HTTP method (supports both RPC/REPR routes like
 * `/api/{__tenant__}/CreateDiscretePOLine` and REST routes like `/api/v1/students/{id}`).
 */
export function extractEntityFromEndpointPath(path: string, method: string = 'GET'): EndpointEntityInfo {
  const cleanPath = (path || '').split('?')[0];
  const rawSegments = cleanPath.split('/').filter(Boolean);
  const nonParamSegments = rawSegments.filter(
    (s) =>
      !/^v\d+$/i.test(s) &&
      s.toLowerCase() !== 'api' &&
      !s.startsWith('{') &&
      !s.startsWith('{{')
  );

  const lastSeg = nonParamSegments[nonParamSegments.length - 1] || '';
  const methodUpper = (method || 'GET').toUpperCase();

  let operationKind: EndpointOperationKind = 'other';
  let rawEntity = '';

  // 1. Check RPC / Vertical-Slice action prefixes (Create*, Add*, GetByIds*, GetById*, GetAll*, GetPage*, Update*, Delete*, etc.)
  let m: RegExpMatchArray | null = null;
  if ((m = lastSeg.match(/^(Create|Add)(.+)$/i)) && m[2]) {
    operationKind = 'create';
    rawEntity = m[2];
  } else if ((m = lastSeg.match(/^GetByIds(.+)$/i)) && m[1]) {
    operationKind = 'get_by_ids';
    rawEntity = m[1];
  } else if ((m = lastSeg.match(/^GetById(.+)$/i)) && m[1]) {
    operationKind = 'get_by_id';
    rawEntity = m[1];
  } else if ((m = lastSeg.match(/^(GetAll|GetPage|GetCountUnread|GetCount)(.+)$/i)) && m[2]) {
    operationKind = 'list';
    rawEntity = m[2];
  } else if ((m = lastSeg.match(/^Update(.+)$/i)) && m[1]) {
    operationKind = 'update';
    rawEntity = m[1];
  } else if ((m = lastSeg.match(/^(Delete|Remove)(.+)$/i)) && m[2]) {
    operationKind = 'delete';
    rawEntity = m[2];
  } else if (
    (m = lastSeg.match(
      /^(Acknowledge|Publish|Close|ExpireDate|ChangeStatus|ChangeOrderStage|Change|Read|Answer|SetValue|Set|Retry)(.+)$/i
    )) &&
    m[2]
  ) {
    operationKind = 'action';
    rawEntity = m[2];
  } else {
    // 2. RESTful path structure
    const hasTrailingParam =
      rawSegments.length > 0 &&
      (rawSegments[rawSegments.length - 1].startsWith('{') ||
        rawSegments[rawSegments.length - 1].startsWith('{{'));
    const hasAnyIdParam = rawSegments.some(
      (s) =>
        (s.startsWith('{') || s.startsWith('{{')) &&
        !s.toLowerCase().includes('tenant')
    );

    if (lastSeg.toLowerCase() === 'register' && nonParamSegments.length >= 2) {
      rawEntity = nonParamSegments[nonParamSegments.length - 2];
      operationKind = 'create';
    } else {
      rawEntity = nonParamSegments[0] || lastSeg;
      if (methodUpper === 'POST' && !hasAnyIdParam) {
        operationKind = 'create';
      } else if (methodUpper === 'GET' && hasTrailingParam) {
        operationKind = 'get_by_id';
      } else if (methodUpper === 'GET') {
        operationKind = 'list';
      } else if (methodUpper === 'PUT' || methodUpper === 'PATCH') {
        operationKind = 'update';
      } else if (methodUpper === 'DELETE') {
        operationKind = 'delete';
      } else if (methodUpper === 'POST' && hasAnyIdParam) {
        operationKind = 'action';
      }
    }
  }

  const entityKey = normalizeEntityKey(rawEntity);
  let parentEntityKey: string | undefined;

  if (entityKey.endsWith('LINE') && entityKey.length > 4) {
    parentEntityKey = entityKey.slice(0, -4);
  } else if (entityKey.endsWith('CLARIFICATION') && entityKey.length > 13) {
    parentEntityKey = entityKey.slice(0, -13);
  } else if (entityKey === 'DYNAMICFIELD') {
    parentEntityKey = 'DYNAMICFIELDCATEGORY';
  }

  return { entityKey, operationKind, parentEntityKey };
}

export class ExecutionStateMachine {
  private variables = new Map<string, any>();
  private authTokens = new Map<string, string>(); // projectId -> token
  private authTokenLocked = false;

  /**
   * Lock the authoritative session token (from project authConfig) so subsequent
   * test scenarios (e.g. POST /auth/register or disposable login tests) cannot
   * clobber or downgrade the authenticated runner session.
   */
  lockAuthToken(token: string): void {
    this.variables.set('AUTH_TOKEN', token);
    this.authTokenLocked = true;
  }

  /**
   * Set a dynamic variable in the run state.
   */
  setVariable(key: string, value: any): void {
    const lower = key.toLowerCase();
    if (this.authTokenLocked && (key === 'AUTH_TOKEN' || lower === 'access_token' || lower === 'accesstoken')) {
      return;
    }
    this.variables.set(key, value);
    if (lower.includes('token') && !lower.includes('refresh') && !this.authTokenLocked) {
      this.variables.set('AUTH_TOKEN', value);
    }
    if (lower.includes('id') && !lower.includes('device')) {
      this.variables.set('LAST_ID', value);
    }
  }

  /**
   * Get a dynamic variable.
   */
  getVariable(key: string): any {
    return this.variables.get(key);
  }

  /**
   * Resolve a multi-tenant variable by checking raw key and common tenant aliases case-insensitively.
   */
  private resolveTenantVar(rawKey: string): string | undefined {
    const direct = this.variables.get(rawKey);
    if (direct !== undefined && direct !== null && String(direct).trim() !== '') {
      return String(direct);
    }

    const aliases = ['__tenant__', 'tenant', 'tenantid', 'tenant_id', 'x_tenant_id', 'x-tenant-id'];
    const rawLower = rawKey.trim().toLowerCase();
    for (const [k, v] of this.variables.entries()) {
      const kl = k.toLowerCase();
      if ((kl === rawLower || aliases.includes(kl)) && v !== undefined && v !== null && String(v).trim() !== '') {
        return String(v);
      }
    }
    return undefined;
  }

  /**
   * Internal entity resolution helper by keyword.
   */
  private resolveEntityVar(lowerKey: string): string | undefined {
    if (lowerKey.includes('student')) {
      const v = this.variables.get('STUDENT_ID') || this.variables.get('LAST_STUDENT_ID') || this.variables.get('studentId');
      if (v) return String(v);
    }
    if (lowerKey.includes('section')) {
      const v = this.variables.get('SECTION_ID') || this.variables.get('LAST_SECTION_ID') || this.variables.get('sectionId') || this.variables.get('initialSectionId');
      if (v) return String(v);
    }
    if (lowerKey.includes('grade')) {
      const v = this.variables.get('GRADE_ID') || this.variables.get('LAST_GRADE_ID') || this.variables.get('gradeId');
      if (v) return String(v);
    }
    if (lowerKey.includes('year') || lowerKey.includes('academic_year') || lowerKey.includes('academicyear')) {
      const v = this.variables.get('ACADEMIC_YEAR_ID') || this.variables.get('LAST_YEAR_ID') || this.variables.get('academicYearId');
      if (v) return String(v);
    }
    if (lowerKey.includes('stage')) {
      const v = this.variables.get('STAGE_ID') || this.variables.get('LAST_STAGE_ID') || this.variables.get('stageId') || this.variables.get('educationalStageId');
      if (v) return String(v);
    }
    if (lowerKey.includes('event')) {
      const v = this.variables.get('EVENT_ID') || this.variables.get('LAST_EVENT_ID') || this.variables.get('schoolEventId') || this.variables.get('eventId');
      if (v) return String(v);
    }
    if (lowerKey.includes('department')) {
      const v = this.variables.get('DEPARTMENT_ID') || this.variables.get('LAST_DEPARTMENT_ID') || this.variables.get('departmentId');
      if (v) return String(v);
    }
    if (lowerKey.includes('room')) {
      const v = this.variables.get('ROOM_ID') || this.variables.get('LAST_ROOM_ID') || this.variables.get('roomId');
      if (v) return String(v);
    }
    if (lowerKey.includes('term')) {
      const v = this.variables.get('TERM_ID') || this.variables.get('LAST_TERM_ID') || this.variables.get('termId');
      if (v) return String(v);
    }
    if (lowerKey.includes('club')) {
      const v = this.variables.get('CLUB_ID') || this.variables.get('LAST_CLUB_ID') || this.variables.get('clubId');
      if (v) return String(v);
    }
    if (lowerKey.includes('guardian')) {
      const v = this.variables.get('GUARDIAN_ID') || this.variables.get('LAST_GUARDIAN_ID') || this.variables.get('guardianId');
      if (v) return String(v);
    }
    if (lowerKey.includes('designation')) {
      const v = this.variables.get('DESIGNATION_ID') || this.variables.get('LAST_DESIGNATION_ID') || this.variables.get('designationId');
      if (v) return String(v);
    }
    if (lowerKey.includes('staff') || lowerKey.includes('teacher') || lowerKey.includes('employee') || lowerKey.includes('auditor') || lowerKey.includes('cashier')) {
      const v = this.variables.get('STAFF_ID') || this.variables.get('LAST_STAFF_ID') || this.variables.get('staffId');
      if (v) return String(v);
    }
    if (lowerKey.includes('subject')) {
      const v = this.variables.get('SUBJECT_ID') || this.variables.get('LAST_SUBJECT_ID') || this.variables.get('subjectId');
      if (v) return String(v);
    }
    if (lowerKey.includes('category')) {
      const v = this.variables.get('CATEGORY_ID') || this.variables.get('LAST_CATEGORY_ID') || this.variables.get('categoryId');
      if (v) return String(v);
    }
    if (lowerKey.includes('role')) {
      const v = this.variables.get('ROLE_ID') || this.variables.get('LAST_ROLE_ID') || this.variables.get('roleId');
      if (v) return String(v);
    }
    if (lowerKey.includes('user')) {
      const v = this.variables.get('USER_ID') || this.variables.get('LAST_USER_ID') || this.variables.get('userId');
      if (v) return String(v);
    }
    if (lowerKey.includes('branch')) {
      const v = this.variables.get('BRANCH_ID') || this.variables.get('LAST_BRANCH_ID') || this.variables.get('branchId');
      if (v) return String(v);
    }
    if (lowerKey.includes('organization') || lowerKey === 'orgid' || lowerKey === 'org_id') {
      const v = this.variables.get('ORGANIZATION_ID') || this.variables.get('LAST_ORGANIZATION_ID') || this.variables.get('organizationId');
      if (v) return String(v);
    }
    if (lowerKey.includes('slug')) {
      const v = this.variables.get('ORG_SLUG') || this.variables.get('LAST_SLUG') || this.variables.get('slug');
      if (v) return String(v);
    }

    // Universal normalized entity key lookup (e.g. ENTITY_DISCRETEPO_ID, DISCRETEPO_ID, LAST_DISCRETEPO_ID)
    const norm = normalizeEntityKey(lowerKey);
    if (norm && norm !== 'LAST' && norm !== 'ID') {
      const v =
        this.variables.get(`ENTITY_${norm}_ID`) ||
        this.variables.get(`${norm}_ID`) ||
        this.variables.get(`LAST_${norm}_ID`);
      if (v !== undefined && v !== null && v !== '') {
        return String(v);
      }
    }
    return undefined;
  }

  /**
   * Check whether a state key can be resolved from stored variables, tenant aliases, or entity resolvers.
   */
  private hasResolvableStateKey(rawKey: string): boolean {
    const key = rawKey.trim();
    const stateKey = key.startsWith('state:') ? key.slice(6).trim() : key;
    if (!stateKey) return true;
    const lowerStateKey = stateKey.toLowerCase();
    if (this.variables.has(stateKey)) return true;
    if (lowerStateKey.includes('tenant') && this.resolveTenantVar(stateKey)) return true;
    if (this.resolveEntityVar(lowerStateKey)) return true;
    for (const k of this.variables.keys()) {
      if (k.toLowerCase() === lowerStateKey) return true;
    }
    return false;
  }

  /**
   * Return required state keys declared on a scenario that cannot currently be resolved.
   */
  findMissingRequiredStateKeys(requiresState?: Record<string, any> | null): string[] {
    if (!requiresState || typeof requiresState !== 'object') return [];
    const missing: string[] = [];
    for (const [k, v] of Object.entries(requiresState)) {
      if (v === false || v === null || v === undefined) continue;
      const keyToCheck = typeof v === 'string' && v.trim() && v.trim().startsWith('{{')
        ? v.trim().replace(/^\{\{\s*|\s*\}\}$/g, '')
        : k;
      if (!this.hasResolvableStateKey(keyToCheck)) {
        missing.push(k);
      }
    }
    return Array.from(new Set(missing));
  }

  /**
   * Interpolate path, headers, and body with stored state variables, returning unresolved variable names.
   * When `allowFakeUuidFallback` is false, unresolved `{{state:*_ID}}` keys are NOT replaced with
   * fabricated `11111111-...` UUIDs and are reported in `unresolved` instead.
   */
  interpolateWithReport(
    input: string,
    options?: { allowFakeUuidFallback?: boolean }
  ): { value: string; unresolved: string[] } {
    const allowFakeUuidFallback = options?.allowFakeUuidFallback !== false;
    const unresolved = new Set<string>();
    let output = input;

    // 1. Double curly braces FIRST: {{variableName}} or {{$generator}} or {{state:...}}
    output = output.replace(/\{\{([^{}]+)\}\}/g, (match, rawKey) => {
      const key = rawKey.trim();

      // Dynamic built-in generators
      if (key === '$random' || key === '$rand') {
        return Math.random().toString(36).substring(2, 7);
      }
      if (key === '$timestamp' || key === '$ts') {
        return Date.now().toString();
      }
      if (key === '$uuid') {
        return typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : Math.random().toString(36).substring(2, 10);
      }
      if (key === '$randomUserName' || key === 'generated:username') {
        const generated = `user_${Math.random().toString(36).substring(2, 8)}`;
        this.setVariable('GENERATED_USERNAME', generated);
        return generated;
      }
      if (key === '$randomEmail' || key === 'generated:email') {
        const generated = `user_${Math.random().toString(36).substring(2, 8)}@school.test`;
        this.setVariable('GENERATED_EMAIL', generated);
        return generated;
      }

      // Explicit state: prefix
      if (key.startsWith('state:')) {
        const stateKey = key.slice(6).trim();
        const lowerStateKey = stateKey.toLowerCase();
        if (this.variables.has(stateKey)) {
          return String(this.variables.get(stateKey));
        }
        if (lowerStateKey.includes('tenant')) {
          const tv = this.resolveTenantVar(stateKey);
          if (tv) return tv;
        }
        const resolved = this.resolveEntityVar(lowerStateKey);
        if (resolved) return resolved;

        // Case-insensitive lookup in stored variables
        for (const [k, v] of this.variables.entries()) {
          if (k.toLowerCase() === lowerStateKey) {
            return String(v);
          }
        }

        // Safe UUID fallback when allowed and an entity ID state variable hasn't been produced yet
        if (stateKey === 'LAST_ID' && this.variables.has('LAST_ID')) {
          return String(this.variables.get('LAST_ID'));
        }
        if (allowFakeUuidFallback && (stateKey.endsWith('_ID') || lowerStateKey.endsWith('id'))) {
          return '11111111-1111-1111-1111-111111111111';
        }
        unresolved.add(stateKey);
        return match;
      }

      // Entity-specific heuristic lookup
      const lowerKey = key.toLowerCase();
      if (lowerKey.includes('tenant')) {
        const tv = this.resolveTenantVar(key);
        if (tv) return tv;
      }
      const entityVal = this.resolveEntityVar(lowerKey);
      if (entityVal) return entityVal;

      // Stored state variables
      if (this.variables.has(key)) {
        return String(this.variables.get(key));
      }

      // Case-insensitive or common alias lookups
      for (const [k, v] of this.variables.entries()) {
        if (k.toLowerCase() === key.toLowerCase()) {
          return String(v);
        }
      }

      unresolved.add(key);
      return match;
    });

    // 2. Single curly braces SECOND: {paramName} - only when NOT inside double braces
    output = output.replace(/(?<!\{)\{([^{}]+)\}(?!\})/g, (match, key) => {
      const lowerKey = key.toLowerCase();
      if (this.variables.has(key)) {
        return String(this.variables.get(key));
      }
      if (lowerKey.includes('tenant')) {
        const tv = this.resolveTenantVar(key);
        if (tv) return tv;
      }
      for (const [k, v] of this.variables.entries()) {
        if (k.toLowerCase() === lowerKey && v !== undefined && v !== null) {
          return String(v);
        }
      }
      const entityVal = this.resolveEntityVar(lowerKey);
      if (entityVal) return entityVal;

      // Common aliases
      if (lowerKey.endsWith('id') && this.variables.has('LAST_ID')) {
        return String(this.variables.get('LAST_ID'));
      }
      return match;
    });

    // Clean up any stray trailing curly braces accidentally attached to UUIDs
    output = output.replace(/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\}+/g, '$1');

    return { value: output, unresolved: Array.from(unresolved) };
  }

  /**
   * Interpolate path, headers, and body with stored state variables.
   * Handles both `{{variableName}}` (Mustache template) and `{variableName}` (URL path param).
   */
  interpolate(input: string): string {
    return this.interpolateWithReport(input, { allowFakeUuidFallback: true }).value;
  }

  /**
   * Resolve a raw stored state variable preserving its native JSON type (number, boolean, array, object).
   */
  private resolveRawStateValue(key: string): { found: boolean; value: any } {
    const clean = key.trim();
    const stateKey = clean.startsWith('state:') ? clean.slice(6).trim() : clean;
    const lowerStateKey = stateKey.toLowerCase();

    if (this.variables.has(stateKey)) {
      return { found: true, value: this.variables.get(stateKey) };
    }
    for (const [k, v] of this.variables.entries()) {
      if (k.toLowerCase() === lowerStateKey) {
        return { found: true, value: v };
      }
    }
    return { found: false, value: undefined };
  }

  /**
   * Interpolate an object (headers, body, query) and report any unresolved `{{...}}` placeholders.
   */
  interpolateObjectWithReport(
    obj: any,
    options?: { preserveTypes?: boolean; allowFakeUuidFallback?: boolean }
  ): { value: any; unresolved: string[] } {
    const unresolved = new Set<string>();
    const preserveTypes = options?.preserveTypes !== false;
    const allowFakeUuidFallback = options?.allowFakeUuidFallback !== false;

    const visit = (val: any): any => {
      if (val === null || val === undefined) return val;
      if (typeof val === 'string') {
        if (preserveTypes) {
          const exactMatch = val.trim().match(/^\{\{\s*([^{}]+?)\s*\}\}$/);
          if (exactMatch) {
            const raw = this.resolveRawStateValue(exactMatch[1]);
            if (raw.found && raw.value !== undefined && raw.value !== null && typeof raw.value !== 'string') {
              return raw.value;
            }
          }
        }
        const rep = this.interpolateWithReport(val, { allowFakeUuidFallback });
        for (const u of rep.unresolved) unresolved.add(u);
        return rep.value;
      }
      if (Array.isArray(val)) {
        return val.map((item) => visit(item));
      }
      if (typeof val === 'object') {
        const res: Record<string, any> = {};
        for (const [k, v] of Object.entries(val)) {
          res[k] = visit(v);
        }
        return res;
      }
      return val;
    };

    return { value: visit(obj), unresolved: Array.from(unresolved) };
  }

  /**
   * Interpolate an object (headers, body, query).
   * Preserves native JSON types (number/boolean/array/object) when a string value is a standalone
   * `{{state:VAR}}` placeholder unless `preserveTypes: false` (e.g. HTTP headers).
   */
  interpolateObject(obj: any, options?: { preserveTypes?: boolean }): any {
    return this.interpolateObjectWithReport(obj, {
      ...options,
      allowFakeUuidFallback: true,
    }).value;
  }

  /**
   * Extract variables from an HTTP response using JSONPath or standard pattern heuristics.
   */
  extractFromResponse(
    responseBody: any,
    extractors?: Array<{ targetVariable: string; jsonPath: string }>,
    requestContext?: { method?: string; url?: string; path?: string; requestBody?: any }
  ): void {
    const isObj = Boolean(responseBody && typeof responseBody === 'object');
    const epInfo = extractEntityFromEndpointPath(
      requestContext?.path || requestContext?.url || '',
      requestContext?.method || 'GET'
    );

    // 1. Process explicit extractors when responseBody is an object
    const explicitTargetKeys = new Set<string>();
    if (isObj && extractors && extractors.length > 0) {
      for (const ext of extractors) {
        const val = extractJsonPath(responseBody, ext.jsonPath);
        if (val !== undefined && val !== null) {
          this.setVariable(ext.targetVariable, val);
          explicitTargetKeys.add(ext.targetVariable.toLowerCase());
        }
      }
    }
    const setAutoVariable = (key: string, value: any): void => {
      if (explicitTargetKeys.has(key.toLowerCase())) return;
      this.setVariable(key, value);
    };

    // 2. Auto-heuristic extraction
    // Auth token extraction (respects authTokenLocked so configured admin tokens are never downgraded)
    const token = isObj
      ? responseBody.token ||
        responseBody.access_token ||
        responseBody.accessToken ||
        responseBody.data?.token ||
        responseBody.data?.access_token ||
        responseBody.data?.accessToken
      : undefined;
    if (token && !this.authTokenLocked) {
      this.setVariable('AUTH_TOKEN', token);

      // Auto-detect Persona role if returned in response
      const userType = responseBody.userType || responseBody.UserType || responseBody.data?.userType || responseBody.data?.UserType;
      const roleStr = String(responseBody.role || responseBody.Role || responseBody.data?.role || responseBody.data?.Role || '').toLowerCase();

      if (userType === 1 || userType === 2 || roleStr.includes('admin')) {
        this.setVariable('ADMIN_TOKEN', token);
      } else if (userType === 4 || roleStr.includes('student')) {
        this.setVariable('STUDENT_TOKEN', token);
      } else if (userType === 3 || roleStr.includes('teacher')) {
        this.setVariable('TEACHER_TOKEN', token);
      }
    }

    // Refresh token extraction
    const refreshTok = isObj
      ? responseBody.refreshToken ||
        responseBody.refresh_token ||
        responseBody.data?.refreshToken ||
        responseBody.data?.refresh_token
      : undefined;
    if (refreshTok && !this.variables.has('REFRESH_TOKEN')) {
      this.variables.set('REFRESH_TOKEN', String(refreshTok));
    }

    // Entity ID & slug extraction — supports single objects, collection/paginated GET responses,
    // raw UUID strings, AND CQRS command responses where the created entity ID was sent in requestBody.id
    const isValidExtractedId = (val: any): boolean => {
      if (val === undefined || val === null || val === '') return false;
      const s = String(val).trim();
      if (
        !s ||
        s === 'qawire_test_valid_string' ||
        s === 'qawire_sec_probe' ||
        s.includes("'") ||
        s.includes('--') ||
        s.includes('{{')
      ) {
        return false;
      }
      return true;
    };

    const hasOwnEntityId = (obj: any): boolean =>
      Boolean(obj && typeof obj === 'object' && isValidExtractedId(obj.id ?? obj._id));

    const rawList = isObj
      ? Array.isArray(responseBody)
        ? responseBody
        : !hasOwnEntityId(responseBody) && Array.isArray(responseBody.items)
          ? responseBody.items
          : Array.isArray(responseBody.data)
            ? responseBody.data
            : !hasOwnEntityId(responseBody.data) && Array.isArray(responseBody.data?.items)
              ? responseBody.data.items
              : !hasOwnEntityId(responseBody) && Array.isArray(responseBody.results)
                ? responseBody.results
                : null
      : null;

    const firstListItem = Array.isArray(rawList)
      ? rawList.find((item) => item && typeof item === 'object' && isValidExtractedId(item.id ?? item._id)) || rawList[0]
      : null;

    const candidateObj = firstListItem && typeof firstListItem === 'object' ? firstListItem : isObj ? responseBody : null;
    let id: any =
      candidateObj?.id ??
      candidateObj?._id ??
      candidateObj?.data?.id ??
      candidateObj?.userId ??
      candidateObj?.orderId ??
      candidateObj?.productId ??
      candidateObj?.organizationId ??
      candidateObj?.branchId;

    if (!isValidExtractedId(id)) {
      id = undefined;
    }

    if (
      (id === undefined || id === null || id === '') &&
      typeof responseBody === 'string' &&
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(responseBody.trim())
    ) {
      id = responseBody.trim();
    }

    // Fallback for CQRS Create/Add endpoints returning 200 OK with empty/unit response where client sent requestBody.id
    if (
      (id === undefined || id === null || id === '') &&
      epInfo.operationKind === 'create' &&
      requestContext?.requestBody &&
      typeof requestContext.requestBody === 'object'
    ) {
      const reqId = requestContext.requestBody.id ?? requestContext.requestBody.Id;
      if (
        reqId !== undefined &&
        reqId !== null &&
        reqId !== '' &&
        !String(reqId).includes('{{')
      ) {
        id = reqId;
      }
    }

    const slugVal =
      candidateObj?.identifier ??
      candidateObj?.slug ??
      candidateObj?.organizationIdentifier;
    if (typeof slugVal === 'string' && slugVal.trim()) {
      this.variables.set('ORG_SLUG', slugVal.trim());
      this.variables.set('LAST_SLUG', slugVal.trim());
    }

    if (id !== undefined && id !== null && id !== '') {
      // Do not overwrite an entity ID already produced by Create<Entity> with an older record from GetAll/GetPage
      const entityVarKey = epInfo.entityKey ? `ENTITY_${epInfo.entityKey}_ID` : '';
      const alreadyHasCreatedEntityId =
        Boolean(entityVarKey) &&
        this.variables.has(entityVarKey) &&
        epInfo.operationKind !== 'create';

      if (!alreadyHasCreatedEntityId) {
        setAutoVariable('LAST_ID', id);
      }

      // Universal entity-scoped variable storage (e.g. ENTITY_DISCRETEPO_ID, DISCRETEPO_ID, LAST_DISCRETEPO_ID)
      if (epInfo.entityKey && !alreadyHasCreatedEntityId) {
        setAutoVariable(`ENTITY_${epInfo.entityKey}_ID`, id);
        setAutoVariable(`${epInfo.entityKey}_ID`, id);
        setAutoVariable(`LAST_${epInfo.entityKey}_ID`, id);
      }

      // Contextual entity scoping based on endpoint path
      const pathStr = (requestContext?.path || requestContext?.url || '').toLowerCase();
      if (pathStr.includes('student')) {
        setAutoVariable('STUDENT_ID', id);
        setAutoVariable('LAST_STUDENT_ID', id);
        setAutoVariable('studentId', id);
      } else if (pathStr.includes('section')) {
        setAutoVariable('SECTION_ID', id);
        setAutoVariable('LAST_SECTION_ID', id);
        setAutoVariable('sectionId', id);
        setAutoVariable('initialSectionId', id);
      } else if (pathStr.includes('grade')) {
        setAutoVariable('GRADE_ID', id);
        setAutoVariable('LAST_GRADE_ID', id);
        setAutoVariable('gradeId', id);
      } else if (pathStr.includes('event')) {
        setAutoVariable('EVENT_ID', id);
        setAutoVariable('LAST_EVENT_ID', id);
        setAutoVariable('schoolEventId', id);
        setAutoVariable('eventId', id);
      } else if (pathStr.includes('year')) {
        setAutoVariable('ACADEMIC_YEAR_ID', id);
        setAutoVariable('LAST_YEAR_ID', id);
        setAutoVariable('academicYearId', id);
      } else if (pathStr.includes('stage')) {
        setAutoVariable('STAGE_ID', id);
        setAutoVariable('LAST_STAGE_ID', id);
        setAutoVariable('stageId', id);
      } else if (pathStr.includes('department')) {
        setAutoVariable('DEPARTMENT_ID', id);
        setAutoVariable('LAST_DEPARTMENT_ID', id);
        setAutoVariable('departmentId', id);
      } else if (pathStr.includes('term')) {
        setAutoVariable('TERM_ID', id);
        setAutoVariable('LAST_TERM_ID', id);
        setAutoVariable('termId', id);
      } else if (pathStr.includes('room')) {
        setAutoVariable('ROOM_ID', id);
        setAutoVariable('LAST_ROOM_ID', id);
        setAutoVariable('roomId', id);
      } else if (pathStr.includes('club')) {
        setAutoVariable('CLUB_ID', id);
        setAutoVariable('LAST_CLUB_ID', id);
        setAutoVariable('clubId', id);
      } else if (pathStr.includes('guardian')) {
        setAutoVariable('GUARDIAN_ID', id);
        setAutoVariable('LAST_GUARDIAN_ID', id);
        setAutoVariable('guardianId', id);
      } else if (pathStr.includes('designation')) {
        setAutoVariable('DESIGNATION_ID', id);
        setAutoVariable('LAST_DESIGNATION_ID', id);
        setAutoVariable('designationId', id);
      } else if (pathStr.includes('staff')) {
        setAutoVariable('STAFF_ID', id);
        setAutoVariable('LAST_STAFF_ID', id);
        setAutoVariable('staffId', id);
      } else if (pathStr.includes('subject')) {
        setAutoVariable('SUBJECT_ID', id);
        setAutoVariable('LAST_SUBJECT_ID', id);
        setAutoVariable('subjectId', id);
      } else if (pathStr.includes('category')) {
        setAutoVariable('CATEGORY_ID', id);
        setAutoVariable('LAST_CATEGORY_ID', id);
        setAutoVariable('categoryId', id);
      } else if (pathStr.includes('role')) {
        setAutoVariable('ROLE_ID', id);
        setAutoVariable('LAST_ROLE_ID', id);
        setAutoVariable('roleId', id);
      } else if (pathStr.includes('user')) {
        setAutoVariable('USER_ID', id);
        setAutoVariable('LAST_USER_ID', id);
        setAutoVariable('userId', id);
      } else if (pathStr.includes('branch')) {
        setAutoVariable('BRANCH_ID', id);
        setAutoVariable('LAST_BRANCH_ID', id);
        setAutoVariable('branchId', id);
      } else if (pathStr.includes('organization')) {
        setAutoVariable('ORGANIZATION_ID', id);
        setAutoVariable('LAST_ORGANIZATION_ID', id);
        setAutoVariable('organizationId', id);
      }

      // Also extract nested organization/branch/grade IDs when present on compound responses
      if (candidateObj?.organizationId) {
        setAutoVariable('ORGANIZATION_ID', candidateObj.organizationId);
      }
      if (candidateObj?.branchId) {
        setAutoVariable('BRANCH_ID', candidateObj.branchId);
      }
      if (Array.isArray(candidateObj?.branches) && candidateObj.branches[0]?.id) {
        setAutoVariable('BRANCH_ID', candidateObj.branches[0].id);
      }
      if (Array.isArray(candidateObj?.grades) && candidateObj.grades[0]?.id) {
        setAutoVariable('GRADE_ID', candidateObj.grades[0].id);
      }
    }

    // Username extraction (response body with request body fallback on register)
    const reqBodyObj =
      requestContext?.requestBody && typeof requestContext.requestBody === 'object'
        ? requestContext.requestBody
        : null;
    const userName =
      (isObj
        ? responseBody.userName ||
          responseBody.username ||
          responseBody.UserName ||
          responseBody.data?.userName ||
          responseBody.data?.username
        : undefined) ||
      reqBodyObj?.userName ||
      reqBodyObj?.username ||
      reqBodyObj?.UserName;
    if (userName) {
      this.setVariable('LAST_USERNAME', userName);
      this.setVariable('REGISTERED_USER', userName);
      this.setVariable('userName', userName);
      this.setVariable('UserName', userName);
    }

    // Email extraction (response body with request body fallback on register)
    const email =
      (isObj
        ? responseBody.email ||
          responseBody.Email ||
          responseBody.data?.email ||
          responseBody.data?.Email
        : undefined) ||
      reqBodyObj?.email ||
      reqBodyObj?.Email;
    if (email) {
      this.setVariable('LAST_EMAIL', email);
      this.setVariable('REGISTERED_EMAIL', email);
      this.setVariable('email', email);
      this.setVariable('Email', email);
    }
  }

  /**
   * Get all active variables snapshot.
   */
  getAllVariables(): Record<string, any> {
    const res: Record<string, any> = {};
    for (const [k, v] of this.variables.entries()) {
      res[k] = v;
    }
    return res;
  }
}

/**
 * Shared endpoint path placeholder interpolator used by ScenarioAgent and SecurityAgent
 * so Happy Path scenarios and BOLA probes resolve the exact same {{state:...}} IDs.
 */
export function interpolateEndpointPathWithState(
  path: string,
  method: string = 'GET'
): {
  resolvedPath: string;
  requiresState: Record<string, boolean>;
  entityInfo: EndpointEntityInfo;
} {
  const pathLower = (path || '').toLowerCase();
  const entityInfo = extractEntityFromEndpointPath(path, method);
  const requiresState: Record<string, boolean> = {};

  if (!path.includes('{')) {
    return { resolvedPath: path, requiresState, entityInfo };
  }

  const resolvedPath = path.replace(/\{([^}]+)\}/g, (_, paramName) => {
    const lp = paramName.toLowerCase();
    if (lp.includes('tenant')) {
      requiresState[paramName] = true;
      return `{{state:${paramName}}}`;
    }
    if (lp.includes('slug')) {
      requiresState['ORG_SLUG'] = true;
      return '{{state:ORG_SLUG}}';
    }
    if (lp.includes('student') || pathLower.includes('/students')) {
      requiresState['STUDENT_ID'] = true;
      return '{{state:STUDENT_ID}}';
    }
    if (lp.includes('section') || pathLower.includes('/sections')) {
      requiresState['SECTION_ID'] = true;
      return '{{state:SECTION_ID}}';
    }
    if (lp.includes('grade') || pathLower.includes('/grades')) {
      requiresState['GRADE_ID'] = true;
      return '{{state:GRADE_ID}}';
    }
    if (lp.includes('year') || pathLower.includes('/years')) {
      requiresState['ACADEMIC_YEAR_ID'] = true;
      return '{{state:ACADEMIC_YEAR_ID}}';
    }
    if (lp.includes('stage') || pathLower.includes('/stages')) {
      requiresState['STAGE_ID'] = true;
      return '{{state:STAGE_ID}}';
    }
    if (lp.includes('event') || pathLower.includes('/events')) {
      requiresState['EVENT_ID'] = true;
      return '{{state:EVENT_ID}}';
    }
    if (lp.includes('department') || pathLower.includes('/departments')) {
      requiresState['DEPARTMENT_ID'] = true;
      return '{{state:DEPARTMENT_ID}}';
    }
    if (lp.includes('room') || pathLower.includes('/rooms')) {
      requiresState['ROOM_ID'] = true;
      return '{{state:ROOM_ID}}';
    }
    if (lp.includes('role') || pathLower.includes('/roles')) {
      requiresState['ROLE_ID'] = true;
      return '{{state:ROLE_ID}}';
    }
    if (lp.includes('user') || pathLower.includes('/users')) {
      requiresState['USER_ID'] = true;
      return '{{state:USER_ID}}';
    }
    if (lp.includes('staff') || lp.includes('teacher') || pathLower.includes('/staff')) {
      requiresState['STAFF_ID'] = true;
      return '{{state:STAFF_ID}}';
    }
    if (lp.includes('branch') || pathLower.includes('/branches')) {
      requiresState['BRANCH_ID'] = true;
      return '{{state:BRANCH_ID}}';
    }
    if (lp.includes('organization') || lp.includes('org') || pathLower.includes('/organizations')) {
      requiresState['ORGANIZATION_ID'] = true;
      return '{{state:ORGANIZATION_ID}}';
    }
    if (lp.includes('subject') || pathLower.includes('/subjects')) {
      requiresState['SUBJECT_ID'] = true;
      return '{{state:SUBJECT_ID}}';
    }
    if (lp !== 'id' && !lp.endsWith('id')) {
      requiresState[paramName] = true;
      return `{{state:${paramName}}}`;
    }
    requiresState['LAST_ID'] = true;
    return entityInfo.entityKey
      ? `{{state:ENTITY_${entityInfo.entityKey}_ID}}`
      : '{{state:LAST_ID}}';
  });

  return { resolvedPath, requiresState, entityInfo };
}

/**
 * Join baseUrl and resolvedPath while deduplicating overlapping trailing/leading path segments
 * (e.g. baseUrl ".../api/default/OrdersService" + "/default/OrdersService/ChatSession/v1" -> ".../api/default/OrdersService/ChatSession/v1").
 */
export function joinBaseUrlAndPath(baseUrl: string, resolvedPath: string): string {
  if (/^https?:\/\//i.test(resolvedPath)) {
    return resolvedPath;
  }

  const normalizedBase = baseUrl.replace(/\/+$/, '');
  const qIdx = resolvedPath.indexOf('?');
  const pathPart = qIdx >= 0 ? resolvedPath.slice(0, qIdx) : resolvedPath;
  const queryPart = qIdx >= 0 ? resolvedPath.slice(qIdx) : '';

  try {
    const parsed = new URL(normalizedBase);
    const baseSegs = parsed.pathname.split('/').filter(Boolean);
    const relSegs = pathPart.split('/').filter(Boolean);

    let overlap = 0;
    const maxOverlap = Math.min(baseSegs.length, relSegs.length);
    for (let k = maxOverlap; k >= 1; k--) {
      let allMatch = true;
      for (let i = 0; i < k; i++) {
        if (baseSegs[baseSegs.length - k + i].toLowerCase() !== relSegs[i].toLowerCase()) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        overlap = k;
        break;
      }
    }

    const merged = [...baseSegs, ...relSegs.slice(overlap)];
    const joinedPath = merged.length > 0 ? `/${merged.join('/')}` : '/';
    return `${parsed.origin}${joinedPath}${queryPart}`;
  } catch {
    const cleanRel = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
    return `${normalizedBase}${cleanRel}${queryPart}`;
  }
}

export const STANDARD_AUTH_TOKEN_PATH =
  '$.token || $.accessToken || $.access_token || $.data.token || $.data.accessToken || $.data.access_token';
export const STANDARD_REFRESH_TOKEN_PATH =
  '$.refreshToken || $.refresh_token || $.data.refreshToken || $.data.refresh_token';

/**
 * Shared smart auth payload & state chaining configurator for ScenarioAgent and FlowAgent.
 * Binds `email` fields to {{state:LAST_EMAIL}} and `username` fields to {{state:LAST_USERNAME}}.
 */
export function configureAuthScenarioState(params: {
  path: string;
  method: string;
  payload: Record<string, any>;
  fields?: Array<{ name: string; format?: string }>;
  producesState: Record<string, string>;
  requiresState: Record<string, any>;
}): { isAuthEndpoint: boolean; suggestedSuccessCode?: number } {
  const pathLower = (params.path || '').toLowerCase();
  const methodUpper = (params.method || 'GET').toUpperCase();
  const isAuthRefresh = pathLower.includes('refresh-token') || pathLower.includes('/refresh');
  const isAuthRevoke = pathLower.includes('revoke-token') || pathLower.includes('/logout');
  const isAuthLogin =
    !isAuthRefresh &&
    !isAuthRevoke &&
    (pathLower.includes('/login') ||
      pathLower.includes('/signin') ||
      pathLower.endsWith('/token') ||
      pathLower.includes('/authenticate')) &&
    !pathLower.includes('student');
  const isAuthRegister =
    pathLower.includes('/auth/register') ||
    pathLower.includes('/identity/register') ||
    pathLower.endsWith('/register') ||
    (methodUpper === 'POST' && pathLower.endsWith('/users'));

  const fieldByLowerName = new Map<string, { name: string; format?: string }>();
  for (const f of params.fields || []) {
    if (f?.name) fieldByLowerName.set(f.name.toLowerCase(), f);
  }

  if (isAuthLogin) {
    for (const k of Object.keys(params.payload)) {
      const lk = k.toLowerCase();
      const meta = fieldByLowerName.get(lk);
      if (lk.includes('email') || meta?.format === 'email') {
        params.payload[k] = '{{state:LAST_EMAIL}}';
        params.requiresState['LAST_EMAIL'] = true;
      } else if (lk.includes('user') || lk.includes('login')) {
        params.payload[k] = '{{state:LAST_USERNAME}}';
        params.requiresState['LAST_USERNAME'] = true;
      } else if (lk.includes('pass')) {
        params.payload[k] = 'Password123!';
      }
    }
    params.producesState['AUTH_TOKEN'] = STANDARD_AUTH_TOKEN_PATH;
    params.producesState['REFRESH_TOKEN'] = STANDARD_REFRESH_TOKEN_PATH;
    return { isAuthEndpoint: true, suggestedSuccessCode: 200 };
  }

  if (isAuthRefresh) {
    for (const k of Object.keys(params.payload)) {
      const lk = k.toLowerCase();
      if (lk.includes('refresh')) {
        params.payload[k] = '{{state:REFRESH_TOKEN}}';
      } else if (lk.includes('access') || lk.includes('token')) {
        params.payload[k] = '{{state:AUTH_TOKEN}}';
      }
    }
    params.requiresState['REFRESH_TOKEN'] = true;
    params.producesState['AUTH_TOKEN'] = STANDARD_AUTH_TOKEN_PATH;
    return { isAuthEndpoint: true, suggestedSuccessCode: 200 };
  }

  if (isAuthRevoke) {
    for (const k of Object.keys(params.payload)) {
      const lk = k.toLowerCase();
      if (lk.includes('refresh') || lk.includes('token')) {
        params.payload[k] = 'qawire_disposable_revoke_probe_token';
      }
    }
    return { isAuthEndpoint: true, suggestedSuccessCode: 200 };
  }

  if (isAuthRegister) {
    for (const k of Object.keys(params.payload)) {
      const lk = k.toLowerCase();
      if (lk.includes('pass')) {
        params.payload[k] = 'Password123!';
      }
    }
    params.producesState['LAST_USERNAME'] = '$.userName || $.username || $.data.userName || $.data.username';
    params.producesState['LAST_EMAIL'] = '$.email || $.Email || $.data.email || $.data.Email';
    params.producesState['AUTH_TOKEN'] = STANDARD_AUTH_TOKEN_PATH;
    return { isAuthEndpoint: true, suggestedSuccessCode: 201 };
  }

  return { isAuthEndpoint: false };
}
