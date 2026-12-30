import type { GrpcTestSpec, WebSocketTestSpec } from './protocols.js';

export type LoadTargetProtocol = 'http' | 'websocket' | 'grpc';
export type LoadMode = 'staged_vus' | 'constant_rps';

export interface LoadStage {
  durationSec: number;
  target: number;
  name?: string;
}

export interface LoadHttpTarget {
  protocol?: 'http';
  name?: string;
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: any;
  weight?: number;
  expectedStatus?: number | number[];
  expectedStatuses?: number[];
}

export interface LoadWsTarget {
  protocol: 'websocket';
  name?: string;
  spec: WebSocketTestSpec;
  weight?: number;
}

export interface LoadGrpcTarget {
  protocol: 'grpc';
  name?: string;
  spec: GrpcTestSpec;
  weight?: number;
}

export type LoadTarget = LoadHttpTarget | LoadWsTarget | LoadGrpcTarget;

export interface LoadThresholds {
  maxP95Ms?: number;
  maxP99Ms?: number;
  maxErrorRatePct?: number;
  minRps?: number;
  warnOnZero2xx?: boolean;
}

export interface LoadProfileConfig {
  mode: LoadMode;
  targetProtocol: LoadTargetProtocol;
  stages: LoadStage[];
  maxVus?: number;
  maxRps?: number;
  requestTimeoutMs?: number;
  thinkTimeMs?: number;
  targets: LoadTarget[];
  headers?: Record<string, string>;
  variables?: Record<string, any>;
}

export interface LoadThresholdVerdict {
  metric: string;
  threshold: number;
  actual: number;
  passed: boolean;
  unit: string;
}

export interface LoadTelemetryTick {
  second: number;
  timestamp: string;
  activeVus: number;
  rps: number;
  totalRequests: number;
  totalErrors: number;
  errorRatePct: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  bytesPerSec: number;
}

export interface LoadLatencyStats {
  minMs: number;
  avgMs: number;
  p50Ms: number;
  p90Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface LoadRunSummary {
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  errorRatePct: number;
  avgRps: number;
  peakRps: number;
  totalBytes: number;
  bytesPerSec: number;
  peakVus: number;
  durationMs: number;
  latency: LoadLatencyStats;
  statusCodes: Record<string, number>;
  errorBuckets: Array<{ error: string; count: number }>;
  thresholds: LoadThresholdVerdict[];
  passedThresholds: boolean;
  twoXxRatePct?: number;
  warnings?: string[];
}

export interface SavedLoadProfile {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  targetProtocol: LoadTargetProtocol;
  config: LoadProfileConfig;
  thresholds: LoadThresholds | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoadRunRecord {
  id: string;
  projectId: string;
  profileId: string | null;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  targetProtocol: LoadTargetProtocol;
  configSnapshot: LoadProfileConfig & { thresholds?: LoadThresholds };
  summary: LoadRunSummary | null;
  timeseries: LoadTelemetryTick[];
  passedThresholds: boolean | null;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
}
