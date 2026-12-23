import { DomainType } from './project.js';
import { DiscoveryMethod } from './field.js';
import { ScenarioExpectation } from './scenario.js';

export type FlowStatus = 'discovered' | 'confirmed' | 'modified' | 'disabled';

export interface FlowStep {
  id: string;
  flowId: string;
  endpointId: string;
  order: number;
  action: string;
  persona?: string | null;
  inputMapping: Record<string, string>;
  outputCapture: Record<string, string>;
  bodyOverrides: Record<string, any> | null;
  queryOverrides: Record<string, any> | null;
  headerOverrides: Record<string, string> | null;
  skipIf: string | null;
  failIf: string | null;
  expectedStatus: number;
  expected?: Partial<ScenarioExpectation> | null;
}

export interface BusinessFlow {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  domain: DomainType;
  priority: number;
  status: FlowStatus;
  steps: FlowStep[];
  lastRunAt: string | null;
  lastRunPassed: boolean | null;
  discoveredBy: DiscoveryMethod;
  createdAt: string;
  updatedAt: string;
}

