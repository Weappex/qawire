export type ProtocolType = 'websocket' | 'grpc';

export type ProtocolAssertionOperator =
  | 'exists'
  | 'equals'
  | 'contains'
  | 'regex'
  | 'expression'
  | 'json_type';

export interface ProtocolAssertion {
  path?: string;
  operator: ProtocolAssertionOperator;
  expected?: any;
  expression?: string;
  description?: string;
}

export interface ProtocolAssertionResult {
  description: string;
  passed: boolean;
  expected?: any;
  actual?: any;
  error?: string;
}

// ── WebSocket Types ──

export type WsStepAction = 'send' | 'expect' | 'ping' | 'wait' | 'disconnect';
export type WsFramingMode = 'raw' | 'signalr';

export interface WebSocketStep {
  id?: string;
  action: WsStepAction;
  name?: string;
  payload?: any;
  format?: 'json' | 'text' | 'base64';
  timeoutMs?: number;
  waitMs?: number;
  expectedCloseCode?: number;
  assertions?: ProtocolAssertion[];
  capture?: Record<string, string>;
}

export interface WebSocketTestSpec {
  url: string;
  headers?: Record<string, string>;
  query?: Record<string, string>;
  subprotocols?: string[];
  framing?: WsFramingMode;
  insecureSkipVerify?: boolean;
  connectTimeoutMs?: number;
  totalTimeoutMs?: number;
  expectedHttpStatus?: number | number[];
  signalrNegotiate?: boolean;
  accessToken?: string;
  variables?: Record<string, any>;
  steps: WebSocketStep[];
}

export interface WsFrameEvent {
  index: number;
  direction: 'out' | 'in' | 'system';
  stepIndex: number;
  action: string;
  timestamp: string;
  elapsedMs: number;
  byteSize: number;
  payloadPreview?: any;
  passed?: boolean;
  assertions?: ProtocolAssertionResult[];
  error?: string;
}

export interface WebSocketRunResult {
  status: 'passed' | 'failed' | 'error';
  url: string;
  handshakeMs: number;
  durationMs: number;
  connected: boolean;
  httpStatusCode?: number;
  closeCode?: number;
  closeReason?: string;
  framesSent: number;
  framesReceived: number;
  assertionsPassed: number;
  assertionsFailed: number;
  capturedState: Record<string, any>;
  events: WsFrameEvent[];
  error?: string;
}

// ── gRPC Types ──

export type GrpcCallType = 'unary' | 'server_stream' | 'client_stream' | 'bidi_stream';

export interface GrpcFieldDescriptor {
  name: string;
  type: string;
  repeated?: boolean;
  optional?: boolean;
  nestedFields?: GrpcFieldDescriptor[];
}

export interface GrpcMethodDescriptor {
  name: string;
  fullName: string;
  callType: GrpcCallType;
  requestType: string;
  responseType: string;
  requestFields: GrpcFieldDescriptor[];
  responseFields: GrpcFieldDescriptor[];
  sampleRequest: Record<string, any>;
}

export interface GrpcServiceDescriptor {
  name: string;
  fullName: string;
  packageName: string;
  methods: GrpcMethodDescriptor[];
}

export interface GrpcCatalog {
  discoverMode: 'reflection' | 'proto';
  target: string;
  tls: boolean;
  insecureSkipVerify: boolean;
  protoContent?: string;
  services: GrpcServiceDescriptor[];
  lastInspectedAt: string;
}

export interface GrpcInspectRequest {
  protoContent?: string;
  protoPath?: string;
  target?: string;
  useReflection?: boolean;
  tls?: boolean;
  insecureSkipVerify?: boolean;
  metadata?: Record<string, string>;
  deadlineMs?: number;
}

export interface GrpcTestSpec {
  target: string;
  service: string;
  method: string;
  callType?: GrpcCallType;
  protoContent?: string;
  protoPath?: string;
  useReflection?: boolean;
  tls?: boolean;
  insecureSkipVerify?: boolean;
  metadata?: Record<string, string>;
  deadlineMs?: number;
  request?: Record<string, any>;
  requests?: Record<string, any>[];
  expectedCode?: number;
  expectedMetadata?: Record<string, string>;
  assertions?: ProtocolAssertion[];
  variables?: Record<string, any>;
}

export interface GrpcRunResult {
  status: 'passed' | 'failed' | 'error';
  target: string;
  service: string;
  method: string;
  callType: GrpcCallType;
  grpcCode: number;
  grpcCodeName: string;
  grpcDetails?: string;
  durationMs: number;
  responseMetadata: Record<string, string | string[]>;
  messages: any[];
  messageCount: number;
  assertionsPassed: number;
  assertionsFailed: number;
  assertionResults: ProtocolAssertionResult[];
  error?: string;
}

// ── Persistence DTOs ──

export interface SavedProtocolTest {
  id: string;
  projectId: string;
  protocol: ProtocolType;
  name: string;
  description: string | null;
  targetUrl: string;
  spec: WebSocketTestSpec | GrpcTestSpec;
  tags: string[];
  lastStatus: string | null;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProtocolRunRecord {
  id: string;
  projectId: string;
  protocolTestId: string | null;
  protocol: ProtocolType;
  status: 'passed' | 'failed' | 'error';
  durationMs: number;
  summary: Record<string, any>;
  events: any[];
  assertionsPassed: number;
  assertionsFailed: number;
  errorMessage: string | null;
  createdAt: string;
}

// ── WebSocket / SignalR Hub Discovery & Catalog ──

export interface WsHubParameter {
  name: string;
  type: string;
}

export interface WsHubMethodDescriptor {
  name: string;
  parameters: WsHubParameter[];
  sampleArguments: any[];
  returnType?: string;
}

export interface WsHubDescriptor {
  name: string;
  route: string;
  kind: 'signalr' | 'websocket' | 'socketio';
  framing: WsFramingMode;
  methods: WsHubMethodDescriptor[];
  clientInterface?: string;
  clientMethods?: WsHubMethodDescriptor[];
  sourceFile?: string;
}

export interface WsCatalog {
  hubs: WsHubDescriptor[];
  source: 'codebase' | 'snippet' | 'manual';
  sourcePath?: string;
  lastDiscoveredAt: string;
}
