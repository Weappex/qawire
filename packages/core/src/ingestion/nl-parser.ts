import { z } from 'zod';
import { ApiBlueprint, BlueprintEndpoint, HttpMethod, createId } from '@qawire/shared';
import { LLMClient, LLMConfig } from '../agents/llm-client.js';

const NLBlueprintSchema = z.object({
  title: z.string(),
  endpoints: z.array(
    z.object({
      path: z.string(),
      method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
      summary: z.string(),
      isPublic: z.boolean().optional(),
      tags: z.array(z.string()).optional(),
    })
  ),
});

const RESOURCE_KEYWORDS: Array<{
  patterns: RegExp;
  tag: string;
  routes: Array<{ method: HttpMethod; path: string; summary: string; isPublic: boolean }>;
}> = [
  {
    patterns: /\b(auth|login|register|signup|jwt|مصادقة|تسجيل)\b/i,
    tag: 'Auth',
    routes: [
      { method: 'POST', path: '/api/auth/register', summary: 'Register new user', isPublic: true },
      { method: 'POST', path: '/api/auth/login', summary: 'Authenticate user', isPublic: true },
      { method: 'GET', path: '/api/users/me', summary: 'Get current user profile', isPublic: false },
    ],
  },
  {
    patterns: /\b(products?|catalog|items?|منتجات)\b/i,
    tag: 'Products',
    routes: [
      { method: 'GET', path: '/api/products', summary: 'List products', isPublic: true },
      { method: 'GET', path: '/api/products/{id}', summary: 'Get product details', isPublic: true },
      { method: 'POST', path: '/api/products', summary: 'Create product', isPublic: false },
    ],
  },
  {
    patterns: /\b(cart|basket|سلة)\b/i,
    tag: 'Cart',
    routes: [
      { method: 'GET', path: '/api/cart', summary: 'Get active cart', isPublic: false },
      { method: 'POST', path: '/api/cart/items', summary: 'Add item to cart', isPublic: false },
      { method: 'DELETE', path: '/api/cart/items/{id}', summary: 'Remove cart item', isPublic: false },
    ],
  },
  {
    patterns: /\b(orders?|checkout|طلبات)\b/i,
    tag: 'Orders',
    routes: [
      { method: 'POST', path: '/api/checkout', summary: 'Checkout and place order', isPublic: false },
      { method: 'GET', path: '/api/orders', summary: 'List user orders', isPublic: false },
      { method: 'GET', path: '/api/orders/{id}', summary: 'Get order details', isPublic: false },
    ],
  },
  {
    patterns: /\b(users?|accounts?|profiles?|مستخدمين)\b/i,
    tag: 'Users',
    routes: [
      { method: 'GET', path: '/api/users', summary: 'List users', isPublic: false },
      { method: 'GET', path: '/api/users/{id}', summary: 'Get user by ID', isPublic: false },
      { method: 'PUT', path: '/api/users/{id}', summary: 'Update user profile', isPublic: false },
    ],
  },
  {
    patterns: /\b(payments?|invoices?|billing|فواتير|دفع)\b/i,
    tag: 'Payments',
    routes: [
      { method: 'POST', path: '/api/payments', summary: 'Process payment', isPublic: false },
      { method: 'GET', path: '/api/invoices', summary: 'List invoices', isPublic: false },
    ],
  },
];

/**
 * Converts a natural-language API description into a structured ApiBlueprint
 * using LLMClient when configured, or deterministic domain-keyword heuristics otherwise.
 */
export class NaturalLanguageParser {
  private llm: LLMClient;

  constructor(llmConfig?: LLMConfig) {
    this.llm = new LLMClient(llmConfig);
  }

  async parse(params: {
    description: string;
    baseUrl?: string;
  }): Promise<ApiBlueprint> {
    const parsed = await this.llm.generateStructured({
      system:
        'You are Qawire API Designer. Given a natural language API description, infer the REST endpoints (path, method, summary, isPublic, tags).',
      prompt: `Infer REST API endpoints for this description:\n${params.description}`,
      schema: NLBlueprintSchema,
      cacheKey: `nl_${params.description.slice(0, 80)}`,
      heuristicFallback: () => this.heuristicInfer(params.description),
    });

    const endpoints: BlueprintEndpoint[] = parsed.endpoints.map((ep) => ({
      id: createId('ep'),
      path: ep.path.startsWith('/') ? ep.path : `/${ep.path}`,
      method: ep.method,
      summary: ep.summary,
      description: `Inferred from natural language description`,
      tags: ep.tags || ['Inferred'],
      isPublic: ep.isPublic ?? ep.method === 'GET',
      fields: [],
      expectedResponses: [{ statusCode: ep.method === 'POST' ? 201 : 200, description: 'Success' }],
    }));

    return {
      version: '1.0.0',
      metadata: {
        title: parsed.title,
        version: '1.0.0',
        description: params.description,
        baseUrl: params.baseUrl || 'http://localhost:3000',
        source: 'natural_language',
        extractedAt: new Date().toISOString(),
      },
      endpoints,
    };
  }

  private heuristicInfer(description: string) {
    const inferred: Array<{
      path: string;
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      summary: string;
      isPublic: boolean;
      tags: string[];
    }> = [];

    for (const group of RESOURCE_KEYWORDS) {
      if (group.patterns.test(description)) {
        for (const r of group.routes) {
          inferred.push({
            path: r.path,
            method: r.method as any,
            summary: r.summary,
            isPublic: r.isPublic,
            tags: [group.tag],
          });
        }
      }
    }

    if (inferred.length === 0) {
      inferred.push(
        { path: '/api/health', method: 'GET', summary: 'Health check', isPublic: true, tags: ['Health'] },
        { path: '/api/resources', method: 'GET', summary: 'List resources', isPublic: true, tags: ['General'] },
        { path: '/api/resources', method: 'POST', summary: 'Create resource', isPublic: false, tags: ['General'] }
      );
    }

    return {
      title: 'Inferred API Blueprint',
      endpoints: inferred,
    };
  }
}

