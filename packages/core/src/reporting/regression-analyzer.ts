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
  }): RegressionDiffReport {
    const { baseRun, baseResults, targetRun, targetResults, baseEndpoints, targetEndpoints } = params;

    const baseMap = new Map<string, TestResult>();
    for (const r of baseResults) {
      baseMap.set(r.scenarioId, r);
    }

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
        // 1. Detected Regression: Passed in base, failed in target
        if (baseRes.status === 'passed' && targetRes.status === 'failed') {
          regressions.push({
            scenarioId: targetRes.scenarioId,
            name: targetRes.scenarioId,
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
            name: targetRes.scenarioId,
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
      regressions,
      fixes,
      contractDrift,
      latencyDrift,
    };
  }
}

