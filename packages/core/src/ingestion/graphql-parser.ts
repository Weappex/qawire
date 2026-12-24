import { ApiBlueprint, BlueprintEndpoint, BlueprintField, createId } from '@qawire/shared';

export interface ParseGraphQLOptions {
  projectId: string;
  schemaContent: string | Record<string, any>;
  endpointPath?: string;
  defaultBaseUrl?: string;
}

/**
 * Parses GraphQL Introspection JSON or GraphQL SDL (Query & Mutation blocks)
 * into normalized Qawire ApiBlueprint endpoints.
 */
export class GraphQLParser {
  parse(options: ParseGraphQLOptions): ApiBlueprint {
    const gqlPath = options.endpointPath || '/graphql';
    const endpoints: BlueprintEndpoint[] = [];

    if (typeof options.schemaContent === 'object' && options.schemaContent !== null) {
      const schema = (options.schemaContent as any).data?.__schema || (options.schemaContent as any).__schema || options.schemaContent;
      const types: any[] = schema.types || [];
      const queryTypeName = schema.queryType?.name || 'Query';
      const mutationTypeName = schema.mutationType?.name || 'Mutation';

      for (const rootKind of [
        { typeName: queryTypeName, opKind: 'Query' },
        { typeName: mutationTypeName, opKind: 'Mutation' },
      ]) {
        const rootType = types.find((t) => t.name === rootKind.typeName);
        if (!rootType?.fields) continue;

        for (const f of rootType.fields) {
          const fields: BlueprintField[] = (f.args || []).map((arg: any) => {
            const isNonNull = arg.type?.kind === 'NON_NULL';
            const innerName = arg.type?.ofType?.name || arg.type?.name || 'String';
            return {
              name: arg.name,
              location: 'body',
              type: this.mapGraphQLType(innerName),
              required: isNonNull,
              isRequired: isNonNull,
              validations: isNonNull ? [{ type: 'required', rule: 'required' }] : [],
            };
          });

          endpoints.push({
            id: createId('ep'),
            path: `${gqlPath}#${rootKind.opKind}.${f.name}`,
            method: 'POST',
            summary: `GraphQL ${rootKind.opKind}: ${f.name}`,
            description: f.description || `Execute GraphQL ${rootKind.opKind.toLowerCase()} '${f.name}'`,
            tags: ['GraphQL', rootKind.opKind],
            isPublic: false,
            fields,
            expectedResponses: [{ statusCode: 200, description: 'GraphQL Response' }],
          });
        }
      }
    } else if (typeof options.schemaContent === 'string') {
      // Try JSON introspection first
      const trimmed = options.schemaContent.trim();
      if (trimmed.startsWith('{')) {
        return this.parse({ ...options, schemaContent: JSON.parse(trimmed) });
      }

      // Parse SDL Query / Mutation blocks
      const blockRegex = /type\s+(Query|Mutation)\s*\{([\s\S]*?)\}/g;
      let blockMatch: RegExpExecArray | null;
      while ((blockMatch = blockRegex.exec(trimmed)) !== null) {
        const opKind = blockMatch[1];
        const body = blockMatch[2];
        const fieldRegex = /(\w+)\s*(?:\(([^)]*)\))?\s*:\s*([^\n]+)/g;
        let fm: RegExpExecArray | null;
        while ((fm = fieldRegex.exec(body)) !== null) {
          const opName = fm[1];
          const argsStr = fm[2] || '';
          const fields: BlueprintField[] = [];

          if (argsStr.trim()) {
            for (const rawArg of argsStr.split(',')) {
              const am = rawArg.trim().match(/^(\w+)\s*:\s*([\w\[\]!]+)/);
              if (!am) continue;
              const isReq = am[2].endsWith('!');
              fields.push({
                name: am[1],
                location: 'body',
                type: this.mapGraphQLType(am[2].replace(/[\[\]!]/g, '')),
                required: isReq,
                isRequired: isReq,
                validations: isReq ? [{ type: 'required', rule: 'required' }] : [],
              });
            }
          }

          endpoints.push({
            id: createId('ep'),
            path: `${gqlPath}#${opKind}.${opName}`,
            method: 'POST',
            summary: `GraphQL ${opKind}: ${opName}`,
            description: `GraphQL ${opKind} operation returning ${fm[3].trim()}`,
            tags: ['GraphQL', opKind],
            isPublic: false,
            fields,
            expectedResponses: [{ statusCode: 200, description: 'GraphQL Response' }],
          });
        }
      }
    }

    return {
      version: '1.0.0',
      metadata: {
        title: 'GraphQL API Blueprint',
        version: '1.0.0',
        description: 'Parsed from GraphQL Schema / Introspection',
        baseUrl: options.defaultBaseUrl || 'http://localhost:4000',
        source: 'graphql',
        extractedAt: new Date().toISOString(),
      },
      endpoints,
    };
  }

  private mapGraphQLType(gqlType: string): any {
    switch (gqlType) {
      case 'Int':
        return 'integer';
      case 'Float':
        return 'number';
      case 'Boolean':
        return 'boolean';
      default:
        return 'string';
    }
  }
}

