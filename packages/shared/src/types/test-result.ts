import { HttpMethod } from './http.js';
import { TestStatus } from './endpoint.js';

export type AssertionType =
  | 'status_code'
  | 'status_codes'
  | 'status_code_range'
  | 'body_schema'
  | 'field_type'
  | 'expression'
  | 'body_contains'
  | 'body_not_contains'
  | 'body_exact'
  | 'header_exists'
  | 'header_value'
  | 'response_time'
  | 'not_empty'
  | 'is_array'
  | 'array_length'
  | 'business_logic'
  | 'security'
  | 'content_type';

export interface AssertionResult {
  id: string;
  resultId: string;
  type: AssertionType;
  description: string;
  passed: boolean;
  expected: any;
  actual: any;
  message: string | null;
  severity: 'critical' | 'major' | 'minor' | 'info';
}

export interface TestResult {
  id: string;
  runId: string;
  scenarioId: string;
  endpointId: string;
  status: TestStatus;
  request: {
    method: HttpMethod;
    url: string;
    headers: Record<string, string>;
    body: any;
    sentAt: string;
  };
  response: {
    statusCode: number;
    statusText: string;
    headers: Record<string, string>;
    body: any;
    rawBody: string;
    bodySize: number;
    receivedAt: string;
  } | null;
  duration: number;
  assertions: AssertionResult[];
  assertionsPassed: number;
  assertionsFailed: number;
  error: {
    type: 'network' | 'timeout' | 'parse' | 'assertion' | 'engine';
    message: string;
    stack: string | null;
  } | null;
  retryCount: number;
  createdAt: string;
}

