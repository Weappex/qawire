import * as grpc from '@grpc/grpc-js';
import type { GrpcCallType, GrpcRunResult, GrpcTestSpec } from '@qawire/shared';
import {
  ProtoParser,
  createGrpcCredentials,
  normalizeGrpcTarget,
  type LoadedProtoBundle,
} from '../ingestion/proto-parser.js';
import {
  evaluateProtocolAssertions,
  interpolateProtocolValue,
} from './protocol-assertions.js';

const MAX_STREAM_MESSAGES = 500;

const GRPC_STATUS_NAMES: Record<number, string> = {
  0: 'OK',
  1: 'CANCELLED',
  2: 'UNKNOWN',
  3: 'INVALID_ARGUMENT',
  4: 'DEADLINE_EXCEEDED',
  5: 'NOT_FOUND',
  6: 'ALREADY_EXISTS',
  7: 'PERMISSION_DENIED',
  8: 'RESOURCE_EXHAUSTED',
  9: 'FAILED_PRECONDITION',
  10: 'ABORTED',
  11: 'OUT_OF_RANGE',
  12: 'UNIMPLEMENTED',
  13: 'INTERNAL',
  14: 'UNAVAILABLE',
  15: 'DATA_LOSS',
  16: 'UNAUTHENTICATED',
};

function findServiceConstructor(
  grpcObject: grpc.GrpcObject,
  serviceFullName: string
): grpc.ServiceClientConstructor | null {
  const parts = serviceFullName.split('.').filter(Boolean);
  let cursor: any = grpcObject;
  for (const part of parts) {
    if (!cursor || typeof cursor !== 'object') {
      cursor = null;
      break;
    }
    cursor = cursor[part];
  }
  if (typeof cursor === 'function' && cursor.service) {
    return cursor as grpc.ServiceClientConstructor;
  }

  // Fallback: recursive search by short service name
  const walk = (node: any): grpc.ServiceClientConstructor | null => {
    if (!node || typeof node !== 'object') return null;
    for (const [key, val] of Object.entries(node)) {
      if (typeof val === 'function' && (val as any).service) {
        if (key === serviceFullName || key === parts[parts.length - 1]) {
          return val as grpc.ServiceClientConstructor;
        }
      } else if (val && typeof val === 'object') {
        const found = walk(val);
        if (found) return found;
      }
    }
    return null;
  };
  return walk(grpcObject);
}

function metadataToRecord(meta?: grpc.Metadata): Record<string, string | string[]> {
  if (!meta) return {};
  const map = meta.getMap();
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of Object.entries(map)) {
    out[k] = Buffer.isBuffer(v) ? v.toString('base64') : String(v);
  }
  return out;
}

export class GrpcRunner {
  private parser = new ProtoParser();

  async execute(spec: GrpcTestSpec): Promise<GrpcRunResult> {
    const startMs = Date.now();
    const variables: Record<string, any> = { ...(spec.variables || {}) };
    const resolvedTarget = String(interpolateProtocolValue(spec.target, variables, variables));
    const normalized = normalizeGrpcTarget(resolvedTarget, spec.tls);
    const deadlineMs = Math.min(spec.deadlineMs ?? 15000, 60000);
    const expectedCode = spec.expectedCode ?? 0;

    let bundle: LoadedProtoBundle;
    let client: grpc.Client | null = null;
    let resolvedCallType: GrpcCallType = spec.callType || 'unary';

    try {
      if (spec.protoContent) {
        bundle = await this.parser.loadFromContent(spec.protoContent);
      } else if (spec.protoPath) {
        bundle = this.parser.loadFromFile(spec.protoPath);
      } else if (spec.useReflection) {
        const interpolatedMeta = interpolateProtocolValue(spec.metadata || {}, variables, variables);
        bundle = await this.parser.loadFromReflection({
          target: normalized.target,
          tls: normalized.tls,
          insecureSkipVerify: spec.insecureSkipVerify,
          metadata: interpolatedMeta,
          deadlineMs,
        });
      } else {
        throw new Error('gRPC test requires protoContent, protoPath, or useReflection=true');
      }

      const ServiceCtor = findServiceConstructor(bundle.grpcObject, spec.service);
      if (!ServiceCtor) {
        throw new Error(`gRPC service "${spec.service}" not found in proto definition`);
      }

      const svcDesc = bundle.services.find(
        (s) => s.fullName === spec.service || s.name === spec.service
      );
      const methodDesc = svcDesc?.methods.find((m) => m.name === spec.method);
      if (methodDesc) {
        resolvedCallType = spec.callType || methodDesc.callType;
      }

      const creds = createGrpcCredentials(normalized.tls, spec.insecureSkipVerify);
      client = new ServiceCtor(normalized.target, creds);

      if (typeof (client as any)[spec.method] !== 'function') {
        throw new Error(`gRPC method "${spec.method}" not found on service "${spec.service}"`);
      }

      const meta = new grpc.Metadata();
      const resolvedMetadata = interpolateProtocolValue(spec.metadata || {}, variables, variables) as Record<string, string>;
      for (const [k, v] of Object.entries(resolvedMetadata)) {
        meta.set(k, String(v));
      }

      const singleRequest = interpolateProtocolValue(spec.request || {}, variables, variables);
      const streamRequests = (spec.requests || (spec.request ? [spec.request] : [])).map((r) =>
        interpolateProtocolValue(r, variables, variables)
      );

      const deadline = Date.now() + deadlineMs;
      const callOptions: grpc.CallOptions = { deadline };

      let grpcCode = 0;
      let grpcDetails = '';
      let responseMetadata: Record<string, string | string[]> = {};
      const messages: any[] = [];

      await new Promise<void>((resolve) => {
        const methodFn = (client as any)[spec.method].bind(client);

        if (resolvedCallType === 'unary') {
          const call = methodFn(singleRequest, meta, callOptions, (err: grpc.ServiceError | null, res: any) => {
            if (err) {
              grpcCode = typeof err.code === 'number' ? err.code : grpc.status.UNKNOWN;
              grpcDetails = err.details || err.message;
              if (err.metadata) responseMetadata = metadataToRecord(err.metadata);
            } else {
              grpcCode = grpc.status.OK;
              if (res !== undefined) messages.push(res);
            }
            resolve();
          });
          call?.on?.('metadata', (m: grpc.Metadata) => {
            responseMetadata = { ...responseMetadata, ...metadataToRecord(m) };
          });
          return;
        }

        if (resolvedCallType === 'server_stream') {
          const call = methodFn(singleRequest, meta, callOptions);
          call.on('metadata', (m: grpc.Metadata) => {
            responseMetadata = { ...responseMetadata, ...metadataToRecord(m) };
          });
          call.on('data', (chunk: any) => {
            if (messages.length < MAX_STREAM_MESSAGES) {
              messages.push(chunk);
            }
          });
          call.on('status', (st: grpc.StatusObject) => {
            grpcCode = st.code;
            grpcDetails = st.details || '';
            if (st.metadata) responseMetadata = { ...responseMetadata, ...metadataToRecord(st.metadata) };
          });
          call.on('error', (err: grpc.ServiceError) => {
            grpcCode = typeof err.code === 'number' ? err.code : grpc.status.UNKNOWN;
            grpcDetails = err.details || err.message;
            resolve();
          });
          call.on('end', () => resolve());
          return;
        }

        if (resolvedCallType === 'client_stream') {
          const call = methodFn(meta, callOptions, (err: grpc.ServiceError | null, res: any) => {
            if (err) {
              grpcCode = typeof err.code === 'number' ? err.code : grpc.status.UNKNOWN;
              grpcDetails = err.details || err.message;
              if (err.metadata) responseMetadata = metadataToRecord(err.metadata);
            } else {
              grpcCode = grpc.status.OK;
              if (res !== undefined) messages.push(res);
            }
            resolve();
          });
          call?.on?.('metadata', (m: grpc.Metadata) => {
            responseMetadata = { ...responseMetadata, ...metadataToRecord(m) };
          });
          for (const msg of streamRequests.slice(0, MAX_STREAM_MESSAGES)) {
            call.write(msg);
          }
          call.end();
          return;
        }

        // bidi_stream
        const call = methodFn(meta, callOptions);
        call.on('metadata', (m: grpc.Metadata) => {
          responseMetadata = { ...responseMetadata, ...metadataToRecord(m) };
        });
        call.on('data', (chunk: any) => {
          if (messages.length < MAX_STREAM_MESSAGES) {
            messages.push(chunk);
          }
        });
        call.on('status', (st: grpc.StatusObject) => {
          grpcCode = st.code;
          grpcDetails = st.details || '';
          if (st.metadata) responseMetadata = { ...responseMetadata, ...metadataToRecord(st.metadata) };
        });
        call.on('error', (err: grpc.ServiceError) => {
          grpcCode = typeof err.code === 'number' ? err.code : grpc.status.UNKNOWN;
          grpcDetails = err.details || err.message;
          resolve();
        });
        call.on('end', () => resolve());
        for (const msg of streamRequests.slice(0, MAX_STREAM_MESSAGES)) {
          call.write(msg);
        }
        call.end();
      });

      const assertionResults = [];

      // Status code assertion
      const codeMatched = grpcCode === expectedCode;
      assertionResults.push({
        description: `gRPC status code == ${expectedCode} (${GRPC_STATUS_NAMES[expectedCode] || expectedCode})`,
        passed: codeMatched,
        expected: expectedCode,
        actual: grpcCode,
        ...(!codeMatched && grpcDetails ? { error: grpcDetails } : {}),
      });

      // Expected metadata assertions
      if (spec.expectedMetadata) {
        for (const [mk, mv] of Object.entries(spec.expectedMetadata)) {
          const actualVal = responseMetadata[mk.toLowerCase()] ?? responseMetadata[mk];
          const passed = String(actualVal ?? '') === String(mv);
          assertionResults.push({
            description: `Response metadata "${mk}" == "${mv}"`,
            passed,
            expected: mv,
            actual: actualVal,
          });
        }
      }

      // Payload assertions (against first message for unary/client_stream or { messages, first } / array for streams)
      const evalPayload =
        resolvedCallType === 'unary' || resolvedCallType === 'client_stream'
          ? messages[0] ?? null
          : messages;
      const bodyAssertions = evaluateProtocolAssertions(
        spec.assertions,
        evalPayload,
        variables,
        singleRequest
      );
      assertionResults.push(...bodyAssertions);

      const assertionsPassed = assertionResults.filter((r) => r.passed).length;
      const assertionsFailed = assertionResults.filter((r) => !r.passed).length;

      return {
        status: assertionsFailed > 0 ? 'failed' : 'passed',
        target: resolvedTarget,
        service: spec.service,
        method: spec.method,
        callType: resolvedCallType,
        grpcCode,
        grpcCodeName: GRPC_STATUS_NAMES[grpcCode] || `CODE_${grpcCode}`,
        ...(grpcDetails ? { grpcDetails } : {}),
        durationMs: Date.now() - startMs,
        responseMetadata,
        messages,
        messageCount: messages.length,
        assertionsPassed,
        assertionsFailed,
        assertionResults,
      };
    } catch (err: any) {
      return {
        status: 'error',
        target: resolvedTarget,
        service: spec.service,
        method: spec.method,
        callType: resolvedCallType,
        grpcCode: 2,
        grpcCodeName: 'UNKNOWN',
        durationMs: Date.now() - startMs,
        responseMetadata: {},
        messages: [],
        messageCount: 0,
        assertionsPassed: 0,
        assertionsFailed: 1,
        assertionResults: [],
        error: err?.message || 'gRPC execution failed',
      };
    } finally {
      if (client) {
        try {
          client.close();
        } catch {
          // Ignore teardown error
        }
      }
    }
  }
}
