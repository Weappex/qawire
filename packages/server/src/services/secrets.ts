import crypto from 'node:crypto';

export const SECRET_MASK_PREFIX = '••••';
const ENCRYPTED_PREFIX = 'enc:v1:';

function getEncryptionKey(): Buffer | null {
  const raw = (process.env.QAWIRE_SECRET_KEY || process.env.ARGUS_SECRET_KEY || '').trim();
  if (!raw) return null;
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function encryptSecretValue(value: string): string {
  if (!value || value.startsWith(ENCRYPTED_PREFIX) || value.startsWith(SECRET_MASK_PREFIX)) {
    return value;
  }
  const key = getEncryptionKey();
  if (!key) return value;

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENCRYPTED_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecretValue(value: string): string {
  if (!value || !value.startsWith(ENCRYPTED_PREFIX)) {
    return value;
  }
  const key = getEncryptionKey();
  if (!key) return value;

  const parts = value.slice(ENCRYPTED_PREFIX.length).split(':');
  if (parts.length !== 3) return value;
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function isMaskedSecret(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(SECRET_MASK_PREFIX);
}

export function maskSecret(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0) return undefined;
  if (value.startsWith(SECRET_MASK_PREFIX)) return value;
  if (value.length <= 6) return SECRET_MASK_PREFIX;
  return `${SECRET_MASK_PREFIX}${value.slice(-4)}`;
}

/**
 * Mask sensitive credentials inside authConfig before sending over API responses.
 */
export function maskAuthConfig<T extends Record<string, any> | null | undefined>(authConfig: T): T {
  if (!authConfig || typeof authConfig !== 'object') return authConfig;
  const copy: Record<string, any> = { ...authConfig };

  if (copy.token) copy.token = maskSecret(copy.token);
  if (copy.apiKey) copy.apiKey = maskSecret(copy.apiKey);
  if (copy.password) copy.password = maskSecret(copy.password);

  if (copy.oauth2 && typeof copy.oauth2 === 'object') {
    copy.oauth2 = {
      ...copy.oauth2,
      ...(copy.oauth2.clientSecret ? { clientSecret: maskSecret(copy.oauth2.clientSecret) } : {}),
      ...(copy.oauth2.password ? { password: maskSecret(copy.oauth2.password) } : {}),
    };
  }

  if (copy.loginEndpoint && typeof copy.loginEndpoint === 'object') {
    const loginCopy = { ...copy.loginEndpoint };
    if (loginCopy.body && typeof loginCopy.body === 'object') {
      const bodyCopy: Record<string, any> = { ...loginCopy.body };
      for (const [k, v] of Object.entries(bodyCopy)) {
        if (/pass|secret|token|key/i.test(k) && typeof v === 'string' && v.length > 0) {
          bodyCopy[k] = maskSecret(v);
        }
      }
      loginCopy.body = bodyCopy;
    }
    copy.loginEndpoint = loginCopy;
  }

  return copy as T;
}

/**
 * Preserve stored secrets when a PUT update echoes back a masked placeholder.
 */
export function mergeAuthConfigPreservingSecrets(
  incoming: Record<string, any> | null | undefined,
  existing: Record<string, any> | null | undefined
): Record<string, any> | null | undefined {
  if (incoming === null) return null;
  if (!incoming || typeof incoming !== 'object') return incoming;
  if (!existing || typeof existing !== 'object') return incoming;

  const merged: Record<string, any> = { ...incoming };

  if (isMaskedSecret(merged.token) && existing.token) merged.token = existing.token;
  if (isMaskedSecret(merged.apiKey) && existing.apiKey) merged.apiKey = existing.apiKey;
  if (isMaskedSecret(merged.password) && existing.password) merged.password = existing.password;

  if (merged.oauth2 && existing.oauth2) {
    merged.oauth2 = { ...merged.oauth2 };
    if (isMaskedSecret(merged.oauth2.clientSecret) && existing.oauth2.clientSecret) {
      merged.oauth2.clientSecret = existing.oauth2.clientSecret;
    }
    if (isMaskedSecret(merged.oauth2.password) && existing.oauth2.password) {
      merged.oauth2.password = existing.oauth2.password;
    }
  }

  if (merged.loginEndpoint?.body && existing.loginEndpoint?.body) {
    const bodyCopy: Record<string, any> = { ...merged.loginEndpoint.body };
    for (const [k, v] of Object.entries(bodyCopy)) {
      if (isMaskedSecret(v) && existing.loginEndpoint.body[k]) {
        bodyCopy[k] = existing.loginEndpoint.body[k];
      }
    }
    merged.loginEndpoint = { ...merged.loginEndpoint, body: bodyCopy };
  }

  return merged;
}

function maskVariablesMap(vars: Record<string, any> | undefined): Record<string, any> | undefined {
  if (!vars || typeof vars !== 'object') return vars;
  const varsCopy: Record<string, any> = { ...vars };
  for (const [k, v] of Object.entries(varsCopy)) {
    if (/token|secret|password|apikey|api_key/i.test(k) && typeof v === 'string' && v.length > 0) {
      varsCopy[k] = maskSecret(v);
    }
  }
  return varsCopy;
}

function mergeVariablesPreservingSecrets(
  incomingVars: Record<string, any> | undefined,
  existingVars: Record<string, any> | undefined
): Record<string, any> | undefined {
  if (!incomingVars || typeof incomingVars !== 'object') return incomingVars;
  if (!existingVars || typeof existingVars !== 'object') return incomingVars;
  const merged: Record<string, any> = { ...incomingVars };
  for (const [k, v] of Object.entries(merged)) {
    if (isMaskedSecret(v) && existingVars[k] !== undefined) {
      merged[k] = existingVars[k];
    }
  }
  return merged;
}

/**
 * Preserve stored secrets inside config (variables, secondaryAuthConfig, environments[].authConfig/variables)
 * when a PUT update echoes back masked placeholders.
 */
export function mergeProjectConfigPreservingSecrets(
  incomingConfig: Record<string, any> | null | undefined,
  existingConfig: Record<string, any> | null | undefined
): Record<string, any> | null | undefined {
  if (incomingConfig === null || incomingConfig === undefined) return incomingConfig;
  if (!existingConfig || typeof existingConfig !== 'object') return incomingConfig;

  const merged: Record<string, any> = { ...incomingConfig };

  if (merged.variables) {
    merged.variables = mergeVariablesPreservingSecrets(merged.variables, existingConfig.variables);
  }

  if (merged.secondaryAuthConfig !== undefined) {
    merged.secondaryAuthConfig = mergeAuthConfigPreservingSecrets(
      merged.secondaryAuthConfig,
      existingConfig.secondaryAuthConfig
    );
  }

  if (Array.isArray(merged.environments) && Array.isArray(existingConfig.environments)) {
    merged.environments = merged.environments.map((env: any) => {
      if (!env || typeof env !== 'object') return env;
      const prevEnv = existingConfig.environments.find(
        (p: any) => p.id === env.id || p.name?.toLowerCase() === env.name?.toLowerCase()
      );
      if (!prevEnv) return env;
      return {
        ...env,
        ...(env.authConfig !== undefined
          ? { authConfig: mergeAuthConfigPreservingSecrets(env.authConfig, prevEnv.authConfig) }
          : {}),
        ...(env.variables
          ? { variables: mergeVariablesPreservingSecrets(env.variables, prevEnv.variables) }
          : {}),
      };
    });
  }

  if (Array.isArray(merged.personas) && Array.isArray(existingConfig.personas)) {
    merged.personas = merged.personas.map((persona: any) => {
      if (!persona || typeof persona !== 'object') return persona;
      const prevPersona = existingConfig.personas.find(
        (p: any) => p.id === persona.id || p.key?.toLowerCase() === persona.key?.toLowerCase()
      );
      if (!prevPersona) return persona;
      return {
        ...persona,
        ...(persona.authConfig !== undefined
          ? { authConfig: mergeAuthConfigPreservingSecrets(persona.authConfig, prevPersona.authConfig) }
          : {}),
      };
    });
  }

  if (merged.grpcCatalog === undefined && existingConfig.grpcCatalog !== undefined) {
    merged.grpcCatalog = existingConfig.grpcCatalog;
  }
  if (merged.wsCatalog === undefined && existingConfig.wsCatalog !== undefined) {
    merged.wsCatalog = existingConfig.wsCatalog;
  }

  return merged;
}

export function maskProjectSecrets<T extends Record<string, any> | null | undefined>(project: T): T {
  if (!project || typeof project !== 'object') return project;
  const copy: Record<string, any> = { ...project };
  if (copy.authConfig) {
    copy.authConfig = maskAuthConfig(copy.authConfig);
  }
  if (copy.config && typeof copy.config === 'object') {
    const nextCfg: Record<string, any> = { ...copy.config };
    if (nextCfg.variables) {
      nextCfg.variables = maskVariablesMap(nextCfg.variables);
    }
    if (nextCfg.secondaryAuthConfig) {
      nextCfg.secondaryAuthConfig = maskAuthConfig(nextCfg.secondaryAuthConfig);
    }
    if (Array.isArray(nextCfg.environments)) {
      nextCfg.environments = nextCfg.environments.map((env: any) => {
        if (!env || typeof env !== 'object') return env;
        return {
          ...env,
          ...(env.authConfig ? { authConfig: maskAuthConfig(env.authConfig) } : {}),
          ...(env.variables ? { variables: maskVariablesMap(env.variables) } : {}),
        };
      });
    }
    if (Array.isArray(nextCfg.personas)) {
      nextCfg.personas = nextCfg.personas.map((persona: any) => {
        if (!persona || typeof persona !== 'object') return persona;
        return {
          ...persona,
          ...(persona.authConfig ? { authConfig: maskAuthConfig(persona.authConfig) } : {}),
        };
      });
    }
    copy.config = nextCfg;
  }
  return copy as T;
}

export function maskSettingsSecrets<T extends Record<string, any>>(settingsObj: T): T {
  if (!settingsObj || typeof settingsObj !== 'object') return settingsObj;
  const copy: Record<string, any> = { ...settingsObj };
  if (copy.llm && typeof copy.llm === 'object') {
    copy.llm = {
      ...copy.llm,
      ...(copy.llm.apiKey ? { apiKey: maskSecret(copy.llm.apiKey) } : {}),
    };
  }
  return copy as T;
}

const SENSITIVE_HEADER_KEY = /^(authorization|proxy-authorization|x-api-key|api[-_]?key|x-auth-token|cookie|set-cookie|token|secret|password)$/i;

export function maskHeadersRecord(
  headers: Record<string, string> | undefined | null
): Record<string, string> | undefined {
  if (!headers || typeof headers !== 'object') return headers ?? undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (SENSITIVE_HEADER_KEY.test(k) || /token|secret|password|apikey|api_key/i.test(k)) {
      out[k] = typeof v === 'string' && v.length > 0 ? (maskSecret(v) || SECRET_MASK_PREFIX) : v;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function mergeHeadersPreservingSecrets(
  incoming: Record<string, string> | undefined,
  existing: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!incoming || typeof incoming !== 'object') return incoming;
  if (!existing || typeof existing !== 'object') return incoming;
  const merged: Record<string, string> = { ...incoming };
  for (const [k, v] of Object.entries(merged)) {
    if (isMaskedSecret(v) && existing[k] !== undefined) {
      merged[k] = existing[k];
    }
  }
  return merged;
}

export function maskProtocolSpec<T extends Record<string, any>>(spec: T): T {
  if (!spec || typeof spec !== 'object') return spec;
  const copy: Record<string, any> = { ...spec };
  if (copy.headers) copy.headers = maskHeadersRecord(copy.headers);
  if (copy.metadata) copy.metadata = maskHeadersRecord(copy.metadata);
  if (copy.variables) copy.variables = maskVariablesMap(copy.variables);
  return copy as T;
}

export function mergeProtocolSpecPreservingSecrets<T extends Record<string, any>>(
  incoming: T,
  existing: Record<string, any> | null | undefined
): T {
  if (!incoming || typeof incoming !== 'object' || !existing) return incoming;
  const merged: Record<string, any> = { ...incoming };
  if (merged.headers) merged.headers = mergeHeadersPreservingSecrets(merged.headers, existing.headers);
  if (merged.metadata) merged.metadata = mergeHeadersPreservingSecrets(merged.metadata, existing.metadata);
  if (merged.variables) merged.variables = mergeVariablesPreservingSecrets(merged.variables, existing.variables);
  return merged as T;
}

export function maskLoadConfig<T extends Record<string, any>>(config: T): T {
  if (!config || typeof config !== 'object') return config;
  const copy: Record<string, any> = { ...config };
  if (copy.headers) copy.headers = maskHeadersRecord(copy.headers);
  if (copy.variables) copy.variables = maskVariablesMap(copy.variables);
  if (Array.isArray(copy.targets)) {
    copy.targets = copy.targets.map((t: any) => {
      if (!t || typeof t !== 'object') return t;
      return {
        ...t,
        ...(t.headers ? { headers: maskHeadersRecord(t.headers) } : {}),
        ...(t.spec ? { spec: maskProtocolSpec(t.spec) } : {}),
      };
    });
  }
  return copy as T;
}

function transformAuthConfig<T extends Record<string, any> | null | undefined>(
  authConfig: T,
  fn: (val: string) => string
): T {
  if (!authConfig || typeof authConfig !== 'object') return authConfig;
  const copy: Record<string, any> = { ...authConfig };
  if (typeof copy.token === 'string' && copy.token) copy.token = fn(copy.token);
  if (typeof copy.apiKey === 'string' && copy.apiKey) copy.apiKey = fn(copy.apiKey);
  if (typeof copy.password === 'string' && copy.password) copy.password = fn(copy.password);
  if (copy.oauth2 && typeof copy.oauth2 === 'object') {
    copy.oauth2 = {
      ...copy.oauth2,
      ...(typeof copy.oauth2.clientSecret === 'string' && copy.oauth2.clientSecret
        ? { clientSecret: fn(copy.oauth2.clientSecret) }
        : {}),
      ...(typeof copy.oauth2.password === 'string' && copy.oauth2.password
        ? { password: fn(copy.oauth2.password) }
        : {}),
    };
  }
  if (copy.loginEndpoint?.body && typeof copy.loginEndpoint.body === 'object') {
    const bodyCopy: Record<string, any> = { ...copy.loginEndpoint.body };
    for (const [k, v] of Object.entries(bodyCopy)) {
      if (/pass|secret|token|key/i.test(k) && typeof v === 'string' && v.length > 0) {
        bodyCopy[k] = fn(v);
      }
    }
    copy.loginEndpoint = { ...copy.loginEndpoint, body: bodyCopy };
  }
  return copy as T;
}

function transformVariablesMap(
  vars: Record<string, any> | undefined,
  fn: (val: string) => string
): Record<string, any> | undefined {
  if (!vars || typeof vars !== 'object') return vars;
  const copy: Record<string, any> = { ...vars };
  for (const [k, v] of Object.entries(copy)) {
    if (/token|secret|password|apikey|api_key/i.test(k) && typeof v === 'string' && v.length > 0) {
      copy[k] = fn(v);
    }
  }
  return copy;
}

function transformProjectSecrets<T extends Record<string, any> | null | undefined>(
  project: T,
  fn: (val: string) => string
): T {
  if (!project || typeof project !== 'object') return project;
  const copy: Record<string, any> = { ...project };
  if (copy.authConfig) copy.authConfig = transformAuthConfig(copy.authConfig, fn);
  if (copy.config && typeof copy.config === 'object') {
    const nextCfg: Record<string, any> = { ...copy.config };
    if (nextCfg.variables) nextCfg.variables = transformVariablesMap(nextCfg.variables, fn);
    if (nextCfg.secondaryAuthConfig) {
      nextCfg.secondaryAuthConfig = transformAuthConfig(nextCfg.secondaryAuthConfig, fn);
    }
    if (Array.isArray(nextCfg.environments)) {
      nextCfg.environments = nextCfg.environments.map((env: any) =>
        env && typeof env === 'object'
          ? {
              ...env,
              ...(env.authConfig ? { authConfig: transformAuthConfig(env.authConfig, fn) } : {}),
              ...(env.variables ? { variables: transformVariablesMap(env.variables, fn) } : {}),
            }
          : env
      );
    }
    if (Array.isArray(nextCfg.personas)) {
      nextCfg.personas = nextCfg.personas.map((p: any) =>
        p && typeof p === 'object'
          ? { ...p, ...(p.authConfig ? { authConfig: transformAuthConfig(p.authConfig, fn) } : {}) }
          : p
      );
    }
    copy.config = nextCfg;
  }
  return copy as T;
}

export function encryptProjectSecrets<T extends Record<string, any> | null | undefined>(project: T): T {
  return transformProjectSecrets(project, encryptSecretValue);
}

export function decryptProjectSecrets<T extends Record<string, any> | null | undefined>(project: T): T {
  return transformProjectSecrets(project, decryptSecretValue);
}

export function encryptSettingsSecrets<T extends Record<string, any>>(settingsObj: T): T {
  if (!settingsObj || typeof settingsObj !== 'object') return settingsObj;
  const copy: Record<string, any> = { ...settingsObj };
  if (copy.llm?.apiKey && typeof copy.llm.apiKey === 'string') {
    copy.llm = { ...copy.llm, apiKey: encryptSecretValue(copy.llm.apiKey) };
  }
  return copy as T;
}

export function decryptSettingsSecrets<T extends Record<string, any>>(settingsObj: T): T {
  if (!settingsObj || typeof settingsObj !== 'object') return settingsObj;
  const copy: Record<string, any> = { ...settingsObj };
  if (copy.llm?.apiKey && typeof copy.llm.apiKey === 'string') {
    copy.llm = { ...copy.llm, apiKey: decryptSecretValue(copy.llm.apiKey) };
  }
  return copy as T;
}
