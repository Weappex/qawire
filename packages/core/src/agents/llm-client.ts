import { z } from 'zod';

export type LLMProviderName = 'gemini' | 'openai' | 'claude' | 'ollama' | 'groq';

export interface LLMConfig {
  provider?: LLMProviderName;
  apiKey?: string;
  model?: string;
  baseUrl?: string | null;
  temperature?: number;
  maxTokens?: number;
  cacheTtlMs?: number;
}

interface CacheEntry {
  value: any;
  expiresAt: number;
}

const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function resolveProviderApiKey(provider: LLMProviderName, explicitKey?: string): string | undefined {
  if (explicitKey) return explicitKey;
  switch (provider) {
    case 'gemini':
      return process.env.GEMINI_API_KEY || undefined;
    case 'openai':
      return process.env.OPENAI_API_KEY || undefined;
    case 'claude':
      return process.env.ANTHROPIC_API_KEY || undefined;
    case 'groq':
      return process.env.GROQ_API_KEY || undefined;
    case 'ollama':
      return undefined;
  }
}

function resolveDefaultModel(provider: LLMProviderName): string {
  switch (provider) {
    case 'gemini':
      return 'gemini-2.5-flash';
    case 'openai':
      return 'gpt-4o-mini';
    case 'claude':
      return 'claude-sonnet-4-20250514';
    case 'groq':
      return process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
    case 'ollama':
      return process.env.OLLAMA_MODEL || 'llama3.1';
  }
}

export class LLMClient {
  private config: Required<Pick<LLMConfig, 'provider' | 'model' | 'temperature' | 'maxTokens' | 'cacheTtlMs'>> & {
    apiKey?: string;
    baseUrl?: string;
  };
  private cache = new Map<string, CacheEntry>();
  private lastErrorMessage: string | null = null;

  constructor(config: LLMConfig = {}) {
    const provider: LLMProviderName =
      config.provider || (process.env.LLM_PROVIDER as LLMProviderName) || 'gemini';

    const baseUrl =
      config.baseUrl ||
      (provider === 'ollama' ? process.env.OLLAMA_BASE_URL || 'http://localhost:11434' : undefined);

    this.config = {
      provider,
      apiKey: resolveProviderApiKey(provider, config.apiKey),
      model: config.model || process.env.LLM_MODEL || resolveDefaultModel(provider),
      baseUrl: baseUrl ? baseUrl.replace(/\/+$/, '') : undefined,
      temperature: config.temperature ?? 0.1,
      maxTokens: config.maxTokens ?? 4096,
      cacheTtlMs: config.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS,
    };
  }

  get provider(): LLMProviderName {
    return this.config.provider;
  }

  get model(): string {
    return this.config.model;
  }

  get isConfigured(): boolean {
    if (this.config.provider === 'ollama') {
      return Boolean(this.config.baseUrl);
    }
    return Boolean(this.config.apiKey);
  }

  getLastError(): string | null {
    return this.lastErrorMessage;
  }

  private getCached<T>(key: string): T | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  private setCached(key: string, value: any): void {
    this.cache.set(key, {
      value,
      expiresAt: Date.now() + this.config.cacheTtlMs,
    });
  }

  /**
   * Generate structured JSON output matching a Zod schema.
   * Calls the configured LLM provider (Gemini, OpenAI, Claude, or Ollama).
   * If not configured or provider fails, gracefully degrades to the heuristic fallback.
   */
  async generateStructured<T>(params: {
    system: string;
    prompt: string;
    schema: z.ZodType<T>;
    cacheKey?: string;
    heuristicFallback: () => T | Promise<T>;
  }): Promise<T> {
    this.lastErrorMessage = null;
    if (params.cacheKey) {
      const cached = this.getCached<T>(params.cacheKey);
      if (cached !== undefined) return cached;
    }

    if (!this.isConfigured) {
      const result = await params.heuristicFallback();
      if (params.cacheKey) this.setCached(params.cacheKey, result);
      return result;
    }

    const invokeProvider = async (): Promise<string> => {
      switch (this.config.provider) {
        case 'gemini':
          return this.callGemini(params.system, params.prompt);
        case 'openai':
          return this.callOpenAICompatible('https://api.openai.com/v1', 'OpenAI', params.system, params.prompt);
        case 'groq':
          return this.callOpenAICompatible('https://api.groq.com/openai/v1', 'Groq', params.system, params.prompt);
        case 'claude':
          return this.callClaude(params.system, params.prompt);
        case 'ollama':
          return this.callOllama(params.system, params.prompt);
      }
    };

    try {
      let rawText = '';
      try {
        rawText = await invokeProvider();
      } catch (firstErr: any) {
        const msg = String(firstErr?.message || firstErr || '');
        if (/fetch failed|ETIMEDOUT|ECONNRESET/i.test(msg)) {
          await new Promise((r) => setTimeout(r, 800));
          rawText = await invokeProvider();
        } else {
          throw firstErr;
        }
      }

      const jsonStart = rawText.indexOf('{');
      const jsonEnd = rawText.lastIndexOf('}');
      if (jsonStart !== -1 && jsonEnd !== -1) {
        const jsonStr = rawText.substring(jsonStart, jsonEnd + 1);
        const parsed = JSON.parse(jsonStr);
        const validated = params.schema.parse(parsed);
        if (params.cacheKey) this.setCached(params.cacheKey, validated);
        return validated;
      }

      this.lastErrorMessage = `${this.config.provider}/${this.config.model} returned non-JSON payload`;
      console.warn(`[Qawire LLMClient] ${this.lastErrorMessage}, falling back to heuristic.`);
      return await params.heuristicFallback();
    } catch (err: any) {
      const causeCode = err?.cause?.code ? ` (${err.cause.code})` : '';
      this.lastErrorMessage = `${this.config.provider}/${this.config.model}: ${err?.message || err}${causeCode}`;
      console.warn(`[Qawire LLMClient] ${this.lastErrorMessage}`);
      return await params.heuristicFallback();
    }
  }

  private async callGemini(system: string, prompt: string): Promise<string> {
    const host = this.config.baseUrl || 'https://generativelanguage.googleapis.com';
    const url = `${host}/v1beta/models/${this.config.model}:generateContent?key=${this.config.apiKey}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: this.config.temperature,
          maxOutputTokens: this.config.maxTokens,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      throw new Error(`Gemini API error: HTTP ${res.status}`);
    }

    const data: any = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  private async callOpenAICompatible(
    defaultBase: string,
    label: string,
    system: string,
    prompt: string
  ): Promise<string> {
    const base = this.config.baseUrl || defaultBase;
    const url = `${base}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify({
        model: this.config.model,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
        temperature: this.config.temperature,
        max_tokens: this.config.maxTokens,
        response_format: { type: 'json_object' },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`${label} API error: HTTP ${res.status}${errBody ? ` - ${errBody.slice(0, 200)}` : ''}`);
    }

    const data: any = await res.json();
    return data.choices?.[0]?.message?.content || '';
  }

  private async callClaude(system: string, prompt: string): Promise<string> {
    const base = this.config.baseUrl || 'https://api.anthropic.com';
    const url = `${base}/v1/messages`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': this.config.apiKey || '',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.config.model,
        max_tokens: this.config.maxTokens,
        temperature: this.config.temperature,
        system,
        messages: [{ role: 'user', content: prompt }],
      }),
    });

    if (!res.ok) {
      throw new Error(`Claude API error: HTTP ${res.status}`);
    }

    const data: any = await res.json();
    return data.content?.[0]?.text || '';
  }

  private async callOllama(system: string, prompt: string): Promise<string> {
    const base = this.config.baseUrl || 'http://localhost:11434';
    const url = `${base}/api/chat`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.config.model,
        stream: false,
        format: 'json',
        options: {
          temperature: this.config.temperature,
          num_predict: this.config.maxTokens,
        },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`Ollama API error: HTTP ${res.status}`);
    }

    const data: any = await res.json();
    return data.message?.content || '';
  }
}
