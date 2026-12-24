import { Command } from 'commander';
import dns from 'node:dns';
import net from 'node:net';
import chalk from 'chalk';

dns.setDefaultResultOrder('ipv4first');
net.setDefaultAutoSelectFamilyAttemptTimeout(5000);
import fs from 'fs';
import path from 'path';
import { getBanner } from './utils/banner.js';
import { scanCommand } from './commands/scan.js';
import { testCommand } from './commands/test.js';
import { serveCommand } from './commands/serve.js';
import { guideCommand } from './commands/guide.js';
import { wsCommand } from './commands/ws.js';
import { grpcCommand } from './commands/grpc.js';
import { loadCommand } from './commands/load.js';

const program = new Command();

function collectHeader(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

program
  .name('qawire')
  .description('The All-Seeing AI API Testing Platform')
  .version('1.0.0')
  .hook('preAction', () => {
    console.log(getBanner());
  });

program
  .command('init')
  .description('Scaffold a Git-native .qawire/config.json file for CI/CD runs')
  .option('-b, --base-url <url>', 'Target API base URL', 'http://localhost:5000')
  .option('-s, --source <value>', 'OpenAPI URL or source directory', 'http://localhost:5000/swagger/v1/swagger.json')
  .option('-t, --type <type>', 'Source type', 'openapi')
  .option('-d, --domain <domain>', 'Domain profile', 'ecommerce')
  .action((opts) => {
    const dir = path.resolve('.qawire');
    const target = path.join(dir, 'config.json');
    fs.mkdirSync(dir, { recursive: true });
    const template = {
      baseUrl: opts.baseUrl,
      sourceType: opts.type,
      sourceValue: opts.source,
      domain: opts.domain,
      probeLive: false,
      failUnder: 80,
      authConfig: {
        type: 'bearer',
        token: '{{env:QAWIRE_AUTH_TOKEN}}',
      },
      secondaryAuthConfig: {
        type: 'bearer',
        token: '{{env:QAWIRE_USER_B_TOKEN}}',
      },
      headers: {
        'X-Tenant-Id': '{{env:QAWIRE_TENANT_ID}}',
      },
      slo: {
        defaultMaxDurationMs: 2500,
        p95MaxDurationMs: 1800,
        validateResponseSchema: true,
      },
      environments: {
        local: { baseUrl: opts.baseUrl },
        staging: { baseUrl: opts.baseUrl },
      },
    };
    fs.writeFileSync(target, JSON.stringify(template, null, 2) + '\n', 'utf-8');
    console.log(chalk.green(`✓ Created Git-native Qawire config at ${chalk.bold(target)}`));
  });

program
  .command('scan')
  .description('Ingest and map API endpoints and field schemas from a URL, spec, or codebase')
  .argument('<source>', 'Target API URL, Swagger JSON, or local code directory')
  .option('-t, --type <type>', 'Source type (url, openapi, postman, code, graphql, blueprint, natural_language)')
  .option('-s, --save <path>', 'Save discovered blueprint JSON to file')
  .option('--json', 'Output raw JSON result to stdout')
  .action(scanCommand);

program
  .command('test')
  .description('Autonomously probe, orchestrate business flows, and execute test scenarios')
  .argument('[url]', 'Target API URL, OpenAPI spec, or code path (defaults to .qawire/config.json)')
  .option('-b, --base-url <url>', 'Target API base URL override (required when scanning local code)')
  .option('-t, --type <type>', 'Source type (url, openapi, postman, code, graphql, blueprint, natural_language)')
  .option('-d, --domain <domain>', 'Domain knowledge profile (ecommerce, saas, fintech, healthcare, education)')
  .option('--auth-token <token>', 'Bearer token or {{env:QAWIRE_AUTH_TOKEN}}')
  .option('--user-b-token <token>', 'Secondary user Bearer token for BOLA/IDOR tests')
  .option('-H, --header <header>', 'Extra header (e.g. "X-Tenant-Id: default")', collectHeader, [])
  .option('-e, --env <name>', 'Environment profile from .qawire/config.json (e.g. staging)')
  .option('-c, --categories <list>', 'Comma-separated categories (happy,validation,security,edge,business)')
  .option('--max-duration <ms>', 'Per-endpoint latency SLO budget in milliseconds')
  .option('--auto-refine', 'Run RefineAgent on failures and re-run suite automatically')
  .option('--config <path>', 'Path to Git-native Qawire JSON config (default: .qawire/config.json)')
  .option('--probe-live', 'Actively probe live endpoints to discover hidden validation rules')
  .option('-r, --report <format>', 'Generate report format (html, markdown, json, junit)')
  .option('-o, --save-report <filepath>', 'Save exported report to file path')
  .option('--frontend-guide [stack]', 'Generate post-test Frontend Implementation Guide (agnostic, nextjs, flutter, vue)')
  .option('--save-guide <filepath>', 'Save exported Frontend Implementation Guide to file path')
  .option('--fail-under <score>', 'Exit with code 1 if health score is below threshold (CI/CD gate)')
  .option('-v, --verbose', 'Show detailed output for every scenario')
  .action(testCommand);

program
  .command('serve')
  .description('Start the local Qawire Fastify backend engine and Next.js Web UI')
  .option('-p, --port <port>', 'Backend server port', '4700')
  .option('--web-port <port>', 'Next.js Web UI port', '3005')
  .option('--no-web', 'Run only the Fastify API backend without Next.js')
  .option('-h, --host <host>', 'Host interface to bind', '0.0.0.0')
  .action(serveCommand);

program
  .command('guide')
  .description('Generate & export a Post-Test Frontend Implementation Guide for an Qawire project')
  .argument('<projectId>', 'Qawire Project ID')
  .option('--server <url>', 'Qawire server URL', 'http://localhost:4700')
  .option('--run <runId>', 'Specific Test Run ID (defaults to latest completed run)')
  .option('-s, --stack <stack>', 'Target frontend stack (agnostic, nextjs, flutter, vue)', 'agnostic')
  .option('-f, --format <format>', 'Output format (html, markdown, json)', 'html')
  .option('--ai', 'Enable optional Stage 2 AI UX enrichment')
  .option('--lang <language>', 'Label language (en, ar, bilingual)', 'bilingual')
  .option('-o, --out <filepath>', 'Output file path')
  .action(guideCommand);

program
  .command('ws')
  .description('Execute a WebSocket test session against a ws:// or wss:// endpoint')
  .argument('<url>', 'WebSocket URL (ws:// or wss://)')
  .option('--send <payload>', 'Send a JSON or text frame after connecting')
  .option('--expect <expr>', 'Expect a message matching jsonPath=value or jsonPath')
  .option('--spec <file>', 'Path to a full WebSocketTestSpec JSON file')
  .option('-H, --header <header>', 'Handshake header (e.g. "Authorization: Bearer ...")', collectHeader, [])
  .option('--timeout <ms>', 'Timeout in milliseconds', '10000')
  .option('--json', 'Output raw JSON result')
  .action(wsCommand);

program
  .command('grpc')
  .description('Inspect or invoke gRPC services (.proto file or live Server Reflection)')
  .argument('<target>', 'gRPC server host:port (e.g. 127.0.0.1:50051)')
  .argument('[serviceMethod]', 'Target <package.Service/Method> to invoke')
  .option('--proto <file>', 'Path to .proto file')
  .option('--reflect', 'Use gRPC Server Reflection to discover services')
  .option('-d, --data <json>', 'Request JSON payload (or array for client/bidi stream)')
  .option('-m, --meta <k:v>', 'gRPC metadata header', collectHeader, [])
  .option('--tls', 'Enable TLS channel credentials')
  .option('--expect-code <code>', 'Expected gRPC status code (default: 0)')
  .option('--list', 'List discovered gRPC services and methods')
  .option('--json', 'Output raw JSON result')
  .action(grpcCommand);

program
  .command('load')
  .description('Run a high-concurrency load/performance test with P50/P90/P95/P99 latency & threshold gates')
  .argument('<url>', 'Target HTTP/HTTPS URL')
  .option('--vus <n>', 'Virtual users count (1..500)', '10')
  .option('--rps <n>', 'Constant arrival rate target RPS (switches to constant_rps mode)')
  .option('-d, --duration <sec>', 'Sustain duration in seconds', '10')
  .option('--ramp-up <sec>', 'Optional ramp-up stage duration in seconds', '0')
  .option('-X, --method <method>', 'HTTP method', 'GET')
  .option('-b, --body <json>', 'Request body JSON')
  .option('-H, --header <header>', 'Extra header', collectHeader, [])
  .option('--p95-max <ms>', 'Fail CI gate if P95 latency exceeds ms')
  .option('--p99-max <ms>', 'Fail CI gate if P99 latency exceeds ms')
  .option('--max-error-rate <pct>', 'Fail CI gate if error rate % exceeds threshold')
  .option('--min-rps <n>', 'Fail CI gate if average RPS falls below target')
  .option('--json', 'Output raw JSON result')
  .action(loadCommand);

program.parseAsync(process.argv).catch((err) => {
  console.error(chalk.red(`\nUnexpected error: ${err.message}`));
  process.exit(1);
});
