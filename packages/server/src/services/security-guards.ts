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

function isMetadataOrLinkLocalIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(normalized)) {
    const [a, b] = normalized.split('.').map(Number);
    return a === 169 && b === 254;
  }
  if (net.isIPv6(normalized)) {
    return normalized.startsWith('fe80:') || normalized.startsWith('::ffff:169.254.');
  }
  return false;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const normalized = ip.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(normalized)) {
    const [a, b] = normalized.split('.').map(Number);
    if (a === 127 || a === 0) return true;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }
  if (net.isIPv6(normalized)) {
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe80:')) return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateOrLoopbackIp(normalized.slice(7));
    }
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

  const blockPrivate =
    process.env.QAWIRE_BLOCK_PRIVATE_NETWORKS ?? process.env.ARGUS_BLOCK_PRIVATE_NETWORKS;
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
  const raw = (process.env.QAWIRE_WORKSPACE_ROOTS || process.env.ARGUS_WORKSPACE_ROOTS || '').trim();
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

export function assertSafeWorkspacePath(targetPath: string): void {
  const roots = getAllowedWorkspaceRoots();
  if (roots === null) return;

  if (roots.length === 0) {
    throw new SecurityGuardError(
      'Codebase scanning is disabled in production unless QAWIRE_WORKSPACE_ROOTS is configured',
      403,
      'WORKSPACE_PATH_BLOCKED'
    );
  }

  const resolvedTarget = fs.existsSync(targetPath)
    ? fs.realpathSync(targetPath)
    : path.resolve(targetPath);

  const isAllowed = roots.some((root) => {
    const resolvedRoot = fs.existsSync(root) ? fs.realpathSync(root) : path.resolve(root);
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
