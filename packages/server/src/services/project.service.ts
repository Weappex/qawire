import { db, sqliteClient } from '../db/index.js';
import { projects } from '../db/schema.js';
import { eq, desc, like, or, and, count } from 'drizzle-orm';
import { createId, Project } from '@qawire/shared';
import {
  decryptProjectSecrets,
  encryptProjectSecrets,
  mergeAuthConfigPreservingSecrets,
  mergeProjectConfigPreservingSecrets,
} from './secrets.js';

export class ProjectService {
  async create(data: any): Promise<Project> {
    const id = createId('prj');
    const now = new Date().toISOString();

    const rawCreateCodebase =
      typeof data.codebasePath === 'string' && data.codebasePath.trim()
        ? data.codebasePath.trim()
        : typeof data.config?.codebasePath === 'string' && data.config.codebasePath.trim()
          ? data.config.codebasePath.trim()
          : undefined;
    const normalizedConfig =
      data.config || rawCreateCodebase
        ? {
            ...(data.config || {}),
            ...(rawCreateCodebase ? { codebasePath: rawCreateCodebase } : {}),
          }
        : null;

    const encrypted = encryptProjectSecrets({
      authConfig: data.authConfig || null,
      config: normalizedConfig,
    });

    const newProject = {
      id,
      name: data.name,
      description: data.description || null,
      baseUrl: data.baseUrl,
      sourceType: data.sourceType || 'url',
      sourceValue: data.sourceValue || null,
      authConfig: encrypted.authConfig,
      domain: data.domain || null,
      status: 'created' as const,
      config: encrypted.config,
      createdAt: now,
      updatedAt: now,
    };

    await db.insert(projects).values(newProject);

    return this.getById(id) as Promise<Project>;
  }

  async list(params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
  } = {}): Promise<{ projects: Project[]; total: number }> {
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 20));
    const offset = (page - 1) * limit;

    const conditions: any[] = [];
    if (params.search && params.search.trim()) {
      const needle = `%${params.search.trim()}%`;
      conditions.push(
        or(
          like(projects.name, needle),
          like(projects.baseUrl, needle),
          like(projects.description, needle)
        )
      );
    }
    if (params.status && params.status.trim()) {
      conditions.push(eq(projects.status, params.status.trim()));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = whereClause
      ? await db
          .select()
          .from(projects)
          .where(whereClause)
          .orderBy(desc(projects.updatedAt))
          .limit(limit)
          .offset(offset)
      : await db
          .select()
          .from(projects)
          .orderBy(desc(projects.updatedAt))
          .limit(limit)
          .offset(offset);

    const totalResult = whereClause
      ? await db.select({ value: count() }).from(projects).where(whereClause)
      : await db.select({ value: count() }).from(projects);

    return {
      projects: rows.map((r) => decryptProjectSecrets(r as unknown as Project)),
      total: Number(totalResult[0]?.value ?? rows.length),
    };
  }

  async getById(id: string): Promise<Project | null> {
    const rows = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
    if (rows.length === 0) return null;
    return decryptProjectSecrets(rows[0] as unknown as Project);
  }

  async update(id: string, data: any): Promise<Project | null> {
    const existing = await this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const updateData: any = {
      updatedAt: now,
    };

    if (data.name !== undefined) updateData.name = data.name;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.baseUrl !== undefined) updateData.baseUrl = data.baseUrl;
    if (data.sourceType !== undefined) updateData.sourceType = data.sourceType;
    if (data.sourceValue !== undefined) updateData.sourceValue = data.sourceValue;
    if (data.authConfig !== undefined) {
      updateData.authConfig = encryptProjectSecrets({
        authConfig: mergeAuthConfigPreservingSecrets(
          data.authConfig,
          (existing as any).authConfig
        ),
      }).authConfig;
    }
    if (data.domain !== undefined) updateData.domain = data.domain;
    const hasTopCodebase = data.codebasePath !== undefined;
    if (data.config !== undefined || hasTopCodebase) {
      const incomingConfig = data.config === null ? {} : { ...(data.config || {}) };
      if (hasTopCodebase) {
        if (typeof data.codebasePath === 'string' && data.codebasePath.trim()) {
          incomingConfig.codebasePath = data.codebasePath.trim();
        } else {
          incomingConfig.codebasePath = null;
        }
      } else if (typeof incomingConfig.codebasePath === 'string') {
        incomingConfig.codebasePath = incomingConfig.codebasePath.trim() || null;
      }
      updateData.config = encryptProjectSecrets({
        config: mergeProjectConfigPreservingSecrets(
          incomingConfig,
          (existing as any).config
        ),
      }).config;
    }
    if (data.status !== undefined) updateData.status = data.status;

    await db.update(projects).set(updateData).where(eq(projects.id, id));

    return this.getById(id);
  }

  async delete(id: string): Promise<boolean> {
    const existing = await this.getById(id);
    if (!existing) return false;

    // Clean dependent rows explicitly so legacy SQLite files missing ON DELETE CASCADE never leave orphans or fail FK checks
    await sqliteClient.execute({
      sql: 'DELETE FROM reports WHERE project_id = ?',
      args: [id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM test_results WHERE run_id IN (SELECT id FROM test_runs WHERE project_id = ?) OR scenario_id IN (SELECT id FROM test_scenarios WHERE project_id = ?)',
      args: [id, id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM test_runs WHERE project_id = ?',
      args: [id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM test_scenarios WHERE project_id = ?',
      args: [id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM flow_steps WHERE flow_id IN (SELECT id FROM business_flows WHERE project_id = ?) OR endpoint_id IN (SELECT id FROM endpoints WHERE project_id = ?)',
      args: [id, id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM business_flows WHERE project_id = ?',
      args: [id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM validation_rules WHERE endpoint_id IN (SELECT id FROM endpoints WHERE project_id = ?)',
      args: [id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM fields WHERE endpoint_id IN (SELECT id FROM endpoints WHERE project_id = ?)',
      args: [id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM manual_requests WHERE project_id = ?',
      args: [id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM blueprint_snapshots WHERE project_id = ?',
      args: [id],
    });
    await sqliteClient.execute({
      sql: 'DELETE FROM endpoints WHERE project_id = ?',
      args: [id],
    });
    await db.delete(projects).where(eq(projects.id, id));
    return true;
  }
}

export const projectService = new ProjectService();
