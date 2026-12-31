import {
  createId,
  getControllerPrecedence,
  getEndpointPrecedence,
  resolveControllerName,
  type BusinessFlow,
  type DisplayWidgetType,
  type Endpoint,
  type EndpointReadiness,
  type Field,
  type FlowStep,
  type FormInputType,
  type FrontendActionButton,
  type FrontendDataBinding,
  type FrontendDataModel,
  type FrontendDataModelField,
  type FrontendErrorCase,
  type FrontendFieldValidation,
  type FrontendFormField,
  type FrontendGuide,
  type FrontendGuideBlockedEndpoint,
  type FrontendGuideLanguage,
  type FrontendGuideNavigationGroup,
  type FrontendScreen,
  type FrontendScreenBlocker,
  type FrontendScreenForm,
  type FrontendScreenLoadEndpoint,
  type FrontendScreenSection,
  type FrontendTargetStack,
  type FrontendUserFlow,
  type Project,
  type TestResult,
  type TestRun,
  type TestScenario,
  type ValidationRule,
} from '@qawire/shared';
import { StackCodeGenerator, buildAiCodingPrompt as generateAiCodingPrompt } from './stack-code-generator.js';

const ARABIC_CONTROLLER_NAMES: Record<string, string> = {
  settings: 'الإعدادات',
  students: 'الطلاب',
  student: 'الطالب',
  academic: 'الشؤون الأكاديمية',
  users: 'المستخدمين',
  user: 'المستخدم',
  finance: 'المالية',
  workflows: 'سير العمل',
  workflow: 'سير العمل',
  attendance: 'الحضور والغياب',
  exams: 'الاختبارات',
  exam: 'الاختبار',
  clinic: 'العيادة',
  notifications: 'الإشعارات',
  reports: 'التقارير',
  auth: 'المصادقة',
  identity: 'الهوية والمصادقة',
  dashboard: 'لوحة التحكم',
  products: 'المنتجات',
  orders: 'الطلبات',
  inventory: 'المخزون',
  employees: 'الموظفين',
  teachers: 'المعلمين',
  classes: 'الفصول',
  subjects: 'المواد',
  grades: 'الدرجات',
  schedules: 'الجداول',
  transport: 'النقل',
  buses: 'الحافلات',
  library: 'المكتبة',
  billing: 'الفوترة',
  invoices: 'الفواتير',
  payments: 'المدفوعات',
  tenants: 'المؤسسات',
  roles: 'الصلاحيات',
  audit: 'سجل التدقيق',
};

function localizeControllerAr(name: string): string {
  const key = String(name || '').trim().toLowerCase();
  if (ARABIC_CONTROLLER_NAMES[key]) return ARABIC_CONTROLLER_NAMES[key];
  const firstWord = key.split(/\s+/)[0];
  if (ARABIC_CONTROLLER_NAMES[firstWord]) return ARABIC_CONTROLLER_NAMES[firstWord];
  return name;
}

export interface FrontendGuideBuildInput {
  project: Project;
  run?: TestRun | null;
  endpoints: Endpoint[];
  fieldsByEndpoint: Map<string, Field[]>;
  validationsByEndpoint: Map<string, ValidationRule[]>;
  flows: Array<BusinessFlow & { steps?: FlowStep[] }>;
  scenarios: TestScenario[];
  results: TestResult[];
  options: {
    targetStack?: FrontendTargetStack;
    language?: FrontendGuideLanguage;
    controllerFilter?: string[];
  };
}

interface EndpointLiveTelemetry {
  readiness: EndpointReadiness;
  p95Ms?: number;
  sample2xxBody?: unknown;
  errorSamples: FrontendErrorCase[];
  allowedPersonas: Set<string>;
  forbiddenPersonas: Set<string>;
  blockerReason?: string;
  blockerScenarioId?: string;
  blockerStatusCode?: number;
}

const SENSITIVE_KEY_PATTERN =
  /token|secret|password|passwd|pwd|api[_-]?key|private[_-]?key|jwt|bearer|authorization|cookie|credit[_-]?card|cvv|ssn/i;
const JWT_VALUE_PATTERN = /^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

/**
 * Recursively redact secrets, JWTs, auth headers, and PII from live test payloads
 * before persisting or rendering into exported Frontend Implementation Guides.
 */
export function sanitizeGuideValue(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '<TRUNCATED>';

  if (typeof value === 'string') {
    if (JWT_VALUE_PATTERN.test(value.trim())) return '<REDACTED_JWT>';
    if (value.length > 300) return `${value.slice(0, 297)}...`;
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.slice(0, 5).map((item) => sanitizeGuideValue(item, depth + 1));
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = typeof v === 'string' && JWT_VALUE_PATTERN.test(v.trim()) ? '<REDACTED_JWT>' : '<REDACTED>';
      } else {
        out[k] = sanitizeGuideValue(v, depth + 1);
      }
    }
    return out;
  }

  return String(value);
}

function humanizeLabel(raw: string): string {
  return String(raw || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/^\w/, (c) => c.toUpperCase());
}

function toSlug(raw: string): string {
  return String(raw || 'resource')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'resource';
}

function hasPathParam(routePath: string): boolean {
  return /\{[^}]+\}|:[a-zA-Z_]/.test(routePath);
}

function isAuthController(controllerName: string, endpoints: Endpoint[]): boolean {
  const lower = controllerName.toLowerCase().trim();
  if (['auth', 'authentication', 'identity', 'session'].includes(lower)) return true;
  if (controllerName.includes('·')) return false;
  return endpoints.length > 0 && endpoints.some((e) => /\/(login|signin|refresh(-token)?)\b/i.test(e.path));
}

function extractSubResourceName(routePath: string, controllerName: string): string | null {
  const segments = String(routePath || '')
    .split('?')[0]
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^api$/i.test(s) && !/^v\d+$/i.test(s) && !s.startsWith('{') && !s.startsWith(':'));

  if (segments.length < 2) return null;
  const ctrlNorm = controllerName.toLowerCase().replace(/[^a-z0-9]/g, '');
  const firstNorm = segments[0].toLowerCase().replace(/[^a-z0-9]/g, '');
  if (firstNorm === ctrlNorm || firstNorm.includes(ctrlNorm) || ctrlNorm.includes(firstNorm)) {
    return humanizeLabel(segments[1]);
  }
  return humanizeLabel(segments[0]);
}

function inferDisplayWidget(name: string, type: string, sample: unknown): DisplayWidgetType {
  const lower = name.toLowerCase();
  if (type === 'boolean' || lower.startsWith('is') || lower.startsWith('has')) return 'boolean';
  if (type === 'array') return 'list';
  if (type === 'object') return 'json';
  if (/price|amount|total|cost|salary|balance|fee|discount/.test(lower) && (type === 'number' || type === 'integer')) {
    return 'currency';
  }
  if (/count|qty|quantity/.test(lower) && (type === 'number' || type === 'integer')) return 'count';
  if (/date|time|createdat|updatedat|deletedat|expiresat/.test(lower)) return 'date';
  if (/status|state|role|type|grade|tier|priority/.test(lower)) return 'badge';
  if (/image|avatar|photo|logo|thumbnail|icon/.test(lower) && typeof sample === 'string') return 'image';
  return 'text';
}

function inferFormInputType(field: Field): FormInputType {
  const lower = field.name.toLowerCase();
  const fmt = (field.format || '').toLowerCase();
  if (field.type === 'file') return 'file';
  if (field.type === 'boolean') return 'checkbox';
  if (field.type === 'integer' || field.type === 'number') return 'number';
  if (field.type === 'array') return field.enumValues?.length ? 'multiselect' : 'json';
  if (field.type === 'object') return 'json';
  if (field.enumValues && field.enumValues.length > 0) return 'select';
  if (fmt === 'email' || lower.includes('email')) return 'email';
  if (fmt === 'password' || /password|passwd|pwd|secret/.test(lower)) return 'password';
  if (fmt === 'date') return 'date';
  if (fmt === 'date-time') return 'datetime';
  if (/description|notes|bio|summary|comment|message|content|address/.test(lower) || (field.maxLength ?? 0) > 180) {
    return 'textarea';
  }
  return 'text';
}

function inferHttpMeaning(statusCode: number): { meaning: string; uiHandling: string } {
  if (statusCode === 400 || statusCode === 422) {
    return {
      meaning: 'Validation error or malformed request payload',
      uiHandling: 'Map field errors onto form inputs and keep user input intact.',
    };
  }
  if (statusCode === 401) {
    return {
      meaning: 'Missing or expired authentication token',
      uiHandling: 'Attempt token refresh or redirect user to login screen.',
    };
  }
  if (statusCode === 403) {
    return {
      meaning: 'Authenticated persona lacks permission for this action',
      uiHandling: 'Hide/disable trigger button for unauthorized roles and show access-denied notice.',
    };
  }
  if (statusCode === 404) {
    return {
      meaning: 'Requested resource was not found',
      uiHandling: 'Show empty/not-found state with a back-to-list CTA.',
    };
  }
  if (statusCode === 409) {
    return {
      meaning: 'Conflict (duplicate record or invalid state transition)',
      uiHandling: 'Surface inline conflict banner and prompt user to refresh.',
    };
  }
  if (statusCode >= 500) {
    return {
      meaning: 'Backend server error',
      uiHandling: 'Display non-blocking retry banner; do not treat as user validation failure.',
    };
  }
  return {
    meaning: `HTTP ${statusCode} response`,
    uiHandling: 'Show contextual error toast with retry action.',
  };
}

function extractResponseBindings(
  sampleBody: unknown,
  endpointId: string
): { bindings: FrontendDataBinding[]; modelFields: FrontendDataModelField[] } {
  const bindings: FrontendDataBinding[] = [];
  const modelFields: FrontendDataModelField[] = [];
  if (!sampleBody || typeof sampleBody !== 'object') {
    return { bindings, modelFields };
  }

  let targetObj: Record<string, unknown> | null = null;
  let baseJsonPath = '$';

  if (Array.isArray(sampleBody)) {
    if (sampleBody.length > 0 && typeof sampleBody[0] === 'object' && sampleBody[0] !== null) {
      targetObj = sampleBody[0] as Record<string, unknown>;
      baseJsonPath = '$[]';
    }
  } else {
    const root = sampleBody as Record<string, unknown>;
    const arrayKey = ['items', 'data', 'results', 'records', 'rows', 'list'].find((k) => Array.isArray(root[k]));
    if (arrayKey) {
      const arr = root[arrayKey] as unknown[];
      if (arr.length > 0 && typeof arr[0] === 'object' && arr[0] !== null) {
        targetObj = arr[0] as Record<string, unknown>;
        baseJsonPath = `$.${arrayKey}[]`;
      }
    } else if (root.data && typeof root.data === 'object' && !Array.isArray(root.data)) {
      const nested = root.data as Record<string, unknown>;
      const nestedArrayKey = ['items', 'results', 'records', 'rows'].find((k) => Array.isArray(nested[k]));
      if (nestedArrayKey) {
        const arr = nested[nestedArrayKey] as unknown[];
        if (arr.length > 0 && typeof arr[0] === 'object' && arr[0] !== null) {
          targetObj = arr[0] as Record<string, unknown>;
          baseJsonPath = `$.data.${nestedArrayKey}[]`;
        }
      } else {
        targetObj = nested;
        baseJsonPath = '$.data';
      }
    } else {
      targetObj = root;
    }
  }

  if (!targetObj) return { bindings, modelFields };

  for (const [key, val] of Object.entries(targetObj).slice(0, 24)) {
    const inferredType =
      val === null
        ? 'string'
        : Array.isArray(val)
          ? 'array'
          : typeof val === 'number'
            ? Number.isInteger(val)
              ? 'integer'
              : 'number'
            : typeof val;

    const jsonPath = `${baseJsonPath}.${key}`;
    bindings.push({
      label: humanizeLabel(key),
      jsonPath,
      type: inferredType,
      nullable: val === null,
      sampleValue: val,
      displayWidget: inferDisplayWidget(key, inferredType, val),
      sourceEndpointId: endpointId,
    });
    modelFields.push({
      name: key,
      type: inferredType,
      optional: false,
      nullable: val === null,
    });
  }

  return { bindings, modelFields };
}

function extractFallbackSchemaBindings(
  schema: any,
  endpointId: string
): { bindings: FrontendDataBinding[]; modelFields: FrontendDataModelField[] } {
  const bindings: FrontendDataBinding[] = [];
  const modelFields: FrontendDataModelField[] = [];
  if (!schema || typeof schema !== 'object') return { bindings, modelFields };

  const props = schema.properties || schema.items?.properties || schema.properties?.data?.properties;
  if (!props || typeof props !== 'object') return { bindings, modelFields };
  const prefix = schema.items?.properties ? '$[]' : schema.properties?.data?.properties ? '$.data' : '$';
  const requiredSet = new Set<string>(Array.isArray(schema.required) ? schema.required : []);

  for (const [key, def] of Object.entries(props as Record<string, any>).slice(0, 20)) {
    const type = String(def?.type || 'string');
    bindings.push({
      label: humanizeLabel(key),
      jsonPath: `${prefix}.${key}`,
      type,
      nullable: Boolean(def?.nullable),
      displayWidget: inferDisplayWidget(key, type, undefined),
      sourceEndpointId: endpointId,
    });
    modelFields.push({
      name: key,
      type,
      optional: !requiredSet.has(key),
      nullable: Boolean(def?.nullable),
    });
  }

  return { bindings, modelFields };
}

const ACTION_VERB_AR: Record<string, { en: string; ar: string }> = {
  login: { en: 'Sign In', ar: 'تسجيل الدخول' },
  signin: { en: 'Sign In', ar: 'تسجيل الدخول' },
  register: { en: 'Create Account', ar: 'إنشاء حساب' },
  signup: { en: 'Create Account', ar: 'إنشاء حساب' },
  logout: { en: 'Sign Out', ar: 'تسجيل الخروج' },
  'refresh-token': { en: 'Refresh Session', ar: 'تحديث الجلسة' },
  refresh: { en: 'Refresh', ar: 'تحديث' },
  apply: { en: 'Apply Preset', ar: 'تطبيق الإعداد' },
  diff: { en: 'Compare Diff', ar: 'مقارنة الفروقات' },
  transfer: { en: 'Transfer', ar: 'نقل' },
  'transfer-student': { en: 'Transfer Student', ar: 'نقل طالب' },
  sync: { en: 'Sync Now', ar: 'مزامنة' },
  export: { en: 'Export', ar: 'تصدير' },
  import: { en: 'Import', ar: 'استيراد' },
  verify: { en: 'Verify', ar: 'تحقق' },
  approve: { en: 'Approve', ar: 'اعتماد' },
  reject: { en: 'Reject', ar: 'رفض' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  activate: { en: 'Activate', ar: 'تفعيل' },
  deactivate: { en: 'Deactivate', ar: 'تعطيل' },
  reset: { en: 'Reset', ar: 'إعادة ضبط' },
  resend: { en: 'Resend', ar: 'إعادة إرسال' },
  publish: { en: 'Publish', ar: 'نشر' },
  close: { en: 'Close', ar: 'إغلاق' },
  assign: { en: 'Assign', ar: 'تعيين' },
  revoke: { en: 'Revoke', ar: 'سحب الصلاحية' },
  submit: { en: 'Submit', ar: 'إرسال' },
  search: { en: 'Search', ar: 'بحث' },
  permissions: { en: 'Update Permissions', ar: 'تحديث الصلاحيات' },
  roles: { en: 'Assign Roles', ar: 'تعيين الأدوار' },
};

function deriveActionLabel(method: string, routePath: string): { en: string; ar: string } {
  const m = method.toUpperCase();
  const clean = routePath.split('?')[0];
  const staticSegs = clean
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !/^api$/i.test(s) && !/^v\d+$/i.test(s) && !s.startsWith('{') && !s.startsWith(':'));

  const last = (staticSegs[staticSegs.length - 1] || '').toLowerCase();
  const prev = staticSegs.length > 1 ? staticSegs[staticSegs.length - 2].toLowerCase() : '';

  if (ACTION_VERB_AR[last]) {
    if (last === 'apply' && prev) {
      const noun = humanizeLabel(prev);
      return { en: `Apply ${noun}`, ar: `تطبيق ${noun}` };
    }
    if (last === 'diff' && prev) {
      return { en: `Compare ${humanizeLabel(prev)}`, ar: `مقارنة ${humanizeLabel(prev)}` };
    }
    return ACTION_VERB_AR[last];
  }

  const targetNoun = humanizeLabel(last || prev || 'Item');
  if (m === 'DELETE') {
    return { en: `Delete ${targetNoun}`, ar: `حذف ${targetNoun}` };
  }
  if (m === 'PUT' || m === 'PATCH') {
    return { en: `Update ${targetNoun}`, ar: `تعديل ${targetNoun}` };
  }
  if (m === 'POST') {
    if (last.includes('toggle')) {
      const cleanToggle = humanizeLabel(last.replace(/-?toggle/i, '').trim() || 'Feature');
      return { en: `Toggle ${cleanToggle}`, ar: `تبديل ${cleanToggle}` };
    }
    if (hasPathParam(clean)) {
      return { en: `${targetNoun} Action`, ar: `إجراء ${targetNoun}` };
    }
    return { en: `Create ${targetNoun}`, ar: `إضافة ${targetNoun}` };
  }
  return { en: `View ${targetNoun}`, ar: `عرض ${targetNoun}` };
}

function escapeMermaidText(raw: string): string {
  return String(raw || '').replace(/["`\[\]\(\)]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Deterministic Stage 1 Frontend Implementation Guide Builder.
 * Grounds 100% of screens, JSONPath bindings, form validations, persona RBAC,
 * latency SLO hints, and blocked-API warnings directly in live Qawire test data.
 */
export class FrontendGuideBuilder {
  build(input: FrontendGuideBuildInput): FrontendGuide {
    const {
      project,
      run,
      endpoints,
      fieldsByEndpoint,
      validationsByEndpoint,
      flows,
      scenarios,
      results,
      options,
    } = input;

    const targetStack: FrontendTargetStack = options.targetStack || 'agnostic';
    const language: FrontendGuideLanguage = options.language || 'bilingual';
    const sloThresholdMs = project.config?.slo?.p95MaxDurationMs ?? project.config?.slo?.defaultMaxDurationMs ?? 2500;

    const scenarioMap = new Map(scenarios.map((s) => [s.id, s]));
    const resultsByEndpoint = new Map<string, TestResult[]>();
    for (const r of results) {
      const list = resultsByEndpoint.get(r.endpointId) || [];
      list.push(r);
      resultsByEndpoint.set(r.endpointId, list);
    }

    // 1. Compute deterministic live telemetry per endpoint
    const telemetryMap = new Map<string, EndpointLiveTelemetry>();
    const globalErrorsMap = new Map<number, FrontendErrorCase>();

    for (const ep of endpoints) {
      const epResults = resultsByEndpoint.get(ep.id) || [];
      const durations = epResults.map((r) => r.duration || 0).sort((a, b) => a - b);
      const p95Ms =
        durations.length > 0
          ? durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))]
          : undefined;

      const allowedPersonas = new Set<string>();
      const forbiddenPersonas = new Set<string>();
      const errorSamplesMap = new Map<number, FrontendErrorCase>();
      let sample2xxBody: unknown;
      let passedHappy = 0;
      let failedHappy = 0;
      let passed2xx = 0;
      let passedAuthOnly = 0;
      let has5xx = false;
      let blockerReason: string | undefined;
      let blockerScenarioId: string | undefined;
      let blockerStatusCode: number | undefined;

      for (const r of epResults) {
        const sc = scenarioMap.get(r.scenarioId);
        const category = sc?.category || 'happy';
        const persona = (r.request as any)?.persona || (sc?.request as any)?.persona || 'default';
        const statusCode = Number((r.response as any)?.statusCode ?? 0);

        if (statusCode >= 200 && statusCode < 300) {
          if (sample2xxBody === undefined && (r.response as any)?.body !== undefined) {
            sample2xxBody = sanitizeGuideValue((r.response as any).body);
          }
          if (r.status === 'passed') {
            allowedPersonas.add(persona);
            passed2xx++;
          }
        } else if (statusCode === 401 || statusCode === 403) {
          forbiddenPersonas.add(persona);
          if (r.status === 'passed') {
            passedAuthOnly++;
          }
        }

        if (statusCode >= 400 && !errorSamplesMap.has(statusCode)) {
          const info = inferHttpMeaning(statusCode);
          const errCase: FrontendErrorCase = {
            statusCode,
            scenarioName: sc?.name,
            meaning: info.meaning,
            sampleBody:
              (r.response as any)?.body !== undefined
                ? sanitizeGuideValue((r.response as any).body)
                : undefined,
            uiHandling: info.uiHandling,
          };
          errorSamplesMap.set(statusCode, errCase);
          if (!globalErrorsMap.has(statusCode)) {
            globalErrorsMap.set(statusCode, errCase);
          }
        }

        if (statusCode >= 500) {
          has5xx = true;
          blockerReason = r.error?.message || `Returned HTTP ${statusCode} during live test`;
          blockerScenarioId = r.scenarioId;
          blockerStatusCode = statusCode;
        }

        if (category === 'happy' || category === 'business') {
          if (r.status === 'passed') {
            passedHappy++;
          } else {
            failedHappy++;
            if (!blockerReason) {
              blockerReason =
                r.error?.message ||
                (statusCode ? `Happy path returned HTTP ${statusCode}` : 'Happy path assertion failed');
              blockerScenarioId = r.scenarioId;
              blockerStatusCode = statusCode || undefined;
            }
          }
        }
      }

      let readiness: EndpointReadiness = 'untested';
      if (epResults.length > 0) {
        if (has5xx || (failedHappy > 0 && passedHappy === 0)) {
          readiness = 'blocked';
        } else if (failedHappy > 0 || (p95Ms !== undefined && p95Ms > sloThresholdMs)) {
          readiness = 'degraded';
        } else if (passedHappy > 0 || passed2xx > 0) {
          readiness = 'verified';
        } else if (passedAuthOnly > 0) {
          readiness = 'auth_verified';
        } else if (epResults.some((r) => r.status === 'passed')) {
          readiness = 'verified';
        } else {
          readiness = 'blocked';
          if (!blockerReason) blockerReason = 'All executed scenarios failed';
        }
      }

      telemetryMap.set(ep.id, {
        readiness,
        p95Ms,
        sample2xxBody,
        errorSamples: Array.from(errorSamplesMap.values()).slice(0, 3),
        allowedPersonas,
        forbiddenPersonas,
        blockerReason,
        blockerScenarioId,
        blockerStatusCode,
      });
    }

    // 2. Build collection GET lookup index for FK dropdown wiring
    const collectionGetEndpoints = endpoints.filter(
      (e) => e.method === 'GET' && !hasPathParam(e.path) && !/auth|login|health/i.test(e.path)
    );

    const resolveLookupEndpoint = (field: Field) => {
      const nameLower = field.name.toLowerCase();
      if (!field.isForeignKey && !nameLower.endsWith('id')) return undefined;
      const stem = (field.foreignKeyRef || field.name)
        .replace(/Id$/i, '')
        .replace(/_id$/i, '')
        .toLowerCase();
      if (!stem || stem === 'tenant') return undefined;
      const match = collectionGetEndpoints.find((ge) => {
        const pathLower = ge.path.toLowerCase();
        return pathLower.includes(`/${stem}`) || pathLower.includes(`/${stem}s`) || pathLower.includes(`/${stem}ies`);
      });
      if (!match) return undefined;
      return {
        endpointId: match.id,
        method: match.method,
        path: match.path,
        valuePath: 'id',
        labelPath: 'name',
      };
    };

    const buildFormFields = (ep: Endpoint, locationFilter?: Array<'body' | 'query' | 'path' | 'header'>): FrontendFormField[] => {
      const epFields = fieldsByEndpoint.get(ep.id) || [];
      const epRules = validationsByEndpoint.get(ep.id) || [];
      const rulesByFieldId = new Map<string, ValidationRule[]>();
      for (const rule of epRules) {
        const list = rulesByFieldId.get(rule.fieldId) || [];
        list.push(rule);
        rulesByFieldId.set(rule.fieldId, list);
      }

      return epFields
        .filter((f) => f.location !== 'response' && f.location !== 'cookie')
        .filter((f) => !locationFilter || locationFilter.includes(f.location as any))
        .map((f) => {
          const rules = rulesByFieldId.get(f.id) || [];
          const validations: FrontendFieldValidation[] = rules.map((r) => ({
            type: r.type,
            params: r.params,
            errorHttpStatus: r.errorHttpStatus,
            errorMessage: r.errorMessage,
            verified: Boolean(r.verified),
          }));

          if (f.required && !validations.some((v) => v.type === 'required')) {
            validations.unshift({ type: 'required', verified: false });
          }
          if (f.minLength !== null && f.minLength !== undefined && !validations.some((v) => v.type === 'minLength')) {
            validations.push({ type: 'minLength', params: { min: f.minLength }, verified: false });
          }
          if (f.maxLength !== null && f.maxLength !== undefined && !validations.some((v) => v.type === 'maxLength')) {
            validations.push({ type: 'maxLength', params: { max: f.maxLength }, verified: false });
          }
          if (f.pattern && !validations.some((v) => v.type === 'pattern')) {
            validations.push({ type: 'pattern', params: { pattern: f.pattern }, verified: false });
          }

          return {
            name: f.name,
            path: f.path || f.name,
            location: (f.location as any) || 'body',
            label: humanizeLabel(f.name),
            inputType: inferFormInputType(f),
            required: Boolean(f.required),
            nullable: Boolean(f.nullable),
            enumValues: f.enumValues ?? null,
            lookupEndpoint: resolveLookupEndpoint(f),
            validations,
            placeholder: f.example ? String(sanitizeGuideValue(f.example)) : undefined,
          };
        });
    };

    // 3. Group endpoints by Controller using hierarchy.ts, splitting large multi-resource controllers
    const rawControllerMap = new Map<string, Endpoint[]>();
    const filterSet =
      options.controllerFilter && options.controllerFilter.length > 0
        ? new Set(options.controllerFilter.map((c) => c.trim().toLowerCase()))
        : null;

    for (const ep of endpoints) {
      const controller = resolveControllerName(ep);
      if (filterSet && !filterSet.has(controller.toLowerCase())) continue;
      const list = rawControllerMap.get(controller) || [];
      list.push(ep);
      rawControllerMap.set(controller, list);
    }

    const controllerMap = new Map<string, Endpoint[]>();
    for (const [ctrlName, eps] of rawControllerMap.entries()) {
      if (eps.length >= 12 && !isAuthController(ctrlName, eps)) {
        const subBuckets = new Map<string, Endpoint[]>();
        for (const ep of eps) {
          const sub = extractSubResourceName(ep.path, ctrlName) || 'General';
          const list = subBuckets.get(sub) || [];
          list.push(ep);
          subBuckets.set(sub, list);
        }
        const majorSubs = Array.from(subBuckets.entries())
          .filter(([, list]) => list.length >= 3)
          .sort((a, b) => b[1].length - a[1].length)
          .slice(0, 4);

        if (majorSubs.length >= 2) {
          const majorNames = new Set(majorSubs.map(([n]) => n));
          const leftover: Endpoint[] = [];
          for (const [subName, subEps] of subBuckets.entries()) {
            if (majorNames.has(subName)) {
              controllerMap.set(`${ctrlName} · ${subName}`, subEps);
            } else {
              leftover.push(...subEps);
            }
          }
          if (leftover.length > 0) {
            controllerMap.set(`${ctrlName} · General`, leftover);
          }
          continue;
        }
      }
      controllerMap.set(ctrlName, eps);
    }

    const sortedControllers = Array.from(controllerMap.entries())
      .map(([name, eps]) => ({
        name,
        precedence: getControllerPrecedence(name),
        endpoints: [...eps].sort(
          (a, b) => getEndpointPrecedence(a.method, a.path) - getEndpointPrecedence(b.method, b.path)
        ),
      }))
      .sort((a, b) => a.precedence.rank - b.precedence.rank || a.name.localeCompare(b.name));

    const screens: FrontendScreen[] = [];
    const dataModels: FrontendDataModel[] = [];
    const endpointToScreenId = new Map<string, string>();
    const blockedEndpoints: FrontendGuideBlockedEndpoint[] = [];

    for (const ep of endpoints) {
      const tel = telemetryMap.get(ep.id);
      if (tel?.readiness === 'blocked') {
        blockedEndpoints.push({
          endpointId: ep.id,
          method: ep.method,
          path: ep.path,
          controller: resolveControllerName(ep),
          scenarioId: tel.blockerScenarioId,
          statusCode: tel.blockerStatusCode,
          reason: tel.blockerReason || 'Failed live verification',
        });
      }
    }

    // 4. Synthesize Screens, Models, Actions & Forms per Controller
    for (const ctrl of sortedControllers) {
      const slug = toSlug(ctrl.name);
      const ctrlEps = ctrl.endpoints;

      const getListEps = ctrlEps.filter((e) => e.method === 'GET' && !hasPathParam(e.path));
      const getDetailEps = ctrlEps.filter((e) => e.method === 'GET' && hasPathParam(e.path));
      const mutationEps = ctrlEps.filter((e) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(e.method));

      // Extract DataModel from primary GET list or detail endpoint
      const modelSourceEp = getListEps[0] || getDetailEps[0] || ctrlEps[0];
      if (modelSourceEp) {
        const tel = telemetryMap.get(modelSourceEp.id);
        const extracted =
          tel?.sample2xxBody !== undefined
            ? extractResponseBindings(tel.sample2xxBody, modelSourceEp.id)
            : extractFallbackSchemaBindings(modelSourceEp.responseSchema, modelSourceEp.id);

        if (extracted.modelFields.length > 0) {
          const code = StackCodeGenerator.generateModelCode(ctrl.name, extracted.modelFields);
          dataModels.push({
            name: ctrl.name,
            controller: ctrl.name,
            sourceEndpointId: modelSourceEp.id,
            fields: extracted.modelFields,
            ...code,
          });
        }
      }

      const buildActionsForEndpoints = (eps: Endpoint[], contextScreenType: 'list' | 'detail' | 'auth' | 'create_edit'): FrontendActionButton[] => {
        return eps.map((ep) => {
          const tel = telemetryMap.get(ep.id)!;
          const labels = deriveActionLabel(ep.method, ep.path);
          const isDelete = ep.method === 'DELETE';
          const isCreate = ep.method === 'POST' && !hasPathParam(ep.path);
          const bodyFields = ['POST', 'PUT', 'PATCH'].includes(ep.method)
            ? buildFormFields(ep, ['body'])
            : undefined;

          let postAction: FrontendActionButton['postAction'] = 'refetch';
          if (contextScreenType === 'auth') {
            postAction = /logout|revoke/i.test(ep.path) ? 'clear_session' : 'store_token';
          } else if (isDelete && contextScreenType === 'detail') {
            postAction = 'navigate_list';
          } else if (isCreate && getDetailEps.length > 0) {
            postAction = 'navigate_detail';
          }

          return {
            id: `act_${ep.id}`,
            label: labels.en,
            labelAr: labels.ar,
            intent: isDelete ? 'danger' : isCreate || contextScreenType === 'auth' ? 'primary' : 'secondary',
            triggerType: bodyFields && bodyFields.length > 0 && contextScreenType !== 'auth' ? 'modal' : isDelete ? 'inline' : 'submit',
            requiresConfirm: isDelete || /cancel|deactivate|revoke|reject/i.test(ep.path),
            confirmMessage: isDelete ? `Are you sure you want to delete this ${ctrl.name} item?` : undefined,
            endpointId: ep.id,
            method: ep.method,
            path: ep.path,
            allowedPersonas: Array.from(tel.allowedPersonas),
            forbiddenPersonas: Array.from(tel.forbiddenPersonas),
            formFields: bodyFields,
            postAction,
            readiness: tel.readiness,
            blockerReason: tel.blockerReason,
          };
        });
      };

      const buildStepsForScreen = (s: {
        screenType: string;
        loadEndpoints: FrontendScreenLoadEndpoint[];
        uiSections: FrontendScreenSection[];
        actions: FrontendActionButton[];
        forms: FrontendScreenForm[];
        blockers: FrontendScreenBlocker[];
        performanceHints: string[];
      }) => {
        const steps: FrontendScreen['buildSteps'] = [];
        const totalBindings = s.uiSections.reduce((acc, sec) => acc + sec.bindings.length, 0);
        const totalLookups = s.forms.reduce((acc, f) => acc + f.fields.filter((fld) => fld.lookupEndpoint).length, 0);
        const readyActions = s.actions.filter((a) => a.readiness !== 'blocked').length;

        if (s.loadEndpoints.length > 0) {
          const firstLoad = s.loadEndpoints[0];
          steps.push({
            step: steps.length + 1,
            title: 'Fetch & Render Initial Data',
            titleAr: 'جلب البيانات وعرضها عند فتح الشاشة',
            detail:
              totalBindings > 0
                ? `Call ${firstLoad.method} ${firstLoad.path} on mount and bind ${totalBindings} verified fields.`
                : `Call ${firstLoad.method} ${firstLoad.path} on mount and bind the returned response payload.`,
            detailAr:
              totalBindings > 0
                ? `استدعِ ${firstLoad.method} ${firstLoad.path} عند فتح الصفحة واربط ${totalBindings} حقل مؤكد في الواجهة.`
                : `استدعِ ${firstLoad.method} ${firstLoad.path} عند فتح الصفحة واعرض البيانات الراجعة في الواجهة.`,
          });
        }
        if (s.actions.length > 0) {
          steps.push({
            step: steps.length + 1,
            title: 'Wire Screen Buttons & Role Guards',
            titleAr: 'ربط الأزرار وصلاحيات المستخدمين',
            detail: `Render ${s.actions.length} action button(s) (${readyActions} verified ready); enforce confirmation dialogs on destructive actions.`,
            detailAr: `اعرض ${s.actions.length} زر/إجراء (${readyActions} جاهز ومفحوص) مع نافذة تأكيد لعمليات الحذف والإلغاء.`,
          });
        }
        if (s.forms.length > 0) {
          steps.push({
            step: steps.length + 1,
            title: 'Build Forms, Validations & Dropdowns',
            titleAr: 'بناء النماذج والتحقق والقوائم المنسدلة',
            detail: `Attach ${s.forms.length} form(s) with client-side validation rules${totalLookups > 0 ? ` and ${totalLookups} FK dropdown lookup(s)` : ''}.`,
            detailAr: `اربط ${s.forms.length} نموذج بقواعد التحقق الحقيقية${totalLookups > 0 ? ` مع تعبئة ${totalLookups} قائمة منسدلة من الـ API` : ''}.`,
          });
        }
        if (s.blockers.length > 0 || s.performanceHints.length > 0) {
          steps.push({
            step: steps.length + 1,
            title: s.blockers.length > 0 ? 'Handle Backend Blockers Safely' : 'Apply Loading & UX Polish',
            titleAr: s.blockers.length > 0 ? 'تجنب المسارات المتعطلة في الباك إند' : 'تحسين الأداء وحالات التحميل',
            detail:
              s.blockers.length > 0
                ? `${s.blockers.length} endpoint(s) failed live tests — keep those buttons disabled or flagged until backend fixes land.`
                : s.performanceHints[0],
            detailAr:
              s.blockers.length > 0
                ? `يوجد ${s.blockers.length} مسار معطّل في الباك إند — اترك أزرارها معطلة مؤقتاً حتى تتصلح.`
                : 'أضف Skeleton للتحميل وتأخير البحث (Debounce 300ms).',
          });
        }
        return steps;
      };

      const buildBlockers = (eps: Endpoint[]): FrontendScreenBlocker[] => {
        const list: FrontendScreenBlocker[] = [];
        for (const ep of eps) {
          const tel = telemetryMap.get(ep.id)!;
          if (tel.readiness === 'blocked') {
            list.push({
              endpointId: ep.id,
              method: ep.method,
              path: ep.path,
              scenarioId: tel.blockerScenarioId,
              statusCode: tel.blockerStatusCode,
              reason: tel.blockerReason || 'Endpoint failed live verification',
            });
          }
        }
        return list;
      };

      const computeScreenReadiness = (eps: Endpoint[]): EndpointReadiness => {
        const statuses = eps.map((e) => telemetryMap.get(e.id)?.readiness || 'untested');
        if (statuses.some((s) => s === 'blocked')) return 'blocked';
        if (statuses.some((s) => s === 'degraded')) return 'degraded';
        if (statuses.some((s) => s === 'verified')) return 'verified';
        if (statuses.some((s) => s === 'auth_verified')) return 'auth_verified';
        return 'untested';
      };

      const collectErrorsAndPerf = (eps: Endpoint[]) => {
        const errMap = new Map<number, FrontendErrorCase>();
        const perfHints = new Set<string>();
        const personas = new Set<string>();

        for (const ep of eps) {
          const tel = telemetryMap.get(ep.id)!;
          for (const err of tel.errorSamples) {
            if (!errMap.has(err.statusCode)) errMap.set(err.statusCode, err);
          }
          for (const p of tel.allowedPersonas) personas.add(p);
          if (tel.p95Ms !== undefined && tel.p95Ms > sloThresholdMs) {
            perfHints.add(
              `${ep.method} ${ep.path} P95 latency is ${tel.p95Ms}ms (exceeds ${sloThresholdMs}ms SLO) — render skeleton placeholders and debounce search/filter inputs.`
            );
          }
        }
        return {
          errors: Array.from(errMap.values()),
          performanceHints: Array.from(perfHints),
          allowedPersonas: Array.from(personas),
        };
      };

      if (isAuthController(ctrl.name, ctrlEps)) {
        const authScreenId = `scr_${slug}_auth`;
        const { errors, performanceHints, allowedPersonas } = collectErrorsAndPerf(ctrlEps);
        const forms: FrontendScreenForm[] = ctrlEps
          .filter((e) => ['POST', 'PUT', 'PATCH'].includes(e.method))
          .map((ep) => ({
            id: `frm_${ep.id}`,
            title: deriveActionLabel(ep.method, ep.path).en,
            mode: 'auth' as const,
            endpointId: ep.id,
            method: ep.method,
            path: ep.path,
            readiness: telemetryMap.get(ep.id)!.readiness,
            fields: buildFormFields(ep, ['body']),
            submitLabel: deriveActionLabel(ep.method, ep.path).en,
          }));

        for (const ep of ctrlEps) endpointToScreenId.set(ep.id, authScreenId);

        const authLoads = getListEps.concat(getDetailEps).map((ep) => ({
          endpointId: ep.id,
          method: ep.method,
          path: ep.path,
          queryParams: buildFormFields(ep, ['query']),
          readiness: telemetryMap.get(ep.id)!.readiness,
          p95Ms: telemetryMap.get(ep.id)!.p95Ms,
          sampleResponse: telemetryMap.get(ep.id)!.sample2xxBody,
        }));
        const authActions = buildActionsForEndpoints(mutationEps, 'auth');
        const authBlockers = buildBlockers(ctrlEps);

        const screen: FrontendScreen = {
          id: authScreenId,
          controller: ctrl.name,
          controllerPrecedence: ctrl.precedence.rank,
          title: `${ctrl.name} & Session`,
          titleAr: 'تسجيل الدخول وإدارة الجلسة',
          routePath: '/auth/login',
          screenType: 'auth',
          uxPattern: 'auth-card',
          description: 'Authentication, token acquisition, and session lifecycle screens.',
          descriptionAr: 'شاشات تسجيل الدخول، إنشاء الحساب، وتحديث التوكن وإدارة الجلسة.',
          readiness: computeScreenReadiness(ctrlEps),
          allowedPersonas,
          loadEndpoints: authLoads,
          uiSections: [],
          forms,
          actions: authActions,
          states: {
            loading: 'Disable submit button and display inline spinner inside primary CTA.',
            empty: 'Render clean centered auth card with email/username & password fields.',
            errors,
          },
          performanceHints,
          blockers: authBlockers,
          buildSteps: buildStepsForScreen({
            screenType: 'auth',
            loadEndpoints: authLoads,
            uiSections: [],
            actions: authActions,
            forms,
            blockers: authBlockers,
            performanceHints,
          }),
        };
        screen.stackSnippet = StackCodeGenerator.generateScreenSnippet(screen, dataModels, targetStack, project.baseUrl);
        screens.push(screen);
        continue;
      }

      // List screen (if any collection GET exists, or fallback when controller only has POST/PUT)
      if (getListEps.length > 0) {
        const listScreenId = `scr_${slug}_list`;
        const listScopeEps = [...getListEps, ...mutationEps.filter((e) => !hasPathParam(e.path) || e.method === 'DELETE')];
        const { errors, performanceHints, allowedPersonas } = collectErrorsAndPerf(listScopeEps);

        const loadEndpoints: FrontendScreenLoadEndpoint[] = getListEps.map((ep) => ({
          endpointId: ep.id,
          method: ep.method,
          path: ep.path,
          queryParams: buildFormFields(ep, ['query']),
          readiness: telemetryMap.get(ep.id)!.readiness,
          p95Ms: telemetryMap.get(ep.id)!.p95Ms,
          sampleResponse: telemetryMap.get(ep.id)!.sample2xxBody,
        }));

        const uiSections: FrontendScreenSection[] = getListEps
          .map((ep) => {
            const tel = telemetryMap.get(ep.id)!;
            const extracted =
              tel.sample2xxBody !== undefined
                ? extractResponseBindings(tel.sample2xxBody, ep.id)
                : extractFallbackSchemaBindings(ep.responseSchema, ep.id);
            return {
              title: ep.summary || `${ctrl.name} Records`,
              layout: 'table' as const,
              bindings: extracted.bindings,
            };
          })
          .filter((s) => s.bindings.length > 0);

        const forms: FrontendScreenForm[] = mutationEps
          .filter((e) => e.method === 'POST' && !hasPathParam(e.path))
          .map((ep) => ({
            id: `frm_${ep.id}`,
            title: deriveActionLabel(ep.method, ep.path).en,
            mode: 'create' as const,
            endpointId: ep.id,
            method: ep.method,
            path: ep.path,
            readiness: telemetryMap.get(ep.id)!.readiness,
            fields: buildFormFields(ep, ['body']),
            submitLabel: deriveActionLabel(ep.method, ep.path).en,
          }));

        if (loadEndpoints.some((l) => l.queryParams.length > 0)) {
          performanceHints.push('Use URL query params + debounced search (300ms) for server-side filtering and pagination.');
        }

        for (const ep of getListEps) endpointToScreenId.set(ep.id, listScreenId);

        const listActions = buildActionsForEndpoints(mutationEps, 'list');
        const listBlockers = buildBlockers(listScopeEps);

        const screen: FrontendScreen = {
          id: listScreenId,
          controller: ctrl.name,
          controllerPrecedence: ctrl.precedence.rank,
          title: `${ctrl.name} Management`,
          titleAr: `إدارة ${localizeControllerAr(ctrl.name)}`,
          routePath: `/${slug}`,
          screenType: 'list',
          uxPattern: 'table',
          description: `Primary list, filter, and CRUD entry screen for ${ctrl.name}.`,
          descriptionAr: `الشاشة الرئيسية لعرض وبحث وإدارة سجلات ${localizeControllerAr(ctrl.name)} مع أزرار الإضافة والتعديل والحذف.`,
          readiness: computeScreenReadiness(listScopeEps),
          allowedPersonas,
          loadEndpoints,
          uiSections,
          forms,
          actions: listActions,
          states: {
            loading: 'Show table skeleton rows matching column count.',
            empty: `No ${ctrl.name} records found — show empty illustration with primary Create button.`,
            errors,
          },
          performanceHints,
          blockers: listBlockers,
          buildSteps: buildStepsForScreen({
            screenType: 'list',
            loadEndpoints,
            uiSections,
            actions: listActions,
            forms,
            blockers: listBlockers,
            performanceHints,
          }),
        };
        screen.stackSnippet = StackCodeGenerator.generateScreenSnippet(screen, dataModels, targetStack, project.baseUrl);
        screens.push(screen);
      }

      // Detail screen (if item GET /:id exists)
      if (getDetailEps.length > 0) {
        const detailScreenId = `scr_${slug}_detail`;
        const itemMutations = mutationEps.filter((e) => hasPathParam(e.path));
        const detailScopeEps = [...getDetailEps, ...itemMutations];
        const { errors, performanceHints, allowedPersonas } = collectErrorsAndPerf(detailScopeEps);

        const uiSections: FrontendScreenSection[] = getDetailEps
          .map((ep) => {
            const tel = telemetryMap.get(ep.id)!;
            const extracted =
              tel.sample2xxBody !== undefined
                ? extractResponseBindings(tel.sample2xxBody, ep.id)
                : extractFallbackSchemaBindings(ep.responseSchema, ep.id);
            return {
              title: ep.summary || `${ctrl.name} Details`,
              layout: 'key-value' as const,
              bindings: extracted.bindings,
            };
          })
          .filter((s) => s.bindings.length > 0);

        const forms: FrontendScreenForm[] = itemMutations
          .filter((e) => e.method === 'PUT' || e.method === 'PATCH')
          .map((ep) => ({
            id: `frm_${ep.id}`,
            title: `Edit ${ctrl.name}`,
            mode: 'edit' as const,
            endpointId: ep.id,
            method: ep.method,
            path: ep.path,
            readiness: telemetryMap.get(ep.id)!.readiness,
            fields: buildFormFields(ep, ['body']),
            submitLabel: 'Save Changes',
          }));

        for (const ep of getDetailEps) endpointToScreenId.set(ep.id, detailScreenId);

        const detailLoads = getDetailEps.map((ep) => ({
          endpointId: ep.id,
          method: ep.method,
          path: ep.path,
          queryParams: buildFormFields(ep, ['path', 'query']),
          readiness: telemetryMap.get(ep.id)!.readiness,
          p95Ms: telemetryMap.get(ep.id)!.p95Ms,
          sampleResponse: telemetryMap.get(ep.id)!.sample2xxBody,
        }));
        const detailActions = buildActionsForEndpoints(itemMutations, 'detail');
        const detailBlockers = buildBlockers(detailScopeEps);

        const screen: FrontendScreen = {
          id: detailScreenId,
          controller: ctrl.name,
          controllerPrecedence: ctrl.precedence.rank,
          title: `${ctrl.name} Details`,
          titleAr: `تفاصيل ${localizeControllerAr(ctrl.name)}`,
          routePath: `/${slug}/:id`,
          screenType: 'detail',
          uxPattern: 'master-detail',
          description: `Single-record view, edit form, and item-level actions for ${ctrl.name}.`,
          descriptionAr: `شاشة عرض تفاصيل سجل ${localizeControllerAr(ctrl.name)} مع نموذج التعديل والإجراءات الخاصة بالعنصر.`,
          readiness: computeScreenReadiness(detailScopeEps),
          allowedPersonas,
          loadEndpoints: detailLoads,
          uiSections,
          forms,
          actions: detailActions,
          states: {
            loading: 'Render detail header & field group skeletons.',
            empty: `${ctrl.name} record not found (404) — render back-to-list button.`,
            errors,
          },
          performanceHints,
          blockers: detailBlockers,
          buildSteps: buildStepsForScreen({
            screenType: 'detail',
            loadEndpoints: detailLoads,
            uiSections,
            actions: detailActions,
            forms,
            blockers: detailBlockers,
            performanceHints,
          }),
        };
        screen.stackSnippet = StackCodeGenerator.generateScreenSnippet(screen, dataModels, targetStack, project.baseUrl);
        screens.push(screen);
      }

      // Action/Create screen if controller has mutations but NO GET endpoints at all
      if (getListEps.length === 0 && getDetailEps.length === 0 && mutationEps.length > 0) {
        const formScreenId = `scr_${slug}_action`;
        const { errors, performanceHints, allowedPersonas } = collectErrorsAndPerf(mutationEps);
        const forms: FrontendScreenForm[] = mutationEps
          .filter((e) => ['POST', 'PUT', 'PATCH'].includes(e.method))
          .map((ep) => ({
            id: `frm_${ep.id}`,
            title: deriveActionLabel(ep.method, ep.path).en,
            mode: ep.method === 'POST' ? ('create' as const) : ('edit' as const),
            endpointId: ep.id,
            method: ep.method,
            path: ep.path,
            readiness: telemetryMap.get(ep.id)!.readiness,
            fields: buildFormFields(ep, ['body']),
            submitLabel: deriveActionLabel(ep.method, ep.path).en,
          }));

        for (const ep of mutationEps) endpointToScreenId.set(ep.id, formScreenId);

        const formActions = buildActionsForEndpoints(mutationEps, 'create_edit');
        const formBlockers = buildBlockers(mutationEps);

        const screen: FrontendScreen = {
          id: formScreenId,
          controller: ctrl.name,
          controllerPrecedence: ctrl.precedence.rank,
          title: `${ctrl.name} Action`,
          titleAr: `نموذج ${localizeControllerAr(ctrl.name)}`,
          routePath: `/${slug}`,
          screenType: 'create_edit',
          uxPattern: 'form',
          description: `Action & submission form for ${ctrl.name}.`,
          descriptionAr: `نموذج إدخال وإرسال طلبات ${localizeControllerAr(ctrl.name)} مباشرة.`,
          readiness: computeScreenReadiness(mutationEps),
          allowedPersonas,
          loadEndpoints: [],
          uiSections: [],
          forms,
          actions: formActions,
          states: {
            loading: 'Disable form inputs and show submitting indicator.',
            empty: `Fill required fields and submit to execute ${ctrl.name}.`,
            errors,
          },
          performanceHints,
          blockers: formBlockers,
          buildSteps: buildStepsForScreen({
            screenType: 'create_edit',
            loadEndpoints: [],
            uiSections: [],
            actions: formActions,
            forms,
            blockers: formBlockers,
            performanceHints,
          }),
        };
        screen.stackSnippet = StackCodeGenerator.generateScreenSnippet(screen, dataModels, targetStack, project.baseUrl);
        screens.push(screen);
      }
    }

    // 5. Build User Flows + Mermaid diagrams
    const endpointMap = new Map(endpoints.map((e) => [e.id, e]));
    const userFlows: FrontendUserFlow[] = flows.map((flow) => {
      const steps = [...(flow.steps || [])].sort((a, b) => a.order - b.order);
      const mermaidLines = ['flowchart LR'];
      const mappedSteps = steps.map((step, idx) => {
        const ep = endpointMap.get(step.endpointId);
        const method = ep?.method || 'GET';
        const epPath = (step as any).pathOverride || ep?.path || '/';
        const screenId = endpointToScreenId.get(step.endpointId);
        const tel = telemetryMap.get(step.endpointId);
        const nodeId = `S${idx + 1}`;
        const label = escapeMermaidText(`${step.order}. ${step.action || `${method} ${epPath}`}`);
        mermaidLines.push(`  ${nodeId}["${label}"]`);
        if (idx > 0) {
          mermaidLines.push(`  S${idx} --> ${nodeId}`);
        }
        return {
          order: step.order,
          screenId,
          action: step.action,
          method,
          path: epPath,
          endpointId: step.endpointId,
          persona: (step as any).persona ?? undefined,
          inputMapping: step.inputMapping,
          outputCapture: step.outputCapture,
          passed: tel ? tel.readiness === 'verified' || tel.readiness === 'degraded' : undefined,
        };
      });

      return {
        id: flow.id,
        name: flow.name,
        description: flow.description ?? undefined,
        mermaidDiagram: mermaidLines.join('\n'),
        steps: mappedSteps,
      };
    });

    // 6. Auth & Persona summary
    const authEps = endpoints.filter((e) => /\/(auth|login|signin|register|signup|refresh)\b/i.test(e.path));
    const findAuthEp = (re: RegExp) => {
      const ep = authEps.find((e) => re.test(e.path));
      return ep ? { endpointId: ep.id, method: ep.method, path: ep.path } : undefined;
    };

    const personaNames = new Set<string>();
    for (const p of project.config?.personas || []) {
      personaNames.add(p.key || p.name);
    }
    for (const tel of telemetryMap.values()) {
      for (const p of tel.allowedPersonas) personaNames.add(p);
      for (const p of tel.forbiddenPersonas) personaNames.add(p);
    }

    const personasSummary = Array.from(personaNames).map((name) => {
      const cfgPersona = project.config?.personas?.find((p) => p.key === name || p.name === name);
      let accessibleEndpoints = 0;
      let deniedEndpoints = 0;
      for (const tel of telemetryMap.values()) {
        if (tel.allowedPersonas.has(name)) accessibleEndpoints++;
        if (tel.forbiddenPersonas.has(name)) deniedEndpoints++;
      }
      return {
        name,
        description: cfgPersona?.description,
        accessibleEndpoints,
        deniedEndpoints,
      };
    });

    // 7. Navigation tree
    const navMap = new Map<string, FrontendGuideNavigationGroup>();
    for (const s of screens) {
      let grp = navMap.get(s.controller);
      if (!grp) {
        grp = { controller: s.controller, precedence: s.controllerPrecedence, screens: [] };
        navMap.set(s.controller, grp);
      }
      grp.screens.push({
        id: s.id,
        title: s.title,
        titleAr: s.titleAr,
        routePath: s.routePath,
        screenType: s.screenType,
        readiness: s.readiness,
      });
    }

    const verifiedEndpoints = Array.from(telemetryMap.values()).filter((t) => t.readiness === 'verified').length;
    const authVerifiedEndpoints = Array.from(telemetryMap.values()).filter((t) => t.readiness === 'auth_verified').length;
    const degradedEndpoints = Array.from(telemetryMap.values()).filter((t) => t.readiness === 'degraded').length;
    const untestedEndpoints = Array.from(telemetryMap.values()).filter((t) => t.readiness === 'untested').length;

    const guide: FrontendGuide = {
      id: createId('fguide'),
      schemaVersion: '1.0',
      projectId: project.id,
      runId: run?.id ?? null,
      projectName: project.name,
      baseUrl: project.baseUrl,
      targetStack,
      generationMode: 'deterministic',
      language,
      generatedAt: new Date().toISOString(),
      summary: {
        totalScreens: screens.length,
        totalEndpoints: endpoints.length,
        verifiedEndpoints,
        authVerifiedEndpoints,
        degradedEndpoints,
        blockedEndpoints: blockedEndpoints.length,
        untestedEndpoints,
        totalActions: screens.reduce((acc, s) => acc + s.actions.length, 0),
        totalForms: screens.reduce((acc, s) => acc + s.forms.length, 0),
        totalFlows: userFlows.length,
        healthScore: run?.healthScore ?? project.lastHealthScore ?? null,
      },
      authArchitecture: {
        type: project.authConfig?.type || 'bearer',
        loginEndpoint: findAuthEp(/\/(login|signin|token)\b/i),
        registerEndpoint: findAuthEp(/\/(register|signup)\b/i),
        refreshEndpoint: findAuthEp(/\/refresh/i),
        tokenStorageHint:
          targetStack === 'flutter'
            ? 'Store access/refresh tokens in flutter_secure_storage and attach via Dio Interceptor.'
            : 'Attach Bearer token via API client interceptor; clear state & redirect to /auth/login on HTTP 401.',
        personas: personasSummary,
      },
      globalErrorContract: Array.from(globalErrorsMap.values()).sort((a, b) => a.statusCode - b.statusCode),
      navigation: Array.from(navMap.values()).sort((a, b) => a.precedence - b.precedence),
      screens,
      userFlows,
      blockedEndpoints,
      dataModels,
      aiCodingPrompt: '',
    };

    guide.aiCodingPrompt = FrontendGuideBuilder.buildAiCodingPrompt(guide);
    return guide;
  }

  /**
   * Build a grounded, zero-hallucination prompt that any frontend coding agent can use
   * to scaffold the UI directly from verified endpoints and models.
   */
  static buildAiCodingPrompt(guide: FrontendGuide): string {
    return generateAiCodingPrompt(guide);
  }
}
