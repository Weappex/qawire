import { TestResult, BlueprintEndpoint } from '@qawire/shared';

export interface RegressionItem {
  scenarioId: string;
  name: string;
  method: string;
  url: string;
  baseStatus: string;
  targetStatus: string;
  baseDurationMs: number;
  targetDurationMs: number;
  failureReason?: string;
}

export interface ContractDriftItem {
  type: 'endpoint_removed' | 'field_added_required' | 'type_changed' | 'validation_stricter';
  endpoint: string;
  method: string;
  field?: string;
  severity: 'breaking' | 'warning' | 'info';
  message: string;
}

export interface LatencyDriftItem {
  scenarioId: string;
  endpoint: string;
  method: string;
  baseDurationMs: number;
  targetDurationMs: number;
  deltaMs: number;
  percentChange: number;
}

export interface RegressionDiffReport {
  baseRunId: string;
  targetRunId: string;
  baseHealthScore: number;
  targetHealthScore: number;
  scoreDelta: number;
  overallStatus: 'improved' | 'regressed' | 'stable';
  regressionsCount: number;
  fixesCount: number;
  breakingChangesCount: number;
  matchedScenarioCount: number;
  unmatchedBaseCount: number;
  unmatchedTargetCount: number;
  scopeOverlapPct: number;
  scopeWarning?: string;
  regressions: RegressionItem[];
  fixes: RegressionItem[];
  contractDrift: ContractDriftItem[];
  latencyDrift: LatencyDriftItem[];
}

export class RegressionAnalyzer {
  /**
   * Compares two test runs and detects regressions, fixes, breaking contract changes, and latency drift.
   */
  static compare(params: {
    baseRun: { id: string; healthScore?: number | null };
    baseResults: TestResult[];
    targetRun: { id: string; healthScore?: number | null };
    targetResults: TestResult[];
    baseEndpoints?: BlueprintEndpoint[];
    targetEndpoints?: BlueprintEndpoint[];
    scenarios?: Array<{ id: string; name?: string | null }>;
  }): RegressionDiffReport {
    const {
      baseRun,
      baseResults,
      targetRun,
      targetResults,
      baseEndpoints,
      targetEndpoints,
      scenarios,
    } = params;

    const scenarioNameMap = new Map<string, string>();
    if (Array.isArray(scenarios)) {
      for (const sc of scenarios) {
        if (sc?.id && sc?.name) scenarioNameMap.set(sc.id, sc.name);
      }
    }

    const baseMap = new Map<string, TestResult>();
    for (const r of baseResults) {
      baseMap.set(r.scenarioId, r);
    }
    const targetIds = new Set(targetResults.map((r) => r.scenarioId));
    const baseIds = new Set(baseResults.map((r) => r.scenarioId));
    let matchedScenarioCount = 0;
    for (const id of targetIds) {
      if (baseIds.has(id)) matchedScenarioCount++;
    }
    const unmatchedBaseCount = Math.max(0, baseIds.size - matchedScenarioCount);
    const unmatchedTargetCount = Math.max(0, targetIds.size - matchedScenarioCount);
    const unionSize = baseIds.size + targetIds.size - matchedScenarioCount;
    const scopeOverlapPct =
      unionSize > 0 ? Math.round((matchedScenarioCount / unionSize) * 100) : 100;
    const scopeWarning =
      unionSize > 0 && scopeOverlapPct < 80
        ? `Runs have only ${scopeOverlapPct}% scenario overlap (${matchedScenarioCount} matched, ${unmatchedBaseCount} only in base, ${unmatchedTargetCount} only in target). Results may reflect different test filters rather than regressions.`
        : undefined;

    const regressions: RegressionItem[] = [];
    const fixes: RegressionItem[] = [];
    const latencyDrift: LatencyDriftItem[] = [];

    for (const targetRes of targetResults) {
      const baseRes = baseMap.get(targetRes.scenarioId);
      const req = targetRes.request || (targetRes as any).requestData;
      const resp = targetRes.response || (targetRes as any).responseData;
      const assertions = targetRes.assertions || (targetRes as any).assertionsData || [];
      const failedAst = assertions.find((a: any) => !a.passed);
      const method = req?.method || 'REQ';
      const url = req?.url || '-';

      if (baseRes) {
        const resolvedScenarioName =
          scenarioNameMap.get(targetRes.scenarioId) ||
          (targetRes as any).scenarioName ||
          targetRes.scenarioId;

        // 1. Detected Regression: Passed in base, failed in target
        if (baseRes.status === 'passed' && targetRes.status === 'failed') {
          regressions.push({
            scenarioId: targetRes.scenarioId,
            name: resolvedScenarioName,
            method,
            url,
            baseStatus: baseRes.status,
            targetStatus: targetRes.status,
            baseDurationMs: baseRes.duration,
            targetDurationMs: targetRes.duration,
            failureReason: failedAst?.message || (targetRes as any).error?.message || 'Scenario assertion failed',
          });
        }

        // 2. Detected Fix: Failed in base, passed in target
        if (baseRes.status === 'failed' && targetRes.status === 'passed') {
          fixes.push({
            scenarioId: targetRes.scenarioId,
            name: resolvedScenarioName,
            method,
            url,
            baseStatus: baseRes.status,
            targetStatus: targetRes.status,
            baseDurationMs: baseRes.duration,
            targetDurationMs: targetRes.duration,
          });
        }

        // 3. Significant Latency Drift (> 50% slower and > 50ms increase)
        if (targetRes.duration > baseRes.duration + 50 && targetRes.duration > baseRes.duration * 1.5) {
          const deltaMs = targetRes.duration - baseRes.duration;
          const percentChange = Math.round((deltaMs / Math.max(1, baseRes.duration)) * 100);
          latencyDrift.push({
            scenarioId: targetRes.scenarioId,
            endpoint: url,
            endpointPath: url,
            method,
            baseDurationMs: baseRes.duration,
            baseLatencyMs: baseRes.duration,
            targetDurationMs: targetRes.duration,
            targetLatencyMs: targetRes.duration,
            deltaMs,
            percentChange,
            increasePercentage: percentChange,
          } as any);
        }
      }
    }

    // 4. Contract Drift & Breaking Changes Detection
    const contractDrift: ContractDriftItem[] = [];
    if (baseEndpoints && targetEndpoints) {
      const targetEpMap = new Map<string, BlueprintEndpoint>();
      for (const ep of targetEndpoints) {
        targetEpMap.set(`${ep.method.toUpperCase()} ${ep.path}`, ep);
      }

      // Check for removed endpoints (Breaking Change!)
      for (const baseEp of baseEndpoints) {
        const key = `${baseEp.method.toUpperCase()} ${baseEp.path}`;
        if (!targetEpMap.has(key)) {
          contractDrift.push({
            type: 'endpoint_removed',
            endpoint: baseEp.path,
            method: baseEp.method,
            severity: 'breaking',
            message: `Endpoint ${key} was removed from the API contract`,
          });
        }
      }

      // Check for newly added required fields (Breaking Change!)
      for (const targetEp of targetEndpoints) {
        const key = `${targetEp.method.toUpperCase()} ${targetEp.path}`;
        const baseEp = baseEndpoints.find(
          b => b.method.toUpperCase() === targetEp.method.toUpperCase() && b.path === targetEp.path
        );

        if (baseEp) {
          const baseFields = new Set(baseEp.fields?.map(f => f.name) || []);
          for (const tf of targetEp.fields || []) {
            if (tf.isRequired || tf.required) {
              if (!baseFields.has(tf.name)) {
                contractDrift.push({
                  type: 'field_added_required',
                  endpoint: targetEp.path,
                  method: targetEp.method,
                  field: tf.name,
                  severity: 'breaking',
                  message: `New required field '${tf.name}' was added to ${key}`,
                });
              }
            }
          }
        }
      }
    }

    const baseScore = baseRun.healthScore ?? 100;
    const targetScore = targetRun.healthScore ?? 100;
    const scoreDelta = targetScore - baseScore;

    let overallStatus: 'improved' | 'regressed' | 'stable' = 'stable';
    if (regressions.length > 0 || scoreDelta < -2) {
      overallStatus = 'regressed';
    } else if (fixes.length > 0 || scoreDelta > 2) {
      overallStatus = 'improved';
    }

    return {
      baseRunId: baseRun.id,
      targetRunId: targetRun.id,
      baseHealthScore: baseScore,
      targetHealthScore: targetScore,
      scoreDelta,
      overallStatus,
      regressionsCount: regressions.length,
      fixesCount: fixes.length,
      breakingChangesCount: contractDrift.filter(c => c.severity === 'breaking').length,
      matchedScenarioCount,
      unmatchedBaseCount,
      unmatchedTargetCount,
      scopeOverlapPct,
      ...(scopeWarning ? { scopeWarning } : {}),
      regressions,
      fixes,
      contractDrift,
      latencyDrift,
    };
  }
}

