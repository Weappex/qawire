import fs from 'fs';
import path from 'path';
import {
  IngestionManager,
  AgentOrchestrator,
  ExecutionEngine,
  HealthScoreCalculator,
  RefineAgent,
  LLMClient,
  refineUnresolvedWithLLM,
  FrontendGuideBuilder,
  FrontendGuideWriter,
} from '@qawire/core';
import { AuthConfig, createId, Endpoint, Field, FrontendTargetStack, TestResult, ValidationRule } from '@qawire/shared';
import chalk from 'chalk';
import ora from 'ora';
import {
  renderResultsTable,
  renderHealthScoreBox,
  formatMethod,
  formatStatus,
} from '../utils/formatter.js';
import { ReportWriter } from '../utils/report-writer.js';
import { assertCliJunitGate } from '../utils/license.js';

export interface TestOptions {
  domain?: string;
  baseUrl?: string;
  type?: 'url' | 'openapi' | 'postman' | 'code' | 'graphql' | 'blueprint' | 'natural_language';
  authToken?: string;
  userBToken?: string;
  header?: string[];
  env?: string;
  categories?: string;
  maxDuration?: string;
  autoRefine?: boolean;
  config?: string;
  probeLive?: boolean;
  saveReport?: string;
  report?: 'html' | 'markdown' | 'json' | 'junit';
  frontendGuide?: string | boolean;
  saveGuide?: string;
  failUnder?: string;
  verbose?: boolean;
}

function resolveEnvTemplates(value: string): string {
  return value.replace(/\{\{env:([A-Z0-9_]+)\}\}/gi, (_, key) => process.env[key] || '');
}

function parseHeadersOption(headerArgs?: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of headerArgs || []) {
    const idx = h.indexOf(':');
    if (idx > 0) {
      out[h.slice(0, idx).trim()] = resolveEnvTemplates(h.slice(idx + 1).trim());
    }
  }
  return out;
}

export async function testCommand(targetSource: string | undefined, options: TestOptions): Promise<void> {
  // Load optional git-native .qawire/config.json if present or requested via --config
  let fileCfg: any = null;
  const cfgCandidate = options.config
    ? path.resolve(options.config)
    : path.resolve('.qawire/config.json');
  if (fs.existsSync(cfgCandidate)) {
    try {
      fileCfg = JSON.parse(resolveEnvTemplates(fs.readFileSync(cfgCandidate, 'utf-8')));
    } catch (err: any) {
      console.error(chalk.red(`Failed to parse config at ${cfgCandidate}: ${err.message}`));
      process.exit(1);
    }
  }

  const envProfile =
    options.env && fileCfg?.environments
      ? Array.isArray(fileCfg.environments)
        ? fileCfg.environments.find((e: any) => e.name?.toLowerCase() === options.env!.toLowerCase())
        : fileCfg.environments[options.env]
      : null;

  const rawSource = (targetSource || fileCfg?.sourceValue || envProfile?.baseUrl || fileCfg?.baseUrl || '').trim();
  if (!rawSource) {
    console.error(chalk.red('Missing <url> argument (and no .qawire/config.json sourceValue found).'));
    process.exit(1);
  }

  const cleanBaseUrl = (
    options.baseUrl ||
    envProfile?.baseUrl ||
    fileCfg?.baseUrl ||
    rawSource.replace(/\/(swagger|openapi).*$/i, '')
  ).trim();
  const isLocalDir = fs.existsSync(rawSource) && fs.statSync(rawSource).isDirectory();
  const inferredType =
    options.type ||
    fileCfg?.sourceType ||
    (isLocalDir
      ? 'code'
      : rawSource.endsWith('.json') || rawSource.includes('swagger') || rawSource.includes('openapi')
        ? 'openapi'
        : 'url');

  const authConfig: AuthConfig | null = options.authToken
    ? { type: 'bearer', token: resolveEnvTemplates(options.authToken) }
    : envProfile?.authConfig || fileCfg?.authConfig || null;

  const secondaryAuthConfig: AuthConfig | null = options.userBToken
    ? { type: 'bearer', token: resolveEnvTemplates(options.userBToken) }
    : fileCfg?.secondaryAuthConfig?.token || fileCfg?.secondaryAuthConfig?.apiKey
      ? fileCfg.secondaryAuthConfig
      : null;

  const sloMaxMs = options.maxDuration ? parseInt(options.maxDuration, 10) : fileCfg?.slo?.defaultMaxDurationMs;
  const sloConfig =
    sloMaxMs || fileCfg?.slo
      ? {
          ...(fileCfg?.slo || {}),
          ...(Number.isFinite(sloMaxMs) && sloMaxMs > 0 ? { defaultMaxDurationMs: sloMaxMs } : {}),
        }
      : undefined;

  const defaultHeaders: Record<string, string> = {
    ...(fileCfg?.headers || {}),
    ...(envProfile?.customHeaders || envProfile?.headers || {}),
    ...parseHeadersOption(options.header),
  };

  const runId = createId('run');
  const startTime = performance.now();

  console.log(chalk.bold(`\nTarget API: `) + chalk.cyan(cleanBaseUrl));

  // 1. Ingestion Phase
  const ingestSpinner = ora({
    text: chalk.cyan('Stage 1/3: Ingesting schema and discovering API endpoints...'),
    color: 'cyan',
  }).start();

  let blueprint;
  try {
    const ingestionManager = new IngestionManager();
    blueprint = await ingestionManager.ingest({
      projectId: 'cli_test',
      sourceType: inferredType,
      sourceValue: rawSource,
      baseUrl: cleanBaseUrl,
    });
    ingestSpinner.succeed(
      chalk.green(
        `Stage 1/3: Discovered ${chalk.bold(blueprint.endpoints.length)} endpoints across ${chalk.bold(blueprint.metadata?.title || 'API')}.`
      )
    );
  } catch (err: any) {
    ingestSpinner.fail(chalk.red(`Ingestion failed: ${err.message}`));
    process.exit(1);
  }

  // 2. AI Scenario Generation Phase
  const aiSpinner = ora({
    text: chalk.cyan('Stage 2/3: Orchestrating AI agents, building flows & test scenarios...'),
    color: 'cyan',
  }).start();

  let orchestrated;
  try {
    const orchestrator = new AgentOrchestrator();
    orchestrated = await orchestrator.processBlueprint('cli_test', blueprint, {
      domain: ((options.domain || fileCfg?.domain) as any) || 'ecommerce',
      probeLive: options.probeLive ?? Boolean(fileCfg?.probeLive),
    });

    let activeScenarios = orchestrated.scenarios;
    if (options.categories) {
      const allowed = new Set(
        options.categories
          .split(',')
          .map((c) => c.trim().toLowerCase())
          .filter(Boolean)
      );
      activeScenarios = activeScenarios.filter((s) => allowed.has((s.category || '').toLowerCase()));
    }
    orchestrated.scenarios = activeScenarios;

    aiSpinner.succeed(
      chalk.green(
        `Stage 2/3: Generated ${chalk.bold(orchestrated.scenarios.length)} test scenarios across ${chalk.bold(orchestrated.flows.length)} business flows.`
      )
    );
  } catch (err: any) {
    aiSpinner.fail(chalk.red(`AI Analysis failed: ${err.message}`));
    process.exit(1);
  }

  if (orchestrated.scenarios.length === 0) {
    console.log(chalk.yellow('\n⚠ No test scenarios generated. Please verify the target endpoints.'));
    return;
  }

  // 3. Execution Phase
  console.log(chalk.cyan(`\n⚡ Stage 3/3: Executing test scenarios with state machine & assertions...\n`));

  const runner = new ExecutionEngine();
  const executeSuite = async (scenariosList: typeof orchestrated.scenarios) => {
    let executedIndex = 0;
    const total = scenariosList.length;
    const res = await runner.execute({
      runId,
      projectId: 'cli_test',
      baseUrl: cleanBaseUrl || blueprint.metadata?.baseUrl || rawSource,
      scenarios: scenariosList,
      authConfig,
      secondaryAuthConfig,
      sloConfig,
      defaultHeaders: Object.keys(defaultHeaders).length > 0 ? defaultHeaders : undefined,
      onEvent: (event) => {
        if (event.type === 'scenario_completed') {
          executedIndex++;
          const r = event.data.result as TestResult | undefined;
          const status = r?.status || event.data.status || 'passed';
          const method = r?.request?.method || (r as any)?.requestData?.method || 'REQ';
          const scenarioName = r?.scenarioId || event.data.scenarioId || 'Scenario';
          const duration = r?.duration ?? event.data.durationMs ?? 0;
          const progress = `[${executedIndex}/${total}]`;
          const line = `${chalk.dim(progress)} ${formatStatus(status)} ${formatMethod(method)} ${chalk.white(scenarioName)} ${chalk.dim(`(${duration}ms)`)}`;

          if (options.verbose || status === 'failed') {
            console.log(line);
            const asts = r?.assertions || (r as any)?.assertionsData || [];
            for (const a of asts.filter((x: any) => !x.passed)) {
              console.log(chalk.red(`      ↳ ✗ ${a.description || a.type}: ${a.message || 'Assertion failed'}`));
            }
          } else {
            process.stdout.write(
              `\r${chalk.cyan('Running:')} ${progress} ${formatMethod(method)} ${chalk.dim(scenarioName.substring(0, 40))}`
            );
          }
        }
      },
    });
    process.stdout.write('\r' + ' '.repeat(80) + '\r');
    return res;
  };

  let execSummary = await executeSuite(orchestrated.scenarios);

  // Optional Self-Healing Auto-Refine Loop (Pass 1 deterministic + Pass 2 LLM)
  if (options.autoRefine && execSummary.failed > 0) {
    const failedResults = execSummary.results.filter((r) => r.status === 'failed');
    const refiner = new RefineAgent();
    const { updatedScenarios, result } = refiner.refine(
      runId,
      failedResults as any,
      orchestrated.scenarios as any,
      blueprint.endpoints as any
    );

    const updatedMap = new Map(updatedScenarios.map((s: any) => [s.id, s]));
    let totalRefined = result.scenariosRefined;

    const unresolvedFailed = failedResults.filter((r) => !updatedMap.has(r.scenarioId));
    if (unresolvedFailed.length > 0) {
      const llm = new LLMClient();
      if (llm.isConfigured) {
        const scMap = new Map(orchestrated.scenarios.map((s) => [s.id, s]));
        const unresolvedInputs = unresolvedFailed.slice(0, 45).map((r: any) => {
          const sc = scMap.get(r.scenarioId);
          const body = r.responseData?.body;
          const snippet =
            body === undefined || body === null
              ? null
              : typeof body === 'string'
                ? body.slice(0, 400)
                : JSON.stringify(body).slice(0, 400);
          return {
            scenarioId: r.scenarioId,
            scenarioName: sc?.name || r.scenarioId,
            category: sc?.category || 'unknown',
            method: r.requestData?.method || sc?.request?.method || 'GET',
            path: sc?.request?.path || r.requestData?.url || '/',
            statusCode: typeof r.responseData?.statusCode === 'number' ? r.responseData.statusCode : null,
            requestBody: r.requestData?.body ?? sc?.request?.body ?? null,
            responseBodySnippet: snippet,
            failedAssertions: Array.isArray(r.assertionsData)
              ? r.assertionsData.filter((a: any) => a && a.passed === false)
              : [],
            error: r.errorData || null,
          };
        });

        const llmPass = await refineUnresolvedWithLLM({
          llm,
          unresolvedFailures: unresolvedInputs,
          scenarios: orchestrated.scenarios as any,
          endpoints: blueprint.endpoints as any,
        });

        for (const sc of llmPass.updatedScenarios) {
          updatedMap.set(sc.id, sc);
        }
        totalRefined += llmPass.updatedScenarios.length;

        if (llmPass.apiBugs.length > 0) {
          console.log(
            chalk.yellow(
              `\n🐞 Auto-Refine detected ${llmPass.apiBugs.length} likely backend API bug(s):`
            )
          );
          for (const bug of llmPass.apiBugs) {
            console.log(chalk.yellow(`   • [${bug.method} ${bug.path}] ${bug.summary}`));
          }
        }
      }
    }

    if (totalRefined > 0) {
      console.log(
        chalk.magenta(
          `\n🔄 Auto-Refine: patched ${totalRefined} scenario(s) & ${result.fieldsUpdated} field rule(s). Re-running suite...\n`
        )
      );
      orchestrated.scenarios = orchestrated.scenarios.map((s) => updatedMap.get(s.id) || s);
      execSummary = await executeSuite(orchestrated.scenarios);
    }
  }

  // 4. Calculate Health Score
  const healthCalculator = new HealthScoreCalculator();
  const healthScore = healthCalculator.calculate(execSummary.results, orchestrated.scenarios);
  const durationMs = performance.now() - startTime;

  // 5. Output Summary Table & Health Score
  console.log(renderResultsTable(execSummary.results));
  console.log(
    renderHealthScoreBox(healthScore, {
      total: execSummary.total,
      passed: execSummary.passed,
      failed: execSummary.failed,
      durationMs,
    })
  );

  if (execSummary.sloReport) {
    const slo = execSummary.sloReport;
    console.log(
      chalk.cyan(
        `Latency Percentiles: P50 ${slo.p50DurationMs}ms | P95 ${slo.p95DurationMs}ms | Max ${slo.maxDurationMs}ms`
      )
    );
    if (slo.breaches.length > 0 || slo.breachedP95) {
      console.log(
        chalk.yellow(
          `⚠ SLO Breaches: ${slo.breaches.length} endpoint(s) exceeded latency budget${
            slo.breachedP95 ? ` (P95 ${slo.p95DurationMs}ms > ${slo.p95MaxDurationMs}ms)` : ''
          }`
        )
      );
    }
  }

  // 6. Report Export (Categorized via @qawire/core ReportWriter)
  if (options.saveReport || options.report) {
    if (options.report === 'junit') {
      assertCliJunitGate();
    }
    const reportData = {
      title: blueprint.metadata?.title || 'Qawire Test Run',
      baseUrl: cleanBaseUrl || blueprint.metadata?.baseUrl || rawSource,
      runId,
      timestamp: new Date().toISOString(),
      durationMs,
      total: execSummary.total,
      passed: execSummary.passed,
      failed: execSummary.failed,
      health: healthScore,
      results: execSummary.results,
      endpoints: blueprint.endpoints,
      scenarios: orchestrated.scenarios,
    };

    const ext = options.report === 'markdown' ? 'md' : options.report === 'junit' ? 'xml' : options.report || 'html';
    const outPath = options.saveReport || `qawire-report-${Date.now()}.${ext}`;
    const savedPath = ReportWriter.saveReport(reportData, outPath, options.report);
    console.log(chalk.bold.green(`\n📄 Categorized report exported to: `) + chalk.underline.cyan(savedPath));
  }

  // 6b. Post-Test Frontend Implementation Guide Export
  if (options.frontendGuide || options.saveGuide) {
    const rawStack = typeof options.frontendGuide === 'string' ? options.frontendGuide : 'agnostic';
    const stack: FrontendTargetStack = ['agnostic', 'nextjs', 'flutter', 'vue'].includes(rawStack)
      ? (rawStack as FrontendTargetStack)
      : 'agnostic';

    const fieldsByEndpoint = new Map<string, Field[]>();
    const validationsByEndpoint = new Map<string, ValidationRule[]>();
    const mappedEndpoints: Endpoint[] = blueprint.endpoints.map((ep: any) => {
      const epId = ep.id || createId('ep');
      const epFields: Field[] = (ep.fields || []).map((f: any, idx: number) => ({
        id: `fld_${epId}_${idx}`,
        endpointId: epId,
        location: f.location || 'body',
        name: f.name,
        path: f.path || f.name,
        parentPath: null,
        depth: 0,
        type: f.type || 'string',
        format: f.format || null,
        required: Boolean(f.required ?? f.isRequired),
        nullable: Boolean(f.nullable),
        minLength: f.minLength ?? null,
        maxLength: f.maxLength ?? null,
        pattern: f.pattern ?? null,
        minimum: f.minimum ?? null,
        maximum: f.maximum ?? null,
        exclusiveMin: false,
        exclusiveMax: false,
        multipleOf: null,
        minItems: null,
        maxItems: null,
        uniqueItems: false,
        enumValues: f.enumValues ?? null,
        isUnique: false,
        isForeignKey: Boolean(f.isForeignKey),
        foreignKeyRef: f.foreignKeyRef || null,
        description: f.description || null,
        example: f.example,
        defaultValue: null,
        discoveredBy: 'openapi_spec',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      fieldsByEndpoint.set(epId, epFields);
      validationsByEndpoint.set(epId, []);
      return {
        id: epId,
        projectId: 'cli_run',
        path: ep.path,
        method: ep.method,
        fullPath: ep.path,
        operationId: ep.operationId || null,
        summary: ep.summary || null,
        description: ep.description || null,
        tags: ep.tags || [],
        deprecated: false,
        authRequired: !ep.isPublic,
        authType: null,
        contentType: 'application/json',
        successStatusCode: 200,
        responseSchema: ep.responseSchema || null,
        discoveredBy: 'openapi_spec',
        confidence: 1,
        dependsOn: [],
        fieldCount: epFields.length,
        validationCount: 0,
        scenarioCount: 0,
        lastTestStatus: null,
        discoveredAt: new Date().toISOString(),
        lastProbedAt: null,
        lastTestedAt: null,
      };
    });

    const builder = new FrontendGuideBuilder();
    const guide = builder.build({
      project: {
        id: 'cli_run',
        name: blueprint.metadata?.title || 'Qawire API',
        description: null,
        baseUrl: cleanBaseUrl || blueprint.metadata?.baseUrl || rawSource,
        sourceType: (options.type || 'url') as any,
        sourceValue: rawSource,
        authConfig: authConfig || null,
        domain: (options.domain as any) || null,
        status: 'completed',
        lastScanAt: null,
        lastTestAt: new Date().toISOString(),
        endpointCount: mappedEndpoints.length,
        scenarioCount: orchestrated.scenarios.length,
        lastHealthScore: healthScore.score,
        config: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      endpoints: mappedEndpoints,
      fieldsByEndpoint,
      validationsByEndpoint,
      flows: orchestrated.flows as any,
      scenarios: orchestrated.scenarios,
      results: execSummary.results,
      options: { targetStack: stack, language: 'bilingual' },
    });

    const guideOut = options.saveGuide || `qawire-frontend-guide-${stack}-${Date.now()}.html`;
    const fmt = guideOut.endsWith('.md') ? 'markdown' : guideOut.endsWith('.json') ? 'json' : 'html';
    const savedGuidePath = FrontendGuideWriter.saveGuide(guide, guideOut, fmt);
    console.log(
      chalk.bold.cyan(`\n🧭 Frontend Implementation Guide (${stack}) exported to: `) +
        chalk.underline.cyan(savedGuidePath)
    );
  }

  // 7. CI/CD Threshold Check
  const minThreshold = options.failUnder ?? (fileCfg?.failUnder !== undefined ? String(fileCfg.failUnder) : undefined);
  if (minThreshold) {
    const minScore = parseInt(minThreshold, 10);
    if (!isNaN(minScore) && healthScore.score < minScore) {
      console.error(
        chalk.red.bold(
          `\n❌ CI FAILURE: Health score (${healthScore.score}) is below required threshold (${minScore}).`
        )
      );
      process.exit(1);
    }
  }

  if (execSummary.failed > 0 && !minThreshold) {
    console.log(chalk.yellow(`\n⚠ Completed with ${execSummary.failed} validation or security findings.`));
  } else {
    console.log(chalk.green(`\n✓ All test scenarios completed cleanly!`));
  }
}
