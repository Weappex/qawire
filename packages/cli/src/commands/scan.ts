import { IngestionManager } from '@qawire/core';
import chalk from 'chalk';
import ora from 'ora';
import fs from 'fs';
import path from 'path';
import { renderEndpointsTable } from '../utils/formatter.js';

export interface ScanOptions {
  type?: 'url' | 'openapi' | 'postman' | 'code' | 'graphql' | 'blueprint' | 'natural_language';
  save?: string;
  json?: boolean;
}

export async function scanCommand(sourceUrl: string, options: ScanOptions): Promise<void> {
  const spinner = ora({
    text: chalk.cyan(`Connecting to ${chalk.bold(sourceUrl)}...`),
    color: 'cyan',
  }).start();

  try {
    const ingestionManager = new IngestionManager();
    const cleanUrl = sourceUrl.trim();
    const isLocalDir = fs.existsSync(cleanUrl) && fs.statSync(cleanUrl).isDirectory();
    const inferredType =
      options.type ||
      (isLocalDir
        ? 'code'
        : cleanUrl.endsWith('.graphql') || cleanUrl.endsWith('.gql')
          ? 'graphql'
          : cleanUrl.endsWith('.json') || cleanUrl.includes('swagger') || cleanUrl.includes('openapi')
            ? 'openapi'
            : 'url');

    spinner.text = chalk.cyan('Ingesting schema and extracting endpoint signatures...');

    const blueprint = await ingestionManager.ingest({
      projectId: 'cli_scan',
      sourceType: inferredType,
      sourceValue: cleanUrl,
      baseUrl: isLocalDir ? 'http://localhost:3000' : cleanUrl.replace(/\/(swagger|openapi).*$/i, ''),
    });

    const totalEndpoints = blueprint.endpoints.length;
    const totalFields = blueprint.endpoints.reduce((acc, ep) => acc + (ep.fields?.length || 0), 0);

    spinner.succeed(
      chalk.green(
        `Discovery complete: Found ${chalk.bold(totalEndpoints)} endpoints and ${chalk.bold(totalFields)} fields.`
      )
    );

    if (options.json) {
      console.log(JSON.stringify(blueprint, null, 2));
      return;
    }

    console.log('\n' + renderEndpointsTable(blueprint.endpoints) + '\n');

    if (options.save) {
      const outPath = path.resolve(options.save);
      fs.writeFileSync(outPath, JSON.stringify(blueprint, null, 2), 'utf-8');
      console.log(chalk.green(`✓ Saved blueprint to: ${chalk.bold(outPath)}`));
    }
  } catch (err: any) {
    spinner.fail(chalk.red(`Scan failed: ${err.message}`));
    process.exit(1);
  }
}

