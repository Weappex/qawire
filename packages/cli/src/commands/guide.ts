import fs from 'fs';
import path from 'path';
import chalk from 'chalk';
import ora from 'ora';
import Table from 'cli-table3';

export interface GuideCommandOptions {
  server?: string;
  run?: string;
  stack?: 'agnostic' | 'nextjs' | 'flutter' | 'vue';
  format?: 'html' | 'markdown' | 'json';
  ai?: boolean;
  lang?: 'en' | 'ar' | 'bilingual';
  out?: string;
}

export async function guideCommand(projectId: string, options: GuideCommandOptions): Promise<void> {
  const serverUrl = (options.server || process.env.QAWIRE_SERVER_URL || 'http://localhost:4700').replace(/\/+$/, '');
  const apiKey = (process.env.QAWIRE_API_KEY || '').trim();
  const authHeaders: Record<string, string> = apiKey ? { 'X-API-Key': apiKey } : {};
  const stack = options.stack || 'agnostic';
  const format = options.format || 'html';
  const spinner = ora(`Generating ${stack} Frontend Implementation Guide for ${projectId}...`).start();

  try {
    const genRes = await fetch(`${serverUrl}/api/projects/${encodeURIComponent(projectId)}/frontend-guide`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify({
        runId: options.run,
        targetStack: stack,
        useAi: Boolean(options.ai),
        language: options.lang || 'bilingual',
      }),
    });

    const genJson: any = await genRes.json();
    if (!genRes.ok || genJson.success === false) {
      throw new Error(genJson?.error?.message || `HTTP ${genRes.status}`);
    }

    const guide = genJson.data;
    const expRes = await fetch(
      `${serverUrl}/api/projects/${encodeURIComponent(projectId)}/frontend-guide/${encodeURIComponent(guide.id)}/export?format=${encodeURIComponent(format)}&stack=${encodeURIComponent(stack)}`,
      { headers: authHeaders }
    );
    if (!expRes.ok) {
      throw new Error(`Export failed: HTTP ${expRes.status}`);
    }
    const content = await expRes.text();

    const ext = format === 'markdown' ? 'md' : format;
    const outPath = path.resolve(options.out || `qawire-frontend-guide-${stack}.${ext}`);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, content, 'utf-8');

    spinner.succeed(chalk.green(`Frontend Implementation Guide saved to ${chalk.bold(outPath)}`));

    const table = new Table({
      head: [chalk.cyan('Metric'), chalk.cyan('Value')],
    });
    table.push(
      ['Project', guide.projectName],
      ['Target Stack', guide.targetStack],
      ['Mode', guide.generationMode],
      ['Screens Mapped', String(guide.summary.totalScreens)],
      ['Verified APIs', `${guide.summary.verifiedEndpoints}/${guide.summary.totalEndpoints}`],
      ['Blocked APIs', chalk.red(String(guide.summary.blockedEndpoints))],
      ['Action Buttons', String(guide.summary.totalActions)]
    );
    console.log(table.toString());
  } catch (err: any) {
    spinner.fail(chalk.red(`Failed to generate frontend guide: ${err.message}`));
    process.exitCode = 1;
  }
}
