import { TestScenario } from '@qawire/shared';

export class DagBuilder {
  /**
   * Returns a map of scenarioId -> missing prerequisite scenario IDs that are referenced
   * in `dependsOn` but absent from the provided execution slice.
   */
  findMissingDependencies(scenarios: TestScenario[]): Map<string, string[]> {
    const scenarioIds = new Set(scenarios.map((s) => s.id));
    const missing = new Map<string, string[]>();
    for (const sc of scenarios) {
      const missingDeps = (sc.dependsOn || []).filter(
        (depId) => depId && depId !== sc.id && !scenarioIds.has(depId)
      );
      if (missingDeps.length > 0) {
        missing.set(sc.id, Array.from(new Set(missingDeps)));
      }
    }
    return missing;
  }

  /**
   * Sort scenarios into an optimal dependency execution order.
   * Guarantees that any scenario in `dependsOn` executes before downstream scenarios,
   * while prioritizing auth, critical priority, happy path, and creation methods.
   */
  sortScenarios(scenarios: TestScenario[]): TestScenario[] {
    if (scenarios.length <= 1) return [...scenarios];

    // Tie-breaker comparator for scenarios with satisfied dependencies
    const tieBreaker = (a: TestScenario, b: TestScenario): number => {
      // 1. Auth endpoints run first in causal order: register -> login -> refresh -> others
      const authRank = (sc: TestScenario): number => {
        const p = (sc.request.path || '').toLowerCase();
        if (p.includes('register')) return 1;
        if (p.includes('login') || p.includes('signin') || p.endsWith('/token') || p.includes('authenticate')) return 2;
        if (p.includes('refresh')) return 3;
        if (p.includes('logout') || p.includes('revoke')) return 9;
        if (p.includes('/auth') || p.includes('/identity')) return 4;
        return 10;
      };
      const rankA = authRank(a);
      const rankB = authRank(b);
      if (rankA !== rankB && (rankA < 10 || rankB < 10)) {
        return rankA - rankB;
      }

      // 2. Priority order (critical -> high -> medium -> low)
      const priorityWeight: Record<string, number> = {
        critical: 1,
        high: 2,
        medium: 3,
        low: 4,
      };
      const prioA = priorityWeight[a.priority] || 5;
      const prioB = priorityWeight[b.priority] || 5;
      if (prioA !== prioB) return prioA - prioB;

      // 3. Category order: happy -> validation -> edge -> security
      const categoryWeight: Record<string, number> = {
        happy: 1,
        validation: 2,
        edge: 3,
        security: 4,
      };
      const catA = categoryWeight[a.category] || 5;
      const catB = categoryWeight[b.category] || 5;
      if (catA !== catB) return catA - catB;

      // 4. Method & Collection-before-Detail hierarchy:
      // Collection GETs (no {param}) run early to capture real seeded IDs before parameterized GET/PUT/DELETE.
      const methodWeight = (sc: TestScenario): number => {
        const m = sc.request.method.toUpperCase();
        const p = sc.request.path || '';
        const hasParam = /\{[^}]+\}/.test(p);
        if (p.toLowerCase().includes('revoke') || p.toLowerCase().includes('logout')) return 9;
        if (m === 'GET' && !hasParam) return 1;
        if (m === 'POST' && !hasParam) return 2;
        if (m === 'GET' && hasParam) return 3;
        if (m === 'POST' && hasParam) return 4;
        if (m === 'PUT') return 5;
        if (m === 'PATCH') return 6;
        if (m === 'DELETE') return 7;
        return 8;
      };
      return methodWeight(a) - methodWeight(b);
    };

    const scenarioMap = new Map<string, TestScenario>();
    scenarios.forEach((s) => scenarioMap.set(s.id, s));

    // Calculate in-degree (only count dependencies that exist in the active scenario list)
    const inDegree = new Map<string, number>();
    const dependents = new Map<string, string[]>(); // depId -> list of scenarios waiting for depId

    for (const sc of scenarios) {
      dependents.set(sc.id, []);
    }

    for (const sc of scenarios) {
      const validDeps = (sc.dependsOn || []).filter((depId) => scenarioMap.has(depId) && depId !== sc.id);
      inDegree.set(sc.id, validDeps.length);
      for (const depId of validDeps) {
        dependents.get(depId)?.push(sc.id);
      }
    }

    // Ready queue: scenarios with 0 unmet dependencies
    const ready: TestScenario[] = scenarios.filter((s) => (inDegree.get(s.id) || 0) === 0);
    ready.sort(tieBreaker);

    const result: TestScenario[] = [];
    const visited = new Set<string>();

    while (ready.length > 0) {
      // Pick best ready candidate according to tieBreaker
      const current = ready.shift()!;
      if (visited.has(current.id)) continue;
      visited.add(current.id);
      result.push(current);

      // Decrement in-degree for dependents
      const nextIds = dependents.get(current.id) || [];
      for (const nextId of nextIds) {
        const remaining = (inDegree.get(nextId) || 1) - 1;
        inDegree.set(nextId, remaining);
        if (remaining === 0) {
          const nextSc = scenarioMap.get(nextId);
          if (nextSc && !visited.has(nextId)) {
            // Insert in sorted order
            let insertIdx = 0;
            while (insertIdx < ready.length && tieBreaker(ready[insertIdx], nextSc) <= 0) {
              insertIdx++;
            }
            ready.splice(insertIdx, 0, nextSc);
          }
        }
      }
    }

    // Handle any circular dependencies or disconnected cycles by appending remaining scenarios
    if (result.length < scenarios.length) {
      const remainingScenarios = scenarios.filter((s) => !visited.has(s.id));
      remainingScenarios.sort(tieBreaker);
      result.push(...remainingScenarios);
    }

    return result;
  }
}
