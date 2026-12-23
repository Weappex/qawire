import { HttpMethod } from './http.js';
import { ScenarioCategory, ScenarioRequest } from './scenario.js';
import { TestStatus } from './endpoint.js';

export type ReportGrade = 'A+' | 'A' | 'B+' | 'B' | 'C+' | 'C' | 'D' | 'F';
export type ReportFormat = 'html' | 'markdown' | 'json' | 'pdf' | 'junit';

export interface CoverageCell {
  endpointId: string;
  method: HttpMethod;
  path: string;
  category: ScenarioCategory;
  total: number;
  passed: number;
  failed: number;
  status: 'full' | 'partial' | 'none' | 'failing';
}

export interface Finding {
  id: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'info';
  category: 'bug' | 'security' | 'performance' | 'validation' | 'design';
  title: string;
  description: string;
  endpointId: string;
  scenarioId: string;
  reproduction: {
    request: ScenarioRequest;
    expectedBehavior: string;
    actualBehavior: string;
  };
  recommendation: string;
}

export interface Regression {
  scenarioId: string;
  scenarioName: string;
  endpointPath: string;
  previousStatus: TestStatus;
  currentStatus: TestStatus;
  possibleCause: string;
}

export interface Improvement {
  scenarioId: string;
  scenarioName: string;
  endpointPath: string;
  previousStatus: TestStatus;
  currentStatus: TestStatus;
}

export interface Report {
  id: string;
  runId: string;
  projectId: string;
  healthScore: number;
  grade: ReportGrade;
  summary: string;
  stats: {
    totalEndpoints: number;
    testedEndpoints: number;
    totalScenarios: number;
    passed: number;
    failed: number;
    skipped: number;
    warnings: number;
    passRate: number;
    avgResponseTime: number;
    maxResponseTime: number;
  };
  coverage: {
    matrix: CoverageCell[];
    byCategory: {
      category: ScenarioCategory;
      total: number;
      passed: number;
      failed: number;
      passRate: number;
    }[];
    byEndpoint: {
      endpointId: string;
      method: HttpMethod;
      path: string;
      total: number;
      passed: number;
      failed: number;
      passRate: number;
    }[];
  };
  findings: Finding[];
  recommendations: string[];
  previousRunId: string | null;
  regressions: Regression[];
  improvements: Improvement[];
  format: ReportFormat;
  filePath: string | null;
  generatedAt: string;
}

