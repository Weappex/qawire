import {
  AuthConfig,
  ProjectPersona,
  TestScenario,
  TestResult,
  TestStatus,
  createId,
} from '@qawire/shared';
import { HttpClient } from './http-client.js';
import { ExecutionStateMachine, joinBaseUrlAndPath } from './state-machine.js';
import { AssertionEngine } from './assertion-engine.js';
import { DagBuilder } from './dag-builder.js';
import { RateLimiter } from './rate-limiter.js';
import { RetryHandler } from './retry-handler.js';
import { AuthHandler } from './auth-handler.js';
import { CleanupManager, CleanupSummary } from './cleanup-manager.js';

export interface ExecutionSloConfig {
  defaultMaxDurationMs?: number;
  p95MaxDurationMs?: number;
  validateResponseSchema?: boolean;
}

export interface SloBreach {
  scenarioId: string;
  method: string;
  url: string;
  durationMs: number;
  thresholdMs: number;
}

export interface SloReport {
  defaultMaxDurationMs?: number | null;
  p95MaxDurationMs?: number | null;
  p50DurationMs: number;
  p95DurationMs: number;
  maxDurationMs: number;
  breachedP95: boolean;
  breaches: SloBreach[];
}

export interface ExecutionOptions {
  runId: string;
  projectId: string;
  baseUrl: string;
  scenarios: TestScenario[];
  authConfig?: AuthConfig | null;
  secondaryAuthConfig?: AuthConfig | null;
  personas?: ProjectPersona[];
  defaultHeaders?: Record<string, string>;
  initialVariables?: Record<string, any>;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  rateLimitPerSec?: number;
  cleanupAfterRun?: boolean;
  checkDataExposure?: boolean;
  sloConfig?: ExecutionSloConfig;
  skipUnresolvedState?: boolean;
  skipMissingDependencies?: boolean;
  missingDependenciesByScenarioId?: Record<string, string[]>;
  isCancelled?: (runId: string) => boolean | Promise<boolean>;
  onEvent?: (event: {
    type: 'run_started' | 'scenario_started' | 'scenario_completed' | 'run_completed';
    data: any;
  }) => void;
}

export interface ExecutionSummary {
  runId: string;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  cancelled: boolean;
  durationMs: number;
  results: TestResult[];
  variables?: Record<string, any>;
  cleanup?: CleanupSummary;
  sloReport?: SloReport;
}

export class ExecutionEngine {
  private httpClient = new HttpClient();
  private assertionEngine = new AssertionEngine();
  private dagBuilder = new DagBuilder();

  /**
   * Execute a full test run with isolated state, auth resolution, rate limiting,
   * exponential retry backoff, 8-layer assertions, and optional LIFO cleanup.
   */
  async execute(options: ExecutionOptions): Promise<ExecutionSummary> {
    const startTime = performance.now();
    const stateMachine = new ExecutionStateMachine();
    const rateLimiter = new RateLimiter({ requestsPerSecond: options.rateLimitPerSec ?? 0 });
    const retryHandler = new RetryHandler({
      maxRetries: options.retries ?? 0,
      baseDelayMs: options.retryDelayMs ?? 500,
    });
    const authHandler = new AuthHandler(this.httpClient);
    const cleanupManager = new CleanupManager();

    // Seed state machine with initial variables if provided
    if (options.initialVariables) {
      for (const [k, v] of Object.entries(options.initialVariables)) {
        if (v !== undefined && v !== null) {
          stateMachine.setVariable(k, v);
        }
      }
    }

    const sortedScenarios = this.dagBuilder.sortScenarios(options.scenarios);
    const dagMissingDeps = options.skipMissingDependencies
      ? this.dagBuilder.findMissingDependencies(options.scenarios)
      : new Map<string, string[]>();
    const normalizedBaseUrl = options.baseUrl.replace(/\/+$/, '');

    // Smart multi-tenant auto-seeding when scenarios contain a tenant placeholder and no tenant var was provided
    const hasTenantVar = Boolean(
      stateMachine.getVariable('__tenant__') ||
        stateMachine.getVariable('tenant') ||
        stateMachine.getVariable('TENANT') ||
        stateMachine.getVariable('tenantId')
    );
    const tenantScenario = !hasTenantVar
      ? sortedScenarios.find((s) => /\{+[^}]*tenant[^}]*\}+/i.test(s.request?.path || ''))
      : undefined;

    if (tenantScenario) {
      let inferredTenant: string | undefined;

      // 1. Check defaultHeaders for X-Tenant-Id / tenant headers
      if (options.defaultHeaders) {
        for (const [hk, hv] of Object.entries(options.defaultHeaders)) {
          const hkl = hk.toLowerCase();
          if (
            (hkl === 'x-tenant-id' || hkl === 'x-tenant' || hkl === '__tenant__' || hkl === 'tenant') &&
            typeof hv === 'string' &&
            hv.trim()
          ) {
            inferredTenant = hv.trim();
            break;
          }
        }
      }

      // 2. Inspect baseUrl pathname against first scenario path segment following the tenant placeholder
      if (!inferredTenant) {
        const scSegs = (tenantScenario.request?.path || '').split('?')[0].split('/').filter(Boolean);
        const tenantIdx = scSegs.findIndex((seg) => /\{+[^}]*tenant[^}]*\}+/i.test(seg));
        const nextSeg = tenantIdx >= 0 ? scSegs[tenantIdx + 1] : undefined;
        if (nextSeg) {
          try {
            const baseSegs = new URL(normalizedBaseUrl).pathname.split('/').filter(Boolean);
            const matchIdx = baseSegs.findIndex(
              (seg, idx) => idx > 0 && seg.toLowerCase() === nextSeg.toLowerCase()
            );
            if (matchIdx > 0) {
              const candidate = baseSegs[matchIdx - 1];
              if (candidate && !['api', 'v1', 'v2', 'v3'].includes(candidate.toLowerCase())) {
                inferredTenant = candidate;
              }
            }
          } catch {
            // Ignore malformed URL fallback
          }
        }
      }

      const resolvedTenant = inferredTenant || 'default';
      stateMachine.setVariable('__tenant__', resolvedTenant);
      stateMachine.setVariable('tenant', resolvedTenant);
    }

    // Pre-acquire & lock configured auth token at run start so disposable auth scenarios
    // (like POST /auth/register or POST /auth/login) can never downgrade the runner session.
    if (options.authConfig && options.authConfig.type !== 'none') {
      try {
        await authHandler.resolveAuth(
          options.authConfig,
          stateMachine,
          normalizedBaseUrl,
          options.defaultHeaders
        );
      } catch {
        // Non-fatal: individual scenarios will retry auth resolution if needed
      }
    }

    // Pre-acquire optional Secondary User (User B) credentials in an isolated state machine for BOLA/IDOR tests
    let secondaryResolvedAuth: { headers: Record<string, string>; queryParams: Record<string, string> } | null = null;
    if (options.secondaryAuthConfig && options.secondaryAuthConfig.type !== 'none') {
      try {
        const secondaryStateMachine = new ExecutionStateMachine();
        for (const [k, v] of Object.entries(stateMachine.getAllVariables())) {
          if (!/TOKEN/i.test(k) && v !== undefined && v !== null) {
            secondaryStateMachine.setVariable(k, v);
          }
        }
        secondaryResolvedAuth = await authHandler.resolveAuth(
          options.secondaryAuthConfig,
          secondaryStateMachine,
          normalizedBaseUrl,
          options.defaultHeaders
        );
        const secToken = secondaryStateMachine.getVariable('AUTH_TOKEN');
        if (secToken && !stateMachine.getVariable('USERB_TOKEN')) {
          stateMachine.setVariable('USERB_TOKEN', secToken);
        }
      } catch {
        // Non-fatal: BOLA probes will skip if no secondary credentials resolved
      }
    }

    const results: TestResult[] = [];
    const sloBreaches: SloBreach[] = [];
    const executedDurations: number[] = [];
    const personaAuthCache = new Map<
      string,
      { headers: Record<string, string>; queryParams: Record<string, string>; isNone: boolean }
    >();
    const configuredPersonas = Array.isArray(options.personas) ? options.personas : [];

    const resolveDynamicPersona = async (
      personaKey: string
    ): Promise<{ headers: Record<string, string>; queryParams: Record<string, string>; isNone: boolean } | null> => {
      const normalizedKey = personaKey.trim().toLowerCase();
      const matched = configuredPersonas.find(
        (p) =>
          p.key.toLowerCase() === normalizedKey ||
          p.id.toLowerCase() === normalizedKey ||
          p.name.toLowerCase() === normalizedKey
      );
      if (!matched) return null;

      if (personaAuthCache.has(matched.id)) {
        return personaAuthCache.get(matched.id)!;
      }

      const basePersonaHeaders: Record<string, string> = { ...(matched.customHeaders || {}) };
      if (!matched.authConfig || matched.authConfig.type === 'none') {
        const res = { headers: basePersonaHeaders, queryParams: {}, isNone: true };
        personaAuthCache.set(matched.id, res);
        return res;
      }

      const personaState = new ExecutionStateMachine();
      for (const [k, v] of Object.entries(stateMachine.getAllVariables())) {
        if (!/TOKEN/i.test(k) && v !== undefined && v !== null) {
          personaState.setVariable(k, v);
        }
      }
      const resolved = await authHandler.resolveAuth(
        matched.authConfig,
        personaState,
        normalizedBaseUrl,
        { ...(options.defaultHeaders || {}), ...basePersonaHeaders }
      );
      const tokenVal = personaState.getVariable('AUTH_TOKEN');
      if (tokenVal) {
        stateMachine.setVariable(`${matched.key.toUpperCase()}_TOKEN`, tokenVal);
      }

      const finalAuth = {
        headers: { ...basePersonaHeaders, ...resolved.headers },
        queryParams: { ...resolved.queryParams },
        isNone: false,
      };
      personaAuthCache.set(matched.id, finalAuth);
      return finalAuth;
    };

    let passedCount = 0;
    let failedCount = 0;
    let skippedCount = 0;
    let cancelled = false;

    const checkCancelled = async (): Promise<boolean> => {
      if (!options.isCancelled) return false;
      return Boolean(await options.isCancelled(options.runId));
    };

    options.onEvent?.({
      type: 'run_started',
      data: {
        runId: options.runId,
        projectId: options.projectId,
        totalScenarios: sortedScenarios.length,
        timestamp: new Date().toISOString(),
      },
    });

    for (let i = 0; i < sortedScenarios.length; i++) {
      if (await checkCancelled()) {
        cancelled = true;
        skippedCount += sortedScenarios.length - i;
        break;
      }

      const scenario = sortedScenarios[i];
      const resultId = createId('res');

      options.onEvent?.({
        type: 'scenario_started',
        data: {
          runId: options.runId,
          scenarioId: scenario.id,
          name: scenario.name,
          index: i + 1,
          total: sortedScenarios.length,
        },
      });

      // Respect rate limiter before sending request
      await rateLimiter.acquire(checkCancelled);
      if (await checkCancelled()) {
        cancelled = true;
        skippedCount += sortedScenarios.length - i;
        break;
      }

      const emitSkipped = (message: string, headers: Record<string, string> = {}) => {
        skippedCount++;
        const skippedResult: TestResult = {
          id: resultId,
          runId: options.runId,
          scenarioId: scenario.id,
          endpointId: scenario.endpointId,
          status: 'skipped',
          duration: 0,
          request: {
            method: scenario.request.method,
            url: joinBaseUrlAndPath(normalizedBaseUrl, scenario.request.path),
            headers,
            body: scenario.request.body,
            sentAt: new Date().toISOString(),
          },
          response: null,
          assertions: [],
          assertionsPassed: 0,
          assertionsFailed: 0,
          error: {
            type: 'engine',
            message,
            stack: null,
          },
          retryCount: 0,
          createdAt: new Date().toISOString(),
        };
        results.push(skippedResult);
        options.onEvent?.({
          type: 'scenario_completed',
          data: {
            runId: options.runId,
            scenarioId: scenario.id,
            status: 'skipped',
            durationMs: 0,
            statusCode: 0,
            progress: `${i + 1}/${sortedScenarios.length}`,
            result: skippedResult,
          },
        });
      };

      // Skip scenarios whose declared dependsOn prerequisites are absent from the execution slice
      const missingDeps =
        options.missingDependenciesByScenarioId?.[scenario.id] ??
        (options.skipMissingDependencies ? dagMissingDeps.get(scenario.id) : undefined);
      if (missingDeps && missingDeps.length > 0) {
        emitSkipped(
          `Skipped: missing prerequisite scenario(s) excluded from run: ${missingDeps.join(', ')}`
        );
        continue;
      }

      // 1. Prepare dynamic URL, headers, query params, and body
      const strictState = Boolean(options.skipUnresolvedState);
      const unresolvedStateKeys = new Set<string>();
      if (strictState) {
        for (const reqKey of stateMachine.findMissingRequiredStateKeys(scenario.requiresState)) {
          unresolvedStateKeys.add(reqKey);
        }
      }
      const pathInterp = stateMachine.interpolateWithReport(scenario.request.path, {
        allowFakeUuidFallback: !strictState,
      });
      if (strictState) {
        for (const u of pathInterp.unresolved) unresolvedStateKeys.add(u);
      }
      const resolvedPath = pathInterp.value;
      let targetUrl = joinBaseUrlAndPath(normalizedBaseUrl, resolvedPath);

      const scenarioHeaders = scenario.request.headers || {};
      const scenarioHeaderLowerKeys = new Set(
        Object.keys(scenarioHeaders).map((k) => k.toLowerCase())
      );
      const explicitAuthKey = Object.keys(scenarioHeaders).find(
        (k) => k.toLowerCase() === 'authorization'
      );
      const hasExplicitEmptyAuthHeader =
        explicitAuthKey !== undefined &&
        String(scenarioHeaders[explicitAuthKey] ?? '').trim() === '';

      const rawHeaders: Record<string, string> = {
        ...(options.defaultHeaders || {}),
        ...scenarioHeaders,
      };

      // Resolve project or scenario-level AuthConfig (skipping broken-auth probes & explicit opt-outs)
      const isMissingAuthProbe =
        scenario.subcategory === 'broken_auth' ||
        scenario.name.includes('Missing Auth') ||
        scenario.request.authOverride?.type === 'none' ||
        hasExplicitEmptyAuthHeader;

      if (hasExplicitEmptyAuthHeader || scenario.request.authOverride?.type === 'none') {
        for (const k of Object.keys(rawHeaders)) {
          if (k.toLowerCase() === 'authorization') {
            delete rawHeaders[k];
          }
        }
      }
      const requestedPersona = (scenario as any).persona || scenario.request.persona;
      const matchedDynamicPersona =
        !isMissingAuthProbe && requestedPersona && requestedPersona !== 'default'
          ? await resolveDynamicPersona(requestedPersona)
          : null;
      const isSecondaryUserProbe =
        !matchedDynamicPersona &&
        (requestedPersona === 'userB' || scenario.subcategory === 'bola_idor');

      if (matchedDynamicPersona) {
        // Explicit configured Project Persona (e.g. 'customer', 'manager', 'guest') — isolated session
        for (const [hk, hv] of Object.entries(matchedDynamicPersona.headers)) {
          rawHeaders[hk] = hv;
        }
        if (Object.keys(matchedDynamicPersona.queryParams).length > 0) {
          try {
            const parsed = new URL(targetUrl);
            for (const [qk, qv] of Object.entries(matchedDynamicPersona.queryParams)) {
              parsed.searchParams.set(qk, qv);
            }
            targetUrl = parsed.toString();
          } catch {
            // Ignore malformed URL fallback
          }
        }
      } else if (isSecondaryUserProbe) {
        const userBToken =
          stateMachine.getVariable('USERB_TOKEN') || stateMachine.getVariable('TOKEN_USERB');
        const hasSecondaryHeader =
          Boolean(secondaryResolvedAuth && Object.keys(secondaryResolvedAuth.headers).length > 0) ||
          Boolean(secondaryResolvedAuth && Object.keys(secondaryResolvedAuth.queryParams).length > 0);

        if (!userBToken && !hasSecondaryHeader) {
          skippedCount++;
          const skippedResult: TestResult = {
            id: resultId,
            runId: options.runId,
            scenarioId: scenario.id,
            endpointId: scenario.endpointId,
            status: 'skipped',
            duration: 0,
            request: {
              method: scenario.request.method,
              url: targetUrl,
              headers: rawHeaders,
              body: scenario.request.body,
              sentAt: new Date().toISOString(),
            },
            response: null,
            assertions: [],
            assertionsPassed: 0,
            assertionsFailed: 0,
            error: {
              type: 'network',
              message: 'Skipped BOLA/IDOR probe: secondary user (userB) auth not configured',
              stack: null,
            },
            retryCount: 0,
            createdAt: new Date().toISOString(),
          };
          results.push(skippedResult);
          options.onEvent?.({
            type: 'scenario_completed',
            data: {
              runId: options.runId,
              scenarioId: scenario.id,
              status: 'skipped',
              durationMs: 0,
              statusCode: 0,
              progress: `${i + 1}/${sortedScenarios.length}`,
              result: skippedResult,
            },
          });
          continue;
        }

        if (secondaryResolvedAuth) {
          for (const [hk, hv] of Object.entries(secondaryResolvedAuth.headers)) {
            rawHeaders[hk] = hv;
          }
          if (Object.keys(secondaryResolvedAuth.queryParams).length > 0) {
            try {
              const parsed = new URL(targetUrl);
              for (const [qk, qv] of Object.entries(secondaryResolvedAuth.queryParams)) {
                parsed.searchParams.set(qk, qv);
              }
              targetUrl = parsed.toString();
            } catch {
              // Ignore malformed URL fallback
            }
          }
        }
        if (userBToken && !rawHeaders['Authorization'] && !rawHeaders['authorization']) {
          rawHeaders['Authorization'] = `Bearer ${userBToken}`;
        }
      } else if (!isMissingAuthProbe) {
        const effectiveAuthConfig =
          scenario.request.authOverride !== undefined
            ? scenario.request.authOverride
            : options.authConfig;

        if (effectiveAuthConfig && effectiveAuthConfig.type !== 'none') {
          const resolvedAuth = await authHandler.resolveAuth(
            effectiveAuthConfig,
            stateMachine,
            normalizedBaseUrl,
            options.defaultHeaders
          );
          for (const [hk, hv] of Object.entries(resolvedAuth.headers)) {
            if (!scenarioHeaderLowerKeys.has(hk.toLowerCase()) && !rawHeaders[hk] && !rawHeaders[hk.toLowerCase()]) {
              rawHeaders[hk] = hv;
            }
          }
          if (Object.keys(resolvedAuth.queryParams).length > 0) {
            try {
              const parsed = new URL(targetUrl);
              for (const [qk, qv] of Object.entries(resolvedAuth.queryParams)) {
                if (!parsed.searchParams.has(qk)) {
                  parsed.searchParams.set(qk, qv);
                }
              }
              targetUrl = parsed.toString();
            } catch {
              // Ignore malformed URL fallback
            }
          }
        }

        // Auto-inject Bearer token based on requested Persona or fallback to activeToken
        const activeToken = stateMachine.getVariable('AUTH_TOKEN');
        let effectiveToken = activeToken;

        if (requestedPersona && requestedPersona !== 'default') {
          const pKey = `${requestedPersona.toUpperCase()}_TOKEN`;
          const altPKey = `TOKEN_${requestedPersona.toUpperCase()}`;
          effectiveToken =
            stateMachine.getVariable(pKey) ||
            stateMachine.getVariable(altPKey) ||
            activeToken;
        }

        if (effectiveToken && !rawHeaders['Authorization'] && !rawHeaders['authorization']) {
          rawHeaders['Authorization'] = `Bearer ${effectiveToken}`;
        }
      }

      // Append explicit scenario query params if present
      if (scenario.request.query && Object.keys(scenario.request.query).length > 0) {
        try {
          const parsed = new URL(targetUrl);
          for (const [qk, qv] of Object.entries(scenario.request.query)) {
            if (qv !== undefined && qv !== null && !parsed.searchParams.has(qk)) {
              const qInterp = stateMachine.interpolateWithReport(String(qv), {
                allowFakeUuidFallback: !strictState,
              });
              if (strictState) {
                for (const u of qInterp.unresolved) unresolvedStateKeys.add(u);
              }
              parsed.searchParams.set(qk, qInterp.value);
            }
          }
          targetUrl = parsed.toString();
        } catch {
          // Ignore malformed URL fallback
        }
      }

      const headersInterp = stateMachine.interpolateObjectWithReport(rawHeaders, {
        preserveTypes: false,
        allowFakeUuidFallback: !strictState,
      });
      const bodyInterp = stateMachine.interpolateObjectWithReport(scenario.request.body, {
        allowFakeUuidFallback: !strictState,
      });
      if (strictState) {
        for (const u of headersInterp.unresolved) unresolvedStateKeys.add(u);
        for (const u of bodyInterp.unresolved) unresolvedStateKeys.add(u);
        if (unresolvedStateKeys.size > 0) {
          emitSkipped(
            `Skipped: unresolved state variable(s): ${Array.from(unresolvedStateKeys).join(', ')}`,
            headersInterp.value
          );
          continue;
        }
      }

      const resolvedHeaders = headersInterp.value;
      let resolvedBody = bodyInterp.value;

      // Prevent 415 Unsupported Media Type on POST/PUT/PATCH/DELETE endpoints with no body parameters
      const methodUpper = scenario.request.method.toUpperCase();
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(methodUpper) && resolvedBody === undefined) {
        resolvedBody = {};
        if (!resolvedHeaders['Content-Type'] && !resolvedHeaders['content-type']) {
          resolvedHeaders['Content-Type'] = 'application/json';
        }
      }

      // 2. Execute HTTP Call with RetryHandler
      const sentAt = new Date().toISOString();
      const { response, retryCount } = await retryHandler.execute(
        () =>
          this.httpClient.request({
            url: targetUrl,
            method: scenario.request.method,
            headers: resolvedHeaders,
            body: resolvedBody,
            timeoutMs: options.timeoutMs,
          }),
        {
          isCancelled: checkCancelled,
          onRetry: (_attempt, _delayMs, res) => {
            if (res.statusCode === 429) {
              rateLimiter.applyRetryAfter(res.headers['retry-after']);
            }
          },
        }
      );
      const receivedAt = new Date().toISOString();

      // 3. Evaluate Expectations (all 8 layers including JSON Schema, SLO budget, Security Exposure, Business Logic)
      const effectiveExpected = { ...scenario.expected };
      if (options.sloConfig?.validateResponseSchema === false) {
        effectiveExpected.bodySchema = null;
      }
      if (
        options.sloConfig?.defaultMaxDurationMs &&
        (scenario.category === 'happy' || scenario.category === 'business')
      ) {
        effectiveExpected.maxDuration = effectiveExpected.maxDuration
          ? Math.min(effectiveExpected.maxDuration, options.sloConfig.defaultMaxDurationMs)
          : options.sloConfig.defaultMaxDurationMs;
      }

      executedDurations.push(response.durationMs);
      if (effectiveExpected.maxDuration && response.durationMs > effectiveExpected.maxDuration) {
        sloBreaches.push({
          scenarioId: scenario.id,
          method: scenario.request.method,
          url: targetUrl,
          durationMs: response.durationMs,
          thresholdMs: effectiveExpected.maxDuration,
        });
      }

      const assertions = await this.assertionEngine.evaluateAll(
        resultId,
        effectiveExpected,
        response,
        {
          baseUrl: normalizedBaseUrl,
          httpClient: this.httpClient,
          stateMachine,
          defaultHeaders: resolvedHeaders,
          requestBody: resolvedBody,
          checkDataExposure: options.checkDataExposure,
        }
      );
      const assertionsPassed = assertions.filter((a) => a.passed).length;
      const assertionsFailed = assertions.filter((a) => !a.passed).length;
      const allPassed = assertionsFailed === 0 && !response.isError;
      const status: TestStatus = allPassed ? 'passed' : 'failed';

      // Extract state variables on 2xx responses ONLY for happy-path / business-flow scenarios
      // so security probes (SQLi / Mass Assignment) and negative validation tests never pollute state IDs.
      const is2xxResponse = response.statusCode >= 200 && response.statusCode < 300 && !response.isError;
      const canExtractState =
        scenario.category === 'happy' ||
        scenario.category === 'business' ||
        Boolean(scenario.flowId);
      if ((allPassed || is2xxResponse) && canExtractState) {
        const extractors = Object.entries(scenario.producesState || {}).map(
          ([targetVariable, jsonPath]) => ({
            targetVariable,
            jsonPath,
          })
        );
        stateMachine.extractFromResponse(response.body, extractors, {
          method: scenario.request.method,
          path: scenario.request.path,
          requestBody: resolvedBody,
        });
      }

      if (allPassed) {
        passedCount++;

        // 5. Track created resources for LIFO cleanup when cleanupAfterRun is enabled
        if (options.cleanupAfterRun) {
          cleanupManager.trackFromResponse({
            method: scenario.request.method,
            requestUrl: targetUrl,
            statusCode: response.statusCode,
            responseBody: response.body,
            headers: resolvedHeaders,
          });
        }
      } else {
        failedCount++;
      }

      const isNetworkFailure = response.statusCode === 0 && Boolean(response.errorMessage);
      const failureMessage = !allPassed
        ? (isNetworkFailure ? response.errorMessage : undefined) ||
          assertions.find((a) => !a.passed)?.message ||
          response.errorMessage ||
          `HTTP ${response.statusCode}`
        : null;

      const testResult: TestResult = {
        id: resultId,
        runId: options.runId,
        scenarioId: scenario.id,
        endpointId: scenario.endpointId,
        status,
        duration: response.durationMs,
        request: {
          method: scenario.request.method,
          url: targetUrl,
          headers: resolvedHeaders,
          body: resolvedBody,
          sentAt,
        },
        response: {
          statusCode: response.statusCode,
          statusText: response.statusText,
          headers: response.headers,
          body: response.body,
          rawBody: typeof response.body === 'string' ? response.body : JSON.stringify(response.body),
          bodySize: response.bodySizeBytes,
          receivedAt,
        },
        assertions,
        assertionsPassed,
        assertionsFailed,
        error: failureMessage
          ? { type: isNetworkFailure ? 'network' : 'assertion', message: failureMessage, stack: null }
          : null,
        retryCount,
        createdAt: new Date().toISOString(),
      };

      results.push(testResult);

      options.onEvent?.({
        type: 'scenario_completed',
        data: {
          runId: options.runId,
          scenarioId: scenario.id,
          status,
          durationMs: response.durationMs,
          statusCode: response.statusCode,
          progress: `${i + 1}/${sortedScenarios.length}`,
          result: testResult,
        },
      });
    }

    // 6. Optional LIFO Cleanup Stage (non-fatal warnings only)
    let cleanup: CleanupSummary | undefined;
    if (options.cleanupAfterRun && cleanupManager.getQueue().length > 0) {
      const cleanupHeaders: Record<string, string> = { ...(options.defaultHeaders || {}) };
      const token = stateMachine.getVariable('AUTH_TOKEN');
      if (token && !cleanupHeaders['Authorization'] && !cleanupHeaders['authorization']) {
        cleanupHeaders['Authorization'] = `Bearer ${token}`;
      }
      cleanup = await cleanupManager.cleanup(this.httpClient, cleanupHeaders);
    }

    const durationMs = Math.round(performance.now() - startTime);

    const sortedDurations = [...executedDurations].sort((a, b) => a - b);
    const percentile = (p: number): number => {
      if (sortedDurations.length === 0) return 0;
      const idx = Math.min(
        sortedDurations.length - 1,
        Math.max(0, Math.ceil((p / 100) * sortedDurations.length) - 1)
      );
      return sortedDurations[idx];
    };
    const p50DurationMs = percentile(50);
    const p95DurationMs = percentile(95);
    const maxDurationMs = sortedDurations.length > 0 ? sortedDurations[sortedDurations.length - 1] : 0;
    const p95Threshold = options.sloConfig?.p95MaxDurationMs ?? null;
    const breachedP95 = p95Threshold !== null && p95DurationMs > p95Threshold;

    const summary: ExecutionSummary = {
      runId: options.runId,
      total: sortedScenarios.length,
      passed: passedCount,
      failed: failedCount,
      skipped: skippedCount,
      cancelled,
      durationMs,
      results,
      variables: stateMachine.getAllVariables(),
      cleanup,
      sloReport: {
        defaultMaxDurationMs: options.sloConfig?.defaultMaxDurationMs ?? null,
        p95MaxDurationMs: p95Threshold,
        p50DurationMs,
        p95DurationMs,
        maxDurationMs,
        breachedP95,
        breaches: sloBreaches,
      },
    };

    options.onEvent?.({
      type: 'run_completed',
      data: summary,
    });

    return summary;
  }
}

export * from './http-client.js';
export * from './state-machine.js';
export * from './assertion-engine.js';
export * from './dag-builder.js';
export * from './rate-limiter.js';
export * from './retry-handler.js';
export * from './auth-handler.js';
export * from './cleanup-manager.js';
export * from './expression-evaluator.js';
