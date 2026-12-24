import fs from 'fs';
import os from 'os';
import path from 'path';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import {
  MAX_PROTO_BYTES,
  type GrpcCallType,
  type GrpcFieldDescriptor,
  type GrpcInspectRequest,
  type GrpcMethodDescriptor,
  type GrpcServiceDescriptor,
} from '@qawire/shared';

const PROTO_LOADER_OPTIONS: protoLoader.Options = {
  keepCase: true,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
};

const REFLECTION_BUNDLE_CACHE = new Map<string, { bundle: LoadedProtoBundle; cachedAt: number }>();
const REFLECTION_CACHE_TTL_MS = 10 * 60 * 1000;

// Minimal embedded proto for gRPC Server Reflection (v1 & v1alpha)
const SERVER_REFLECTION_BODY = `
service ServerReflection {
  rpc ServerReflectionInfo(stream ServerReflectionRequest) returns (stream ServerReflectionResponse);
}

message ServerReflectionRequest {
  string host = 1;
  oneof message_request {
    string file_by_filename = 3;
    string file_containing_symbol = 4;
    ExtensionRequest file_containing_extension = 5;
    string all_extension_numbers_of_type = 6;
    string list_services = 7;
  }
}

message ExtensionRequest {
  string containing_type = 1;
  int32 extension_number = 2;
}

message ServerReflectionResponse {
  string valid_host = 1;
  ServerReflectionRequest original_request = 2;
  oneof message_response {
    FileDescriptorResponse file_descriptor_response = 4;
    ExtensionNumberResponse all_extension_numbers_response = 5;
    ListServiceResponse list_services_response = 6;
    ErrorResponse error_response = 7;
  }
}

message FileDescriptorResponse {
  repeated bytes file_descriptor_proto = 1;
}

message ExtensionNumberResponse {
  string base_type_name = 1;
  repeated int32 extension_number = 2;
}

message ListServiceResponse {
  repeated ServiceResponse service = 1;
}

message ServiceResponse {
  string name = 1;
}

message ErrorResponse {
  int32 error_code = 1;
  string error_message = 2;
}
`;

const SERVER_REFLECTION_PROTO = `syntax = "proto3";\npackage grpc.reflection.v1;\n${SERVER_REFLECTION_BODY}`;
const SERVER_REFLECTION_V1ALPHA_PROTO = `syntax = "proto3";\npackage grpc.reflection.v1alpha;\n${SERVER_REFLECTION_BODY}`;

export function normalizeGrpcTarget(rawTarget: string, tls?: boolean): { target: string; tls: boolean } {
  const trimmed = String(rawTarget || '').trim();
  const hasTlsScheme = /^(https|grpcs):\/\//i.test(trimmed);
  const stripped = trimmed.replace(/^(https?|grpcs?):\/\//i, '').replace(/\/+$/, '');
  return {
    target: stripped,
    tls: hasTlsScheme ? true : Boolean(tls),
  };
}

export function createGrpcCredentials(tls?: boolean, insecureSkipVerify?: boolean): grpc.ChannelCredentials {
  if (!tls) {
    return grpc.credentials.createInsecure();
  }
  if (insecureSkipVerify) {
    return grpc.credentials.createSsl(null, null, null, {
      rejectUnauthorized: false,
      checkServerIdentity: () => undefined,
    });
  }
  return grpc.credentials.createSsl();
}

function readVarintAt(buf: Buffer, startPos: number): { value: number; nextPos: number } | null {
  let result = 0;
  let shift = 0;
  let pos = startPos;
  while (pos < buf.length && pos - startPos < 10) {
    const byte = buf[pos++];
    result += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) {
      return { value: result, nextPos: pos };
    }
    shift += 7;
  }
  return null;
}

function readFileDescriptorMeta(buf: Buffer): { name?: string; dependencies: string[] } {
  const dependencies: string[] = [];
  let name: string | undefined;
  let pos = 0;

  while (pos < buf.length) {
    const tagInfo = readVarintAt(buf, pos);
    if (!tagInfo) break;
    pos = tagInfo.nextPos;
    const fieldNumber = Math.floor(tagInfo.value / 8);
    const wireType = tagInfo.value & 0x7;

    if (wireType === 0) {
      const val = readVarintAt(buf, pos);
      if (!val) break;
      pos = val.nextPos;
    } else if (wireType === 1) {
      if (pos + 8 > buf.length) break;
      pos += 8;
    } else if (wireType === 2) {
      const lenInfo = readVarintAt(buf, pos);
      if (!lenInfo || lenInfo.value < 0 || lenInfo.nextPos + lenInfo.value > buf.length) {
        break;
      }
      pos = lenInfo.nextPos;
      const end = pos + lenInfo.value;
      if (end > buf.length) break;
      if (fieldNumber === 1) {
        name = buf.subarray(pos, end).toString('utf8');
      } else if (fieldNumber === 3) {
        const dep = buf.subarray(pos, end).toString('utf8');
        if (dep) dependencies.push(dep);
      }
      pos = end;
    } else if (wireType === 5) {
      if (pos + 4 > buf.length) break;
      pos += 4;
    } else {
      break;
    }
  }

  return { name, dependencies };
}

export interface LoadedProtoBundle {
  packageDefinition: protoLoader.PackageDefinition;
  grpcObject: grpc.GrpcObject;
  services: GrpcServiceDescriptor[];
}

function assertSafeProtoContent(protoContent: string): void {
  if (Buffer.byteLength(protoContent, 'utf8') > MAX_PROTO_BYTES) {
    throw new Error(`Proto content exceeds maximum allowed size (${MAX_PROTO_BYTES} bytes)`);
  }
  const importRegex = /(?:^|[\s;])import\s+(?:public\s+|weak\s+)?["']([^"']+)["']\s*;/gm;
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(protoContent)) !== null) {
    const imp = match[1];
    if (imp.includes('..') || imp.startsWith('/') || imp.startsWith('\\')) {
      throw new Error(`Unsafe proto import path rejected: "${imp}"`);
    }
    if (!imp.startsWith('google/protobuf/')) {
      throw new Error(
        `External proto import "${imp}" is blocked for inline proto definitions; inline your message types or use a local protoPath.`
      );
    }
  }
}

function mapProtoFieldType(protoType: string): string {
  switch (protoType) {
    case 'TYPE_STRING':
      return 'string';
    case 'TYPE_BOOL':
      return 'bool';
    case 'TYPE_INT32':
    case 'TYPE_SINT32':
    case 'TYPE_SFIXED32':
      return 'int32';
    case 'TYPE_UINT32':
    case 'TYPE_FIXED32':
      return 'uint32';
    case 'TYPE_INT64':
    case 'TYPE_SINT64':
    case 'TYPE_SFIXED64':
      return 'int64';
    case 'TYPE_UINT64':
    case 'TYPE_FIXED64':
      return 'uint64';
    case 'TYPE_DOUBLE':
      return 'double';
    case 'TYPE_FLOAT':
      return 'float';
    case 'TYPE_BYTES':
      return 'bytes';
    case 'TYPE_ENUM':
      return 'enum';
    case 'TYPE_MESSAGE':
      return 'message';
    default:
      return protoType.replace(/^TYPE_/, '').toLowerCase();
  }
}

function buildSampleValue(field: GrpcFieldDescriptor): any {
  let base: any;
  switch (field.type) {
    case 'string':
      base = field.name.toLowerCase().includes('email')
        ? 'user@example.com'
        : field.name.toLowerCase().includes('id')
          ? 'id_123'
          : `sample_${field.name}`;
      break;
    case 'bool':
      base = true;
      break;
    case 'int32':
    case 'uint32':
    case 'int64':
    case 'uint64':
      base = 1;
      break;
    case 'double':
    case 'float':
      base = 1.5;
      break;
    case 'bytes':
      base = '';
      break;
    case 'enum':
      base = 0;
      break;
    case 'message': {
      const obj: Record<string, any> = {};
      for (const child of field.nestedFields || []) {
        obj[child.name] = buildSampleValue(child);
      }
      base = obj;
      break;
    }
    default:
      base = {};
  }
  return field.repeated ? [base] : base;
}

function extractMessageFields(
  messageDef: any,
  packageDef: protoLoader.PackageDefinition,
  packageName: string,
  depth = 0,
  visited = new Set<string>()
): GrpcFieldDescriptor[] {
  const rawFields = messageDef?.type?.field;
  if (!Array.isArray(rawFields) || depth > 4) return [];

  const msgName = messageDef?.type?.name || '';
  if (msgName && visited.has(msgName)) return [];
  const nextVisited = new Set(visited);
  if (msgName) nextVisited.add(msgName);

  return rawFields.map((f: any) => {
    const mappedType = mapProtoFieldType(String(f.type || 'TYPE_STRING'));
    const repeated = f.label === 'LABEL_REPEATED';
    const optional = Boolean(f.proto3Optional || f.label === 'LABEL_OPTIONAL');

    let nestedFields: GrpcFieldDescriptor[] | undefined;
    if (mappedType === 'message' && f.typeName) {
      const cleanTypeName = String(f.typeName).replace(/^\./, '');
      const candidateKeys = [
        cleanTypeName,
        packageName ? `${packageName}.${cleanTypeName}` : cleanTypeName,
        ...Object.keys(packageDef).filter((k) => k === cleanTypeName || k.endsWith(`.${cleanTypeName}`)),
      ];
      for (const key of candidateKeys) {
        const targetDef = (packageDef as any)[key];
        if (targetDef?.type?.field) {
          nestedFields = extractMessageFields(targetDef, packageDef, packageName, depth + 1, nextVisited);
          break;
        }
      }
    }

    return {
      name: f.name,
      type: mappedType,
      repeated,
      optional,
      ...(nestedFields ? { nestedFields } : {}),
    };
  });
}

function resolveCallType(requestStream: boolean, responseStream: boolean): GrpcCallType {
  if (requestStream && responseStream) return 'bidi_stream';
  if (requestStream) return 'client_stream';
  if (responseStream) return 'server_stream';
  return 'unary';
}

function extractServicesFromPackageDefinition(
  packageDef: protoLoader.PackageDefinition
): GrpcServiceDescriptor[] {
  const services: GrpcServiceDescriptor[] = [];

  for (const [fullName, def] of Object.entries(packageDef)) {
    if (!def || typeof def !== 'object') continue;
    // Service definitions have method objects containing `path`, `requestSerialize`, `responseDeserialize`
    const entries = Object.entries(def).filter(
      ([, v]) => v && typeof v === 'object' && 'path' in v && 'requestStream' in v
    );
    if (entries.length === 0) continue;

    const lastDot = fullName.lastIndexOf('.');
    const packageName = lastDot > 0 ? fullName.slice(0, lastDot) : '';
    const serviceName = lastDot > 0 ? fullName.slice(lastDot + 1) : fullName;

    const methods: GrpcMethodDescriptor[] = entries.map(([methodName, mDef]: [string, any]) => {
      const requestFields = extractMessageFields(mDef.requestType, packageDef, packageName);
      const responseFields = extractMessageFields(mDef.responseType, packageDef, packageName);
      const sampleRequest: Record<string, any> = {};
      for (const field of requestFields) {
        sampleRequest[field.name] = buildSampleValue(field);
      }

      return {
        name: methodName,
        fullName: `${fullName}.${methodName}`,
        callType: resolveCallType(Boolean(mDef.requestStream), Boolean(mDef.responseStream)),
        requestType: mDef.requestType?.type?.name || 'UnknownRequest',
        responseType: mDef.responseType?.type?.name || 'UnknownResponse',
        requestFields,
        responseFields,
        sampleRequest,
      };
    });

    services.push({
      name: serviceName,
      fullName,
      packageName,
      methods,
    });
  }

  return services;
}

async function withTempProtoFile<T>(protoContent: string, fn: (filePath: string) => T | Promise<T>): Promise<T> {
  assertSafeProtoContent(protoContent);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qawire-proto-'));
  const filePath = path.join(tmpDir, 'service.proto');
  try {
    fs.writeFileSync(filePath, protoContent, 'utf8');
    return await fn(filePath);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}

export class ProtoParser {
  /**
   * Parse an inline .proto definition safely in an isolated temp directory.
   */
  async loadFromContent(protoContent: string): Promise<LoadedProtoBundle> {
    return withTempProtoFile(protoContent, (filePath) => this.loadFromFile(filePath));
  }

  /**
   * Load a .proto file from disk into normalized descriptors + gRPC client constructors.
   */
  loadFromFile(protoPath: string): LoadedProtoBundle {
    const resolved = path.resolve(protoPath);
    if (!resolved.endsWith('.proto')) {
      throw new Error(`Invalid protoPath "${protoPath}": expected a .proto file`);
    }
    if (!fs.existsSync(resolved)) {
      throw new Error(`Proto file not found: ${resolved}`);
    }
    const stat = fs.statSync(resolved);
    if (stat.size > MAX_PROTO_BYTES) {
      throw new Error(`Proto file exceeds ${MAX_PROTO_BYTES} bytes limit`);
    }

    const packageDefinition = protoLoader.loadSync(resolved, PROTO_LOADER_OPTIONS);
    const grpcObject = grpc.loadPackageDefinition(packageDefinition);
    const services = extractServicesFromPackageDefinition(packageDefinition);
    return { packageDefinition, grpcObject, services };
  }

  /**
   * Probe a live gRPC server supporting grpc.reflection.v1 with automatic v1alpha fallback.
   */
  private async reflectWithVersion(
    version: 'v1' | 'v1alpha',
    target: string,
    creds: grpc.ChannelCredentials,
    meta: grpc.Metadata,
    deadlineMs: number
  ): Promise<Buffer[]> {
    const protoSrc = version === 'v1' ? SERVER_REFLECTION_PROTO : SERVER_REFLECTION_V1ALPHA_PROTO;
    const reflectionBundle = await this.loadFromContent(protoSrc);
    const ServiceCtor =
      version === 'v1'
        ? (reflectionBundle.grpcObject as any)?.grpc?.reflection?.v1?.ServerReflection
        : (reflectionBundle.grpcObject as any)?.grpc?.reflection?.v1alpha?.ServerReflection;

    if (!ServiceCtor) {
      throw new Error(`Internal error loading ServerReflection (${version}) client`);
    }

    const client = new ServiceCtor(target, creds);
    const deadline = Date.now() + Math.min(deadlineMs, 60000);

    try {
      return await new Promise<Buffer[]>((resolve, reject) => {
        const call = client.ServerReflectionInfo(meta, { deadline });
        const seenFiles = new Map<string, Buffer>();
        const requestedSymbols = new Set<string>();
        const requestedFilenames = new Set<string>();
        let listedServices = false;
        let inFlight = 0;
        let settled = false;

        const doneResolve = () => {
          if (settled) return;
          settled = true;
          resolve(Array.from(seenFiles.values()));
        };
        const doneReject = (err: any) => {
          if (settled) return;
          settled = true;
          reject(err);
        };

        call.on('data', (resp: any) => {
          if (resp.error_response) {
            call.cancel();
            doneReject(
              new Error(`gRPC reflection error (${resp.error_response.error_code}): ${resp.error_response.error_message}`)
            );
            return;
          }

          if (!listedServices && resp.list_services_response?.service) {
            listedServices = true;
            const serviceNames: string[] = resp.list_services_response.service
              .map((s: any) => s.name)
              .filter((name: string) => name && !name.startsWith('grpc.reflection.'));
            if (serviceNames.length === 0) {
              call.end();
              return;
            }
            for (const svcName of serviceNames) {
              if (!requestedSymbols.has(svcName) && requestedSymbols.size < 100) {
                requestedSymbols.add(svcName);
                inFlight++;
                call.write({ file_containing_symbol: svcName });
              }
            }
            if (inFlight <= 0) {
              call.end();
            }
          } else if (resp.file_descriptor_response) {
            inFlight = Math.max(0, inFlight - 1);
            const files = resp.file_descriptor_response?.file_descriptor_proto;
            const discoveredMetas: Array<{ name?: string; dependencies: string[] }> = [];

            if (Array.isArray(files)) {
              for (const raw of files) {
                const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
                const fdMeta = readFileDescriptorMeta(buf);
                const key = fdMeta.name || buf.toString('base64');
                if (!seenFiles.has(key)) {
                  seenFiles.set(key, buf);
                }
                discoveredMetas.push(fdMeta);
              }
            }

            for (const fdMeta of discoveredMetas) {
              for (const dep of fdMeta.dependencies) {
                if (
                  !seenFiles.has(dep) &&
                  !requestedFilenames.has(dep) &&
                  requestedSymbols.size + requestedFilenames.size < 100
                ) {
                  requestedFilenames.add(dep);
                  inFlight++;
                  call.write({ file_by_filename: dep });
                }
              }
            }

            if (listedServices && inFlight <= 0) {
              call.end();
            }
          }
        });

        call.on('end', doneResolve);
        call.on('error', doneReject);

        call.write({ list_services: '' });
      });
    } finally {
      try {
        client.close();
      } catch {
        // Ignore teardown errors
      }
    }
  }

  /**
   * Probe a live gRPC server supporting grpc.reflection.v1 or v1alpha.
   */
  async loadFromReflection(options: {
    target: string;
    tls?: boolean;
    insecureSkipVerify?: boolean;
    metadata?: Record<string, string>;
    deadlineMs?: number;
    bypassCache?: boolean;
  }): Promise<LoadedProtoBundle> {
    const normalized = normalizeGrpcTarget(options.target, options.tls);
    const cacheKey = `${normalized.target}|${normalized.tls}|${Boolean(options.insecureSkipVerify)}`;
    if (!options.bypassCache) {
      const hit = REFLECTION_BUNDLE_CACHE.get(cacheKey);
      if (hit && Date.now() - hit.cachedAt < REFLECTION_CACHE_TTL_MS) {
        return hit.bundle;
      }
    }

    const creds = createGrpcCredentials(normalized.tls, options.insecureSkipVerify);

    const meta = new grpc.Metadata();
    for (const [k, v] of Object.entries(options.metadata || {})) {
      meta.set(k, v);
    }

    const deadlineMs = options.deadlineMs ?? 10000;
    let descriptorBuffers: Buffer[];

    try {
      descriptorBuffers = await this.reflectWithVersion('v1', normalized.target, creds, meta, deadlineMs);
    } catch (err: any) {
      const isUnimplemented =
        err?.code === grpc.status.UNIMPLEMENTED || /UNIMPLEMENTED/i.test(String(err?.message || ''));
      if (!isUnimplemented) {
        throw err;
      }
      descriptorBuffers = await this.reflectWithVersion('v1alpha', normalized.target, creds, meta, deadlineMs);
    }

    if (descriptorBuffers.length === 0) {
      return { packageDefinition: {}, grpcObject: {}, services: [] };
    }

    // Build a FileDescriptorSet wire message: repeated FileDescriptorProto file = 1 (field tag 0x0a)
    const chunks: Buffer[] = [];
    for (const fd of descriptorBuffers) {
      chunks.push(encodeLengthDelimitedField(1, fd));
    }
    const fileDescriptorSetBuffer = Buffer.concat(chunks);

    const packageDefinition = protoLoader.loadFileDescriptorSetFromBuffer(
      fileDescriptorSetBuffer,
      PROTO_LOADER_OPTIONS
    );
    const grpcObject = grpc.loadPackageDefinition(packageDefinition);
    const services = extractServicesFromPackageDefinition(packageDefinition);
    const bundle: LoadedProtoBundle = { packageDefinition, grpcObject, services };
    REFLECTION_BUNDLE_CACHE.set(cacheKey, { bundle, cachedAt: Date.now() });
    return bundle;
  }

  /**
   * High-level inspection entry point accepting protoContent, protoPath, or reflection.
   */
  async inspect(req: GrpcInspectRequest): Promise<GrpcServiceDescriptor[]> {
    if (req.protoContent) {
      const bundle = await this.loadFromContent(req.protoContent);
      return bundle.services;
    }
    if (req.protoPath) {
      const bundle = this.loadFromFile(req.protoPath);
      return bundle.services;
    }
    if (req.useReflection && req.target) {
      const bundle = await this.loadFromReflection({
        target: req.target,
        tls: req.tls,
        insecureSkipVerify: req.insecureSkipVerify,
        metadata: req.metadata,
        deadlineMs: req.deadlineMs,
        bypassCache: true,
      });
      return bundle.services;
    }
    throw new Error('Provide protoContent, protoPath, or useReflection=true with target');
  }
}

function encodeVarint(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function encodeLengthDelimitedField(fieldNumber: number, data: Buffer): Buffer {
  const tag = (fieldNumber << 3) | 2;
  return Buffer.concat([encodeVarint(tag), encodeVarint(data.length), data]);
}
