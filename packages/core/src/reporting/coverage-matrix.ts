import { TestResult, BlueprintEndpoint } from '@qawire/shared';
import { HealthScoreCalculator, HealthScoreBreakdown } from './health-score.js';

export interface CoverageEntry {
  endpointPath: string;
  method: string;
  testedCategories: string[];
  totalTests: number;
  passed: number;
  failed: number;
}

export class CoverageMatrix {
  buildMatrix(endpoints: BlueprintEndpoint[], results: TestResult[]): CoverageEntry[] {
    return endpoints.map((ep) => {
      const epResults = results.filter((r) => r.endpointId === ep.id || r.request.url.endsWith(ep.path));
      const passed = epResults.filter((r) => r.status === 'passed').length;
      const failed = epResults.filter((r) => r.status === 'failed').length;

      const categories = new Set<string>();
      if (epResults.length > 0) categories.add('Happy Path');
      if (ep.fields.length > 0) categories.add('Validation');
      if (!ep.isPublic) categories.add('Security');

      return {
        endpointPath: ep.path,
        method: ep.method,
        testedCategories: Array.from(categories),
        totalTests: epResults.length,
        passed,
        failed,
      };
    });
  }
}

export class SummaryGenerator {
  private healthCalc = new HealthScoreCalculator();
  private coverageMatrix = new CoverageMatrix();

  generateMarkdown(
    projectName: string, 
    endpoints: BlueprintEndpoint[], 
    results: TestResult[], 
    durationMs: number
  ): string {
    const health = this.healthCalc.calculate(results);
    const matrix = this.coverageMatrix.buildMatrix(endpoints, results);
    const total = results.length;
    const passed = results.filter((r) => r.status === 'passed').length;
    const failed = results.filter((r) => r.status === 'failed').length;

    let md = `# Qawire API Intelligence & Test Report: ${projectName}\n\n`;
    md += `> **Execution Summary:** ${passed}/${total} passed (${health.passRate}%) | **Health Score:** ${health.score}/100 | **Duration:** ${(durationMs / 1000).toFixed(2)}s\n\n`;

    md += `## 1. Health Score Breakdown\n\n`;
    md += `| Metric | Score | Weight |\n|---|---|---|\n`;
    md += `| **Overall Health** | **${health.score}/100** | **100%** |\n`;
    md += `| Functional Pass Rate | ${health.passRate}% | 40% |\n`;
    md += `| Validation Handling | ${health.validationScore}% | 25% |\n`;
    md += `| Security Posture | ${health.securityScore}% | 20% |\n`;
    md += `| Latency SLA (<1s) | ${health.performanceScore}% | 15% |\n\n`;

    md += `## 2. Endpoint Coverage Matrix\n\n`;
    md += `| Method | Path | Tests Run | Passed | Failed | Status |\n|---|---|---|---|---|---|\n`;
    for (const m of matrix) {
      const statusIcon = m.failed === 0 && m.totalTests > 0 ? '✅ Passed' : m.failed > 0 ? '❌ Failed' : '⚠️ Untested';
      md += `| \`${m.method}\` | \`${m.endpointPath}\` | ${m.totalTests} | ${m.passed} | ${m.failed} | ${statusIcon} |\n`;
    }

    if (failed > 0) {
      md += `\n## 3. Failed Assertions & Edge Case Findings\n\n`;
      const failedResults = results.filter((r) => r.status === 'failed');
      for (const f of failedResults) {
        md += `### ❌ \`${f.request.method}\` ${f.request.url}\n`;
        md += `* **Status Received:** ${f.response?.statusCode ?? 0} ${f.response?.statusText ?? 'Error'}\n`;
        md += `* **Latency:** ${f.duration}ms\n`;
        md += `* **Failure Reason:** ${f.error?.message || 'Assertion mismatch'}\n\n`;
      }
    }

    return md;
  }
}

export * from './health-score.js';
