import { ReportFormat } from './report.js';

export type LLMProvider = 'gemini' | 'openai' | 'claude' | 'ollama' | 'groq' | 'custom';
export type AccentTheme = 'mono' | 'cobalt' | 'emerald';

export interface Settings {
  llm: {
    provider: LLMProvider;
    model: string;
    apiKey: string;
    baseUrl?: string | null;
    temperature?: number;
    maxTokens?: number;
  };
  testing: {
    timeout: number;
    retries: number;
    rateLimit: number;
    parallelism: number;
    cleanupAfterRun: boolean;
    securityEnabled: boolean;
    locale: string;
  };
  reporting: {
    defaultFormat: ReportFormat;
    includeRequestBodies: boolean;
    includeResponseBodies: boolean;
  };
  ui: {
    theme: 'light' | 'dark' | 'system';
    accent?: AccentTheme;
    language: 'en' | 'ar';
    showRequestBodies: boolean;
    showResponseBodies: boolean;
  };
}

