import { z } from 'zod';

export const ProtocolAssertionOperatorSchema = z.enum([
  'exists',
  'equals',
  'contains',
  'regex',
  'expression',
  'json_type',
]);

export const ProtocolAssertionSchema = z.object({
  path: z.string().max(500).optional(),
  operator: ProtocolAssertionOperatorSchema,
  expected: z.any().optional(),
  expression: z.string().max(1000).optional(),
  description: z.string().max(300).optional(),
});

export const WsStepActionSchema = z.enum(['send', 'expect', 'ping', 'wait', 'disconnect']);

export const WebSocketStepSchema = z.object({
  id: z.string().max(100).optional(),
  action: WsStepActionSchema,
  name: z.string().max(200).optional(),
  payload: z.any().optional(),
  format: z.enum(['json', 'text', 'base64']).optional().default('json'),
  timeoutMs: z.number().int().min(50).max(60000).optional(),
  waitMs: z.number().int().min(0).max(30000).optional(),
  expectedCloseCode: z.number().int().min(1000).max(4999).optional(),
  assertions: z.array(ProtocolAssertionSchema).max(50).optional(),
  capture: z.record(z.string().max(500)).optional(),
});

export const WebSocketTestSpecSchema = z.object({
  url: z
    .string()
    .min(1, 'WebSocket URL is required')
    .max(2000)
    .refine(
      (u) => u.startsWith('ws://') || u.startsWith('wss://') || u.startsWith('/'),
      'WebSocket URL must start with ws://, wss://, or a relative /path'
    ),
  headers: z.record(z.string().max(4000)).optional(),
  query: z.record(z.string().max(1000)).optional(),
  subprotocols: z.array(z.string().min(1).max(100)).max(10).optional(),
  framing: z.enum(['raw', 'signalr']).optional().default('raw'),
  insecureSkipVerify: z.boolean().optional().default(false),
  connectTimeoutMs: z.number().int().min(100).max(60000).optional().default(10000),
  totalTimeoutMs: z.number().int().min(500).max(120000).optional().default(30000),
  expectedHttpStatus: z
    .union([z.number().int().min(100).max(599), z.array(z.number().int().min(100).max(599))])
    .optional(),
  signalrNegotiate: z.boolean().optional(),
  accessToken: z.string().max(8000).optional(),
  variables: z.record(z.any()).optional(),
  steps: z.array(WebSocketStepSchema).max(100).default([]),
}).refine(
  (d) => (Array.isArray(d.steps) && d.steps.length > 0) || d.expectedHttpStatus !== undefined,
  'At least one WebSocket step is required unless expectedHttpStatus is specified'
);

export const GrpcCallTypeSchema = z.enum([
  'unary',
  'server_stream',
  'client_stream',
  'bidi_stream',
]);

export const MAX_PROTO_BYTES = 512 * 1024; // 512 KB

export const GrpcInspectRequestSchema = z
  .object({
    protoContent: z.string().max(MAX_PROTO_BYTES, 'Proto definition exceeds 512KB limit').optional(),
    protoPath: z.string().max(1000).optional(),
    target: z.string().max(500).optional(),
    useReflection: z.boolean().optional(),
    tls: z.boolean().optional(),
    insecureSkipVerify: z.boolean().optional(),
    metadata: z.record(z.string().max(4000)).optional(),
    deadlineMs: z.number().int().min(100).max(60000).optional(),
  })
  .refine(
    (d) => Boolean(d.protoContent || d.protoPath || (d.useReflection && d.target)),
    'Provide protoContent, protoPath, or both useReflection=true and target'
  );

export const GrpcTestSpecSchema = z
  .object({
    target: z.string().min(1, 'gRPC target host:port is required').max(500),
    service: z.string().min(1, 'gRPC service name is required').max(300),
    method: z.string().min(1, 'gRPC method name is required').max(200),
    callType: GrpcCallTypeSchema.optional(),
    protoContent: z.string().max(MAX_PROTO_BYTES, 'Proto definition exceeds 512KB limit').optional(),
    protoPath: z.string().max(1000).optional(),
    useReflection: z.boolean().optional(),
    tls: z.boolean().optional().default(false),
    insecureSkipVerify: z.boolean().optional().default(false),
    metadata: z.record(z.string().max(4000)).optional(),
    deadlineMs: z.number().int().min(100).max(60000).optional().default(15000),
    request: z.record(z.any()).optional(),
    requests: z.array(z.record(z.any())).max(500).optional(),
    expectedCode: z.number().int().min(0).max(16).optional().default(0),
    expectedMetadata: z.record(z.string().max(2000)).optional(),
    assertions: z.array(ProtocolAssertionSchema).max(50).optional(),
    variables: z.record(z.any()).optional(),
  })
  .refine(
    (d) => Boolean(d.protoContent || d.protoPath || d.useReflection),
    'gRPC test requires protoContent, protoPath, or useReflection=true'
  );

export const CreateProtocolTestSchema = z.discriminatedUnion('protocol', [
  z.object({
    protocol: z.literal('websocket'),
    name: z.string().min(1).max(200),
    description: z.string().max(1000).optional(),
    tags: z.array(z.string().max(50)).max(20).optional(),
    spec: WebSocketTestSpecSchema,
  }),
  z.object({
    protocol: z.literal('grpc'),
    name: z.string().min(1).max(200),
    description: z.string().max(1000).optional(),
    tags: z.array(z.string().max(50)).max(20).optional(),
    spec: GrpcTestSpecSchema,
  }),
]);

export const UpdateProtocolTestSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).nullable().optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
  spec: z.union([WebSocketTestSpecSchema, GrpcTestSpecSchema]).optional(),
});

export const ProtocolDiscoverRequestSchema = z.object({
  codebasePath: z.string().max(1000).optional(),
  hubSourceCode: z.string().max(256 * 1024).optional(),
  probeGrpcReflection: z.boolean().optional().default(true),
  grpcTarget: z.string().max(500).optional(),
  grpcTls: z.boolean().optional(),
  insecureSkipVerify: z.boolean().optional().default(true),
});

export const ProtocolGenerateRequestSchema = z.object({
  protocol: z.enum(['websocket', 'grpc']),
  hubName: z.string().max(200).optional(),
  serviceName: z.string().max(300).optional(),
  methodName: z.string().max(200).optional(),
  sourceCode: z.string().max(256 * 1024).optional(),
  useAi: z.boolean().optional().default(true),
  saveTests: z.boolean().optional().default(true),
});
