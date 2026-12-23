import { TestStatus } from './endpoint.js';

export type SSEEventType =
  | 'run_started'
  | 'pipeline_stage'
  | 'test_started'
  | 'test_completed'
  | 'run_completed'
  | 'run_error'
  | 'scan_started'
  | 'endpoint_discovered'
  | 'scan_completed'
  | 'analysis_started'
  | 'validation_discovered'
  | 'flow_discovered'
  | 'analysis_completed';

export interface SSEMessage<T = any> {
  event: SSEEventType;
  data: T;
}

