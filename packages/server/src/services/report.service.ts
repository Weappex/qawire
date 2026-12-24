import { eq, desc, and, ne } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  projects,
  endpoints,
  testScenarios,
  testRuns,
  testResults,
  reports,
  protocolRuns,
  loadRuns,
} from '../db/schema.js';
import {
  HealthScoreCalculator,
  RegressionAnalyzer,
  ReportWriter,
  ReportData,
  ExecutiveAuditReportWriter,
} from '@qawire/core';
import { createId, buildReportHierarchy, type ExecutiveAuditReportOptions } from '@qawire/shared';

const healthCalculator = new HealthScoreCalculator();

export function computeHealthGrade(score: number): string {
  if (score >= 95) return 'A+';
  if (score >= 90) return 'A';
  if (score >= 85) return 'B+';
  if (score >= 75) return 'B';
  if (score >= 70) return 'C+';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

export class ReportService {
  /**
   * Build and persist a full Report row for a completed/cancelled test run.
   */
  async persistReportForRun(runId: string): Promise<any | null> {
    const run = await db.query.testRuns.findFirst({
      where: eq(testRuns.id, runId),
    });
    if (!run) return null;

    const [project, projectEndpoints, projectScenarios, results] = await Promise.all([
      db.query.projects.findFirst({ where: eq(projects.id, run.projectId) }),
      db.query.endpoints.findMany({ where: eq(endpoints.projectId, run.projectId) }),
      db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, run.projectId) }),
      db.query.testResults.findMany({ where: eq(testResults.runId, runId) }),
    ]);

    const scenarioMap = new Map(projectScenarios.map((s) => [s.id, s]));
    const endpointMap = new Map(projectEndpoints.map((e) => [e.id, e]));

    const normalizedResults = results.map((r) => ({
      ...r,
      request: r.requestData as any,
      response: r.responseData as any,
      assertions: (r.assertionsData as any[]) || [],
      error: r.errorData as any,
    }));

    const health = healthCalculator.calculate(normalizedResults as any, projectScenarios);
    const grade = computeHealthGrade(health.score);

    const hierarchy = buildReportHierarchy({
      endpoints: projectEndpoints,
      scenarios: projectScenarios,
      results: normalizedResults,
      includePayloads: false,
    });

    const durations = normalizedResults.map((r) => r.duration || 0);
    const avgResponseTime =
      durations.length > 0
        ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
        : 0;
    const maxResponseTime = durations.length > 0 ? Math.max(...durations) : 0;

    const testedEndpointIds = new Set(normalizedResults.map((r) => r.endpointId));
    const passedCount = normalizedResults.filter((r) => r.status === 'passed').length;
    const failedCount = normalizedResults.filter((r) => r.status === 'failed').length;
    const executedCount = normalizedResults.length;
    const passRate = executedCount > 0 ? Number(((passedCount / executedCount) * 100).toFixed(1)) : 0;

    // Build coverage matrix per endpoint × category
    const matrix = projectEndpoints.map((ep) => {
      const epResults = normalizedResults.filter((r) => r.endpointId === ep.id);
      const statusForCat = (cat: string): string => {
        const catRes = epResults.filter((r) => scenarioMap.get(r.scenarioId)?.category === cat);
        if (catRes.length === 0) return 'untested';
        const p = catRes.filter((r) => r.status === 'passed').length;
        if (p === catRes.length) return 'passed';
        if (p === 0) return 'failed';
        return 'partial';
      };

      return {
        endpointId: ep.id,
        endpoint: `${ep.method} ${ep.path}`,
        happy: statusForCat('happy'),
        validation: statusForCat('validation'),
        security: statusForCat('security'),
        edge: statusForCat('edge'),
      };
    });

    // Build category breakdown
    const catTotals = new Map<string, { total: number; passed: number; failed: number }>();
    for (const r of normalizedResults) {
      const cat = scenarioMap.get(r.scenarioId)?.category || 'general';
      const entry = catTotals.get(cat) || { total: 0, passed: 0, failed: 0 };
      entry.total++;
      if (r.status === 'passed') entry.passed++;
      else entry.failed++;
      catTotals.set(cat, entry);
    }

    const byCategory = Array.from(catTotals.entries()).map(([category, c]) => ({
      category,
      total: c.total,
      passed: c.passed,
      failed: c.failed,
      passRate: c.total > 0 ? Number(((c.passed / c.total) * 100).toFixed(1)) : 0,
    }));

    // Build actionable findings from failed results
    const findings: any[] = [];
    let securityIssues = 0;
    for (const r of normalizedResults.filter((x) => x.status === 'failed')) {
      const sc = scenarioMap.get(r.scenarioId);
      const ep = endpointMap.get(r.endpointId);
      const isSec = sc?.category === 'security' || r.assertions.some((a: any) => a.type === 'security' && !a.passed);
      if (isSec) securityIssues++;

      const firstFailedAst = r.assertions.find((a: any) => !a.passed);
      findings.push({
        severity: isSec ? 'critical' : sc?.priority === 'critical' ? 'high' : 'medium',
        category: sc?.category || 'functional',
        title: sc?.name || `${r.request?.method || 'REQ'} ${ep?.path || r.request?.url || ''}`,
        description:
          firstFailedAst?.message ||
          r.error?.message ||
          `Received HTTP ${r.response?.statusCode ?? 0}`,
        endpointId: r.endpointId,
        scenarioId: r.scenarioId,
        reproduction: {
          request: {
            method: r.request?.method,
            url: r.request?.url,
            body: r.request?.body,
          },
          expectedBehavior: firstFailedAst?.expected ?? sc?.expected?.statusCode ?? '2xx',
          actualBehavior: firstFailedAst?.actual ?? `HTTP ${r.response?.statusCode ?? 0}`,
        },
        recommendation: isSec
          ? 'Review input validation, auth enforcement, and error sanitization on this endpoint.'
          : 'Verify endpoint contract, validation rules, and response payload.',
      });
    }

    // Build concise recommendations
    const recommendations: string[] = [];
    if (securityIssues > 0) {
      recommendations.push(`CRITICAL: Resolve ${securityIssues} security test failure(s) immediately.`);
    }
    if (failedCount > securityIssues) {
      recommendations.push(
        `HIGH: Fix ${failedCount - securityIssues} functional/validation failure(s) to improve pass rate (${passRate}%).`
      );
    }
    if (maxResponseTime > 2000) {
      recommendations.push(
        `MEDIUM: Investigate slow endpoint latency (peak ${maxResponseTime}ms, avg ${avgResponseTime}ms).`
      );
    }
    if (recommendations.length === 0) {
      recommendations.push('All executed checks passed cleanly. Maintain coverage as endpoints evolve.');
    }

    // Compute regression diff against previous run (if any)
    let previousRunId: string | null = null;
    let regressions: any = null;
    let improvements: any = null;

    const prevRun = await db.query.testRuns.findFirst({
      where: and(eq(testRuns.projectId, run.projectId), ne(testRuns.id, runId)),
      orderBy: [desc(testRuns.startedAt)],
    });

    if (prevRun) {
      previousRunId = prevRun.id;
      const prevResults = await db.query.testResults.findMany({
        where: eq(testResults.runId, prevRun.id),
      });
      const diff = RegressionAnalyzer.compare({
        baseRun: prevRun,
        baseResults: prevResults as any,
        targetRun: run,
        targetResults: results as any,
        baseEndpoints: projectEndpoints as any,
        targetEndpoints: projectEndpoints as any,
      });
      regressions = diff.regressions;
      improvements = diff.fixes;
    }

    const stats = {
      totalEndpoints: projectEndpoints.length,
      testedEndpoints: testedEndpointIds.size,
      totalScenarios: run.totalScenarios,
      executed: executedCount,
      passed: passedCount,
      failed: failedCount,
      skipped: run.skipped,
      warnings: run.warnings,
      passRate,
      avgResponseTime,
      maxResponseTime,
    };

    const summary = `${project?.name || 'API'} executed ${executedCount} scenario(s) across ${testedEndpointIds.size}/${projectEndpoints.length} endpoint(s) with ${passRate}% pass rate (Health ${health.score}/100, Grade ${grade}). Found ${findings.length} issue(s) including ${securityIssues} security finding(s).`;

    // Update bugsFound & securityIssues on test_runs
    await db
      .update(testRuns)
      .set({
        bugsFound: findings.length,
        securityIssues,
      })
      .where(eq(testRuns.id, runId));

    // Upsert report record for this run
    const existingReport = await db.query.reports.findFirst({
      where: eq(reports.runId, runId),
    });

    const reportId = existingReport?.id || createId('rpt');
    const now = new Date().toISOString();

    if (existingReport) {
      await db
        .update(reports)
        .set({
          healthScore: health.score,
          grade,
          summary,
          stats,
          coverage: { matrix, byCategory, hierarchy },
          findings,
          recommendations,
          previousRunId,
          regressions,
          improvements,
          generatedAt: now,
        })
        .where(eq(reports.id, reportId));
    } else {
      await db.insert(reports).values({
        id: reportId,
        runId,
        projectId: run.projectId,
        healthScore: health.score,
        grade,
        summary,
        stats,
        coverage: { matrix, byCategory },
        findings,
        recommendations,
        previousRunId,
        regressions,
        improvements,
        format: 'html',
        generatedAt: now,
      });
    }

    return db.query.reports.findFirst({ where: eq(reports.id, reportId) });
  }

  async listByProject(projectId: string) {
    const list = await db.query.reports.findMany({
      where: eq(reports.projectId, projectId),
      orderBy: [desc(reports.generatedAt)],
    });

    // Hydrate hierarchy for legacy persisted reports on demand
    const needsHydration = list.some((r) => !(r.coverage as any)?.hierarchy);
    if (!needsHydration) return list;

    const [projectEndpoints, projectScenarios] = await Promise.all([
      db.query.endpoints.findMany({ where: eq(endpoints.projectId, projectId) }),
      db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, projectId) }),
    ]);

    return Promise.all(
      list.map(async (r) => {
        if ((r.coverage as any)?.hierarchy) return r;
        const runResults = await db.query.testResults.findMany({
          where: eq(testResults.runId, r.runId),
        });
        const hierarchy = buildReportHierarchy({
          endpoints: projectEndpoints,
          scenarios: projectScenarios,
          results: runResults,
          includePayloads: false,
        });
        return {
          ...r,
          coverage: {
            ...((r.coverage as any) || {}),
            hierarchy,
          },
        };
      })
    );
  }

  async getById(projectId: string, reportOrRunId: string) {
    let report = await db.query.reports.findFirst({
      where: and(eq(reports.projectId, projectId), eq(reports.id, reportOrRunId)),
    });
    if (!report) {
      report = await db.query.reports.findFirst({
        where: and(eq(reports.projectId, projectId), eq(reports.runId, reportOrRunId)),
      });
    }
    if (!report) {
      // Auto-generate and persist if a valid runId exists without a report yet
      const run = await db.query.testRuns.findFirst({
        where: and(eq(testRuns.projectId, projectId), eq(testRuns.id, reportOrRunId)),
      });
      if (run) {
        report = await this.persistReportForRun(run.id);
      }
    }
    if (!report) return null;

    if (!(report.coverage as any)?.hierarchy) {
      const [projectEndpoints, projectScenarios, runResults] = await Promise.all([
        db.query.endpoints.findMany({ where: eq(endpoints.projectId, projectId) }),
        db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, projectId) }),
        db.query.testResults.findMany({ where: eq(testResults.runId, report.runId) }),
      ]);
      const hierarchy = buildReportHierarchy({
        endpoints: projectEndpoints,
        scenarios: projectScenarios,
        results: runResults,
        includePayloads: false,
      });
      return {
        ...report,
        coverage: {
          ...((report.coverage as any) || {}),
          hierarchy,
        },
      };
    }

    return report;
  }

  async buildExportPayload(
    projectId: string,
    reportOrRunId: string,
    format: string
  ): Promise<{ contentType: string; filename: string; body: string } | null> {
    const report = await this.getById(projectId, reportOrRunId);
    if (!report) return null;

    const [project, run, results, projectEndpoints, projectScenarios] = await Promise.all([
      db.query.projects.findFirst({ where: eq(projects.id, projectId) }),
      db.query.testRuns.findFirst({ where: eq(testRuns.id, report.runId) }),
      db.query.testResults.findMany({ where: eq(testResults.runId, report.runId) }),
      db.query.endpoints.findMany({ where: eq(endpoints.projectId, projectId) }),
      db.query.testScenarios.findMany({ where: eq(testScenarios.projectId, projectId) }),
    ]);

    const normalizedResults = results.map((r) => ({
      ...r,
      request: r.requestData as any,
      response: r.responseData as any,
      assertions: (r.assertionsData as any[]) || [],
      error: r.errorData as any,
    }));

    const healthBreakdown = healthCalculator.calculate(normalizedResults as any, projectScenarios);
    const hierarchy = buildReportHierarchy({
      endpoints: projectEndpoints,
      scenarios: projectScenarios,
      results: normalizedResults,
      includePayloads: true,
    });

    const reportData: ReportData = {
      title: project?.name || 'Qawire Test Run',
      baseUrl: project?.baseUrl || 'http://localhost',
      runId: report.runId,
      timestamp: run?.startedAt || report.generatedAt,
      durationMs: run?.duration || 0,
      total: run?.totalScenarios || results.length,
      passed: run?.passed || 0,
      failed: run?.failed || 0,
      health: healthBreakdown,
      results: normalizedResults as any,
      endpoints: projectEndpoints as any,
      scenarios: projectScenarios as any,
      hierarchy,
    };

    const fmt = format.toLowerCase();
    if (fmt === 'markdown' || fmt === 'md') {
      return {
        contentType: 'text/markdown; charset=utf-8',
        filename: `qawire-report-${report.id}.md`,
        body: ReportWriter.generateMarkdown(reportData),
      };
    }
    if (fmt === 'junit' || fmt === 'xml') {
      return {
        contentType: 'application/xml; charset=utf-8',
        filename: `qawire-results-${report.id}.xml`,
        body: ReportWriter.generateJUnitXml(reportData),
      };
    }
    if (fmt === 'json') {
      return {
        contentType: 'application/json; charset=utf-8',
        filename: `qawire-report-${report.id}.json`,
        body: JSON.stringify(report, null, 2),
      };
    }
    return {
      contentType: 'text/html; charset=utf-8',
      filename: `qawire-report-${report.id}.html`,
      body: ReportWriter.generateHtml(reportData),
    };
  }

  async buildExecutiveAuditHtml(
    projectId: string,
    options?: ExecutiveAuditReportOptions
  ): Promise<{ filename: string; body: string } | null> {
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
    });
    if (!project) return null;

    const [latestReports, projectEndpoints, recentProtoRuns, recentLoadRuns] = await Promise.all([
      db
        .select()
        .from(reports)
        .where(eq(reports.projectId, projectId))
        .orderBy(desc(reports.generatedAt))
        .limit(1),
      db.select().from(endpoints).where(eq(endpoints.projectId, projectId)),
      db
        .select()
        .from(protocolRuns)
        .where(eq(protocolRuns.projectId, projectId))
        .orderBy(desc(protocolRuns.createdAt))
        .limit(20),
      db
        .select()
        .from(loadRuns)
        .where(eq(loadRuns.projectId, projectId))
        .orderBy(desc(loadRuns.startedAt))
        .limit(12),
    ]);

    const latestReport = latestReports[0] || null;
    const latestRun = latestReport
      ? await db.query.testRuns.findFirst({ where: eq(testRuns.id, latestReport.runId) })
      : null;

    const config = (project.config as any) || {};
    const grpcServices = Array.isArray(config?.grpcCatalog?.services) ? config.grpcCatalog.services.length : 0;
    const wsHubs = Array.isArray(config?.wsCatalog?.hubs) ? config.wsCatalog.hubs.length : 0;

    let restSummary = null;
    if (latestReport) {
      const stats = (latestReport.stats as any) || {};
      const rawFindings = Array.isArray(latestReport.findings) ? latestReport.findings : [];
      const findings = rawFindings.map((f: any) => ({
        severity: String(f.severity || (f.category === 'security' ? 'high' : 'medium')),
        category: String(f.category || 'general'),
        title: String(f.title || f.name || f.message || 'Scenario failure'),
        endpoint: f.endpoint || f.path || undefined,
        detail: f.description || f.detail || f.error || undefined,
      }));
      restSummary = {
        runId: latestReport.runId,
        generatedAt: latestReport.generatedAt,
        healthScore: latestReport.healthScore,
        grade: latestReport.grade,
        totalScenarios: latestRun?.totalScenarios ?? stats.total ?? 0,
        passed: latestRun?.passed ?? stats.passed ?? 0,
        failed: latestRun?.failed ?? stats.failed ?? 0,
        passRate: latestRun?.passRate ?? stats.passRate ?? 0,
        avgResponseTimeMs: stats.avgResponseTime ?? 0,
        securityIssues: latestRun?.securityIssues ?? stats.securityIssues ?? 0,
        summaryText: latestReport.summary,
        recommendations: Array.isArray(latestReport.recommendations) ? latestReport.recommendations : [],
        findings,
      };
    }

    const mappedProtoRuns = recentProtoRuns.map((r) => {
      const sum = (r.summaryJson as any) || {};
      const target =
        r.protocol === 'grpc'
          ? [sum.service, sum.method].filter(Boolean).join('.') || sum.target || 'gRPC'
          : sum.url || 'WebSocket';
      return {
        id: r.id,
        protocol: (r.protocol === 'grpc' ? 'grpc' : 'websocket') as 'grpc' | 'websocket',
        status: r.status,
        durationMs: r.durationMs,
        assertionsPassed: r.assertionsPassed,
        assertionsFailed: r.assertionsFailed,
        target: String(target),
        errorMessage: r.errorMessage,
        createdAt: r.createdAt,
      };
    });

    const mappedLoadRuns = recentLoadRuns.map((l) => {
      const sum = (l.summaryJson as any) || {};
      const snap = (l.configSnapshotJson as any) || {};
      const stageMax = Array.isArray(snap.stages)
        ? snap.stages.reduce((m: number, s: any) => Math.max(m, Number(s?.targetVus || 0)), 0)
        : 0;
      const maxVus = Math.max(Number(snap.maxVus || 0), stageMax, Number(sum.peakVus || 0));
      return {
        id: l.id,
        status: l.status,
        targetProtocol: l.targetProtocol,
        totalRequests: Number(sum.totalRequests ?? sum.requestsTotal ?? 0),
        rpsAvg: Number(sum.avgRps ?? sum.rps ?? 0),
        rpsPeak: Number(sum.peakRps ?? sum.maxRps ?? sum.avgRps ?? 0),
        errorRatePct: Number(sum.errorRatePct ?? sum.errorRate ?? 0),
        p50Ms: Number(sum.p50Ms ?? sum.latency?.p50 ?? 0),
        p90Ms: Number(sum.p90Ms ?? sum.latency?.p90 ?? 0),
        p95Ms: Number(sum.p95Ms ?? sum.latency?.p95 ?? 0),
        p99Ms: Number(sum.p99Ms ?? sum.latency?.p99 ?? 0),
        maxVus,
        durationMs: Number(l.durationMs ?? sum.durationMs ?? 0),
        passedThresholds: l.passedThresholds ?? null,
        startedAt: l.startedAt,
      };
    });

    const html = ExecutiveAuditReportWriter.generateHtml({
      project: {
        id: project.id,
        name: project.name,
        baseUrl: project.baseUrl,
        endpointCount: projectEndpoints.length,
        scenarioCount: project.scenarioCount,
        grpcServiceCount: grpcServices,
        wsHubCount: wsHubs,
      },
      options,
      rest: restSummary,
      protocolRuns: mappedProtoRuns,
      loadRuns: mappedLoadRuns,
    });

    const safeSlug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || project.id;
    return {
      filename: `qawire-executive-audit-${safeSlug}.html`,
      body: html,
    };
  }
}

export const reportService = new ReportService();

