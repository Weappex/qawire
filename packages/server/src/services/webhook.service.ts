import type { WebhookEvent, WebhookTarget } from '@qawire/shared';

export interface WebhookDispatchResult {
  id: string;
  name: string;
  provider: string;
  ok: boolean;
  statusCode?: number;
  error?: string;
}

export interface WebhookAlertPayload {
  projectId: string;
  projectName: string;
  environment?: string | null;
  runId?: string;
  healthScore?: number;
  passed?: number;
  failed?: number;
  skipped?: number;
  durationMs?: number;
  p95DurationMs?: number;
  sloBreachesCount?: number;
  breakingDriftCount?: number;
  summaryText: string;
}

function buildWebhookBody(
  target: WebhookTarget,
  event: WebhookEvent,
  payload: WebhookAlertPayload
): Record<string, any> {
  const envTag = payload.environment ? ` [${payload.environment}]` : '';
  const headline = `Qawire QA${envTag} • ${payload.projectName} — ${event.replace(/_/g, ' ').toUpperCase()}`;

  if (target.provider === 'slack') {
    return {
      text: `${headline}\n${payload.summaryText}`,
      blocks: [
        {
          type: 'header',
          text: { type: 'plain_text', text: headline },
        },
        {
          type: 'section',
          text: { type: 'mrkdwn', text: payload.summaryText },
        },
      ],
    };
  }

  if (target.provider === 'discord') {
    const color =
      event === 'run_completed' && (payload.failed ?? 0) === 0
        ? 0x10b981
        : event === 'drift_detected' || event === 'slo_breached'
          ? 0xf59e0b
          : 0xef4444;

    return {
      embeds: [
        {
          title: headline,
          description: payload.summaryText,
          color,
          timestamp: new Date().toISOString(),
        },
      ],
    };
  }

  return {
    event,
    timestamp: new Date().toISOString(),
    ...payload,
  };
}

/**
 * Send non-blocking webhook notifications for run completion, failures, SLO breaches, or breaking spec drift.
 */
export async function dispatchProjectWebhooks(
  projectConfig: Record<string, any> | null | undefined,
  event: WebhookEvent,
  payload: WebhookAlertPayload,
  options?: { targetWebhookId?: string; forceAllMatching?: boolean }
): Promise<WebhookDispatchResult[]> {
  const webhooks: WebhookTarget[] = Array.isArray(projectConfig?.webhooks)
    ? projectConfig!.webhooks
    : [];

  const matched = webhooks.filter((wh) => {
    if (!wh || !wh.url) return false;
    if (options?.targetWebhookId) return wh.id === options.targetWebhookId;
    if (!wh.enabled) return false;
    return options?.forceAllMatching || (Array.isArray(wh.events) && wh.events.includes(event));
  });

  if (matched.length === 0) return [];

  const deliveries = await Promise.all(
    matched.map(async (target): Promise<WebhookDispatchResult> => {
      try {
        const res = await fetch(target.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(buildWebhookBody(target, event, payload)),
          signal: AbortSignal.timeout(5000),
        });
        return {
          id: target.id,
          name: target.name,
          provider: target.provider,
          ok: res.ok,
          statusCode: res.status,
          error: res.ok ? undefined : `HTTP ${res.status}`,
        };
      } catch (err: any) {
        return {
          id: target.id,
          name: target.name,
          provider: target.provider,
          ok: false,
          error: err?.message || 'Webhook delivery failed',
        };
      }
    })
  );

  return deliveries;
}
