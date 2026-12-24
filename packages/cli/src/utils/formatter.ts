import chalk from 'chalk';
import Table from 'cli-table3';
import boxen from 'boxen';
import { BlueprintEndpoint, TestResult } from '@qawire/shared';
import { HealthScoreBreakdown } from '@qawire/core';

export function formatMethod(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return chalk.bold.blue('GET   ');
    case 'POST':
      return chalk.bold.green('POST  ');
    case 'PUT':
      return chalk.bold.yellow('PUT   ');
    case 'PATCH':
      return chalk.bold.magenta('PATCH ');
    case 'DELETE':
      return chalk.bold.red('DELETE');
    default:
      return chalk.bold.gray(method.padEnd(6));
  }
}

export function formatStatus(status: string): string {
  switch (status.toLowerCase()) {
    case 'passed':
      return chalk.green.bold('✓ PASS');
    case 'failed':
      return chalk.red.bold('✗ FAIL');
    case 'skipped':
      return chalk.yellow.bold('○ SKIP');
    case 'error':
      return chalk.bgRed.white.bold(' ERR ');
    default:
      return chalk.gray(status);
  }
}

export function renderEndpointsTable(endpoints: BlueprintEndpoint[]): string {
  const table = new Table({
    head: [
      chalk.cyan('Method'),
      chalk.cyan('Endpoint Path'),
      chalk.cyan('Auth'),
      chalk.cyan('Fields'),
      chalk.cyan('Tags / Summary'),
    ],
    colWidths: [10, 35, 10, 10, 30],
    style: { head: [], border: ['gray'] },
  });

  for (const ep of endpoints) {
    const authBadge = ep.isPublic ? chalk.dim('Public') : chalk.yellow('Protected');
    const fieldsCount = ep.fields?.length ? `${ep.fields.length} fields` : chalk.dim('0');
    const summary = ep.summary || (ep.tags?.length ? ep.tags.join(', ') : '-');

    table.push([
      formatMethod(ep.method),
      chalk.white(ep.path),
      authBadge,
      fieldsCount,
      chalk.dim(summary.substring(0, 28)),
    ]);
  }

  return table.toString();
}

export function renderResultsTable(results: TestResult[]): string {
  const table = new Table({
    head: [
      chalk.cyan('Status'),
      chalk.cyan('Method'),
      chalk.cyan('Scenario Name'),
      chalk.cyan('Duration'),
      chalk.cyan('Assertions'),
    ],
    colWidths: [10, 10, 45, 12, 12],
    style: { head: [], border: ['gray'] },
  });

  for (const r of results) {
    const req = r.request || (r as any).requestData;
    const method = req?.method || 'REQ';
    const assertions = `${r.assertionsPassed}/${r.assertionsPassed + r.assertionsFailed}`;
    const duration = `${r.duration}ms`;

    table.push([
      formatStatus(r.status),
      formatMethod(method),
      chalk.white(r.scenarioId ? r.scenarioId.substring(0, 42) : 'Test Scenario'),
      chalk.dim(duration),
      r.assertionsFailed > 0 ? chalk.red(assertions) : chalk.green(assertions),
    ]);
  }

  return table.toString();
}

export function renderHealthScoreBox(
  health: HealthScoreBreakdown,
  summary: { total: number; passed: number; failed: number; durationMs: number }
): string {
  const score = health.score;
  let scoreColor = chalk.bold.green;
  let rating = 'HEALTHY';

  if (score < 70) {
    scoreColor = chalk.bold.red;
    rating = 'CRITICAL ATTENTION REQUIRED';
  } else if (score < 90) {
    scoreColor = chalk.bold.yellow;
    rating = 'ACCEPTABLE WITH WARNINGS';
  }

  const passRate = summary.total > 0 ? Math.round((summary.passed / summary.total) * 100) : 0;

  const content = [
    chalk.bold('API HEALTH SCORE: ') + scoreColor(`${score}/100`) + chalk.dim(` (${rating})`),
    '',
    chalk.dim('• Pass Rate:          ') + (passRate >= 90 ? chalk.green(`${passRate}%`) : chalk.red(`${passRate}%`)),
    chalk.dim('• Scenarios Run:      ') + chalk.white(`${summary.total} total (${chalk.green(summary.passed + ' passed')}, ${chalk.red(summary.failed + ' failed')})`),
    chalk.dim('• Validation Quality: ') + chalk.white(`${health.validationScore}/100`),
    chalk.dim('• Security Probes:    ') + chalk.white(`${health.securityScore}/100`),
    chalk.dim('• Latency & Perf:     ') + chalk.white(`${health.performanceScore}/100`),
    chalk.dim('• Total Duration:     ') + chalk.cyan(`${Math.round(summary.durationMs)}ms`),
  ].join('\n');

  return boxen(content, {
    padding: 1,
    margin: { top: 1, bottom: 1 },
    borderStyle: 'double',
    borderColor: score >= 90 ? 'green' : score >= 70 ? 'yellow' : 'red',
  });
}
