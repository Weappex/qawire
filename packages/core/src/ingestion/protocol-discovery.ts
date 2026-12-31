import fs from 'fs';
import path from 'path';
import type {
  GrpcServiceDescriptor,
  WebSocketStep,
  WebSocketTestSpec,
  WsHubDescriptor,
  WsHubMethodDescriptor,
  WsHubParameter,
} from '@qawire/shared';
import { ProtoParser } from './proto-parser.js';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'bin',
  'obj',
  'dist',
  '.next',
  'build',
  'coverage',
  '.turbo',
  '.vs',
]);

const SIGNALR_LIFECYCLE_METHODS = new Set([
  'OnConnectedAsync',
  'OnDisconnectedAsync',
  'Dispose',
]);

export function sampleValueForParamType(name: string, type: string): any {
  const lowerName = name.toLowerCase();
  const lowerType = type.toLowerCase().trim();

  if (lowerType.includes('guid') || lowerType.includes('uuid')) {
    return '00000000-0000-0000-0000-000000000001';
  }
  if (lowerType.includes('bool')) {
    return true;
  }
  if (
    lowerType === 'int' ||
    lowerType === 'int32' ||
    lowerType === 'int64' ||
    lowerType === 'long' ||
    lowerType === 'short' ||
    lowerType === 'double' ||
    lowerType === 'float' ||
    lowerType === 'decimal' ||
    lowerType === 'number'
  ) {
    return 1;
  }
  if (
    lowerType.includes('[]') ||
    lowerType.startsWith('list<') ||
    lowerType.startsWith('ilist<') ||
    lowerType.startsWith('ienumerable<') ||
    lowerType.startsWith('array<')
  ) {
    return [];
  }
  if (lowerType.includes('string') || lowerType === 'str') {
    if (lowerName.includes('email')) return 'user@example.com';
    if (lowerName.includes('session')) return 'test-session-1';
    if (lowerName.includes('id')) return 'id_123';
    if (lowerName.includes('message') || lowerName.includes('text') || lowerName.includes('prompt')) {
      return 'Hello from Qawire';
    }
    return `sample_${name}`;
  }
  return {};
}

function splitTopLevelParams(paramsRaw: string): string[] {
  const result: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of paramsRaw) {
    if (ch === '<' || ch === '(' || ch === '[') depth++;
    else if (ch === '>' || ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      if (current.trim()) result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) result.push(current.trim());
  return result;
}

function parseCSharpParameters(paramsRaw: string): WsHubParameter[] {
  const trimmed = paramsRaw.trim();
  if (!trimmed) return [];
  const parts = splitTopLevelParams(trimmed);
  const params: WsHubParameter[] = [];

  for (const part of parts) {
    // Strip attributes like [FromBody] and default values like = null
    const withoutDefault = part.replace(/=.*$/, '').trim();
    const cleaned = withoutDefault.replace(/\[[^\]]+\]\s*/g, '').trim();
    if (!cleaned || cleaned.includes('CancellationToken')) continue;
    const tokens = cleaned.split(/\s+/);
    if (tokens.length >= 2) {
      const name = tokens[tokens.length - 1];
      const type = tokens.slice(0, -1).join(' ');
      params.push({ name, type });
    } else if (tokens.length === 1) {
      params.push({ name: tokens[0], type: 'object' });
    }
  }

  return params;
}

function extractBalancedBlock(source: string, openBraceIndex: number): string {
  let depth = 0;
  for (let i = openBraceIndex; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(openBraceIndex + 1, i);
      }
    }
  }
  return source.slice(openBraceIndex + 1);
}

function collectMapHubRoutes(sourceCode: string, routeMap: Map<string, string>): void {
  const mapHubRegex = /MapHub<\s*([A-Za-z0-9_.]+)\s*>\s*\(\s*["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = mapHubRegex.exec(sourceCode)) !== null) {
    const fullType = m[1];
    const route = m[2].startsWith('/') ? m[2] : `/${m[2]}`;
    const shortName = fullType.includes('.') ? fullType.split('.').pop()! : fullType;
    routeMap.set(fullType, route);
    routeMap.set(shortName, route);
  }
}

interface ParsedCSharpClass {
  name: string;
  isAbstract: boolean;
  baseTypes: string[];
  clientInterface?: string;
  body: string;
  sourceFile?: string;
}

interface ParsedCSharpInterface {
  name: string;
  baseInterfaces: string[];
  body: string;
  sourceFile?: string;
}

function normalizeBaseTypeName(raw: string): string {
  const withoutGenerics = raw.replace(/<[^>]*>/g, '').trim();
  const withoutConstraints = withoutGenerics.split(/\s+/)[0] || '';
  return withoutConstraints.includes('.')
    ? withoutConstraints.split('.').pop()!.trim()
    : withoutConstraints.trim();
}

function extractClientInterfaceFromBaseList(baseListRaw: string): string | undefined {
  for (const raw of splitTopLevelParams(baseListRaw)) {
    const match = raw.match(/(?:^|\.)(?:Hub|DynamicHub|\w*Hub)\s*<\s*([A-Za-z0-9_.]+)\s*>/);
    if (match && match[1]) {
      const full = match[1].trim();
      return full.includes('.') ? full.split('.').pop()! : full;
    }
  }
  return undefined;
}

function extractCSharpInterfaces(sourceCode: string, sourceFile?: string): ParsedCSharpInterface[] {
  const results: ParsedCSharpInterface[] = [];
  const ifaceRegex =
    /((?:(?:public|internal|partial)\s+)*)interface\s+([A-Za-z0-9_]+)(?:\s*<[^>]*>)?(?:\s*:\s*([^{;]+))?\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = ifaceRegex.exec(sourceCode)) !== null) {
    const name = m[2];
    const baseListRaw = (m[3] || '').replace(/\bwhere\b[\s\S]*$/i, '').trim();
    const openIdx = m.index + m[0].length - 1;
    const body = extractBalancedBlock(sourceCode, openIdx);
    const baseInterfaces = baseListRaw
      ? splitTopLevelParams(baseListRaw).map(normalizeBaseTypeName).filter(Boolean)
      : [];
    results.push({ name, baseInterfaces, body, sourceFile });
  }
  return results;
}

function extractInterfaceMethodsFromBody(
  body: string,
  seenMethods: Set<string>
): WsHubMethodDescriptor[] {
  const methods: WsHubMethodDescriptor[] = [];
  const methodRegex =
    /(?:public\s+)?(?:Task(?:<[^>]+>)?|ValueTask(?:<[^>]+>)?|void)\s+([A-Za-z0-9_]+)\s*\(([^)]*)\)\s*;/g;
  let mm: RegExpExecArray | null;
  while ((mm = methodRegex.exec(body)) !== null) {
    const methodName = mm[1];
    const paramsRaw = mm[2];
    if (seenMethods.has(methodName)) continue;
    seenMethods.add(methodName);
    const parameters = parseCSharpParameters(paramsRaw);
    const sampleArguments = parameters.map((p) => sampleValueForParamType(p.name, p.type));
    methods.push({ name: methodName, parameters, sampleArguments, returnType: 'Task' });
  }
  return methods;
}

function extractCSharpClasses(sourceCode: string, sourceFile?: string): ParsedCSharpClass[] {
  const results: ParsedCSharpClass[] = [];
  const classRegex =
    /((?:(?:public|internal|sealed|partial|abstract|static)\s+)*)class\s+([A-Za-z0-9_]+)(?:\s*<[^>]*>)?\s*:\s*([^{;]+)\{/g;

  let m: RegExpExecArray | null;
  while ((m = classRegex.exec(sourceCode)) !== null) {
    const modifiers = m[1] || '';
    const name = m[2];
    const baseListRaw = m[3].replace(/\bwhere\b[\s\S]*$/i, '').trim();
    const openIdx = m.index + m[0].length - 1;
    const body = extractBalancedBlock(sourceCode, openIdx);
    const baseTypes = splitTopLevelParams(baseListRaw)
      .map(normalizeBaseTypeName)
      .filter(Boolean);
    const clientInterface = extractClientInterfaceFromBaseList(baseListRaw);

    results.push({
      name,
      isAbstract: /\babstract\b/.test(modifiers),
      baseTypes,
      ...(clientInterface ? { clientInterface } : {}),
      body,
      sourceFile,
    });
  }
  return results;
}

function extractHubMethodsFromBody(
  body: string,
  className: string,
  seenMethods: Set<string>
): WsHubMethodDescriptor[] {
  const methods: WsHubMethodDescriptor[] = [];
  const methodRegex =
    /public\s+(?:override\s+|virtual\s+|new\s+)?(?:async\s+)?([A-Za-z0-9_.<>[\]?]+)\s+([A-Za-z0-9_]+)\s*\(([^)]*)\)/g;

  let mm: RegExpExecArray | null;
  while ((mm = methodRegex.exec(body)) !== null) {
    const returnType = mm[1];
    const methodName = mm[2];
    const paramsRaw = mm[3];
    if (SIGNALR_LIFECYCLE_METHODS.has(methodName) || methodName === className) continue;
    if (seenMethods.has(methodName)) continue;
    seenMethods.add(methodName);

    const parameters = parseCSharpParameters(paramsRaw);
    const sampleArguments = parameters.map((p) => sampleValueForParamType(p.name, p.type));
    methods.push({
      name: methodName,
      parameters,
      sampleArguments,
      returnType,
    });
  }
  return methods;
}

function resolveSignalRHubsFromClasses(
  classes: ParsedCSharpClass[],
  routeMap: Map<string, string>,
  interfaces: ParsedCSharpInterface[] = []
): WsHubDescriptor[] {
  const mergedInterfaces = new Map<string, ParsedCSharpInterface>();
  for (const iface of interfaces) {
    const prev = mergedInterfaces.get(iface.name);
    if (!prev) {
      mergedInterfaces.set(iface.name, { ...iface, baseInterfaces: [...iface.baseInterfaces] });
    } else {
      mergedInterfaces.set(iface.name, {
        name: iface.name,
        baseInterfaces: Array.from(new Set([...prev.baseInterfaces, ...iface.baseInterfaces])),
        body: `${prev.body}\n${iface.body}`,
        sourceFile: prev.sourceFile || iface.sourceFile,
      });
    }
  }

  const collectInterfaceMethods = (
    ifaceName: string,
    seen: Set<string>,
    visited = new Set<string>()
  ): WsHubMethodDescriptor[] => {
    if (visited.has(ifaceName)) return [];
    visited.add(ifaceName);
    const iface = mergedInterfaces.get(ifaceName);
    if (!iface) return [];
    const list = extractInterfaceMethodsFromBody(iface.body, seen);
    for (const base of iface.baseInterfaces) {
      list.push(...collectInterfaceMethods(base, seen, visited));
    }
    return list;
  };

  const merged = new Map<string, ParsedCSharpClass>();
  for (const cls of classes) {
    const prev = merged.get(cls.name);
    if (!prev) {
      merged.set(cls.name, { ...cls, baseTypes: [...cls.baseTypes] });
    } else {
      merged.set(cls.name, {
        name: cls.name,
        isAbstract: prev.isAbstract || cls.isAbstract,
        baseTypes: Array.from(new Set([...prev.baseTypes, ...cls.baseTypes])),
        clientInterface: prev.clientInterface || cls.clientInterface,
        body: `${prev.body}\n${cls.body}`,
        sourceFile: prev.sourceFile || cls.sourceFile,
      });
    }
  }

  const mappedShortNames = new Set<string>();
  for (const key of routeMap.keys()) {
    mappedShortNames.add(key.includes('.') ? key.split('.').pop()! : key);
  }

  const isSignalRHub = (className: string, visited = new Set<string>()): boolean => {
    if (className === 'Hub' || className === 'DynamicHub') return true;
    if (visited.has(className)) return false;
    visited.add(className);
    if (mappedShortNames.has(className)) return true;
    const cls = merged.get(className);
    if (!cls) return false;
    return cls.baseTypes.some((b) => isSignalRHub(b, visited));
  };

  const collectInheritedMethods = (
    className: string,
    seenMethods: Set<string>,
    visitedClasses = new Set<string>()
  ): WsHubMethodDescriptor[] => {
    if (visitedClasses.has(className)) return [];
    visitedClasses.add(className);
    const cls = merged.get(className);
    if (!cls) return [];

    const methods = extractHubMethodsFromBody(cls.body, cls.name, seenMethods);
    for (const base of cls.baseTypes) {
      if (base === 'Hub' || base === 'DynamicHub') continue;
      if (merged.has(base)) {
        methods.push(...collectInheritedMethods(base, seenMethods, visitedClasses));
      }
    }
    return methods;
  };

  const resolveClientInterface = (
    className: string,
    visited = new Set<string>()
  ): string | undefined => {
    if (visited.has(className)) return undefined;
    visited.add(className);
    const cls = merged.get(className);
    if (!cls) return undefined;
    if (cls.clientInterface) return cls.clientInterface;
    for (const base of cls.baseTypes) {
      const inherited = resolveClientInterface(base, visited);
      if (inherited) return inherited;
    }
    return undefined;
  };

  const hubs: WsHubDescriptor[] = [];
  for (const cls of merged.values()) {
    if (cls.isAbstract) continue;
    if (!isSignalRHub(cls.name)) continue;

    const seenMethods = new Set<string>();
    const methods = collectInheritedMethods(cls.name, seenMethods);
    const defaultRoute = `/hubs/${cls.name.replace(/Hub$/i, '').toLowerCase()}`;
    const route = routeMap.get(cls.name) || defaultRoute;
    const clientInterface = resolveClientInterface(cls.name);
    const clientMethods = clientInterface
      ? collectInterfaceMethods(clientInterface, new Set<string>())
      : [];

    hubs.push({
      name: cls.name,
      route,
      kind: 'signalr',
      framing: 'signalr',
      methods,
      ...(clientInterface ? { clientInterface } : {}),
      ...(clientMethods.length > 0 ? { clientMethods } : {}),
      ...(cls.sourceFile ? { sourceFile: cls.sourceFile } : {}),
    });
  }
  return hubs;
}

function parseCSharpHubClasses(
  sourceCode: string,
  routeMap: Map<string, string>,
  sourceFile?: string
): WsHubDescriptor[] {
  const classes = extractCSharpClasses(sourceCode, sourceFile);
  const interfaces = extractCSharpInterfaces(sourceCode, sourceFile);
  return resolveSignalRHubsFromClasses(classes, routeMap, interfaces);
}

function parseNestAndFastApiHubs(sourceCode: string, sourceFile?: string): WsHubDescriptor[] {
  const hubs: WsHubDescriptor[] = [];

  // NestJS WebSocketGateway + @SubscribeMessage('event')
  const nestGwRegex = /@WebSocketGateway\s*\(([^)]*)\)\s*(?:export\s+)?class\s+([A-Za-z0-9_]+)/g;
  let ng: RegExpExecArray | null;
  while ((ng = nestGwRegex.exec(sourceCode)) !== null) {
    const opts = ng[1] || '';
    const gwName = ng[2];
    const nsMatch = opts.match(/namespace\s*:\s*['"]([^'"]+)['"]/);
    const route = nsMatch ? (nsMatch[1].startsWith('/') ? nsMatch[1] : `/${nsMatch[1]}`) : '/ws';

    const methods: WsHubMethodDescriptor[] = [];
    const subRegex = /@SubscribeMessage\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    let sm: RegExpExecArray | null;
    while ((sm = subRegex.exec(sourceCode)) !== null) {
      methods.push({
        name: sm[1],
        parameters: [{ name: 'payload', type: 'object' }],
        sampleArguments: [{}],
      });
    }

    hubs.push({
      name: gwName,
      route,
      kind: 'websocket',
      framing: 'raw',
      methods,
      ...(sourceFile ? { sourceFile } : {}),
    });
  }

  // FastAPI @app.websocket("/ws/...") or @router.websocket("/ws/...")
  const fastApiWsRegex = /@(?:app|router)\.websocket\s*\(\s*["']([^"']+)["']/g;
  let fw: RegExpExecArray | null;
  while ((fw = fastApiWsRegex.exec(sourceCode)) !== null) {
    const route = fw[1].startsWith('/') ? fw[1] : `/${fw[1]}`;
    hubs.push({
      name: `WebSocket:${route}`,
      route,
      kind: 'websocket',
      framing: 'raw',
      methods: [],
      ...(sourceFile ? { sourceFile } : {}),
    });
  }

  return hubs;
}

/**
 * Parse WebSocket / SignalR Hub definitions and MapHub routes from inline source code.
 */
export function discoverWebSocketHubsFromSource(
  sourceCode: string,
  sourceFile?: string
): WsHubDescriptor[] {
  const routeMap = new Map<string, string>();
  collectMapHubRoutes(sourceCode, routeMap);

  const hubs = parseCSharpHubClasses(sourceCode, routeMap, sourceFile);
  const discoveredNames = new Set(hubs.map((h) => h.name));

  // If MapHub<THub>("/hubs/...") appeared without the Hub class definition in this snippet
  const mapHubRegex = /MapHub<\s*([A-Za-z0-9_.]+)\s*>\s*\(\s*["']([^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = mapHubRegex.exec(sourceCode)) !== null) {
    const fullType = m[1];
    const shortName = fullType.includes('.') ? fullType.split('.').pop()! : fullType;
    const route = m[2].startsWith('/') ? m[2] : `/${m[2]}`;
    if (!discoveredNames.has(shortName)) {
      discoveredNames.add(shortName);
      hubs.push({
        name: shortName,
        route,
        kind: 'signalr',
        framing: 'signalr',
        methods: [],
        ...(sourceFile ? { sourceFile } : {}),
      });
    }
  }

  for (const extra of parseNestAndFastApiHubs(sourceCode, sourceFile)) {
    if (!discoveredNames.has(extra.name)) {
      discoveredNames.add(extra.name);
      hubs.push(extra);
    }
  }

  return hubs;
}

function collectSourceFiles(dirPath: string, maxFiles = 2500): {
  csFiles: string[];
  protoFiles: string[];
  wsCodeFiles: string[];
} {
  const csFiles: string[] = [];
  const protoFiles: string[] = [];
  const wsCodeFiles: string[] = [];
  let totalVisited = 0;

  const walk = (dir: string) => {
    if (totalVisited >= maxFiles) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (totalVisited >= maxFiles) return;
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        totalVisited++;
        if (entry.name.endsWith('.cs')) csFiles.push(full);
        else if (entry.name.endsWith('.proto')) protoFiles.push(full);
        else if (entry.name.endsWith('.ts') || entry.name.endsWith('.js') || entry.name.endsWith('.py')) {
          wsCodeFiles.push(full);
        }
      }
    }
  };

  walk(dirPath);
  return { csFiles, protoFiles, wsCodeFiles };
}

/**
 * Scan a local project codebase directory for gRPC `.proto` definitions and WebSocket/SignalR hubs.
 */
export async function discoverProtocolsFromDirectory(dirPath: string): Promise<{
  hubs: WsHubDescriptor[];
  grpcServices: GrpcServiceDescriptor[];
  protoFiles: string[];
}> {
  const resolved = path.resolve(dirPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Codebase path not found: ${resolved}`);
  }

  const { csFiles, protoFiles, wsCodeFiles } = collectSourceFiles(resolved);
  const routeMap = new Map<string, string>();
  const allParsedClasses: ParsedCSharpClass[] = [];
  const allParsedInterfaces: ParsedCSharpInterface[] = [];

  // Pass 1: Collect MapHub routes, C# classes with inheritance, and C# interfaces (for Hub<TClient>)
  for (const file of csFiles) {
    try {
      const content = fs.readFileSync(file, 'utf8');
      const rel = path.relative(resolved, file);
      if (content.includes('MapHub')) {
        collectMapHubRoutes(content, routeMap);
      }
      if (content.includes('class ') && content.includes(':')) {
        allParsedClasses.push(...extractCSharpClasses(content, rel));
      }
      if (content.includes('interface ')) {
        allParsedInterfaces.push(...extractCSharpInterfaces(content, rel));
      }
    } catch {
      // Ignore unreadable file
    }
  }

  const hubsByKey = new Map<string, WsHubDescriptor>();

  // Pass 2: Resolve all concrete SignalR Hub classes across inheritance chains + cross-file routes + Hub<TClient>
  for (const hub of resolveSignalRHubsFromClasses(allParsedClasses, routeMap, allParsedInterfaces)) {
    hubsByKey.set(hub.name, hub);
  }

  // Merge route-only MapHub declarations not matched to a parsed Hub class
  for (const [hubKey, route] of routeMap.entries()) {
    const shortName = hubKey.includes('.') ? hubKey.split('.').pop()! : hubKey;
    if (!hubsByKey.has(shortName)) {
      hubsByKey.set(shortName, {
        name: shortName,
        route,
        kind: 'signalr',
        framing: 'signalr',
        methods: [],
      });
    }
  }

  // Pass 3: NestJS / FastAPI WebSocket Gateways
  for (const file of wsCodeFiles) {
    try {
      const content = fs.readFileSync(file, 'utf8');
      if (content.includes('@WebSocketGateway') || content.includes('.websocket(')) {
        for (const h of parseNestAndFastApiHubs(content, path.relative(resolved, file))) {
          if (!hubsByKey.has(h.name)) hubsByKey.set(h.name, h);
        }
      }
    } catch {
      // Ignore unreadable file
    }
  }

  // Pass 4: Local .proto files
  const parser = new ProtoParser();
  const servicesByFullName = new Map<string, GrpcServiceDescriptor>();
  const validProtoFiles: string[] = [];

  for (const protoFile of protoFiles) {
    try {
      const bundle = parser.loadFromFile(protoFile);
      if (bundle.services.length > 0) {
        validProtoFiles.push(path.relative(resolved, protoFile));
        for (const svc of bundle.services) {
          if (!servicesByFullName.has(svc.fullName)) {
            servicesByFullName.set(svc.fullName, svc);
          }
        }
      }
    } catch {
      // Skip partial/non-service .proto message files cleanly
    }
  }

  return {
    hubs: Array.from(hubsByKey.values()),
    grpcServices: Array.from(servicesByFullName.values()),
    protoFiles: validProtoFiles,
  };
}

/**
 * Deterministically build a ready-to-run WebSocket/SignalR test spec from a discovered Hub descriptor.
 */
export function buildSignalRWebSocketSpec(
  hub: WsHubDescriptor,
  baseUrl: string,
  methodName?: string
): WebSocketTestSpec {
  let wsUrl = hub.route;
  try {
    const u = new URL(baseUrl);
    u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
    const routePath = hub.route.startsWith('/') ? hub.route : `/${hub.route}`;
    wsUrl = `${u.origin}${routePath}`;
  } catch {
    wsUrl = `wss://localhost:7265${hub.route.startsWith('/') ? hub.route : `/${hub.route}`}`;
  }

  const isLocalWss =
    wsUrl.startsWith('wss://localhost') ||
    wsUrl.startsWith('wss://127.0.0.1');

  if (hub.framing === 'signalr') {
    const steps: WebSocketStep[] = [
      {
        action: 'send',
        name: 'SignalR Handshake',
        format: 'json',
        payload: { protocol: 'json', version: 1 },
      },
      {
        action: 'expect',
        name: 'Handshake Ack',
        timeoutMs: 5000,
        assertions: [{ path: '$', operator: 'exists', description: 'SignalR handshake acknowledged' }],
      },
    ];

    const selectedMethods = methodName
      ? hub.methods.filter((m) => m.name === methodName)
      : hub.methods.slice(0, 2);

    selectedMethods.forEach((m, idx) => {
      const invocationId = String(idx + 1);
      steps.push({
        action: 'send',
        name: `Invoke ${m.name}`,
        format: 'json',
        payload: {
          type: 1,
          invocationId,
          target: m.name,
          arguments: m.sampleArguments,
        },
      });
      steps.push({
        action: 'expect',
        name: `Completion ${m.name} (type=3)`,
        timeoutMs: 5000,
        assertions: [
          { path: '$.type', operator: 'equals', expected: 3, description: `${m.name} completed cleanly` },
        ],
      });
    });

    return {
      url: wsUrl,
      framing: 'signalr',
      insecureSkipVerify: isLocalWss,
      steps,
    };
  }

  const targetEvent = methodName || hub.methods[0]?.name || 'ping';
  return {
    url: wsUrl,
    framing: 'raw',
    insecureSkipVerify: isLocalWss,
    steps: [
      {
        action: 'send',
        name: `Send ${targetEvent}`,
        format: 'json',
        payload: { event: targetEvent },
      },
      {
        action: 'expect',
        name: 'Expect response frame',
        timeoutMs: 5000,
        assertions: [{ path: '$', operator: 'exists' }],
      },
    ],
  };
}
