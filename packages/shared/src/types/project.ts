import { AuthConfig } from './auth.js';

export type ProjectSourceType =
  | 'url'
  | 'openapi'
  | 'postman'
  | 'graphql'
  | 'code'
  | 'blueprint'
  | 'natural_language';

export type ProjectStatus =
  | 'created'
  | 'scanning'
  | 'scanned'
  | 'analyzing'
  | 'ready'
  | 'testing'
  | 'completed'
  | 'error';

export type DomainType =
  | 'ecommerce'
  | 'saas'
  | 'social'
  | 'banking'
  | 'healthcare'
  | 'cms'
  | 'education'
  | 'logistics'
  | 'custom';

export type ExecutionProfile = 'safe_validation' | 'full_live';

export interface EnvironmentProfile {
  id: string;
  name: string;
  baseUrl: string;
  authConfig?: AuthConfig | null;
  customHeaders?: Record<string, string>;
  variables?: Record<string, any>;
}

export type WebhookProvider = 'slack' | 'discord' | 'generic';
export type WebhookEvent = 'run_completed' | 'run_failed' | 'drift_detected' | 'slo_breached';

export interface WebhookTarget {
  id: string;
  name: string;
  url: string;
  provider: WebhookProvider;
  events: WebhookEvent[];
  enabled: boolean;
}

export interface SloConfig {
  defaultMaxDurationMs?: number;
  p95MaxDurationMs?: number;
  validateResponseSchema?: boolean;
}

export interface ProjectPersona {
  id: string;
  key: string; // e.g. 'customer', 'admin', 'manager', 'guest'
  name: string;
  description?: string;
  authConfig: AuthConfig | null;
  customHeaders?: Record<string, string>;
}

export interface ProjectConfig {
  codebasePath?: string | null;
  timeout?: number;
  retries?: number;
  rateLimit?: number;
  parallelism?: number;
  cleanupAfterRun?: boolean;
  customHeaders?: Record<string, string>;
  variables?: Record<string, any>;
  locale?: string;
  executionProfile?: ExecutionProfile;
  dataSignaturePrefix?: string; // Default: 'qawire_test_'
  activeEnvironment?: string | null;
  environments?: EnvironmentProfile[];
  personas?: ProjectPersona[];
  secondaryAuthConfig?: AuthConfig | null;
  slo?: SloConfig;
  webhooks?: WebhookTarget[];
}

export interface Project {
  id: string;
  name: string;
  description: string | null;
  baseUrl: string;
  sourceType: ProjectSourceType;
  sourceValue: string | null;
  authConfig: AuthConfig | null;
  domain: DomainType | null;
  status: ProjectStatus;
  lastScanAt: string | null;
  lastTestAt: string | null;
  endpointCount: number;
  scenarioCount: number;
  lastHealthScore: number | null;
  config: ProjectConfig | null;
  createdAt: string;
  updatedAt: string;
}

