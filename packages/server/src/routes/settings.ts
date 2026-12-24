import { FastifyPluginAsync } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { settings } from '../db/schema.js';
import { Settings, UpdateSettingsSchema } from '@qawire/shared';
import { pruneStaleExecutionData } from '../services/retention.service.js';
import {
  decryptSettingsSecrets,
  encryptSettingsSecrets,
  isMaskedSecret,
  maskSettingsSecrets,
} from '../services/secrets.js';

const defaultSettings: Settings = {
  llm: {
    provider: 'gemini',
    model: 'gemini-2.5-flash',
    apiKey: process.env.GEMINI_API_KEY || '',
    baseUrl: null,
    temperature: 0.1,
    maxTokens: 4096,
  },
  testing: {
    timeout: 30000,
    retries: 2,
    rateLimit: 10,
    parallelism: 5,
    cleanupAfterRun: true,
    securityEnabled: true,
    locale: 'en',
  },
  reporting: {
    defaultFormat: 'html',
    includeRequestBodies: true,
    includeResponseBodies: true,
  },
  ui: {
    theme: 'dark',
    accent: 'mono',
    language: 'en',
    showRequestBodies: true,
    showResponseBodies: true,
  },
};

export const settingsRoutes: FastifyPluginAsync = async (app) => {
  // GET /api/settings — Retrieve application settings
  app.get('/api/settings', async (_req, reply) => {
    try {
      const record = await db.query.settings.findFirst({
        where: eq(settings.key, 'global'),
      });

      if (!record) {
        // Seed default settings if empty
        await db.insert(settings).values({
          key: 'global',
          value: encryptSettingsSecrets(defaultSettings) as any,
        });
        return reply.send({ success: true, data: maskSettingsSecrets(defaultSettings) });
      }

      return reply.send({
        success: true,
        data: maskSettingsSecrets(decryptSettingsSecrets(record.value as Settings)),
      });
    } catch (err: any) {
      return reply.status(500).send({
        success: false,
        error: { message: err.message || 'Failed to fetch settings' },
      });
    }
  });

  // PUT /api/settings — Update application settings
  app.put('/api/settings', async (req, reply) => {
    try {
      const parseResult = UpdateSettingsSchema.safeParse(req.body);
      if (!parseResult.success) {
        return reply.status(400).send({
          success: false,
          error: {
            message: 'Validation failed',
            details: parseResult.error.format(),
          },
        });
      }

      const updates = parseResult.data;
      const record = await db.query.settings.findFirst({
        where: eq(settings.key, 'global'),
      });

      const current = record?.value
        ? decryptSettingsSecrets(record.value as Settings)
        : defaultSettings;
      const nextLlm = { ...current.llm, ...(updates.llm || {}) };
      if (isMaskedSecret(updates.llm?.apiKey) && current.llm?.apiKey) {
        nextLlm.apiKey = current.llm.apiKey;
      }
      const merged: Settings = {
        llm: nextLlm,
        testing: { ...current.testing, ...(updates.testing || {}) },
        reporting: { ...current.reporting, ...(updates.reporting || {}) },
        ui: { ...current.ui, ...(updates.ui || {}) },
      };

      const encryptedToSave = encryptSettingsSecrets(merged);

      await db
        .insert(settings)
        .values({
          key: 'global',
          value: encryptedToSave as any,
        })
        .onConflictDoUpdate({
          target: settings.key,
          set: {
            value: encryptedToSave as any,
            updatedAt: sql`(datetime('now'))`,
          },
        });

      return reply.send({ success: true, data: maskSettingsSecrets(merged) });
    } catch (err: any) {
      return reply.status(500).send({
        success: false,
        error: { message: err.message || 'Failed to update settings' },
      });
    }
  });

  // POST /api/settings/llm/test — Test LLM Connection
  app.post<{
    Body: {
      provider?: string;
      model?: string;
      apiKey?: string;
      baseUrl?: string;
    };
  }>('/api/settings/llm/test', async (req, reply) => {
    const record = await db.query.settings.findFirst({
      where: eq(settings.key, 'global'),
    });
    const current = (record?.value as Settings) || defaultSettings;

    const provider = req.body?.provider || current.llm.provider;
    const model = req.body?.model || current.llm.model;
    const incomingApiKey = req.body?.apiKey;
    const apiKey = !incomingApiKey || isMaskedSecret(incomingApiKey) ? current.llm.apiKey : incomingApiKey;
    const baseUrl = req.body?.baseUrl || current.llm.baseUrl;

    if (provider !== 'ollama' && !apiKey) {
      return reply.status(400).send({
        success: false,
        error: { message: `API Key is required to test ${provider}` },
        data: {
          provider,
          model,
          connected: false,
          message: `API Key is missing for ${provider}`,
        },
      });
    }

    const startTime = Date.now();
    try {
      if (provider === 'gemini') {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Respond with OK' }] }],
          }),
        });

        const elapsed = Date.now() - startTime;
        if (!res.ok) {
          const errBody = await res.text();
          throw new Error(`Gemini responded with HTTP ${res.status}: ${errBody}`);
        }

        return reply.send({
          success: true,
          data: {
            provider,
            model,
            connected: true,
            responseTime: elapsed,
            message: 'Gemini LLM connection verified successfully',
          },
        });
      } else if (provider === 'openai' || provider === 'groq') {
        const isGroq = provider === 'groq';
        const defaultBase = isGroq ? 'https://api.groq.com/openai/v1' : 'https://api.openai.com/v1';
        const defaultModel = isGroq ? 'llama-3.3-70b-versatile' : 'gpt-4o-mini';
        const label = isGroq ? 'Groq' : 'OpenAI';
        const url = `${(baseUrl || defaultBase).replace(/\/+$/, '')}/chat/completions`;
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: model || defaultModel,
            messages: [{ role: 'user', content: 'Respond with OK' }],
            max_tokens: 5,
          }),
        });

        const elapsed = Date.now() - startTime;
        if (!res.ok) {
          const errBody = await res.text();
          throw new Error(`${label} responded with HTTP ${res.status}: ${errBody}`);
        }

        return reply.send({
          success: true,
          data: {
            provider,
            model,
            connected: true,
            responseTime: elapsed,
            message: `${label} LLM connection verified successfully`,
          },
        });
      } else if (provider === 'ollama') {
        const url = `${baseUrl || 'http://localhost:11434'}/api/tags`;
        const res = await fetch(url);
        const elapsed = Date.now() - startTime;
        if (!res.ok) {
          throw new Error(`Ollama responded with HTTP ${res.status}`);
        }
        return reply.send({
          success: true,
          data: {
            provider,
            model,
            connected: true,
            responseTime: elapsed,
            message: 'Ollama local connection verified successfully',
          },
        });
      } else if (provider === 'claude') {
        const url = `${(baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '')}/v1/messages`;
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey || '',
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: model || 'claude-sonnet-4-20250514',
            max_tokens: 8,
            messages: [{ role: 'user', content: 'Respond with OK' }],
          }),
        });
        const elapsed = Date.now() - startTime;
        if (!res.ok) {
          const errBody = await res.text();
          throw new Error(`Claude responded with HTTP ${res.status}: ${errBody}`);
        }
        return reply.send({
          success: true,
          data: {
            provider,
            model,
            connected: true,
            responseTime: elapsed,
            message: 'Claude LLM connection verified successfully',
          },
        });
      } else {
        return reply.status(400).send({
          success: false,
          error: { message: `Unsupported LLM provider: ${provider}` },
          data: {
            provider,
            model,
            connected: false,
            message: `Unsupported LLM provider: ${provider}`,
          },
        });
      }
    } catch (err: any) {
      const elapsed = Date.now() - startTime;
      return reply.status(502).send({
        success: false,
        error: { message: err.message || 'LLM connection check failed' },
        data: {
          provider,
          model,
          connected: false,
          responseTime: elapsed,
          message: err.message || 'Failed to reach LLM provider',
        },
      });
    }
  });

  // POST /api/settings/maintenance/prune — Prune stale execution runs & checkpoint WAL
  app.post<{
    Body?: { maxAgeDays?: number; maxRunsPerProject?: number };
  }>('/api/settings/maintenance/prune', async (req, reply) => {
    const result = await pruneStaleExecutionData({
      maxAgeDays: req.body?.maxAgeDays,
      maxRunsPerProject: req.body?.maxRunsPerProject,
    });
    return reply.send({ success: true, data: result });
  });
};

