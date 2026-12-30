import { and, desc, eq } from 'drizzle-orm';
import { LoadRunner } from '@qawire/core';
import {
  createId,
  CreateLoadProfileSchema,
  LoadProfileConfigSchema,
  LoadThresholdsSchema,
  StartLoadRunSchema,
  UpdateLoadProfileSchema,
  type LoadProfileConfig,
  type LoadRunRecord,
  type LoadTargetProtocol,
  type LoadTelemetryTick,
  type LoadThresholds,
  type SavedLoadProfile,
} from '@qawire/shared';
import { db } from '../db/index.js';
import { loadProfiles, loadRuns, projects } from '../db/schema.js';
import { maskLoadConfig } from './secrets.js';
import { resolveEffectiveExecutionContext } from './environment.service.js';
import {
  resolveLoadHttpTargetUrl,
  resolveProjectAuthAndState,
} from './execution-context-helper.js';
import { licenseService } from './license.service.js';

const MAX_CONCURRENT_LOAD_RUNS = 2;

type SseListener = (event: string, data: any) => void;

interface ActiveLoadRunState {
  runId: string;
  projectId: string;
  controller: AbortController;
  listeners: Set<SseListener>;
  ticks: LoadTelemetryTick[];
  status: 'running' | 'completed' | 'failed' | 'cancelled';
}

function toProfileDto(row: typeof loadProfiles.$inferSelect): SavedLoadProfile {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description ?? null,
    targetProtocol: row.targetProtocol as LoadTargetProtocol,
    config: maskLoadConfig((row.configJson as any) || {}),
    thresholds: (row.thresholdsJson as any) ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toLoadRunDto(row: typeof loadRuns.$inferSelect): LoadRunRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    profileId: row.profileId ?? null,
    status: row.status as any,
    targetProtocol: row.targetProtocol as LoadTargetProtocol,
    configSnapshot: maskLoadConfig((row.configSnapshotJson as any) || {}),
    summary: (row.summaryJson as any) ?? null,
    timeseries: Array.isArray(row.timeseriesJson) ? row.timeseriesJson : [],
    passedThresholds: row.passedThresholds ?? null,
    startedAt: row.startedAt,
    completedAt: row.completedAt ?? null,
    durationMs: row.durationMs ?? null,
  };
}

export class LoadTestService {
  private activeRuns = new Map<string, ActiveLoadRunState>();

  private async ensureProject(projectId: string) {
    const project = await db.query.projects.findFirst({
      where: eq(projects.id, projectId),
    });
    if (!project) {
      const err: any = new Error('Project not found');
      err.statusCode = 404;
      throw err;
    }
    return project;
  }

  async listProfiles(projectId: string): Promise<SavedLoadProfile[]> {
    await this.ensureProject(projectId);
    const rows = await db
      .select()
      .from(loadProfiles)
      .where(eq(loadProfiles.projectId, projectId))
      .orderBy(desc(loadProfiles.updatedAt));
    return rows.map(toProfileDto);
  }

  async createProfile(projectId: string, input: unknown): Promise<SavedLoadProfile> {
    await this.ensureProject(projectId);
    const parsed = CreateLoadProfileSchema.parse(input);
    const id = createId('lprof');
    const now = new Date().toISOString();

    await db.insert(loadProfiles).values({
      id,
      projectId,
      name: parsed.name,
      description: parsed.description ?? null,
      targetProtocol: parsed.targetProtocol || parsed.config.targetProtocol || 'http',
      configJson: parsed.config as any,
      thresholdsJson: (parsed.thresholds ?? null) as any,
      createdAt: now,
      updatedAt: now,
    });

    const created = await db.query.loadProfiles.findFirst({
      where: eq(loadProfiles.id, id),
    });
    return toProfileDto(created!);
  }

  async updateProfile(
    projectId: string,
    profileId: string,
    input: unknown
  ): Promise<SavedLoadProfile> {
    await this.ensureProject(projectId);
    const existing = await db.query.loadProfiles.findFirst({
      where: and(eq(loadProfiles.id, profileId), eq(loadProfiles.projectId, projectId)),
    });
    if (!existing) {
      const err: any = new Error('Load profile not found');
      err.statusCode = 404;
      throw err;
    }

    const parsed = UpdateLoadProfileSchema.parse(input);
    const now = new Date().toISOString();

    await db
      .update(loadProfiles)
      .set({
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.description !== undefined ? { description: parsed.description } : {}),
        ...(parsed.targetProtocol !== undefined ? { targetProtocol: parsed.targetProtocol } : {}),
        ...(parsed.config !== undefined ? { configJson: parsed.config as any } : {}),
        ...(parsed.thresholds !== undefined ? { thresholdsJson: parsed.thresholds as any } : {}),
        updatedAt: now,
      })
      .where(eq(loadProfiles.id, profileId));

    const updated = await db.query.loadProfiles.findFirst({
      where: eq(loadProfiles.id, profileId),
    });
    return toProfileDto(updated!);
  }

  async deleteProfile(projectId: string, profileId: string): Promise<boolean> {
    await this.ensureProject(projectId);
    const existing = await db.query.loadProfiles.findFirst({
      where: and(eq(loadProfiles.id, profileId), eq(loadProfiles.projectId, projectId)),
    });
    if (!existing) {
      const err: any = new Error('Load profile not found');
      err.statusCode = 404;
      throw err;
    }
    await db.delete(loadProfiles).where(eq(loadProfiles.id, profileId));
    return true;
  }

  async startLoadRun(
    projectId: string,
    input: unknown
  ): Promise<{ runId: string; status: 'running' }> {
    const project = await this.ensureProject(projectId);

    if (this.activeRuns.size >= MAX_CONCURRENT_LOAD_RUNS) {
      const err: any = new Error(
        `Maximum concurrent load runs (${MAX_CONCURRENT_LOAD_RUNS}) already active. Stop an active run or wait for completion.`
      );
      err.statusCode = 429;
      err.code = 'TOO_MANY_CONCURRENT_LOAD_RUNS';
      throw err;
    }

    const parsed = StartLoadRunSchema.parse(input);
    let rawConfig: LoadProfileConfig;
    let rawThresholds: LoadThresholds | undefined = parsed.thresholds;
    let profileId: string | null = null;

    if (parsed.profileId) {
      const profile = await db.query.loadProfiles.findFirst({
        where: and(eq(loadProfiles.id, parsed.profileId), eq(loadProfiles.projectId, projectId)),
      });
      if (!profile) {
        const err: any = new Error('Load profile not found');
        err.statusCode = 404;
        throw err;
      }
      profileId = profile.id;
      rawConfig = parsed.config
        ? LoadProfileConfigSchema.parse(parsed.config)
        : LoadProfileConfigSchema.parse(profile.configJson);
      if (!rawThresholds && profile.thresholdsJson) {
        rawThresholds = LoadThresholdsSchema.parse(profile.thresholdsJson);
      }
    } else {
      rawConfig = LoadProfileConfigSchema.parse(parsed.config);
    }

    // Open-Core license check: Community allows up to 15 VUs / 50 RPS across ALL modes (including staged_vus)
    const effectiveRequestedVus = Math.max(
      rawConfig.maxVus || 0,
      ...(Array.isArray(rawConfig.stages)
        ? rawConfig.stages.map((s) => Number((s as any).target ?? (s as any).targetVus ?? 0))
        : [])
    );
    const effectiveRequestedRps = Math.max(
      rawConfig.maxRps || 0,
      rawConfig.mode === 'constant_rps'
        ? Math.max(
            ...(Array.isArray(rawConfig.stages)
              ? rawConfig.stages.map((s) => Number((s as any).target ?? 0))
              : [0])
          )
        : 0
    );
    await licenseService.assertLoadLimits(effectiveRequestedVus, effectiveRequestedRps);
    const licenseStatus = await licenseService.getStatus();
    const effectiveMaxRps = !licenseStatus.features.load_high_concurrency
      ? rawConfig.maxRps !== undefined
        ? Math.min(rawConfig.maxRps, licenseStatus.limits.maxRps)
        : licenseStatus.limits.maxRps
      : rawConfig.maxRps;

    const effectiveCtx = resolveEffectiveExecutionContext(project);
    const probeUrls = rawConfig.targets
      .filter((t: any) => !t.protocol || t.protocol === 'http')
      .map((t: any) => String(t.url || ''));

    const envelope = await resolveProjectAuthAndState(effectiveCtx, {
      extraVariables: rawConfig.variables,
      extraHeaders: rawConfig.headers,
      probeUrls,
    });

    const resolvedTargets = rawConfig.targets.map((t: any) => {
      if (!t.protocol || t.protocol === 'http') {
        return {
          ...t,
          url: resolveLoadHttpTargetUrl(
            String(t.url || '/'),
            String(t.method || 'GET'),
            effectiveCtx.baseUrl,
            envelope.stateMachine,
            envelope.queryParams
          ),
        };
      }
      return t;
    });

    const mergedVariables: Record<string, any> = {
      ...effectiveCtx.initialVariables,
      ...(rawConfig.variables || {}),
      ...envelope.stateMachine.getAllVariables(),
    };

    const resolvedConfig: LoadProfileConfig = {
      ...rawConfig,
      ...(effectiveMaxRps !== undefined ? { maxRps: effectiveMaxRps } : {}),
      targets: resolvedTargets,
      headers: envelope.headers,
      variables: mergedVariables,
    };

    const runId = createId('lrun');
    const startedAt = new Date().toISOString();

    // Persist masked snapshot so credentials are never leaked in DB
    const maskedSnapshot = maskLoadConfig({
      ...resolvedConfig,
      ...(rawThresholds ? { thresholds: rawThresholds } : {}),
    });

    await db.insert(loadRuns).values({
      id: runId,
      projectId,
      profileId,
      status: 'running',
      targetProtocol: resolvedConfig.targetProtocol || 'http',
      configSnapshotJson: maskedSnapshot as any,
      startedAt,
    });

    const controller = new AbortController();
    const state: ActiveLoadRunState = {
      runId,
      projectId,
      controller,
      listeners: new Set(),
      ticks: [],
      status: 'running',
    };
    this.activeRuns.set(runId, state);

    const broadcast = (event: string, data: any) => {
      for (const listener of state.listeners) {
        try {
          listener(event, data);
        } catch {
          // Ignore broken SSE listeners
        }
      }
    };

    const runner = new LoadRunner();
    void runner
      .run({
        config: resolvedConfig,
        thresholds: rawThresholds,
        signal: controller.signal,
        onTick: (tick) => {
          if (state.ticks.length < 600) {
            state.ticks.push(tick);
          }
          broadcast('tick', tick);
        },
      })
      .then(async (res) => {
        state.status = res.status;
        const completedAt = new Date().toISOString();
        await db
          .update(loadRuns)
          .set({
            status: res.status,
            summaryJson: res.summary as any,
            timeseriesJson: res.timeseries as any,
            passedThresholds: res.summary.passedThresholds,
            completedAt,
            durationMs: res.summary.durationMs,
          })
          .where(eq(loadRuns.id, runId));

        broadcast(res.status, {
          runId,
          status: res.status,
          summary: res.summary,
          completedAt,
        });
      })
      .catch(async (err: any) => {
        state.status = 'failed';
        const completedAt = new Date().toISOString();
        await db
          .update(loadRuns)
          .set({
            status: 'failed',
            completedAt,
            summaryJson: {
              totalRequests: 0,
              successfulRequests: 0,
              failedRequests: 0,
              errorRatePct: 0,
              avgRps: 0,
              peakRps: 0,
              totalBytes: 0,
              bytesPerSec: 0,
              peakVus: 0,
              durationMs: 0,
              latency: { minMs: 0, avgMs: 0, p50Ms: 0, p90Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 },
              statusCodes: {},
              errorBuckets: [{ error: err?.message || 'Load run failed', count: 1 }],
              thresholds: [],
              passedThresholds: false,
            } as any,
            passedThresholds: false,
          })
          .where(eq(loadRuns.id, runId));

        broadcast('failed', {
          runId,
          status: 'failed',
          error: err?.message || 'Load run failed',
        });
      })
      .finally(() => {
        this.activeRuns.delete(runId);
      });

    return { runId, status: 'running' };
  }

  async cancelLoadRun(projectId: string, runId: string): Promise<{ cancelled: boolean; status: string }> {
    await this.ensureProject(projectId);
    const active = this.activeRuns.get(runId);
    if (active && active.projectId === projectId) {
      active.controller.abort();
      return { cancelled: true, status: 'cancelling' };
    }

    const row = await db.query.loadRuns.findFirst({
      where: and(eq(loadRuns.id, runId), eq(loadRuns.projectId, projectId)),
    });
    if (!row) {
      const err: any = new Error('Load run not found');
      err.statusCode = 404;
      throw err;
    }
    return { cancelled: false, status: row.status };
  }

  subscribeToRun(runId: string, listener: SseListener): (() => void) | null {
    const active = this.activeRuns.get(runId);
    if (!active) return null;

    // Replay buffered ticks immediately
    for (const tick of active.ticks) {
      listener('tick', tick);
    }
    active.listeners.add(listener);
    return () => {
      active.listeners.delete(listener);
    };
  }

  async listRuns(projectId: string, limit = 30): Promise<LoadRunRecord[]> {
    await this.ensureProject(projectId);
    const rows = await db
      .select()
      .from(loadRuns)
      .where(eq(loadRuns.projectId, projectId))
      .orderBy(desc(loadRuns.startedAt))
      .limit(Math.min(100, Math.max(1, limit)));
    return rows.map(toLoadRunDto);
  }

  async getRun(projectId: string, runId: string): Promise<LoadRunRecord> {
    await this.ensureProject(projectId);
    const row = await db.query.loadRuns.findFirst({
      where: and(eq(loadRuns.id, runId), eq(loadRuns.projectId, projectId)),
    });
    if (!row) {
      const err: any = new Error('Load run not found');
      err.statusCode = 404;
      throw err;
    }
    return toLoadRunDto(row);
  }
}

export const loadTestService = new LoadTestService();
