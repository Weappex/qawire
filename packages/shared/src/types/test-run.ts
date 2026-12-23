export type RunScope = 'full' | 'endpoint' | 'flow' | 'category' | 'manual' | 'rerun_failed';

export type RunStatus = 'pending' | 'running' | 'completed' | 'cancelled' | 'error';

export interface RunConfig {
  timeout: number;
  retries: number;
  rateLimit: number;
  parallelism: number;
  cleanupAfterRun: boolean;
  securityEnabled: boolean;
}

export interface TestRun {
  id: string;
  projectId: string;
  scope: RunScope;
  scopeTargetId: string | null;
  status: RunStatus;
  startedAt: string;
  completedAt: string | null;
  duration: number | null;
  config: RunConfig;
  totalScenarios: number;
  executed: number;
  passed: number;
  failed: number;
  skipped: number;
  warnings: number;
  errors: number;
  passRate: number | null;
  healthScore: number | null;
  bugsFound: number;
  securityIssues: number;
  createdAt: string;
}

