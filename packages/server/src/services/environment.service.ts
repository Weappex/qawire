import type { EnvironmentProfile, ProjectPersona, SloConfig, WebhookTarget } from '@qawire/shared';
import { decryptProjectSecrets } from './secrets.js';

export interface EffectiveExecutionContext {
  environmentName: string | null;
  baseUrl: string;
  authConfig: Record<string, any> | null;
  secondaryAuthConfig: Record<string, any> | null;
  personas: ProjectPersona[];
  defaultHeaders: Record<string, string>;
  initialVariables: Record<string, any>;
  sloConfig: SloConfig | undefined;
  webhooks: WebhookTarget[];
}

/**
 * Resolve effective baseUrl, authConfig, headers, variables, SLO budgets, and BOLA secondary user auth
 * for a project using an optional runtime environment override (?env=) or activeEnvironment profile.
 */
export function resolveEffectiveExecutionContext(
  project: {
    baseUrl: string;
    authConfig?: any;
    config?: any;
  },
  envOverride?: string | null
): EffectiveExecutionContext {
  const decryptedProject = decryptProjectSecrets(project);
  const cfg = (decryptedProject.config as Record<string, any>) || {};
  const envs: EnvironmentProfile[] = Array.isArray(cfg.environments) ? cfg.environments : [];

  const targetEnvKey =
    envOverride !== undefined ? envOverride : cfg.activeEnvironment || null;

  const matchedEnv = targetEnvKey
    ? envs.find(
        (e) =>
          e.id === targetEnvKey ||
          e.name.toLowerCase() === String(targetEnvKey).trim().toLowerCase()
      )
    : undefined;

  const baseHeaders = (cfg.customHeaders as Record<string, string>) || {};
  const envHeaders = matchedEnv?.customHeaders || {};

  const baseVars = (cfg.variables as Record<string, any>) || {};
  const envVars = matchedEnv?.variables || {};

  return {
    environmentName: matchedEnv ? matchedEnv.name : null,
    baseUrl: matchedEnv?.baseUrl || decryptedProject.baseUrl,
    authConfig:
      matchedEnv && matchedEnv.authConfig !== undefined
        ? (matchedEnv.authConfig as any)
        : (decryptedProject.authConfig as any) || null,
    secondaryAuthConfig: (cfg.secondaryAuthConfig as any) || null,
    personas: Array.isArray(cfg.personas) ? cfg.personas : [],
    defaultHeaders: {
      ...baseHeaders,
      ...envHeaders,
    },
    initialVariables: {
      ...baseVars,
      ...envVars,
    },
    sloConfig: cfg.slo || undefined,
    webhooks: Array.isArray(cfg.webhooks) ? cfg.webhooks : [],
  };
}
