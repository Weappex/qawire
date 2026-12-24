import chalk from 'chalk';
import boxen from 'boxen';
import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export interface ServeOptions {
  port?: string;
  host?: string;
  web?: boolean;
  webPort?: string;
}

function resolveWorkspaceRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  let dir = here;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'packages/server/dist/index.js'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

export async function serveCommand(options: ServeOptions): Promise<void> {
  const port = options.port || '4700';
  const host = options.host || '0.0.0.0';
  const startWeb = options.web !== false;
  const webPort = options.webPort || '3005';
  const rootDir = resolveWorkspaceRoot();
  const serverEntry = path.join(rootDir, 'packages/server/dist/index.js');

  if (!fs.existsSync(serverEntry)) {
    console.error(chalk.red(`Server build not found at ${serverEntry}. Run "pnpm build" first.`));
    process.exit(1);
  }

  console.log(
    boxen(
      chalk.bold.cyan('QAWIRE PLATFORM STARTUP') + '\n\n' +
      chalk.white(`• Backend Engine: `) + chalk.green(`http://localhost:${port}`) + '\n' +
      (startWeb
        ? chalk.white(`• Next.js Web UI: `) + chalk.green(`http://localhost:${webPort}`) + '\n'
        : chalk.dim(`• Next.js Web UI: disabled (--no-web)\n`)) +
      chalk.dim(`\nPress Ctrl+C to stop services.`),
      {
        padding: 1,
        borderStyle: 'round',
        borderColor: 'cyan',
      }
    )
  );

  const children: ChildProcess[] = [];

  const serverProcess = spawn('node', [serverEntry], {
    cwd: rootDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: port,
      HOST: host,
    },
  });
  children.push(serverProcess);

  if (startWeb && fs.existsSync(path.join(rootDir, 'packages/web/.next'))) {
    const webProcess = spawn('pnpm', ['--filter', '@qawire/web', 'start', '-p', webPort], {
      cwd: rootDir,
      stdio: 'inherit',
      env: {
        ...process.env,
        NEXT_PUBLIC_API_URL: `http://127.0.0.1:${port}`,
      },
    });
    children.push(webProcess);
  }

  const shutdown = () => {
    for (const child of children) {
      if (!child.killed) child.kill('SIGTERM');
    }
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  serverProcess.on('exit', (code) => {
    console.log(chalk.yellow(`Server process exited with code: ${code}`));
    shutdown();
  });
}
