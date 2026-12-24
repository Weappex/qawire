import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema.js';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';

// Ensure .env is loaded from cwd and monorepo root
dotenv.config();
const rootEnv = path.resolve(process.cwd(), '../../.env');
if (fs.existsSync(rootEnv)) {
  dotenv.config({ path: rootEnv });
}

function resolveDbFilePath(rawPath: string): string {
  const cleanPath = rawPath.startsWith('file:') ? rawPath.replace('file:', '') : rawPath;
  if (path.isAbsolute(cleanPath)) {
    return cleanPath;
  }

  // Monorepo root candidate (when running inside packages/server)
  const rootCandidate = path.resolve(process.cwd(), '../../', cleanPath);
  if (fs.existsSync(rootCandidate)) {
    return rootCandidate;
  }

  // CWD candidate
  const cwdCandidate = path.resolve(process.cwd(), cleanPath);
  if (fs.existsSync(cwdCandidate)) {
    return cwdCandidate;
  }

  // If neither exists, prefer repo root if data folder exists there
  if (fs.existsSync(path.resolve(process.cwd(), '../../data'))) {
    return rootCandidate;
  }

  return cwdCandidate;
}

const rawDbPath = process.env.DATABASE_PATH || './data/qawire.db';
const dbFilePath = resolveDbFilePath(rawDbPath);
const dbDir = path.dirname(dbFilePath);

if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

export const sqliteClient = createClient({
  url: `file:${dbFilePath}`,
});

// Enable WAL mode, foreign key enforcement & NORMAL sync for high-performance safe writes
sqliteClient.execute('PRAGMA journal_mode = WAL;').catch(() => {});
sqliteClient.execute('PRAGMA synchronous = NORMAL;').catch(() => {});
sqliteClient.execute('PRAGMA foreign_keys = ON;').catch(() => {});

export const db = drizzle(sqliteClient, { schema });
