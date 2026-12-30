import { ApiBlueprint, createId } from '@qawire/shared';
import { OpenApiParser } from './openapi-parser.js';
import { PostmanParser } from './postman-parser.js';
import { UrlCrawler } from './crawler.js';
import { CodeAnalyzerFactory, SupportedFramework } from './code-analyzers/index.js';
import { GraphQLParser } from './graphql-parser.js';
import { NaturalLanguageParser } from './nl-parser.js';
import type { LLMConfig } from '../agents/llm-client.js';

export interface IngestSourceOptions {
  projectId: string;
  sourceType: 'url' | 'openapi' | 'postman' | 'blueprint' | 'code' | 'graphql' | 'natural_language';
  sourceValue: string | object;
  baseUrl?: string;
  framework?: SupportedFramework;
  llmConfig?: LLMConfig;
}

export class IngestionManager {
  private openApiParser = new OpenApiParser();
  private postmanParser = new PostmanParser();
  private crawler = new UrlCrawler();
  private codeAnalyzer = new CodeAnalyzerFactory();
  private graphqlParser = new GraphQLParser();

  /**
   * Ingest an API from any supported input source into a normalized ApiBlueprint.
   */
  async ingest(options: IngestSourceOptions): Promise<ApiBlueprint> {
    switch (options.sourceType) {
      case 'openapi': {
        const isUrl =
          typeof options.sourceValue === 'string' &&
          (options.sourceValue.startsWith('http://') || options.sourceValue.startsWith('https://'));

        return this.openApiParser.parse({
          projectId: options.projectId,
          specUrl: isUrl ? (options.sourceValue as string) : undefined,
          specContent: !isUrl ? options.sourceValue : undefined,
          defaultBaseUrl: options.baseUrl,
        });
      }

      case 'postman': {
        return this.postmanParser.parse({
          projectId: options.projectId,
          collectionContent: options.sourceValue,
          defaultBaseUrl: options.baseUrl,
        });
      }

      case 'blueprint': {
        if (typeof options.sourceValue === 'string') {
          const trimmed = options.sourceValue.trim();
          if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
            throw new Error(
              `Invalid blueprint JSON in sourceValue (got "${trimmed.slice(0, 48)}"). For blueprint projects, provide a JSON blueprint object/string or use the project's stored blueprint.`
            );
          }
          try {
            return JSON.parse(trimmed) as ApiBlueprint;
          } catch (err: any) {
            throw new Error(`Failed to parse blueprint JSON: ${err?.message || String(err)}`);
          }
        }
        return options.sourceValue as ApiBlueprint;
      }

      case 'code': {
        if (typeof options.sourceValue !== 'string' || !options.sourceValue.trim()) {
          throw new Error('Code ingestion requires a local project directory path in sourceValue');
        }
        return this.codeAnalyzer.analyzeDirectory(options.sourceValue, {
          framework: options.framework,
          baseUrl: options.baseUrl,
        });
      }

      case 'graphql': {
        return this.graphqlParser.parse({
          projectId: options.projectId,
          schemaContent: options.sourceValue as any,
          defaultBaseUrl: options.baseUrl,
        });
      }

      case 'natural_language': {
        const description =
          typeof options.sourceValue === 'string'
            ? options.sourceValue
            : JSON.stringify(options.sourceValue);
        const nlParser = new NaturalLanguageParser(options.llmConfig);
        return nlParser.parse({
          description,
          baseUrl: options.baseUrl,
        });
      }

      case 'url': {
        const targetUrl =
          typeof options.sourceValue === 'string' ? options.sourceValue : options.baseUrl || '';
        const crawlRes = await this.crawler.crawl({
          baseUrl: targetUrl,
          projectId: options.projectId,
        });

        if (crawlRes.foundSpec && crawlRes.blueprint) {
          return crawlRes.blueprint;
        }

        return {
          version: '1.0.0',
          metadata: {
            title: `Probed API (${new URL(targetUrl).hostname})`,
            version: '1.0.0',
            description: 'Auto-discovered endpoints via live crawler',
            baseUrl: targetUrl,
            source: 'url',
            extractedAt: new Date().toISOString(),
          },
          endpoints: crawlRes.discoveredEndpoints.map((ep) => ({
            id: createId('ep'),
            path: ep.path,
            method: ep.method as any,
            summary: `${ep.method} ${ep.path}`,
            description: `Auto-detected endpoint (HTTP ${ep.status})`,
            tags: ['Discovered'],
            isPublic: true,
            fields: [],
            expectedResponses: [{ statusCode: ep.status, description: 'Live Probe Status' }],
          })),
        };
      }

      default:
        throw new Error(`Unsupported ingestion source type: ${options.sourceType}`);
    }
  }
}

export * from './openapi-parser.js';
export * from './postman-parser.js';
export * from './crawler.js';
export * from './code-analyzers/index.js';
export * from './graphql-parser.js';
export * from './nl-parser.js';
export * from './proto-parser.js';
export * from './protocol-discovery.js';
