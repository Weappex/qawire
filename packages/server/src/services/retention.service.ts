import { sqliteClient } from '../db/index.js';

export interface RetentionOptions {
  maxAgeDays?: number;
  maxRunsPerProject?: number;
}

export interface RetentionResult {
  deletedRuns: number;
  deletedLoadRuns: number;
  deletedProtocolRuns: number;
  deletedManualRequests: number;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

export async function pruneStaleExecutionData(
  options: RetentionOptions = {}
): Promise<RetentionResult> {
  const maxAgeDays =
    options.maxAgeDays ?? parsePositiveInt(process.env.QAWIRE_RETENTION_DAYS, 30);
  const maxRunsPerProject =
    options.maxRunsPerProject ?? parsePositiveInt(process.env.QAWIRE_MAX_RUNS_PER_PROJECT, 50);

  let deletedRuns = 0;
  let deletedLoadRuns = 0;
  let deletedProtocolRuns = 0;
  let deletedManualRequests = 0;

  if (maxAgeDays > 0) {
    const cutoff = new Date(Date.now() - maxAgeDays * 86_400_000).toISOString();

    await sqliteClient.execute({
      sql: 'DELETE FROM test_results WHERE run_id IN (SELECT id FROM test_runs WHERE started_at < ?)',
      args: [cutoff],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM reports WHERE run_id IN (SELECT id FROM test_runs WHERE started_at < ?)',
      args: [cutoff],
    });
    const runDel = await sqliteClient.execute({
      sql: 'DELETE FROM test_runs WHERE started_at < ?',
      args: [cutoff],
    });
    deletedRuns += Number(runDel.rowsAffected || 0);

    const loadDel = await sqliteClient.execute({
      sql: 'DELETE FROM load_runs WHERE started_at < ?',
      args: [cutoff],
    });
    deletedLoadRuns += Number(loadDel.rowsAffected || 0);

    const protoDel = await sqliteClient.execute({
      sql: 'DELETE FROM protocol_runs WHERE started_at < ?',
      args: [cutoff],
    });
    deletedProtocolRuns += Number(protoDel.rowsAffected || 0);

    const manualDel = await sqliteClient.execute({
      sql: 'DELETE FROM manual_requests WHERE created_at < ?',
      args: [cutoff],
    });
    deletedManualRequests += Number(manualDel.rowsAffected || 0);
  }

  if (maxRunsPerProject > 0) {
    const projectRows = await sqliteClient.execute('SELECT id FROM projects');
    for (const row of projectRows.rows as any[]) {
      const projectId = String(row.id);
      const staleRunsRes = await sqliteClient.execute({
        sql: `SELECT id FROM test_runs WHERE project_id = ? ORDER BY started_at DESC LIMIT -1 OFFSET ?`,
        args: [projectId, maxRunsPerProject],
      });
      const staleIds = staleRunsRes.rows.map((r: any) => String(r.id));
      if (staleIds.length === 0) continue;

      const placeholders = staleIds.map(() => '?').join(',');
      await sqliteClient.execute({
        sql: `DELETE FROM test_results WHERE run_id IN (${placeholders})`,
        args: staleIds,
      });
      await sqliteClient.execute({
        sql: `DELETE FROM reports WHERE run_id IN (${placeholders})`,
        args: staleIds,
      });
      const del = await sqliteClient.execute({
        sql: `DELETE FROM test_runs WHERE id IN (${placeholders})`,
        args: staleIds,
      });
      deletedRuns += Number(del.rowsAffected || 0);
    }
  }

  if (deletedRuns + deletedLoadRuns + deletedProtocolRuns + deletedManualRequests > 0) {
    await sqliteClient.execute('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  return {
    deletedRuns,
    deletedLoadRuns,
    deletedProtocolRuns,
    deletedManualRequests,
  };
}
