import { z } from 'zod';
import { GrpcTestSpecSchema, WebSocketTestSpecSchema } from './protocols.schema.js';

export const MAX_LOAD_VUS = 500;
export const MAX_LOAD_RPS = 5000;
export const MAX_LOAD_DURATION_SECONDS = 600;

export const LoadStageSchema = z.object({
  durationSec: z.number().int().min(1).max(MAX_LOAD_DURATION_SECONDS),
  target: z.number().int().min(0).max(MAX_LOAD_RPS),
  name: z.string().max(100).optional(),
});

export const LoadHttpTargetSchema = z.object({
  protocol: z.literal('http').optional().default('http'),
  name: z.string().max(200).optional(),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']),
  url: z.string().min(1).max(2000),
  headers: z.record(z.string().max(4000)).optional(),
  body: z.any().optional(),
  weight: z.number().positive().max(1000).optional().default(1),
  expectedStatus: z.union([z.number().int().min(100).max(599), z.array(z.number().int().min(100).max(599))]).optional(),
  expectedStatuses: z.array(z.number().int().min(100).max(599)).optional(),
});

export const LoadWsTargetSchema = z.object({
  protocol: z.literal('websocket'),
  name: z.string().max(200).optional(),
  spec: WebSocketTestSpecSchema,
  weight: z.number().positive().max(1000).optional().default(1),
});

export const LoadGrpcTargetSchema = z.object({
  protocol: z.literal('grpc'),
  name: z.string().max(200).optional(),
  spec: GrpcTestSpecSchema,
  weight: z.number().positive().max(1000).optional().default(1),
});

export const LoadTargetSchema = z.union([
  LoadWsTargetSchema,
  LoadGrpcTargetSchema,
  LoadHttpTargetSchema,
]);

export const LoadThresholdsSchema = z.object({
  maxP95Ms: z.number().positive().max(60000).optional(),
  maxP99Ms: z.number().positive().max(60000).optional(),
  maxErrorRatePct: z.number().min(0).max(100).optional(),
  minRps: z.number().min(0).max(100000).optional(),
  warnOnZero2xx: z.boolean().optional(),
});

export const LoadProfileConfigSchema = z
  .object({
    mode: z.enum(['staged_vus', 'constant_rps']),
    targetProtocol: z.enum(['http', 'websocket', 'grpc']).default('http'),
    stages: z.array(LoadStageSchema).min(1).max(20),
    maxVus: z.number().int().min(1).max(MAX_LOAD_VUS).optional().default(50),
    maxRps: z.number().int().min(1).max(MAX_LOAD_RPS).optional(),
    requestTimeoutMs: z.number().int().min(100).max(60000).optional().default(10000),
    thinkTimeMs: z.number().int().min(0).max(10000).optional().default(0),
    targets: z.array(LoadTargetSchema).min(1, 'At least one target is required').max(50),
    headers: z.record(z.string().max(4000)).optional(),
    variables: z.record(z.any()).optional(),
  })
  .superRefine((val, ctx) => {
    const totalSec = val.stages.reduce((acc, s) => acc + s.durationSec, 0);
    if (totalSec > MAX_LOAD_DURATION_SECONDS) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Total load duration (${totalSec}s) exceeds maximum allowed ${MAX_LOAD_DURATION_SECONDS}s`,
        path: ['stages'],
      });
    }
    if (val.mode === 'staged_vus') {
      for (let i = 0; i < val.stages.length; i++) {
        if (val.stages[i].target > MAX_LOAD_VUS) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Stage ${i + 1} VUs (${val.stages[i].target}) exceeds maximum ${MAX_LOAD_VUS}`,
            path: ['stages', i, 'target'],
          });
        }
      }
    }
  });

export const CreateLoadProfileSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
  targetProtocol: z.enum(['http', 'websocket', 'grpc']).optional().default('http'),
  config: LoadProfileConfigSchema,
  thresholds: LoadThresholdsSchema.optional(),
});

export const UpdateLoadProfileSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).nullable().optional(),
  targetProtocol: z.enum(['http', 'websocket', 'grpc']).optional(),
  config: LoadProfileConfigSchema.optional(),
  thresholds: LoadThresholdsSchema.nullable().optional(),
});

export const StartLoadRunSchema = z
  .object({
    profileId: z.string().min(1).optional(),
    config: LoadProfileConfigSchema.optional(),
    thresholds: LoadThresholdsSchema.optional(),
  })
  .refine((d) => Boolean(d.profileId || d.config), 'Provide either profileId or config');
