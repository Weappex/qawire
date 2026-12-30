import { TestResult } from '@qawire/shared';

export interface HealthScoreBreakdown {
  score: number; // 0 - 100
  passRate: number; // 0 - 100
  validationScore: number; // 0 - 100
  securityScore: number; // 0 - 100
  performanceScore: number; // 0 - 100
}

export class HealthScoreCalculator {
  /**
   * Calculate API health score based on test results.
   * Weighting:
   * - Pass Rate: 40%
   * - Validation Coverage: 25%
   * - Security Posture: 20%
   * - Performance SLA (<1000ms): 15%
   */
  calculate(
    results: TestResult[],
    scenarios?: Array<{ id: string; category?: string | null; priority?: string | null }>
  ): HealthScoreBreakdown {
    if (results.length === 0) {
      return { score: 100, passRate: 100, validationScore: 100, securityScore: 100, performanceScore: 100 };
    }

    const activeResults = results.filter((r) => r.status !== 'skipped');
    if (activeResults.length === 0) {
      return { score: 100, passRate: 100, validationScore: 100, securityScore: 100, performanceScore: 100 };
    }

    const categoryByScenarioId = new Map<string, string>();
    const priorityByScenarioId = new Map<string, string>();
    if (scenarios) {
      for (const sc of scenarios) {
        if (sc.id && sc.category) {
          categoryByScenarioId.set(sc.id, sc.category);
        }
        if (sc.id && sc.priority) {
          priorityByScenarioId.set(sc.id, sc.priority);
        }
      }
    }

    const total = activeResults.length;
    const passedResults = activeResults.filter((r) => r.status === 'passed');
    const passed = passedResults.length;
    const passRate = Math.round((passed / total) * 100);

    // Validation tests (by scenario category metadata or legacy scenarioId naming)
    const validationTests = activeResults.filter((r) => {
      const cat = r.scenarioId ? categoryByScenarioId.get(r.scenarioId) : undefined;
      return (
        cat === 'validation' ||
        (r.scenarioId && r.scenarioId.includes('validation')) ||
        r.request?.url?.includes('validation')
      );
    });
    const validationScore = validationTests.length > 0
      ? Math.round((validationTests.filter((r) => r.status === 'passed').length / validationTests.length) * 100)
      : passRate;

    // Security tests: explicit security-category scenarios + any Layer-8 data exposure assertion failures
    const hasSecurityLeak = (r: TestResult): boolean => {
      const asserts = r.assertions || (r as any).assertionsData || [];
      return Array.isArray(asserts) && asserts.some((a: any) => !a.passed && a.type === 'security');
    };

    const securityTests = activeResults.filter((r) => {
      const cat = r.scenarioId ? categoryByScenarioId.get(r.scenarioId) : undefined;
      return cat === 'security' || (r.scenarioId && r.scenarioId.includes('security'));
    });

    const leakCount = activeResults.filter(hasSecurityLeak).length;
    let securityScore: number;
    if (securityTests.length > 0) {
      const secPassed = securityTests.filter((r) => r.status === 'passed' && !hasSecurityLeak(r)).length;
      const baseSecScore = Math.round((secPassed / securityTests.length) * 100);
      // Penalize non-security endpoints leaking stack traces / SQL errors / hashes
      const nonSecLeaks = activeResults.filter(
        (r) => !securityTests.includes(r) && hasSecurityLeak(r)
      ).length;
      const leakPenalty = Math.min(50, nonSecLeaks * 5);
      securityScore = Math.max(0, baseSecScore - leakPenalty);
    } else if (leakCount > 0) {
      securityScore = Math.max(0, Math.round(((total - leakCount) / total) * 100) - Math.min(40, leakCount * 5));
    } else {
      securityScore = 100;
    }

    // Performance tests (latency < 1000ms) computed strictly from passing/valid responses
    const fastPassing = passedResults.filter((r) => r.duration < 1000).length;
    const performanceScore =
      passedResults.length > 0 ? Math.round((fastPassing / passedResults.length) * 100) : 0;

    let compositeScore = Math.round(
      passRate * 0.40 +
      validationScore * 0.25 +
      securityScore * 0.20 +
      performanceScore * 0.15
    );

    // Cap score at 75 when any critical or happy-path scenario fails (prevents 90+ scores on broken auth/core routes)
    const hasCriticalOrHappyFailure = activeResults.some((r) => {
      if (r.status === 'passed') return false;
      const cat = r.scenarioId ? categoryByScenarioId.get(r.scenarioId) : undefined;
      const prio = r.scenarioId ? priorityByScenarioId.get(r.scenarioId) : undefined;
      return (
        cat === 'happy' ||
        prio === 'critical' ||
        Boolean(r.scenarioId && r.scenarioId.toLowerCase().includes('happy'))
      );
    });
    if (hasCriticalOrHappyFailure) {
      compositeScore = Math.min(compositeScore, 75);
    }

    return {
      score: Math.min(100, Math.max(0, compositeScore)),
      passRate,
      validationScore,
      securityScore,
      performanceScore,
    };
  }
}
