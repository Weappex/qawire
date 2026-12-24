import fs from 'fs';
import path from 'path';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  buildSignalRWebSocketSpec,
  discoverProtocolsFromDirectory,
  discoverWebSocketHubsFromSource,
  GrpcRunner,
  LLMClient,
  ProtoParser,
  WebSocketRunner,
} from '@qawire/core';
import {
  createId,
  CreateProtocolTestSchema,
  GrpcInspectRequestSchema,
  GrpcTestSpecSchema,
  ProtocolDiscoverRequestSchema,
  ProtocolGenerateRequestSchema,
  UpdateProtocolTestSchema,
  WebSocketTestSpecSchema,
  type GrpcCatalog,
  type GrpcServiceDescriptor,
  type GrpcTestSpec,
  type ProtocolRunRecord,
  type ProtocolType,
  type SavedProtocolTest,
  type WebSocketTestSpec,
  type WsCatalog,
  type WsHubDescriptor,
} from '@qawire/shared';
import { db } from '../db/index.js';
import { projects, protocolRuns, protocolTests } from '../db/schema.js';
import {
  maskProtocolSpec,
  mergeProtocolSpecPreservingSecrets,
} from './secrets.js';
import { resolveEffectiveExecutionContext } from './environment.service.js';
import { resolveProjectAuthAndState } from './execution-context-helper.js';
import { getActiveLLMConfig } from './analysis.service.js';

function toSavedDto(row: typeof protocolTests.$inferSelect): SavedProtocolTest {
  return {
    id: row.id,
    projectId: row.projectId,
    protocol: row.protocol as ProtocolType,
    name: row.name,
    description: row.description ?? null,
    targetUrl: row.targetUrl,
    spec: maskProtocolSpec((row.specJson as any) || {}),
    tags: Array.isArray(row.tags) ? row.tags : [],
    lastStatus: row.lastStatus ?? null,
    lastRunAt: row.lastRunAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toRunDto(row: typeof protocolRuns.$inferSelect): ProtocolRunRecord {
  return {
    id: row.id,
    projectId: row.projectId,
    protocolTestId: row.protocolTestId ?? null,
    protocol: row.protocol as ProtocolType,
    status: row.status as 'passed' | 'failed' | 'error',
    durationMs: row.durationMs,
    summary: (row.summaryJson as any) || {},
    events: Array.isArray(row.eventsJson) ? row.eventsJson : [],
    assertionsPassed: row.assertionsPassed,
    assertionsFailed: row.assertionsFailed,
    errorMessage: row.errorMessage ?? null,
    createdAt: row.createdAt,
  };
}

export class ProtocolService {
  private wsRunner = new WebSocketRunner();
  private grpcRunner = new GrpcRunner();
  private protoParser = new ProtoParser();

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

  async listTests(projectId: string, protocol?: ProtocolType): Promise<SavedProtocolTest[]> {
    await this.ensureProject(projectId);
    const whereClause = protocol
      ? and(eq(protocolTests.projectId, projectId), eq(protocolTests.protocol, protocol))
      : eq(protocolTests.projectId, projectId);

    const rows = await db
      .select()
      .from(protocolTests)
      .where(whereClause)
      .orderBy(desc(protocolTests.updatedAt));
    return rows.map(toSavedDto);
  }

  async createTest(projectId: string, input: unknown): Promise<SavedProtocolTest> {
    await this.ensureProject(projectId);
    const parsed = CreateProtocolTestSchema.parse(input);
    const id = createId(parsed.protocol === 'websocket' ? 'ws' : 'grpc');
    const targetUrl =
      parsed.protocol === 'websocket' ? parsed.spec.url : parsed.spec.target;
    const now = new Date().toISOString();

    await db.insert(protocolTests).values({
      id,
      projectId,
      protocol: parsed.protocol,
      name: parsed.name,
      description: parsed.description ?? null,
      targetUrl,
      specJson: parsed.spec as any,
      tags: parsed.tags ?? [],
      createdAt: now,
      updatedAt: now,
    });

    const created = await db.query.protocolTests.findFirst({
      where: eq(protocolTests.id, id),
    });
    return toSavedDto(created!);
  }

  async updateTest(
    projectId: string,
    testId: string,
    input: unknown
  ): Promise<SavedProtocolTest> {
    await this.ensureProject(projectId);
    const existing = await db.query.protocolTests.findFirst({
      where: and(eq(protocolTests.id, testId), eq(protocolTests.projectId, projectId)),
    });
    if (!existing) {
      const err: any = new Error('Protocol test not found');
      err.statusCode = 404;
      throw err;
    }

    const parsed = UpdateProtocolTestSchema.parse(input);
    let nextSpec = existing.specJson as any;
    let nextTarget = existing.targetUrl;

    if (parsed.spec !== undefined) {
      const validatedSpec =
        existing.protocol === 'websocket'
          ? WebSocketTestSpecSchema.parse(parsed.spec)
          : GrpcTestSpecSchema.parse(parsed.spec);
      nextSpec = mergeProtocolSpecPreservingSecrets(validatedSpec as any, existing.specJson as any);
      nextTarget = existing.protocol === 'websocket' ? nextSpec.url : nextSpec.target;
    }

    const now = new Date().toISOString();
    await db
      .update(protocolTests)
      .set({
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.description !== undefined ? { description: parsed.description } : {}),
        ...(parsed.tags !== undefined ? { tags: parsed.tags } : {}),
        specJson: nextSpec,
        targetUrl: nextTarget,
        updatedAt: now,
      })
      .where(eq(protocolTests.id, testId));

    const updated = await db.query.protocolTests.findFirst({
      where: eq(protocolTests.id, testId),
    });
    return toSavedDto(updated!);
  }

  async deleteTest(projectId: string, testId: string): Promise<boolean> {
    await this.ensureProject(projectId);
    const existing = await db.query.protocolTests.findFirst({
      where: and(eq(protocolTests.id, testId), eq(protocolTests.projectId, projectId)),
    });
    if (!existing) {
      const err: any = new Error('Protocol test not found');
      err.statusCode = 404;
      throw err;
    }
    await db.delete(protocolTests).where(eq(protocolTests.id, testId));
    return true;
  }

  async runWebSocketTest(projectId: string, body: { testId?: string; spec?: unknown }) {
    const project = await this.ensureProject(projectId);
    const effectiveCtx = resolveEffectiveExecutionContext(project);

    let rawSpec: any;
    let savedId: string | null = null;

    if (body.testId) {
      const saved = await db.query.protocolTests.findFirst({
        where: and(
          eq(protocolTests.id, body.testId),
          eq(protocolTests.projectId, projectId),
          eq(protocolTests.protocol, 'websocket')
        ),
      });
      if (!saved) {
        const err: any = new Error('Saved WebSocket test not found');
        err.statusCode = 404;
        throw err;
      }
      savedId = saved.id;
      rawSpec = saved.specJson;
    } else {
      rawSpec = WebSocketTestSpecSchema.parse(body.spec);
    }

    const validated = WebSocketTestSpecSchema.parse(rawSpec);
    const envelope = await resolveProjectAuthAndState(effectiveCtx, {
      extraVariables: validated.variables,
      extraHeaders: validated.headers,
      probeUrls: [validated.url],
    });

    // Interpolate placeholders & resolve relative /ws path against project baseUrl (http -> ws, https -> wss)
    let resolvedUrl = envelope.stateMachine.interpolate(validated.url);
    if (resolvedUrl.startsWith('/') && effectiveCtx.baseUrl) {
      const base = new URL(effectiveCtx.baseUrl);
      base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
      resolvedUrl = `${base.origin}${resolvedUrl}`;
    }

    const specWithCtx = {
      ...validated,
      url: resolvedUrl,
      headers: envelope.headers,
      variables: {
        ...effectiveCtx.initialVariables,
        ...(validated.variables || {}),
      },
    };

    const result = await this.wsRunner.execute(specWithCtx);
    const runId = createId('prun');
    const now = new Date().toISOString();

    await db.insert(protocolRuns).values({
      id: runId,
      projectId,
      protocolTestId: savedId,
      protocol: 'websocket',
      status: result.status,
      durationMs: result.durationMs,
      summaryJson: {
        url: result.url,
        handshakeMs: result.handshakeMs,
        connected: result.connected,
        closeCode: result.closeCode,
        framesSent: result.framesSent,
        framesReceived: result.framesReceived,
      },
      eventsJson: result.events as any,
      assertionsPassed: result.assertionsPassed,
      assertionsFailed: result.assertionsFailed,
      errorMessage: result.error ?? null,
      createdAt: now,
    });

    if (savedId) {
      await db
        .update(protocolTests)
        .set({ lastStatus: result.status, lastRunAt: now, updatedAt: now })
        .where(eq(protocolTests.id, savedId));
    }

    return { runId, result };
  }

  async getGrpcCatalog(projectId: string): Promise<GrpcCatalog | null> {
    const project = await this.ensureProject(projectId);
    const cfg = (project.config as Record<string, any> | null) || null;
    return (cfg?.grpcCatalog as GrpcCatalog) ?? null;
  }

  async clearGrpcCatalog(projectId: string): Promise<boolean> {
    const project = await this.ensureProject(projectId);
    const existingCfg = ((project.config as Record<string, any> | null) || {}) as Record<string, any>;
    const { grpcCatalog: _removed, ...rest } = existingCfg;
    await db
      .update(projects)
      .set({ config: rest as any, updatedAt: new Date().toISOString() })
      .where(eq(projects.id, projectId));
    return true;
  }

  async getWsCatalog(projectId: string): Promise<WsCatalog | null> {
    const project = await this.ensureProject(projectId);
    const cfg = (project.config as Record<string, any> | null) || null;
    return (cfg?.wsCatalog as WsCatalog) ?? null;
  }

  async getCombinedCatalog(
    projectId: string
  ): Promise<{ grpc: GrpcCatalog | null; websocket: WsCatalog | null }> {
    const project = await this.ensureProject(projectId);
    const cfg = (project.config as Record<string, any> | null) || null;
    return {
      grpc: (cfg?.grpcCatalog as GrpcCatalog) ?? null,
      websocket: (cfg?.wsCatalog as WsCatalog) ?? null,
    };
  }

  async discoverProtocols(projectId: string, body: unknown) {
    const project = await this.ensureProject(projectId);
    const parsed = ProtocolDiscoverRequestSchema.parse(body || {});
    const existingCfg = ((project.config as Record<string, any> | null) || {}) as Record<string, any>;
    let grpcCatalog = (existingCfg.grpcCatalog as GrpcCatalog) || null;
    let wsCatalog = (existingCfg.wsCatalog as WsCatalog) || null;

    const discoveredHubs: WsHubDescriptor[] = [];
    let discoveredGrpcServices: GrpcServiceDescriptor[] = [];
    const warnings: string[] = [];
    let wsSource: 'codebase' | 'snippet' | 'manual' = 'manual';
    let wsSourcePath: string | undefined;

    const dirCandidate =
      parsed.codebasePath?.trim() ||
      (project.sourceType === 'code' && project.sourceValue ? project.sourceValue.trim() : '');

    if (dirCandidate) {
      const resolvedDir = path.resolve(dirCandidate);
      if (fs.existsSync(resolvedDir) && fs.statSync(resolvedDir).isDirectory()) {
        const dirRes = await discoverProtocolsFromDirectory(resolvedDir);
        discoveredHubs.push(...dirRes.hubs);
        discoveredGrpcServices.push(...dirRes.grpcServices);
        wsSource = 'codebase';
        wsSourcePath = resolvedDir;
      } else if (parsed.codebasePath) {
        warnings.push(`Codebase directory not found: ${resolvedDir}`);
      }
    }

    if (parsed.hubSourceCode?.trim()) {
      const snippetHubs = discoverWebSocketHubsFromSource(parsed.hubSourceCode);
      discoveredHubs.push(...snippetHubs);
      if (!wsSourcePath) wsSource = 'snippet';
    }

    // Merge newly discovered hubs with any previously stored hubs by name
    const now = new Date().toISOString();
    if (discoveredHubs.length > 0) {
      const mergedHubs = new Map<string, WsHubDescriptor>();
      for (const h of wsCatalog?.hubs || []) {
        mergedHubs.set(h.name.toLowerCase(), h);
      }
      for (const h of discoveredHubs) {
        const key = h.name.toLowerCase();
        const prev = mergedHubs.get(key);
        if (!prev) {
          mergedHubs.set(key, h);
        } else {
          mergedHubs.set(key, {
            ...prev,
            ...h,
            route: h.route || prev.route,
            methods: h.methods.length > 0 ? h.methods : prev.methods,
          });
        }
      }
      wsCatalog = {
        hubs: Array.from(mergedHubs.values()),
        source: wsSource,
        ...(wsSourcePath ? { sourcePath: wsSourcePath } : {}),
        lastDiscoveredAt: now,
      };
    }

    // Optional live gRPC Reflection probe if no .proto services found (or explicit grpcTarget provided)
    if (
      parsed.probeGrpcReflection &&
      (Boolean(parsed.grpcTarget) || (discoveredGrpcServices.length === 0 && Boolean(project.baseUrl)))
    ) {
      try {
        let probeTarget = parsed.grpcTarget?.trim() || '';
        let probeTls = parsed.grpcTls;
        if (!probeTarget && project.baseUrl) {
          const u = new URL(project.baseUrl);
          probeTarget = u.port ? `${u.hostname}:${u.port}` : `${u.hostname}:${u.protocol === 'https:' ? 443 : 80}`;
          if (probeTls === undefined) probeTls = u.protocol === 'https:';
        }
        if (probeTarget) {
          const effectiveCtx = resolveEffectiveExecutionContext(project);
          const envelope = await resolveProjectAuthAndState(effectiveCtx);
          const lowerMeta: Record<string, string> = {};
          for (const [k, v] of Object.entries(envelope.headers)) {
            lowerMeta[k.toLowerCase()] = v;
          }
          const liveServices = await this.protoParser.inspect({
            useReflection: true,
            target: probeTarget,
            tls: Boolean(probeTls),
            insecureSkipVerify: parsed.insecureSkipVerify ?? true,
            metadata: lowerMeta,
            deadlineMs: 3500,
          });
          if (liveServices.length > 0) {
            discoveredGrpcServices = liveServices;
            grpcCatalog = {
              discoverMode: 'reflection',
              target: probeTarget,
              tls: Boolean(probeTls),
              insecureSkipVerify: parsed.insecureSkipVerify ?? true,
              services: liveServices,
              lastInspectedAt: now,
            };
          }
        }
      } catch (err: any) {
        warnings.push(`gRPC reflection probe skipped/unavailable: ${err?.message || 'error'}`);
      }
    } else if (discoveredGrpcServices.length > 0) {
      let defaultTarget = parsed.grpcTarget?.trim() || grpcCatalog?.target || '127.0.0.1:50051';
      let defaultTls = parsed.grpcTls ?? grpcCatalog?.tls ?? false;
      if (!parsed.grpcTarget && !grpcCatalog?.target && project.baseUrl) {
        try {
          const u = new URL(project.baseUrl);
          defaultTarget = u.port ? `${u.hostname}:${u.port}` : u.host;
          defaultTls = u.protocol === 'https:';
        } catch {
          // Keep default target
        }
      }
      grpcCatalog = {
        discoverMode: 'proto',
        target: defaultTarget,
        tls: defaultTls,
        insecureSkipVerify: parsed.insecureSkipVerify ?? true,
        services: discoveredGrpcServices,
        lastInspectedAt: now,
      };
    }

    if (discoveredHubs.length > 0 || discoveredGrpcServices.length > 0) {
      await db
        .update(projects)
        .set({
          config: {
            ...existingCfg,
            ...(grpcCatalog ? { grpcCatalog } : {}),
            ...(wsCatalog ? { wsCatalog } : {}),
          } as any,
          updatedAt: now,
        })
        .where(eq(projects.id, projectId));
    }

    return {
      grpc: grpcCatalog,
      websocket: wsCatalog,
      discoveredGrpcServicesCount: discoveredGrpcServices.length,
      discoveredWsHubsCount: discoveredHubs.length,
      warnings,
    };
  }

  async generateProtocolTests(projectId: string, body: unknown) {
    const project = await this.ensureProject(projectId);
    const parsed = ProtocolGenerateRequestSchema.parse(body);
    const cfg = ((project.config as Record<string, any> | null) || {}) as Record<string, any>;

    let wsCatalog = (cfg.wsCatalog as WsCatalog) || null;
    const grpcCatalog = (cfg.grpcCatalog as GrpcCatalog) || null;

    if (parsed.protocol === 'websocket' && parsed.sourceCode?.trim()) {
      const disc = await this.discoverProtocols(projectId, {
        hubSourceCode: parsed.sourceCode,
        probeGrpcReflection: false,
      });
      wsCatalog = disc.websocket;
    }

    const llmConfig = parsed.useAi ? await getActiveLLMConfig() : {};
    const llm = new LLMClient(llmConfig);
    let generationMode: 'ai' | 'deterministic' = 'deterministic';

    const generatedSpecs: Array<{
      name: string;
      description: string;
      spec: WebSocketTestSpec | GrpcTestSpec;
    }> = [];

    if (parsed.protocol === 'websocket') {
      const hubs = wsCatalog?.hubs || [];
      const hub = parsed.hubName
        ? hubs.find((h) => h.name.toLowerCase() === parsed.hubName!.toLowerCase())
        : hubs[0];
      if (!hub) {
        const err: any = new Error('No discovered WebSocket/SignalR Hub found. Run Discover Hubs or paste Hub source code first.');
        err.statusCode = 400;
        throw err;
      }

      const lifecycleSpec = buildSignalRWebSocketSpec(hub, project.baseUrl, parsed.methodName);
      const deterministicList: Array<{ name: string; description: string; spec: WebSocketTestSpec }> = [
        {
          name: parsed.methodName ? `${hub.name}.${parsed.methodName}` : `${hub.name} Lifecycle Smoke`,
          description: `Auto-generated ${hub.kind} test for ${hub.route}`,
          spec: lifecycleSpec,
        },
      ];

      if (!parsed.methodName && hub.methods.length > 1) {
        for (const m of hub.methods.slice(0, 4)) {
          deterministicList.push({
            name: `${hub.name}.${m.name}`,
            description: `Invoke ${hub.name}.${m.name} via ${hub.framing}`,
            spec: buildSignalRWebSocketSpec(hub, project.baseUrl, m.name),
          });
        }
      }

      if (parsed.useAi && llm.isConfigured) {
        const AiWsSchema = z.object({
          tests: z
            .array(
              z.object({
                name: z.string().min(1),
                description: z.string().optional(),
                steps: z
                  .array(
                    z.object({
                      action: z.enum(['send', 'expect', 'ping', 'wait', 'disconnect']),
                      name: z.string().optional(),
                      payload: z.any().optional(),
                      assertions: z
                        .array(
                          z.object({
                            path: z.string().optional(),
                            operator: z.enum(['exists', 'equals', 'contains', 'regex', 'expression', 'json_type']),
                            expected: z.any().optional(),
                            expression: z.string().optional(),
                          })
                        )
                        .optional(),
                    })
                  )
                  .min(1),
              })
            )
            .min(1),
        });

        try {
          const aiRes = await llm.generateStructured({
            system:
              'You are a senior QA engineer generating ASP.NET Core SignalR / WebSocket test sessions. Return strict JSON.',
            prompt: `Generate 1-3 realistic WebSocket/SignalR test specs for hub:\n${JSON.stringify(
              hub,
              null,
              2
            )}\n${
              hub.framing === 'signalr'
                ? 'IMPORTANT: Every SignalR session MUST start with send {"protocol":"json","version":1} + expect $, followed by type=1 hub method invocations + expect $.type==3.'
                : ''
            }`,
            schema: AiWsSchema,
            heuristicFallback: async () => ({
              tests: deterministicList.map((d) => ({
                name: d.name,
                description: d.description,
                steps: d.spec.steps,
              })),
            }),
          });
          generationMode = 'ai';
          for (const item of aiRes.tests) {
            generatedSpecs.push({
              name: item.name,
              description: item.description || `AI-generated ${hub.kind} test for ${hub.route}`,
              spec: WebSocketTestSpecSchema.parse({
                url: lifecycleSpec.url,
                framing: hub.framing,
                insecureSkipVerify: lifecycleSpec.insecureSkipVerify,
                steps: item.steps,
              }),
            });
          }
        } catch {
          generatedSpecs.push(...deterministicList);
        }
      } else {
        generatedSpecs.push(...deterministicList);
      }
    } else {
      const services = grpcCatalog?.services || [];
      const svc = parsed.serviceName
        ? services.find(
            (s) =>
              s.fullName.toLowerCase() === parsed.serviceName!.toLowerCase() ||
              s.name.toLowerCase() === parsed.serviceName!.toLowerCase()
          )
        : services[0];
      if (!svc) {
        const err: any = new Error('No discovered gRPC service found in catalog. Inspect services first.');
        err.statusCode = 400;
        throw err;
      }

      const targetMethods = parsed.methodName
        ? svc.methods.filter((m) => m.name.toLowerCase() === parsed.methodName!.toLowerCase())
        : svc.methods.slice(0, 5);
      if (targetMethods.length === 0) {
        const err: any = new Error(`gRPC method "${parsed.methodName}" not found on ${svc.fullName}`);
        err.statusCode = 400;
        throw err;
      }

      const makeBaseSpec = (m: typeof targetMethods[number], reqOverride?: any, assertionsOverride?: any[]): GrpcTestSpec => {
        const isClientStream = m.callType === 'client_stream' || m.callType === 'bidi_stream';
        const reqPayload = reqOverride ?? m.sampleRequest ?? {};
        return GrpcTestSpecSchema.parse({
          target: grpcCatalog?.target || '127.0.0.1:50051',
          service: svc.fullName,
          method: m.name,
          callType: m.callType,
          ...(grpcCatalog?.discoverMode === 'reflection'
            ? { useReflection: true }
            : grpcCatalog?.protoContent
              ? { protoContent: grpcCatalog.protoContent }
              : { useReflection: true }),
          tls: Boolean(grpcCatalog?.tls),
          insecureSkipVerify: Boolean(grpcCatalog?.insecureSkipVerify ?? true),
          expectedCode: 0,
          ...(isClientStream
            ? { requests: Array.isArray(reqPayload) ? reqPayload : [reqPayload] }
            : { request: Array.isArray(reqPayload) ? reqPayload[0] || {} : reqPayload }),
          assertions: assertionsOverride || [{ path: '$', operator: 'exists' }],
        });
      };

      const deterministicList = targetMethods.map((m) => ({
        name: `${svc.name}.${m.name}`,
        description: `Invoke ${svc.fullName}.${m.name} (${m.callType})`,
        spec: makeBaseSpec(m),
      }));

      if (parsed.useAi && llm.isConfigured) {
        const AiGrpcSchema = z.object({
          tests: z
            .array(
              z.object({
                method: z.string().min(1),
                name: z.string().min(1),
                description: z.string().optional(),
                request: z.record(z.any()).optional(),
                assertions: z
                  .array(
                    z.object({
                      path: z.string().optional(),
                      operator: z.enum(['exists', 'equals', 'contains', 'regex', 'expression', 'json_type']),
                      expected: z.any().optional(),
                      expression: z.string().optional(),
                    })
                  )
                  .optional(),
              })
            )
            .min(1),
        });

        try {
          const aiRes = await llm.generateStructured({
            system: 'You are a senior gRPC QA engineer. Generate realistic gRPC request payloads and JSONPath assertions.',
            prompt: `Generate realistic test payloads and assertions for gRPC service ${svc.fullName}:\n${JSON.stringify(
              targetMethods.map((m) => ({
                name: m.name,
                callType: m.callType,
                requestType: m.requestType,
                responseType: m.responseType,
                sampleRequest: m.sampleRequest,
              })),
              null,
              2
            )}`,
            schema: AiGrpcSchema,
            heuristicFallback: async () => ({
              tests: deterministicList.map((d) => ({
                method: d.spec.method,
                name: d.name,
                description: d.description,
                request: d.spec.request,
                assertions: d.spec.assertions,
              })),
            }),
          });
          generationMode = 'ai';
          for (const item of aiRes.tests) {
            const matchedMethod = targetMethods.find(
              (m) => m.name.toLowerCase() === item.method.toLowerCase()
            ) || targetMethods[0];
            generatedSpecs.push({
              name: item.name,
              description: item.description || `AI-generated gRPC test for ${svc.name}.${matchedMethod.name}`,
              spec: makeBaseSpec(matchedMethod, item.request, item.assertions),
            });
          }
        } catch {
          generatedSpecs.push(...deterministicList);
        }
      } else {
        generatedSpecs.push(...deterministicList);
      }
    }

    const savedTests: SavedProtocolTest[] = [];
    if (parsed.saveTests) {
      const existing = await this.listTests(projectId, parsed.protocol);
      const existingNames = new Set(existing.map((e) => e.name.toLowerCase()));
      for (const item of generatedSpecs) {
        if (existingNames.has(item.name.toLowerCase())) continue;
        const created = await this.createTest(projectId, {
          protocol: parsed.protocol,
          name: item.name,
          description: item.description,
          spec: item.spec,
        });
        savedTests.push(created);
        existingNames.add(item.name.toLowerCase());
      }
    }

    return {
      generationMode,
      savedCount: savedTests.length,
      generatedCount: generatedSpecs.length,
      tests: savedTests.length > 0 ? savedTests : generatedSpecs,
      catalog: parsed.protocol === 'websocket' ? wsCatalog : grpcCatalog,
    };
  }

  async inspectGrpcServices(
    projectId: string,
    body: unknown
  ): Promise<{ services: GrpcServiceDescriptor[]; catalog: GrpcCatalog }> {
    const project = await this.ensureProject(projectId);
    const parsed = GrpcInspectRequestSchema.parse(body);

    let services: GrpcServiceDescriptor[];
    if (parsed.useReflection) {
      const effectiveCtx = resolveEffectiveExecutionContext(project);
      const envelope = await resolveProjectAuthAndState(effectiveCtx);
      const lowercasedAuthMeta: Record<string, string> = {};
      for (const [k, v] of Object.entries(envelope.headers)) {
        lowercasedAuthMeta[k.toLowerCase()] = v;
      }
      services = await this.protoParser.inspect({
        ...parsed,
        metadata: {
          ...lowercasedAuthMeta,
          ...(parsed.metadata || {}),
        },
      });
    } else {
      services = await this.protoParser.inspect(parsed);
    }

    const existingCfg = ((project.config as Record<string, any> | null) || {}) as Record<string, any>;
    const existingCatalog = existingCfg.grpcCatalog as GrpcCatalog | undefined;
    const now = new Date().toISOString();

    const catalog: GrpcCatalog = {
      discoverMode: parsed.useReflection ? 'reflection' : 'proto',
      target: parsed.target || existingCatalog?.target || '',
      tls: parsed.useReflection ? Boolean(parsed.tls) : Boolean(existingCatalog?.tls),
      insecureSkipVerify: parsed.useReflection
        ? Boolean(parsed.insecureSkipVerify)
        : Boolean(existingCatalog?.insecureSkipVerify),
      ...(parsed.protoContent ? { protoContent: parsed.protoContent } : {}),
      services,
      lastInspectedAt: now,
    };

    await db
      .update(projects)
      .set({
        config: { ...existingCfg, grpcCatalog: catalog } as any,
        updatedAt: now,
      })
      .where(eq(projects.id, projectId));

    return { services, catalog };
  }

  async runGrpcTest(projectId: string, body: { testId?: string; spec?: unknown }) {
    const project = await this.ensureProject(projectId);
    const effectiveCtx = resolveEffectiveExecutionContext(project);

    let rawSpec: any;
    let savedId: string | null = null;

    if (body.testId) {
      const saved = await db.query.protocolTests.findFirst({
        where: and(
          eq(protocolTests.id, body.testId),
          eq(protocolTests.projectId, projectId),
          eq(protocolTests.protocol, 'grpc')
        ),
      });
      if (!saved) {
        const err: any = new Error('Saved gRPC test not found');
        err.statusCode = 404;
        throw err;
      }
      savedId = saved.id;
      rawSpec = saved.specJson;
    } else {
      rawSpec = GrpcTestSpecSchema.parse(body.spec);
    }

    const validated = GrpcTestSpecSchema.parse(rawSpec);
    const envelope = await resolveProjectAuthAndState(effectiveCtx, {
      extraVariables: validated.variables,
    });
    const lowercasedAuthMeta: Record<string, string> = {};
    for (const [k, v] of Object.entries(envelope.headers)) {
      lowercasedAuthMeta[k.toLowerCase()] = v;
    }

    const specWithCtx = {
      ...validated,
      metadata: {
        ...lowercasedAuthMeta,
        ...(validated.metadata || {}),
      },
      variables: {
        ...effectiveCtx.initialVariables,
        ...(validated.variables || {}),
      },
    };

    const result = await this.grpcRunner.execute(specWithCtx);
    const runId = createId('prun');
    const now = new Date().toISOString();

    await db.insert(protocolRuns).values({
      id: runId,
      projectId,
      protocolTestId: savedId,
      protocol: 'grpc',
      status: result.status,
      durationMs: result.durationMs,
      summaryJson: {
        target: result.target,
        service: result.service,
        method: result.method,
        callType: result.callType,
        grpcCode: result.grpcCode,
        grpcCodeName: result.grpcCodeName,
        grpcDetails: result.grpcDetails,
        messageCount: result.messageCount,
      },
      eventsJson: result.messages.slice(0, 100) as any,
      assertionsPassed: result.assertionsPassed,
      assertionsFailed: result.assertionsFailed,
      errorMessage: result.error ?? null,
      createdAt: now,
    });

    if (savedId) {
      await db
        .update(protocolTests)
        .set({ lastStatus: result.status, lastRunAt: now, updatedAt: now })
        .where(eq(protocolTests.id, savedId));
    }

    return { runId, result };
  }

  async listRuns(
    projectId: string,
    protocol?: ProtocolType,
    limit = 30
  ): Promise<ProtocolRunRecord[]> {
    await this.ensureProject(projectId);
    const whereClause = protocol
      ? and(eq(protocolRuns.projectId, projectId), eq(protocolRuns.protocol, protocol))
      : eq(protocolRuns.projectId, projectId);

    const rows = await db
      .select()
      .from(protocolRuns)
      .where(whereClause)
      .orderBy(desc(protocolRuns.createdAt))
      .limit(Math.min(100, Math.max(1, limit)));

    return rows.map(toRunDto);
  }
}

export const protocolService = new ProtocolService();
