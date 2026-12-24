import { 
  ApiBlueprint, 
  BusinessFlow, 
  TestScenario 
} from '@qawire/shared';
import { LLMClient, LLMConfig } from './llm-client.js';
import { ExplorerAgent, ResourceGroup } from './explorer-agent.js';
import { FlowAgent } from './flow-agent.js';
import { ScenarioAgent } from './scenario-agent.js';
import { AnalyzerAgent, ProbedValidationResult } from './analyzer-agent.js';
import { SecurityAgent } from './security-agent.js';
import { DataAgent } from './data-agent.js';

export interface OrchestrationResult {
  groups: ResourceGroup[];
  flows: BusinessFlow[];
  scenarios: TestScenario[];
  probedValidations?: ProbedValidationResult[];
}

export class AgentOrchestrator {
  private llm: LLMClient;
  private explorer: ExplorerAgent;
  private flowAgent: FlowAgent;
  private scenarioAgent: ScenarioAgent;
  private analyzer: AnalyzerAgent;
  private securityAgent: SecurityAgent;
  private dataAgent: DataAgent;

  constructor(llmConfig?: LLMConfig) {
    this.llm = new LLMClient(llmConfig);
    this.explorer = new ExplorerAgent(this.llm);
    this.flowAgent = new FlowAgent(this.llm);
    this.scenarioAgent = new ScenarioAgent();
    this.analyzer = new AnalyzerAgent();
    this.securityAgent = new SecurityAgent();
    this.dataAgent = new DataAgent();
  }

  /**
   * Run the full Analysis and Scenario Generation pipeline on an ingested blueprint.
   * When options.useAi is false, runs 100% deterministically with zero LLM API calls.
   */
  async processBlueprint(
    projectId: string, 
    blueprint: ApiBlueprint, 
    options: { probeLive?: boolean; domain?: string; useAi?: boolean } = {}
  ): Promise<OrchestrationResult> {
    const domain = options.domain || 'general';

    // 1. Explore & Cluster Domain Resources
    const groups = await this.explorer.explore(blueprint.endpoints, { useAi: options.useAi });

    // 2. Build Business Flows DAG
    const flows = await this.flowAgent.buildFlows(
      projectId,
      blueprint.endpoints,
      groups,
      domain as any,
      { useAi: options.useAi }
    );
    const flowScenarios = this.flowAgent.generateFlowScenarios(projectId, flows, blueprint.endpoints);

    // 3. Generate Scenarios (Happy Path, Validations, Edge Cases, Security)
    const suiteScenarios = this.scenarioAgent.generateSuite(projectId, blueprint.endpoints, domain);
    const scenarios = [...flowScenarios, ...suiteScenarios];

    // 4. Optionally conduct live validation probing if requested and baseUrl exists
    let probedValidations: ProbedValidationResult[] | undefined;
    const baseUrl = blueprint.metadata?.baseUrl;
    if (options.probeLive && baseUrl) {
      probedValidations = [];
      for (const ep of blueprint.endpoints) {
        const probed = await this.analyzer.probeEndpointValidations(baseUrl, ep);
        probedValidations.push(...probed);
      }
    }

    return {
      groups,
      flows,
      scenarios,
      probedValidations,
    };
  }
}

export * from './llm-client.js';
export * from './explorer-agent.js';
export * from './flow-agent.js';
export * from './scenario-agent.js';
export * from './analyzer-agent.js';
export * from './security-agent.js';
export * from './data-agent.js';
export * from './refine-agent.js';
