import { BlueprintEndpoint, BlueprintValidationRule, createId } from '@qawire/shared';
import { DataAgent } from './data-agent.js';

export interface ProbedValidationResult {
  endpointId: string;
  fieldName: string;
  ruleType: string;
  confirmedLive: boolean;
  httpStatus: number;
  serverErrorMessage?: string;
  testedPayload: any;
}

export class AnalyzerAgent {
  private dataAgent = new DataAgent();

  /**
   * Conducts live validation probing against target API endpoints.
   * Sends targeted mutation payloads (e.g. missing required fields, malformed formats)
   * to determine real live server-side validation behavior without needing access to source code.
   */
  async probeEndpointValidations(
    baseUrl: string, 
    endpoint: BlueprintEndpoint,
    authHeader?: string
  ): Promise<ProbedValidationResult[]> {
    const results: ProbedValidationResult[] = [];
    const normalizedBaseUrl = baseUrl.replace(/\/+$/, '');

    // Skip GET/DELETE if they don't have fields to probe
    if (!['POST', 'PUT', 'PATCH'].includes(endpoint.method) || endpoint.fields.length === 0) {
      return results;
    }

    const { valid, invalid } = this.dataAgent.generatePayloads(endpoint.fields);
    const targetUrl = `${normalizedBaseUrl}${endpoint.path}`;

    for (const testCase of invalid) {
      const payload = { ...valid };

      if (testCase.value === undefined) {
        delete payload[testCase.fieldName];
      } else {
        payload[testCase.fieldName] = testCase.value;
      }

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'User-Agent': 'Qawire-Validation-Probe/1.0',
        };
        if (authHeader) headers['Authorization'] = authHeader;

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 4000);

        const res = await fetch(targetUrl, {
          method: endpoint.method,
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        clearTimeout(timeout);

        let errorMessage = '';
        try {
          const body: any = await res.json();
          errorMessage = body.message || body.error || (Array.isArray(body.errors) ? body.errors.join(', ') : JSON.stringify(body));
        } catch {
          // Non-json response
        }

        // Live validation is confirmed if the server responds with 400 or 422
        const confirmed = res.status === 400 || res.status === 422;

        results.push({
          endpointId: endpoint.id || '',
          fieldName: testCase.fieldName,
          ruleType: testCase.scenarioType,
          confirmedLive: confirmed,
          httpStatus: res.status,
          serverErrorMessage: errorMessage,
          testedPayload: payload,
        });
      } catch (err: any) {
        // Target endpoint unreachable or network timeout
        results.push({
          endpointId: endpoint.id || '',
          fieldName: testCase.fieldName,
          ruleType: testCase.scenarioType,
          confirmedLive: false,
          httpStatus: 0,
          serverErrorMessage: err.message || 'Connection failed',
          testedPayload: payload,
        });
      }
    }

    return results;
  }
}
