import 'dotenv/config';
import dns from 'node:dns';
import net from 'node:net';
import { buildApp } from './app.js';

dns.setDefaultResultOrder('ipv4first');
net.setDefaultAutoSelectFamilyAttemptTimeout(5000);
import { initializeDatabase } from './db/init.js';
import { sqliteClient } from './db/index.js';
import { pruneStaleExecutionData } from './services/retention.service.js';

async function main() {
  const port = parseInt(process.env.PORT || '4700', 10);
  const host = process.env.HOST || '127.0.0.1';

  // 1. Initialize SQLite database & tables
  await initializeDatabase();
  console.log('✅ SQLite database initialized.');

  if (process.env.QAWIRE_AUTO_PRUNE === 'true') {
    const pruned = await pruneStaleExecutionData();
    console.log('🧹 Auto-prune completed:', pruned);
  }

  // 2. Build and launch Fastify server
  const app = await buildApp();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'Graceful shutdown initiated');
    try {
      await app.close();
      sqliteClient.close();
      process.exit(0);
    } catch (err) {
      app.log.error(err, 'Error during shutdown');
      process.exit(1);
    }
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  try {
    await app.listen({ port, host });
    console.log(`🚀 Qawire Server running at http://${host}:${port}`);
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

main();
