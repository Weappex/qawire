import { db, sqliteClient } from '../db/index.js';
import { endpoints, fields, validationRules, projects, testScenarios } from '../db/schema.js';
import { eq, and, count } from 'drizzle-orm';
import { createId, Endpoint, resolveControllerName } from '@qawire/shared';

export class EndpointService {
  async listByProject(
    projectId: string,
    filters: {
      method?: string;
      tag?: string;
      controllerFilter?: string;
      search?: string;
      authRequired?: string | boolean;
      hasFailures?: string | boolean;
    } = {}
  ): Promise<Endpoint[]> {
    const rows = await db.select().from(endpoints).where(eq(endpoints.projectId, projectId));

    let filtered = rows as any[];

    if (filters.method) {
      const targetMethod = filters.method.toUpperCase();
      filtered = filtered.filter((ep) => String(ep.method).toUpperCase() === targetMethod);
    }

    if (filters.tag) {
      const targetTag = filters.tag.toLowerCase();
      filtered = filtered.filter((ep) =>
        Array.isArray(ep.tags) && ep.tags.some((t: string) => t.toLowerCase() === targetTag)
      );
    }

    if (filters.controllerFilter && filters.controllerFilter.trim()) {
      const targetCtrl = filters.controllerFilter.trim().toLowerCase();
      filtered = filtered.filter((ep) => {
        const tagMatch =
          Array.isArray(ep.tags) &&
          ep.tags.some((t: string) => String(t).toLowerCase().includes(targetCtrl));
        const ctrlName = resolveControllerName(ep).toLowerCase();
        return tagMatch || ctrlName.includes(targetCtrl);
      });
    }

    if (filters.search) {
      const q = filters.search.toLowerCase();
      filtered = filtered.filter(
        (ep) =>
          String(ep.path || '').toLowerCase().includes(q) ||
          String(ep.summary || '').toLowerCase().includes(q)
      );
    }

    if (filters.authRequired !== undefined && filters.authRequired !== '') {
      const wantAuth =
        typeof filters.authRequired === 'boolean'
          ? filters.authRequired
          : filters.authRequired === 'true';
      filtered = filtered.filter((ep) => Boolean(ep.authRequired) === wantAuth);
    }

    if (filters.hasFailures !== undefined && filters.hasFailures !== '') {
      const wantFailures =
        typeof filters.hasFailures === 'boolean'
          ? filters.hasFailures
          : filters.hasFailures === 'true';
      filtered = filtered.filter((ep) =>
        wantFailures ? ep.lastTestStatus === 'failed' : ep.lastTestStatus !== 'failed'
      );
    }

    const scCountsRes = await sqliteClient.execute({
      sql: 'SELECT endpoint_id, COUNT(*) AS cnt FROM test_scenarios WHERE project_id = ? AND enabled = 1 GROUP BY endpoint_id',
      args: [projectId],
    });
    const liveCounts = new Map<string, number>();
    for (const r of scCountsRes.rows as any[]) {
      const epId = String(r.endpoint_id ?? r[0] ?? '');
      const cnt = Number(r.cnt ?? r[1] ?? 0);
      if (epId) liveCounts.set(epId, cnt);
    }

    return filtered.map((ep) => ({
      ...ep,
      scenarioCount: liveCounts.get(ep.id) ?? ep.scenarioCount ?? 0,
    })) as unknown as Endpoint[];
  }

  async getById(projectId: string, endpointId: string): Promise<any | null> {
    const rows = await db
      .select()
      .from(endpoints)
      .where(and(eq(endpoints.projectId, projectId), eq(endpoints.id, endpointId)))
      .limit(1);

    if (rows.length === 0) return null;

    const endpoint = rows[0];

    // Fetch related fields and validations
    const fieldRows = await db.select().from(fields).where(eq(fields.endpointId, endpointId));
    const valRows = await db
      .select()
      .from(validationRules)
      .where(eq(validationRules.endpointId, endpointId));

    const scCountRows = await db
      .select({ value: count() })
      .from(testScenarios)
      .where(
        and(
          eq(testScenarios.projectId, projectId),
          eq(testScenarios.endpointId, endpointId),
          eq(testScenarios.enabled, true)
        )
      );

    return {
      ...endpoint,
      scenarioCount: Number(scCountRows[0]?.value ?? endpoint.scenarioCount ?? 0),
      fields: fieldRows.map((f) => ({
        ...f,
        validations: valRows.filter((v) => v.fieldId === f.id),
      })),
      validations: valRows,
    };
  }

  async create(projectId: string, data: any): Promise<Endpoint> {
    const id = createId('ep');
    const now = new Date().toISOString();

    const newEndpoint = {
      id,
      projectId,
      path: data.path,
      method: data.method,
      operationId: data.operationId || null,
      summary: data.summary || null,
      description: data.description || null,
      tags: data.tags || [],
      deprecated: data.deprecated || false,
      authRequired: data.authRequired || false,
      authType: data.authType || null,
      contentType: data.contentType || 'application/json',
      successStatus: data.successStatus || 200,
      responseSchema: data.responseSchema || null,
      discoveredBy: data.discoveredBy || 'manual',
      confidence: data.confidence !== undefined ? data.confidence : 1.0,
      dependsOn: data.dependsOn || [],
      fieldCount: 0,
      validationCount: 0,
      scenarioCount: 0,
      discoveredAt: now,
    };

    await db.insert(endpoints).values(newEndpoint);

    // Increment project endpoint count
    const projectRows = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (projectRows.length > 0) {
      await db
        .update(projects)
        .set({ endpointCount: (projectRows[0].endpointCount || 0) + 1, updatedAt: now })
        .where(eq(projects.id, projectId));
    }

    return this.getById(projectId, id);
  }

  async delete(projectId: string, endpointId: string): Promise<boolean> {
    const existing = await db
      .select()
      .from(endpoints)
      .where(and(eq(endpoints.projectId, projectId), eq(endpoints.id, endpointId)))
      .limit(1);

    if (existing.length === 0) return false;

    await sqliteClient.execute({
      sql: 'DELETE FROM test_results WHERE endpoint_id = ? OR scenario_id IN (SELECT id FROM test_scenarios WHERE endpoint_id = ?)',
      args: [endpointId, endpointId],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM test_scenarios WHERE endpoint_id = ?',
      args: [endpointId],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM flow_steps WHERE endpoint_id = ?',
      args: [endpointId],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM validation_rules WHERE endpoint_id = ?',
      args: [endpointId],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM fields WHERE endpoint_id = ?',
      args: [endpointId],
    });
    await db
      .delete(endpoints)
      .where(and(eq(endpoints.projectId, projectId), eq(endpoints.id, endpointId)));

    const [epCountRows, scCountRows] = await Promise.all([
      db.select({ value: count() }).from(endpoints).where(eq(endpoints.projectId, projectId)),
      db
        .select({ value: count() })
        .from(testScenarios)
        .where(and(eq(testScenarios.projectId, projectId), eq(testScenarios.enabled, true))),
    ]);

    await db
      .update(projects)
      .set({
        endpointCount: Number(epCountRows[0]?.value ?? 0),
        scenarioCount: Number(scCountRows[0]?.value ?? 0),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(projects.id, projectId));

    return true;
  }
}

export const endpointService = new EndpointService();
