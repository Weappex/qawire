import {
  TestScenario,
  extractFieldsFromSampleBody,
  extractJsonPath,
  type FieldTypeAssertion,
} from '@qawire/shared';
import {
  extractEntityFromEndpointPath,
  normalizeEntityKey,
} from '../engine/state-machine.js';
import { SafeExpressionEvaluator } from '../engine/expression-evaluator.js';

export interface RefineFinding {
  scenarioId: string;
  scenarioName: string;
  type:
    | 'uniqueness'
    | 'missing_fields'
    | 'domain_rule'
    | 'dependency'
    | 'lenient_api'
    | 'auth_chain'
    | 'assertion_path'
    | 'learned_schema'
    | 'llm_adaptive';
  description: string;
  fieldUpdates: Array<{ fieldName: string; isUnique?: boolean; required?: boolean }>;
  payloadUpdates?: Record<string, any>;
  expectedUpdates?: Record<string, any>;
  pathUpdates?: string;
  dependsOnUpdates?: string[];
}

export interface RefineResult {
  runId: string;
  totalFailuresAnalyzed: number;
  scenariosRefined: number;
  schemasLearned?: number;
  fieldsUpdated: number;
  findings: RefineFinding[];
}

/**
 * Parse RFC 9110 / ASP.NET ProblemDetails dotted and indexed keys.
 * e.g. "Steps[0].SimulatedRole" -> ["Steps", 0, "SimulatedRole"]
 *      "$.Items[2].Product.Sku" -> ["Items", 2, "Product", "Sku"]
 */
export function parseProblemDetailsPath(errField: string): Array<string | number> {
  const cleaned = String(errField || '').replace(/^\$\.?/, '').trim();
  if (!cleaned) return [];
  const segments: Array<string | number> = [];
  const re = /([^.[\]]+)|\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(cleaned)) !== null) {
    if (match[1] !== undefined) {
      segments.push(match[1].trim());
    } else if (match[2] !== undefined) {
      segments.push(Number(match[2]));
    }
  }
  return segments;
}

function toCamelCaseKey(key: string): string {
  if (!key) return key;
  return key.charAt(0).toLowerCase() + key.slice(1);
}

function findKeyCaseInsensitive(obj: Record<string, any>, targetKey: string): string {
  if (Object.prototype.hasOwnProperty.call(obj, targetKey)) return targetKey;
  const lower = targetKey.toLowerCase();
  const matched = Object.keys(obj).find((k) => k.toLowerCase() === lower);
  return matched ?? toCamelCaseKey(targetKey);
}

function setNestedFieldCaseAware(
  root: Record<string, any>,
  segments: Array<string | number>,
  value: any
): void {
  if (segments.length === 0) return;
  let current: any = root;

  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i];
    const nextSeg = segments[i + 1];

    if (typeof seg === 'string') {
      const resolvedKey = findKeyCaseInsensitive(current, seg);
      if (typeof nextSeg === 'number') {
        if (!Array.isArray(current[resolvedKey])) {
          current[resolvedKey] = [];
        } else {
          current[resolvedKey] = [...current[resolvedKey]];
        }
      } else if (!current[resolvedKey] || typeof current[resolvedKey] !== 'object' || Array.isArray(current[resolvedKey])) {
        current[resolvedKey] = {};
      } else {
        current[resolvedKey] = { ...current[resolvedKey] };
      }
      current = current[resolvedKey];
    } else if (Array.isArray(current)) {
      if (!current[seg] || typeof current[seg] !== 'object' || Array.isArray(current[seg])) {
        current[seg] = typeof nextSeg === 'number' ? [] : {};
      } else {
        current[seg] = Array.isArray(current[seg]) ? [...current[seg]] : { ...current[seg] };
      }
      current = current[seg];
    }
  }

  const last = segments[segments.length - 1];
  if (typeof last === 'string' && current && typeof current === 'object' && !Array.isArray(current)) {
    const resolvedKey = findKeyCaseInsensitive(current, last);
    current[resolvedKey] = value;
  } else if (typeof last === 'number' && Array.isArray(current)) {
    current[last] = value;
  }
}

export class RefineAgent {
  /**
   * Analyzes failed test results from a run and produces self-healing patches
   * for scenarios, payloads, and field validation constraints.
   */
  refine(
    runId: string,
    failedResults: Array<{
      scenarioId: string;
      status: string;
      responseData: any;
      requestData: any;
      errorData?: any;
      assertionsData?: any;
    }>,
    scenarios: TestScenario[],
    projectEndpoints: any[] = [],
    passedResults: Array<{
      scenarioId: string;
      status: string;
      responseData: any;
      requestData?: any;
    }> = [],
    options?: { includeBusinessFlows?: boolean }
  ): {
    updatedScenarios: TestScenario[];
    result: RefineResult;
  } {
    const findings: RefineFinding[] = [];
    const updatedScenariosMap = new Map<string, TestScenario>();
    const failedPatchedIds = new Set<string>();
    const schemasLearnedIds = new Set<string>();
    let totalFieldsUpdated = 0;

    // Index scenarios by ID
    const scenarioMap = new Map<string, TestScenario>();
    scenarios.forEach((s) => scenarioMap.set(s.id, { ...s }));

    // Helper: find user registration scenario
    const registerScenario = scenarios.find(
      (s) =>
        s.request.method === 'POST' &&
        (s.request.path.includes('/auth/register') ||
          s.request.path.includes('/identity/register') ||
          (s.request.path.endsWith('/users') && !s.request.path.includes('student')))
    );

    // Helper: find entity creation scenario with domain awareness and auto-configure creator
    const findCreationScenario = (resourceWord: string): TestScenario | undefined => {
      const rw = resourceWord.toLowerCase();
      let direct: TestScenario | undefined;

      if (rw === 'student') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.includes('/students/register'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            STUDENT_ID: '$.id || $.data.id',
            LAST_STUDENT_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          const b = { ...(mod.request.body || {}) };
          b.initialSectionId = '{{state:SECTION_ID}}';
          b.guardianPrimaryPhone = '+15550101234';
          b.admissionNumber = 'adm_{{$random}}';
          b.nationalId = 'nid_{{$random}}';
          b.guardianNationalId = 'gnid_{{$random}}';
          b.guardianEmail = 'guardian_{{$random}}@school.test';
          b.address = "Springfield, US";
          b.dateOfBirth = '2014-05-15T00:00:00Z';
          b.fullNameArabic = 'Alex Rivera';
          b.fullNameEnglish = 'Alex Rivera';
          b.guardianFullNameArabic = 'Jordan Rivera';
          b.guardianFullNameEnglish = 'Jordan Rivera';
          b.hasChronicConditions = false;
          mod.request.body = b;

          const secCreator = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/sections'));
          if (secCreator && secCreator.id !== mod.id) {
            mod.dependsOn = Array.from(new Set([...(mod.dependsOn || []), secCreator.id]));
          }
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'section') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/sections'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            SECTION_ID: '$.id || $.data.id',
            LAST_SECTION_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          const b = { ...(mod.request.body || {}) };
          b.academicYearId = '{{state:ACADEMIC_YEAR_ID}}';
          b.gradeId = '{{state:GRADE_ID}}';
          b.name = 'Section {{$random}}';
          b.maxCapacity = 30;
          b.gender = 1;
          mod.request.body = b;

          const yrCreator = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/years'));
          const grdCreator = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/grades'));
          const deps = [...(mod.dependsOn || [])];
          if (yrCreator) deps.push(yrCreator.id);
          if (grdCreator) deps.push(grdCreator.id);
          mod.dependsOn = Array.from(new Set(deps));
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'grade') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/grades'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            GRADE_ID: '$.id || $.data.id',
            LAST_GRADE_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          const b = { ...(mod.request.body || {}) };
          b.educationalStageId = '{{state:STAGE_ID}}';
          b.code = 'G{{$random}}';
          mod.request.body = b;

          const stgCreator = scenarios.find(
            (s) => s.request.method === 'POST' && (s.request.path.endsWith('/stages') || s.request.path.endsWith('/educational-stages'))
          );
          if (stgCreator) {
            mod.dependsOn = Array.from(new Set([...(mod.dependsOn || []), stgCreator.id]));
          }
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'year') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/years'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            ACADEMIC_YEAR_ID: '$.id || $.data.id',
            LAST_YEAR_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'stage') {
        direct = scenarios.find(
          (s) => s.request.method === 'POST' && (s.request.path.endsWith('/stages') || s.request.path.endsWith('/educational-stages'))
        );
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            STAGE_ID: '$.id || $.data.id',
            LAST_STAGE_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'event') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/events'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            EVENT_ID: '$.id || $.data.id',
            LAST_EVENT_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'department') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/departments'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            DEPARTMENT_ID: '$.id || $.data.id',
            LAST_DEPARTMENT_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'room') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/rooms'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            ROOM_ID: '$.id || $.data.id',
            LAST_ROOM_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'designation') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.includes('/designations'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            DESIGNATION_ID: '$.id || $.data.id',
            LAST_DESIGNATION_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          const b = { ...(mod.request.body || {}) };
          b.departmentId = '{{state:DEPARTMENT_ID}}';
          b.code = 'DES_{{$random}}';
          mod.request.body = b;
          const deptCreator = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/departments'));
          if (deptCreator) {
            mod.dependsOn = Array.from(new Set([...(mod.dependsOn || []), deptCreator.id]));
          }
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'staff' || rw === 'teacher' || rw === 'employee' || rw === 'auditor') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.includes('/staff/register'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            STAFF_ID: '$.id || $.data.id',
            LAST_STAFF_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          const b = { ...(mod.request.body || {}) };
          b.departmentId = '{{state:DEPARTMENT_ID}}';
          b.designationId = '{{state:DESIGNATION_ID}}';
          b.employeeNumber = 'EMP_{{$random}}';
          b.nationalId = 'nid_{{$random}}';
          b.email = 'staff_{{$random}}@school.test';
          b.primaryPhone = '+15550101234';
          b.joiningDate = '2026-09-01T00:00:00Z';
          b.dateOfBirth = '1990-01-01T00:00:00Z';
          mod.request.body = b;
          const desCreator = scenarios.find((s) => s.request.method === 'POST' && s.request.path.includes('/designations'));
          const deptCreator = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/departments'));
          const deps = [...(mod.dependsOn || [])];
          if (deptCreator) deps.push(deptCreator.id);
          if (desCreator) deps.push(desCreator.id);
          mod.dependsOn = Array.from(new Set(deps));
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      } else if (rw === 'subject') {
        direct = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/subjects'));
        if (direct) {
          const mod = { ...direct };
          mod.producesState = {
            ...(mod.producesState || {}),
            SUBJECT_ID: '$.id || $.data.id',
            LAST_SUBJECT_ID: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          const b = { ...(mod.request.body || {}) };
          b.gradeId = '{{state:GRADE_ID}}';
          mod.request.body = b;
          const grdCreator = scenarios.find((s) => s.request.method === 'POST' && s.request.path.endsWith('/grades'));
          if (grdCreator) {
            mod.dependsOn = Array.from(new Set([...(mod.dependsOn || []), grdCreator.id]));
          }
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
      }

      // Fallback: search general creation endpoints using canonical entity matching
      const targetEntityKey = normalizeEntityKey(rw);
      if (targetEntityKey) {
        const canonicalCreate = scenarios.find((s) => {
          if (s.category !== 'happy') return false;
          const info = extractEntityFromEndpointPath(s.request.path, s.request.method);
          return info.entityKey === targetEntityKey && info.operationKind === 'create';
        });
        if (canonicalCreate) {
          const mod = { ...canonicalCreate };
          mod.producesState = {
            ...(mod.producesState || {}),
            [`ENTITY_${targetEntityKey}_ID`]: '$.id || $.data.id',
            [`${targetEntityKey}_ID`]: '$.id || $.data.id',
            LAST_ID: '$.id || $.data.id',
          };
          if (mod.request.body && typeof mod.request.body === 'object' && 'id' in mod.request.body) {
            mod.request.body = { ...mod.request.body, id: '{{$uuid}}' };
          }
          updatedScenariosMap.set(mod.id, mod);
          return mod;
        }
        const canonicalList = scenarios.find((s) => {
          if (s.category !== 'happy') return false;
          const info = extractEntityFromEndpointPath(s.request.path, s.request.method);
          return info.entityKey === targetEntityKey && info.operationKind === 'list';
        });
        if (canonicalList) {
          return canonicalList;
        }
      }

      return scenarios.find(
        (s) =>
          s.category === 'happy' &&
          s.request.method === 'POST' &&
          s.request.path.toLowerCase().includes(rw) &&
          !s.request.path.includes('{') &&
          !s.request.path.includes('transfer') &&
          !s.request.path.includes('join') &&
          !s.request.path.includes('lock') &&
          !s.request.path.includes('attendance') &&
          !s.request.path.includes('assign')
      );
    };

    for (const res of failedResults) {
      const scenario = scenarioMap.get(res.scenarioId);
      if (!scenario) continue;

      const resp = res.responseData || {};
      const statusCode = resp.statusCode || resp.status;
      const body = resp.body || {};
      const bodyStr = typeof body === 'string' ? body : JSON.stringify(body);
      const isHappyPath = scenario.category === 'happy' || scenario.name.includes('[Happy Path]');
      const includeBusinessFlows = options?.includeBusinessFlows !== false;
      const isRepairableForValidation =
        isHappyPath ||
        (includeBusinessFlows &&
          (scenario.category === 'business' || scenario.subcategory === 'flow_step'));

      let scenarioModified = false;
      const finding: RefineFinding = {
        scenarioId: scenario.id,
        scenarioName: scenario.name,
        type: 'domain_rule',
        description: '',
        fieldUpdates: [],
      };

      // ── 1. Uniqueness Conflicts (409 Conflict or Duplicate message) ──
      const isDuplicate =
        statusCode === 409 ||
        bodyStr.toLowerCase().includes('duplicate') ||
        bodyStr.toLowerCase().includes('already exists');

      if (isDuplicate && scenario.request.body && typeof scenario.request.body === 'object') {
        const bodyClone = { ...scenario.request.body };
        let fixedUnique = false;

        for (const [key, val] of Object.entries(bodyClone)) {
          const lk = key.toLowerCase();
          if (lk === 'id') {
            bodyClone[key] = '{{$uuid}}';
            finding.fieldUpdates.push({ fieldName: key, isUnique: true });
            totalFieldsUpdated++;
            fixedUnique = true;
          } else if (lk.includes('password') || lk.includes('pass')) {
            bodyClone[key] = 'Password123!';
          } else if (
            lk.includes('code') ||
            lk.includes('username') ||
            lk.includes('room') ||
            lk.includes('identifier') ||
            lk.includes('email') ||
            lk.includes('number') ||
            lk.includes('admission') ||
            lk.includes('nationalid')
          ) {
            if (lk.includes('email')) {
              bodyClone[key] = `user_{{$random}}@school.test`;
            } else if (lk.includes('user')) {
              bodyClone[key] = `user_{{$random}}`;
            } else if (lk.includes('phone') || lk.includes('mobile')) {
              bodyClone[key] = `+96777${Math.floor(100000 + Math.random() * 900000)}`;
            } else {
              bodyClone[key] = `qawire_${lk.slice(0, 4)}_{{$random}}`.toLowerCase();
            }
            finding.fieldUpdates.push({ fieldName: key, isUnique: true });
            totalFieldsUpdated++;
            fixedUnique = true;
          }
        }

        if (fixedUnique) {
          scenario.request.body = bodyClone;
          finding.type = 'uniqueness';
          finding.description = 'Replaced static field with dynamic unique template to prevent duplicate constraint violation';
          finding.payloadUpdates = bodyClone;
          scenarioModified = true;
        }
      }

      // ── 2. Validation Errors on Happy Path / Business / Flow Steps (400 Bad Request) ──
      if (statusCode === 400 && isRepairableForValidation && typeof body === 'object') {
        const bodyClone = { ...(scenario.request.body || {}) };
        const epInfo = extractEntityFromEndpointPath(scenario.request.path, scenario.request.method);
        let fixedValidation = false;

        // Check ASP.NET ProblemDetails / RFC 9110 errors dictionary (supports nested paths like Steps[0].SimulatedRole)
        if (body.errors && typeof body.errors === 'object') {
          for (const [errField, _messages] of Object.entries(body.errors)) {
            const pathSegments = parseProblemDetailsPath(errField);
            const leafSegment = [...pathSegments].reverse().find((s): s is string => typeof s === 'string') || '';
            const cleanFieldName = leafSegment.trim();
            const rootFieldName = typeof pathSegments[0] === 'string' ? pathSegments[0] : cleanFieldName;
            const lowerFld = cleanFieldName.toLowerCase();

            // Do NOT inject synthetic wrapper/container parameter names
            if (
              rootFieldName === 'command' ||
              rootFieldName === 'request' ||
              rootFieldName === 'query' ||
              rootFieldName === 'dto' ||
              rootFieldName === 'model' ||
              rootFieldName === '$' ||
              cleanFieldName === ''
            ) {
              continue;
            }

            const isNestedPath = pathSegments.length > 1;
            let suggestedValue: any;

            if (lowerFld === 'ids' || lowerFld.endsWith('ids') || (!isNestedPath && Array.isArray(bodyClone[cleanFieldName]))) {
              const targetKey =
                lowerFld === 'ids'
                  ? epInfo.entityKey
                  : normalizeEntityKey(cleanFieldName);
              suggestedValue = [
                targetKey ? `{{state:ENTITY_${targetKey}_ID}}` : '{{state:LAST_ID}}',
              ];
            } else if (
              lowerFld.includes('status') ||
              lowerFld.includes('stage') ||
              lowerFld.includes('gender') ||
              lowerFld.endsWith('type')
            ) {
              suggestedValue = 1;
            } else if (lowerFld.includes('guardianprimaryphone') || lowerFld.includes('primaryphone')) {
              suggestedValue = '+15550101234';
            } else if (lowerFld.includes('address')) {
              suggestedValue = 'Springfield, US';
            } else if (lowerFld.includes('admissionnumber') || lowerFld.includes('admission')) {
              suggestedValue = `adm_{{$random}}`;
            } else if (lowerFld.includes('nationalid') || lowerFld.includes('guardiannationalid')) {
              suggestedValue = `nid_{{$random}}`;
            } else if (lowerFld.includes('nationality')) {
              suggestedValue = 'Yemeni';
            } else if (lowerFld.includes('arabic') || lowerFld.endsWith('ar')) {
              suggestedValue = 'Alex Rivera';
            } else if (lowerFld.includes('english') || lowerFld.endsWith('en')) {
              suggestedValue = 'Alex Rivera';
            } else if (lowerFld.includes('phone') || lowerFld.includes('mobile')) {
              suggestedValue = '+15550101234';
            } else if (
              /\b(date|dob|deadline|time|from|until|effective)\b/i.test(cleanFieldName) ||
              /(date|dob|deadline|time|createdat|updatedat|deletedat|expiresat|publishedat|acknowledgedat)$/i.test(
                lowerFld
              )
            ) {
              suggestedValue = '2026-12-01T10:00:00Z';
            } else if (lowerFld.endsWith('id') || lowerFld.includes('guid')) {
              if (lowerFld === 'id') {
                suggestedValue =
                  epInfo.operationKind === 'create'
                    ? '{{$uuid}}'
                    : epInfo.entityKey
                      ? `{{state:ENTITY_${epInfo.entityKey}_ID}}`
                      : '{{state:LAST_ID}}';
              } else if (lowerFld === 'parentid' || lowerFld === 'parent_id') {
                const parentKey = epInfo.parentEntityKey || epInfo.entityKey;
                suggestedValue = parentKey
                  ? `{{state:ENTITY_${parentKey}_ID}}`
                  : '{{state:LAST_ID}}';
              } else {
                const fkEntity = normalizeEntityKey(cleanFieldName);
                if (fkEntity && fkEntity !== 'ID') {
                  suggestedValue = `{{state:ENTITY_${fkEntity}_ID}}`;
                  const creator = findCreationScenario(fkEntity);
                  if (creator && creator.id !== scenario.id) {
                    scenario.dependsOn = Array.from(new Set([...(scenario.dependsOn || []), creator.id]));
                    finding.dependsOnUpdates = scenario.dependsOn;
                  }
                } else {
                  suggestedValue = '{{$uuid}}';
                }
              }
            } else {
              suggestedValue = 'valid_qawire_value';
            }

            if (isNestedPath) {
              setNestedFieldCaseAware(bodyClone, pathSegments, suggestedValue);
              finding.fieldUpdates.push({ fieldName: errField.replace(/^\$\.?/, '').trim(), required: true });
            } else {
              bodyClone[cleanFieldName] = suggestedValue;
              finding.fieldUpdates.push({ fieldName: cleanFieldName, required: true });
            }
            totalFieldsUpdated++;
            fixedValidation = true;
          }
        }

        // Domain Rule: Student Age
        if (body.code === 'INVALID_STUDENT_AGE' || bodyStr.includes('Student must be at least')) {
          for (const k of Object.keys(bodyClone)) {
            if (k.toLowerCase().includes('birth') || k.toLowerCase().includes('dob') || k.toLowerCase().includes('date')) {
              bodyClone[k] = '2014-05-15T00:00:00Z';
              fixedValidation = true;
            }
          }
        }

        // Domain Rule: Organization Identifier format
        if (body.code === 'Identifier' || bodyStr.includes('lowercase letters, numbers, and hyphens')) {
          for (const k of Object.keys(bodyClone)) {
            if (k.toLowerCase().includes('identifier') || k.toLowerCase().includes('code')) {
              bodyClone[k] = `org-test-{{$random}}`.toLowerCase();
              fixedValidation = true;
            }
          }
        }

        // Domain Rule: Term dates within academic year bounds
        if (body.code === 'TERM_OUT_OF_YEAR_BOUNDS' || bodyStr.includes('bounds')) {
          for (const k of Object.keys(bodyClone)) {
            const lk = k.toLowerCase();
            if (lk.includes('start')) {
              bodyClone[k] = '2026-09-01T00:00:00Z';
            } else if (lk.includes('end')) {
              bodyClone[k] = '2027-01-15T00:00:00Z';
            }
          }
          fixedValidation = true;
        }

        // Domain Rule: Route ID mismatch with body ID (e.g. Assessment ID, QuestionBank ID, Hall ID)
        if (bodyStr.includes('Route') && bodyStr.includes('does not match')) {
          const pathSegments = scenario.request.path.split('/');
          const idSegment = pathSegments.find(
            (s) => s.startsWith('{{state:') || s.startsWith('{') || /[0-9a-fA-F-]{36}/.test(s)
          );
          if (idSegment) {
            for (const k of Object.keys(bodyClone)) {
              if (k.toLowerCase().includes('id')) {
                bodyClone[k] = idSegment;
                fixedValidation = true;
              }
            }
          }
        }

        if (fixedValidation) {
          scenario.request.body = bodyClone;
          finding.type = 'missing_fields';
          finding.description = 'Added missing required fields and conformed to API domain rules in happy path payload';
          finding.payloadUpdates = bodyClone;
          scenarioModified = true;
        }
      }

      // ── 3. 404 Not Found & Foreign Key Dependencies ──
      const isNotFound =
        statusCode === 404 ||
        bodyStr.includes('_NOT_FOUND') ||
        bodyStr.includes('not found') ||
        bodyStr.includes('غير موجود');

      if (isNotFound && isHappyPath) {
        let matchedResource = '';
        let targetVar = 'LAST_ID';
        const pLower = scenario.request.path.toLowerCase();

        if (bodyStr.includes('STUDENT') || bodyStr.includes('الطالب') || pLower.includes('student')) {
          matchedResource = 'student';
          targetVar = 'STUDENT_ID';
        } else if (bodyStr.includes('SECTION') || bodyStr.includes('الشعبة') || pLower.includes('section')) {
          matchedResource = 'section';
          targetVar = 'SECTION_ID';
        } else if (bodyStr.includes('GRADE') || bodyStr.includes('الصف') || pLower.includes('grade')) {
          matchedResource = 'grade';
          targetVar = 'GRADE_ID';
        } else if (bodyStr.includes('YEAR') || bodyStr.includes('العام') || pLower.includes('year')) {
          matchedResource = 'year';
          targetVar = 'ACADEMIC_YEAR_ID';
        } else if (bodyStr.includes('STAGE') || bodyStr.includes('المرحلة') || pLower.includes('stage')) {
          matchedResource = 'stage';
          targetVar = 'STAGE_ID';
        } else if (bodyStr.includes('EVENT') || bodyStr.includes('الفعالية') || pLower.includes('event')) {
          matchedResource = 'event';
          targetVar = 'EVENT_ID';
        } else if (bodyStr.includes('DEPARTMENT') || bodyStr.includes('القسم') || pLower.includes('department')) {
          matchedResource = 'department';
          targetVar = 'DEPARTMENT_ID';
        } else if (bodyStr.includes('ROOM') || bodyStr.includes('الغرفة') || pLower.includes('room')) {
          matchedResource = 'room';
          targetVar = 'ROOM_ID';
        } else if (bodyStr.includes('STAFF') || bodyStr.includes('AUDITOR') || bodyStr.includes('NURSE') || bodyStr.includes('TEACHER') || bodyStr.includes('المعلم') || bodyStr.includes('الموظف') || pLower.includes('staff')) {
          matchedResource = 'staff';
          targetVar = 'STAFF_ID';
        } else if (bodyStr.includes('DESIGNATION') || bodyStr.includes('المسمى') || pLower.includes('designation')) {
          matchedResource = 'designation';
          targetVar = 'DESIGNATION_ID';
        } else if (bodyStr.includes('SUBJECT') || bodyStr.includes('المادة') || pLower.includes('subject')) {
          matchedResource = 'subject';
          targetVar = 'SUBJECT_ID';
        } else {
          // Universal dynamic entity detection from "Not Found Record with <Entity> id(...)" or endpoint path
          const notFoundRecordMatch =
            bodyStr.match(/Not Found Record with\s+([A-Za-z0-9_]+)\s+id/i) ||
            bodyStr.match(/([A-Za-z0-9_]+)\s+with id\s+[^\s]+\s+was not found/i) ||
            bodyStr.match(/([A-Za-z0-9_]+)_NOT_FOUND/i);
          const epInfo = extractEntityFromEndpointPath(scenario.request.path, scenario.request.method);
          const detectedKey = notFoundRecordMatch?.[1]
            ? normalizeEntityKey(notFoundRecordMatch[1])
            : epInfo.parentEntityKey || epInfo.entityKey;
          if (detectedKey) {
            matchedResource = detectedKey.toLowerCase();
            targetVar = `ENTITY_${detectedKey}_ID`;
          }
        }

        if (matchedResource) {
          const creator = findCreationScenario(matchedResource);
          if (creator && creator.id !== scenario.id) {
            scenario.dependsOn = Array.from(new Set([...(scenario.dependsOn || []), creator.id]));
            finding.dependsOnUpdates = scenario.dependsOn;

            // Link ID in body using Entity-Scoped Variable
            if (scenario.request.body && typeof scenario.request.body === 'object') {
              const bodyClone = { ...scenario.request.body };
              const normMatched = normalizeEntityKey(matchedResource);
              for (const k of Object.keys(bodyClone)) {
                const lk = k.toLowerCase();
                const normField = normalizeEntityKey(k);
                if (lk === 'ids' && Array.isArray(bodyClone[k])) {
                  bodyClone[k] = [`{{state:${targetVar}}}`];
                } else if (
                  lk.includes('id') &&
                  (lk.includes(matchedResource) ||
                    normField === normMatched ||
                    lk === 'id' ||
                    (lk === 'parentid' && normMatched))
                ) {
                  bodyClone[k] = `{{state:${targetVar}}}`;
                }
              }
              scenario.request.body = bodyClone;
              finding.payloadUpdates = bodyClone;
            }

            // Link ID in path
            let currentPath = scenario.request.path;
            if (matchedResource === 'student' && (currentPath.includes('student') || currentPath.includes('students'))) {
              currentPath = currentPath.replace(
                /(students?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:STUDENT_ID}}`
              );
            } else if (matchedResource === 'section' && (currentPath.includes('section') || currentPath.includes('sections'))) {
              currentPath = currentPath.replace(
                /(sections?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:SECTION_ID}}`
              );
            } else if (matchedResource === 'grade' && (currentPath.includes('grade') || currentPath.includes('grades'))) {
              currentPath = currentPath.replace(
                /(grades?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:GRADE_ID}}`
              );
            } else if (matchedResource === 'year' && (currentPath.includes('year') || currentPath.includes('years'))) {
              currentPath = currentPath.replace(
                /(years?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:ACADEMIC_YEAR_ID}}`
              );
            } else if (matchedResource === 'event' && (currentPath.includes('event') || currentPath.includes('events'))) {
              currentPath = currentPath.replace(
                /(events?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:EVENT_ID}}`
              );
            } else if (matchedResource === 'department' && (currentPath.includes('department') || currentPath.includes('departments'))) {
              currentPath = currentPath.replace(
                /(departments?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:DEPARTMENT_ID}}`
              );
            } else if (matchedResource === 'room' && (currentPath.includes('room') || currentPath.includes('rooms'))) {
              currentPath = currentPath.replace(
                /(rooms?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:ROOM_ID}}`
              );
            } else if (matchedResource === 'staff' && (currentPath.includes('staff') || currentPath.includes('teacher'))) {
              currentPath = currentPath.replace(
                /(staffs?\/|teachers?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:STAFF_ID}}`
              );
            } else if (matchedResource === 'designation' && currentPath.includes('designation')) {
              currentPath = currentPath.replace(
                /(designations?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:DESIGNATION_ID}}`
              );
            } else if (matchedResource === 'subject' && (currentPath.includes('subject') || currentPath.includes('subjects'))) {
              currentPath = currentPath.replace(
                /(subjects?\/)(\{\{state:[^}]+\}\}|\{[^}]+\}|[0-9a-fA-F-]{36})/i,
                `$1{{state:SUBJECT_ID}}`
              );
            }

            if (currentPath !== scenario.request.path) {
              scenario.request.path = currentPath;
              finding.pathUpdates = currentPath;
            }

            finding.type = 'dependency';
            finding.description = `Chained dependency to '${creator.name}' and resolved foreign key via state {{${targetVar}}}`;
            scenarioModified = true;
          }
        }
      }

      // ── 4. Foreign Key Violations on 500 (Postgres 23503 / violates foreign key constraint) ──
      const isFkViolation = statusCode === 500 && (bodyStr.includes('23503') || bodyStr.includes('violates foreign key constraint'));
      if (isFkViolation && isHappyPath && scenario.request.body && typeof scenario.request.body === 'object') {
        const bodyClone = { ...scenario.request.body };
        let fixedFk = false;

        for (const [k, v] of Object.entries(bodyClone)) {
          const lk = k.toLowerCase();
          if (typeof v === 'string' && (v.includes('11111111') || v.includes('qawire_test'))) {
            if (lk.includes('manager') || lk.includes('supervisor') || lk.includes('designation') || lk.includes('staff')) {
              delete bodyClone[k];
              fixedFk = true;
            } else if (lk.includes('year') || lk.includes('academicyear')) {
              bodyClone[k] = '{{state:ACADEMIC_YEAR_ID}}';
              const yrCreator = findCreationScenario('year');
              if (yrCreator) {
                scenario.dependsOn = Array.from(new Set([...(scenario.dependsOn || []), yrCreator.id]));
              }
              fixedFk = true;
            } else if (lk.includes('grade')) {
              bodyClone[k] = '{{state:GRADE_ID}}';
              const grdCreator = findCreationScenario('grade');
              if (grdCreator) {
                scenario.dependsOn = Array.from(new Set([...(scenario.dependsOn || []), grdCreator.id]));
              }
              fixedFk = true;
            } else if (lk.includes('section')) {
              bodyClone[k] = '{{state:SECTION_ID}}';
              const secCreator = findCreationScenario('section');
              if (secCreator) {
                scenario.dependsOn = Array.from(new Set([...(scenario.dependsOn || []), secCreator.id]));
              }
              fixedFk = true;
            } else if (lk.includes('student')) {
              bodyClone[k] = '{{state:STUDENT_ID}}';
              const stuCreator = findCreationScenario('student');
              if (stuCreator) {
                scenario.dependsOn = Array.from(new Set([...(scenario.dependsOn || []), stuCreator.id]));
              }
              fixedFk = true;
            } else if (lk.includes('event')) {
              bodyClone[k] = '{{state:EVENT_ID}}';
              const evCreator = findCreationScenario('event');
              if (evCreator) {
                scenario.dependsOn = Array.from(new Set([...(scenario.dependsOn || []), evCreator.id]));
              }
              fixedFk = true;
            } else if (lk.includes('room')) {
              bodyClone[k] = '{{state:ROOM_ID}}';
              const rmCreator = findCreationScenario('room');
              if (rmCreator) {
                scenario.dependsOn = Array.from(new Set([...(scenario.dependsOn || []), rmCreator.id]));
              }
              fixedFk = true;
            }
          }
        }

        if (fixedFk) {
          scenario.request.body = bodyClone;
          finding.type = 'dependency';
          finding.description = 'Resolved foreign key constraint violation by binding live entity state or removing invalid foreign key references';
          finding.payloadUpdates = bodyClone;
          finding.dependsOnUpdates = scenario.dependsOn;
          scenarioModified = true;
        }
      }

      // ── 5. 401 Unauthorized on Happy Path (e.g. Login) ──
      if (statusCode === 401 && isHappyPath) {
        if (scenario.request.path.toLowerCase().includes('login') && registerScenario) {
          scenario.dependsOn = Array.from(new Set([...(scenario.dependsOn || []), registerScenario.id]));
          const bodyClone = { ...(scenario.request.body || {}) };

          for (const k of Object.keys(bodyClone)) {
            const lk = k.toLowerCase();
            if (lk.includes('user') || lk.includes('login') || lk.includes('email')) {
              bodyClone[k] = '{{state:LAST_USERNAME}}';
            } else if (lk.includes('pass')) {
              bodyClone[k] = 'Password123!';
            }
          }

          scenario.request.body = bodyClone;
          scenario.producesState = {
            ...(scenario.producesState || {}),
            AUTH_TOKEN: '$.token || $.accessToken || $.data.token',
          };
          scenario.requiresState = {
            ...(scenario.requiresState || {}),
            LAST_USERNAME: true,
          };

          finding.type = 'auth_chain';
          finding.description = `Chained login happy path to registration scenario '${registerScenario.name}' and dynamic credentials`;
          finding.payloadUpdates = bodyClone;
          finding.dependsOnUpdates = scenario.dependsOn;
          scenarioModified = true;
        }
      }

      // ── 6. Security Probes & Lenient APIs (Rejection with 400 or Permissive 200) ──
      if (scenario.category === 'security' || scenario.subcategory === 'broken_auth') {
        if (statusCode === 400 || statusCode === 200) {
          scenario.expected = {
            ...scenario.expected,
            statusCodeRange: statusCode === 200 ? [200, 403] : [400, 403],
          };
          finding.type = 'lenient_api';
          finding.description = `Security probe received HTTP ${statusCode}; aligned expected status range to [${statusCode === 200 ? '200, 403' : '400, 403'}]`;
          finding.expectedUpdates = scenario.expected;
          scenarioModified = true;
        }
      } else if (statusCode === 200 && (scenario.category === 'validation' || scenario.category === 'edge')) {
        scenario.expected = {
          ...scenario.expected,
          statusCodeRange: [200, 422],
        };
        finding.type = 'lenient_api';
        finding.description = 'API permissively accepts input without 400 error; broadened expectation range to [200, 422]';
        finding.expectedUpdates = scenario.expected;
        scenarioModified = true;
      }

      // ── 7. Self-Heal Broken Expression & FieldType Paths on 2xx Responses ──
      const respBody = res.responseData?.body;
      if (statusCode >= 200 && statusCode < 300 && respBody && typeof respBody === 'object') {
        const asserts: any[] = Array.isArray(res.assertionsData) ? res.assertionsData : [];
        const failedExprs = asserts.filter((a) => !a.passed && a.type === 'expression');
        const failedTypes = asserts.filter((a) => !a.passed && a.type === 'field_type');

        if (failedExprs.length > 0 || failedTypes.length > 0) {
          const observedFields = extractFieldsFromSampleBody(respBody, '$', 4);
          const findBestReplacementPath = (missingPath: string, wantsArray: boolean): string | null => {
            const clean = missingPath.replace(/\.length$/, '');
            const leaf = clean.split('.').pop()?.replace(/\[\d+\]/g, '')?.toLowerCase() || '';
            if (leaf) {
              const exactLeafMatches = observedFields.filter((f) => {
                const fLeaf = f.path.split('.').pop()?.replace(/\[\d+\]/g, '')?.toLowerCase() || '';
                return fLeaf === leaf && (!wantsArray || f.expectedType === 'array');
              });
              if (exactLeafMatches.length === 1) return exactLeafMatches[0].path;
              const dataPrefixed = exactLeafMatches.find((f) => f.path.startsWith('$.data.'));
              if (dataPrefixed) return dataPrefixed.path;
            }
            if (wantsArray) {
              const arrays = observedFields.filter((f) => f.expectedType === 'array');
              if (arrays.length === 1) return arrays[0].path;
              const dataArr = arrays.find((f) => f.path === '$.data');
              if (dataArr) return dataArr.path;
            }
            return null;
          };

          let healedAssertions = 0;

          if (failedExprs.length > 0 && Array.isArray(scenario.expected?.expressions)) {
            const nextExprs = scenario.expected.expressions.map((ex) => {
              let exprStr = ex.expression;
              const refs = exprStr.match(/\$[A-Za-z0-9_.\[\]-]+/g) || [];
              let changed = false;
              for (const ref of refs) {
                if (ref.startsWith('$req')) continue;
                const wantsLen = ref.endsWith('.length');
                const baseRef = wantsLen ? ref.slice(0, -'.length'.length) : ref;
                const curVal = extractJsonPath(respBody, baseRef);
                if (curVal === undefined) {
                  const replacement = findBestReplacementPath(baseRef, wantsLen);
                  if (replacement) {
                    const finalRef = wantsLen ? `${replacement}.length` : replacement;
                    exprStr = exprStr.split(ref).join(finalRef);
                    changed = true;
                  }
                }
              }
              if (changed) {
                const check = SafeExpressionEvaluator.evaluate(exprStr, {
                  responseBody: respBody,
                  requestBody: res.requestData?.body,
                });
                if (check.passed && !check.error) {
                  healedAssertions++;
                  return { ...ex, expression: exprStr };
                }
              }
              return ex;
            });

            if (healedAssertions > 0) {
              scenario.expected = { ...scenario.expected, expressions: nextExprs };
            }
          }

          if (failedTypes.length > 0 && Array.isArray(scenario.expected?.fieldTypes)) {
            const findEmptyArrayParentPath = (missingPath: string): string | null => {
              let searchFrom = 0;
              while (searchFrom < missingPath.length) {
                const idx = missingPath.indexOf('[0]', searchFrom);
                if (idx === -1) break;
                const parentPath = missingPath.slice(0, idx);
                if (parentPath) {
                  const parentVal =
                    parentPath === '$' ? respBody : extractJsonPath(respBody, parentPath);
                  if (Array.isArray(parentVal) && parentVal.length === 0) {
                    return parentPath;
                  }
                }
                searchFrom = idx + 3;
              }
              return null;
            };

            const nextTypesRaw = scenario.expected.fieldTypes.map((ft) => {
              const curVal = extractJsonPath(respBody, ft.path);
              if (curVal === undefined) {
                const replacement = findBestReplacementPath(ft.path, ft.expectedType === 'array');
                if (replacement) {
                  const obs = observedFields.find((f) => f.path === replacement);
                  healedAssertions++;
                  return {
                    ...ft,
                    path: replacement,
                    expectedType: obs ? obs.expectedType : ft.expectedType,
                  };
                }
                const emptyArrParent = findEmptyArrayParentPath(ft.path);
                if (emptyArrParent) {
                  healedAssertions++;
                  return {
                    path: emptyArrParent,
                    expectedType: 'array' as const,
                  };
                }
              } else {
                const obs = observedFields.find((f) => f.path === ft.path);
                if (obs && obs.expectedType !== ft.expectedType) {
                  healedAssertions++;
                  return { ...ft, expectedType: obs.expectedType };
                }
              }
              return ft;
            });

            if (healedAssertions > 0) {
              const seen = new Set<string>();
              const nextTypes = nextTypesRaw.filter((ft) => {
                const key = `${ft.path}::${ft.expectedType}`;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
              });
              scenario.expected = { ...scenario.expected, fieldTypes: nextTypes };
            }
          }

          if (healedAssertions > 0) {
            finding.type = 'assertion_path';
            finding.description = `Auto-healed ${healedAssertions} expression/fieldType path(s) to match actual observed 2xx response structure`;
            finding.expectedUpdates = scenario.expected;
            scenarioModified = true;
          }
        }
      }

      if (scenarioModified) {
        scenario.updatedAt = new Date().toISOString();
        updatedScenariosMap.set(scenario.id, scenario);
        failedPatchedIds.add(scenario.id);
        findings.push(finding);
      }
    }

    // ── 8. Auto-Learn Baseline Field Types from Passed 2xx Happy Paths (when none exist yet) ──
    for (const passedRes of passedResults) {
      const sc = updatedScenariosMap.get(passedRes.scenarioId) || scenarioMap.get(passedRes.scenarioId);
      if (!sc || sc.category !== 'happy') continue;
      if (Array.isArray(sc.expected?.fieldTypes) && sc.expected.fieldTypes.length > 0) continue;

      const resp = passedRes.responseData;
      const status = resp?.statusCode || 0;
      const body = resp?.body;
      if (status < 200 || status >= 300 || !body || typeof body !== 'object') continue;

      const discovered = extractFieldsFromSampleBody(body, '$', 3).slice(0, 8);
      if (discovered.length === 0) continue;

      const learnedTypes: FieldTypeAssertion[] = discovered.map((f) => ({
        path: f.path,
        expectedType: f.expectedType,
        ...(f.nullable ? { nullable: true } : {}),
        ...(f.expectedType === 'string' && f.nonEmpty ? { nonEmpty: true } : {}),
      }));

      sc.expected = {
        ...sc.expected,
        fieldTypes: learnedTypes,
      };
      sc.updatedAt = new Date().toISOString();
      updatedScenariosMap.set(sc.id, sc);
      schemasLearnedIds.add(sc.id);
      findings.push({
        scenarioId: sc.id,
        scenarioName: sc.name,
        type: 'learned_schema',
        description: `Auto-learned ${learnedTypes.length} response field type assertion(s) from live 2xx response`,
        fieldUpdates: [],
        expectedUpdates: sc.expected,
      });
    }

    const updatedScenariosList = Array.from(updatedScenariosMap.values());

    return {
      updatedScenarios: updatedScenariosList,
      result: {
        runId,
        totalFailuresAnalyzed: failedResults.length,
        scenariosRefined: failedPatchedIds.size,
        schemasLearned: schemasLearnedIds.size,
        fieldsUpdated: totalFieldsUpdated,
        findings,
      },
    };
  }
}
