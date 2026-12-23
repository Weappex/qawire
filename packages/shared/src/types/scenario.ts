import { HttpMethod, ContentType } from './http.js';
import { AuthConfig } from './auth.js';
import { TestStatus } from './endpoint.js';

export type ScenarioCategory =
  | 'happy'
  | 'validation'
  | 'edge'
  | 'security'
  | 'auth'
  | 'business'
  | 'performance'
  | 'idempotency'
  | 'pagination'
  | 'filtering'
  | 'error_handling';

export type ScenarioPriority = 'critical' | 'high' | 'medium' | 'low';

export type ScenarioGenerationMethod =
  | 'ai_generated'
  | 'spec_derived'
  | 'flow_derived'
  | 'security_scan'
  | 'manual';

export interface ScenarioRequest {
  method: HttpMethod;
  path: string;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean>;
  pathParams?: Record<string, string>;
  body?: any;
  contentType?: ContentType;
  authOverride?: AuthConfig | null;
  persona?: string;
}

export interface BusinessAssertion {
  type: 'exists_in' | 'not_exists_in' | 'count_changed' | 'value_equals';
  checkEndpoint: {
    method: HttpMethod;
    path: string;
  };
  checkPath: string;
  expected: any;
  description: string;
}

export type FieldValueType =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'array'
  | 'object'
  | 'null'
  | 'uuid'
  | 'email'
  | 'iso_date'
  | 'url';

export interface FieldTypeAssertion {
  path: string;
  expectedType: FieldValueType;
  nullable?: boolean;
  nonEmpty?: boolean;
  enumValues?: any[];
  description?: string;
}

export interface ExpressionAssertion {
  expression: string;
  description?: string;
  tolerance?: number;
}

export interface ScenarioExpectation {
  statusCode: number;
  statusCodes?: number[] | null;
  statusCodeRange?: [number, number] | null;
  bodySchema?: any | null;
  fieldTypes?: FieldTypeAssertion[] | null;
  expressions?: ExpressionAssertion[] | null;
  bodyContains?: Record<string, any> | null;
  bodyNotContains?: string[] | null;
  bodyExactMatch?: any | null;
  headers?: Record<string, string> | null;
  maxDuration?: number | null;
  businessAssertions?: BusinessAssertion[] | null;
}

export interface TestScenario {
  id: string;
  endpointId: string;
  projectId: string;
  flowId: string | null;
  flowStepId: string | null;
  category: ScenarioCategory;
  subcategory: string | null;
  priority: ScenarioPriority;
  tags: string[];
  persona?: string;
  name: string;
  description: string;
  request: ScenarioRequest;
  expected: ScenarioExpectation;
  dependsOn: string[];
  requiresState: Record<string, boolean>;
  producesState: Record<string, string>;
  generatedBy: ScenarioGenerationMethod;
  enabled: boolean;
  lastStatus: TestStatus | null;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

