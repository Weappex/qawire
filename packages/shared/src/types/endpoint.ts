import { HttpMethod, ContentType } from './http.js';
import { AuthType } from './auth.js';
import { DiscoveryMethod, Field } from './field.js';
import { ValidationRule } from './validation.js';

export type TestStatus = 'passed' | 'failed' | 'skipped' | 'warning' | 'error';

export interface Endpoint {
  id: string;
  projectId: string;
  path: string;
  method: HttpMethod;
  fullPath: string;
  operationId: string | null;
  summary: string | null;
  description: string | null;
  tags: string[];
  deprecated: boolean;
  authRequired: boolean;
  authType: AuthType | null;
  contentType: ContentType;
  successStatusCode: number;
  responseSchema: any | null;
  discoveredBy: DiscoveryMethod;
  confidence: number;
  dependsOn: string[];
  fieldCount: number;
  validationCount: number;
  scenarioCount: number;
  lastTestStatus: TestStatus | null;
  fields?: Field[];
  validations?: ValidationRule[];
  discoveredAt: string;
  lastProbedAt: string | null;
  lastTestedAt: string | null;
}

