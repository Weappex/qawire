import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

export class SecurityGuardError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 403, code = 'SECURITY_POLICY_VIOLATION') {
    super(message);
    this.name = 'SecurityGuardError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
  '100.100.100.200',
]);

const SENSITIVE_POSIX_ROOTS = [
  '/etc',
  '/private/etc',
  '/proc',
  '/sys',
  '/root',
  '/boot',
  '/dev',
  '/var/run',
  '/private/var/run',
  '/run',
  '/sbin',
  '/usr/sbin',
];

const SENSITIVE_WINDOWS_ROOTS = [
  'c:\\windows',
  'c:\\programdata',
  'c:\\system volume information',
];

/**
 * Parse an IPv6 literal (compressed `::`, expanded, or dotted-quad IPv4 tail)
 * into exactly 8 unsigned 16-bit integer groups.
 */
function parseIpv6Groups(raw: string): number[] | null {
  let clean = raw.toLowerCase().replace(/^\[|\]$/g, '');
  const zoneIdx = clean.indexOf('%');
  if (zoneIdx !== -1) clean = clean.slice(0, zoneIdx);
  if (!clean.includes(':')) return null;

  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:169.254.169.254) into two hex groups
  const lastColon = clean.lastIndexOf(':');
  const tail = clean.slice(lastColon + 1);
  if (tail.includes('.') && net.isIPv4(tail)) {
    const octets = tail.split('.').map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    clean = `${clean.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const doubleColonParts = clean.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const out: number[] = [];
    for (const t of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(t)) return null;
      out.push(parseInt(t, 16));
    }
    return out;
  };

  if (doubleColonParts.length === 2) {
    const left = parseSide(doubleColonParts[0]);
    const right = parseSide(doubleColonParts[1]);
    if (!left || !right) return null;
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    return [...left, ...new Array(missing).fill(0), ...right];
  }

  const groups = parseSide(clean);
  return groups && groups.length === 8 ? groups : null;
}

/**
 * Extract an embedded IPv4 address from:
 * - IPv4-mapped IPv6 (`::ffff:0:0/96`)
 * - IPv4-compatible IPv6 (`::/96`, excluding `::` and `::1`)
 * - NAT64 well-known prefix (`64:ff9b::/96`)
 */
function extractEmbeddedIpv4(raw: string): string | null {
  const groups = parseIpv6Groups(raw);
  if (!groups) return null;

  const isAllZeroPrefix = (count: number) => {
    for (let i = 0; i < count; i++) if (groups[i] !== 0) return false;
    return true;
  };

  const isMapped = isAllZeroPrefix(5) && groups[5] === 0xffff;
  const isCompatible = isAllZeroPrefix(6) && (groups[6] !== 0 || groups[7] > 1);
  const isNat64 =
    groups[0] === 0x0064 &&
    groups[1] === 0xff9b &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0;

  if (!isMapped && !isCompatible && !isNat64) return null;

  const a = (groups[6] >> 8) & 0xff;
  const b = groups[6] & 0xff;
  const c = (groups[7] >> 8) & 0xff;
  const d = groups[7] & 0xff;
  return `${a}.${b}.${c}.${d}`;
}

function isMetadataOrLinkLocalIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(normalized)) {
    const [a, b, c, d] = normalized.split('.').map(Number);
    if (a === 169 && b === 254) return true;
    if (a === 100 && b === 100 && c === 100 && d === 200) return true;
    return false;
  }
  const groups = parseIpv6Groups(normalized);
  if (groups) {
    const embedded = extractEmbeddedIpv4(normalized);
    if (embedded && isMetadataOrLinkLocalIp(embedded)) return true;
    // Full IPv6 link-local range fe80::/10 (fe80..febf)
    if ((groups[0] & 0xffc0) === 0xfe80) return true;
  }
  return false;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(normalized)) {
    const [a, b, c, d] = normalized.split('.').map(Number);
    if (a === 127 || a === 0) return true;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b === 100 && c === 100 && d === 200) return true;
    return false;
  }
  const groups = parseIpv6Groups(normalized);
  if (groups) {
    const embedded = extractEmbeddedIpv4(normalized);
    if (embedded && isPrivateOrLoopbackIp(embedded)) return true;
    const isUnspecified = groups.every((g) => g === 0);
    const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
    if (isUnspecified || isLoopback) return true;
    // Unique Local Address fc00::/7 (fc00..fdff)
    if ((groups[0] & 0xfe00) === 0xfc00) return true;
    // Link-local fe80::/10 (fe80..febf)
    if ((groups[0] & 0xffc0) === 0xfe80) return true;
  }
  return false;
}

export function assertSafeTargetUrl(rawUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SecurityGuardError('Invalid target URL', 400, 'INVALID_URL');
  }

  if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) {
    throw new SecurityGuardError(
      `Blocked URL protocol: ${parsed.protocol}`,
      400,
      'SSRF_BLOCKED'
    );
  }

  const host = parsed.hostname.toLowerCase();
  if (METADATA_HOSTS.has(host) || isMetadataOrLinkLocalIp(host)) {
    throw new SecurityGuardError(
      'Access to cloud metadata / link-local addresses is blocked',
      403,
      'SSRF_BLOCKED'
    );
  }

  const blockPrivate = process.env.QAWIRE_BLOCK_PRIVATE_NETWORKS;
  if (blockPrivate === 'true') {
    if (host === 'localhost' || host.endsWith('.local') || isPrivateOrLoopbackIp(host)) {
      throw new SecurityGuardError(
        'Access to private or loopback networks is blocked by policy',
        403,
        'SSRF_BLOCKED'
      );
    }
  }
}

export function getAllowedWorkspaceRoots(): string[] | null {
  const raw = (process.env.QAWIRE_WORKSPACE_ROOTS || '').trim();
  if (raw) {
    return raw
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => path.resolve(p));
  }
  if (process.env.NODE_ENV === 'production') {
    return [];
  }
  return null;
}

function resolvePathWithSymlinks(targetPath: string): string {
  const abs = path.resolve(targetPath);
  if (fs.existsSync(abs)) {
    try {
      return fs.realpathSync(abs);
    } catch {
      return abs;
    }
  }

  // Walk up to the nearest existing ancestor so symlinks like /tmp/etc-link/sub resolve cleanly
  const missingSegments: string[] = [];
  let cursor = abs;
  while (true) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    missingSegments.unshift(path.basename(cursor));
    cursor = parent;
    if (fs.existsSync(cursor)) {
      try {
        return path.join(fs.realpathSync(cursor), ...missingSegments);
      } catch {
        return abs;
      }
    }
  }
  return abs;
}

function isSensitiveSystemPath(resolvedPath: string): boolean {
  const normalizedPosix = path.posix.normalize(resolvedPath.replace(/\\/g, '/'));
  if (normalizedPosix === '/') return true;
  // Windows drive root (e.g. C:\ or C:/)
  if (/^[a-zA-Z]:[\\/]?$/.test(resolvedPath)) return true;

  const lowerPosix = normalizedPosix.toLowerCase();
  for (const root of SENSITIVE_POSIX_ROOTS) {
    if (lowerPosix === root || lowerPosix.startsWith(`${root}/`)) {
      return true;
    }
  }

  const lowerWin = resolvedPath.replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '');
  for (const root of SENSITIVE_WINDOWS_ROOTS) {
    if (lowerWin === root || lowerWin.startsWith(`${root}\\`)) {
      return true;
    }
  }

  return false;
}

export function assertSafeWorkspacePath(targetPath: string): void {
  const resolvedTarget = resolvePathWithSymlinks(targetPath);

  if (isSensitiveSystemPath(resolvedTarget)) {
    throw new SecurityGuardError(
      'Access to sensitive system directory is blocked',
      403,
      'WORKSPACE_PATH_BLOCKED'
    );
  }

  const roots = getAllowedWorkspaceRoots();
  if (roots === null) return;

  if (roots.length === 0) {
    throw new SecurityGuardError(
      'Codebase scanning is disabled in production unless QAWIRE_WORKSPACE_ROOTS is configured',
      403,
      'WORKSPACE_PATH_BLOCKED'
    );
  }

  const isAllowed = roots.some((root) => {
    const resolvedRoot = resolvePathWithSymlinks(root);
    return (
      resolvedTarget === resolvedRoot ||
      resolvedTarget.startsWith(`${resolvedRoot}${path.sep}`)
    );
  });

  if (!isAllowed) {
    throw new SecurityGuardError(
      'Codebase path is outside QAWIRE_WORKSPACE_ROOTS allowlist',
      403,
      'WORKSPACE_PATH_BLOCKED'
    );
  }
}
