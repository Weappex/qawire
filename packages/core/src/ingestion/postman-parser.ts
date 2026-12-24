import { 
  ApiBlueprint, 
  BlueprintEndpoint, 
  BlueprintField, 
  HttpMethod, 
  createId 
} from '@qawire/shared';

export interface ParsePostmanOptions {
  projectId: string;
  collectionContent: string | object;
  defaultBaseUrl?: string;
}

export class PostmanParser {
  /**
   * Parse a Postman Collection v2.0 or v2.1 into an Qawire ApiBlueprint.
   */
  async parse(options: ParsePostmanOptions): Promise<ApiBlueprint> {
    const raw = typeof options.collectionContent === 'string'
      ? JSON.parse(options.collectionContent)
      : options.collectionContent;

    const info = raw.info || {};
    const title = info.name || 'Imported Postman Collection';
    const description = info.description || '';

    const endpoints: BlueprintEndpoint[] = [];
    const items = raw.item || [];

    // Flatten nested folders
    this.extractItems(items, [], endpoints);

    return {
      version: '1.0.0',
      metadata: {
        title,
        version: '1.0.0',
        description,
        baseUrl: options.defaultBaseUrl || '',
        source: 'postman',
        extractedAt: new Date().toISOString(),
      },
      endpoints,
    };
  }

  private extractItems(items: any[], currentTags: string[], endpoints: BlueprintEndpoint[]): void {
    for (const item of items) {
      if (item.item && Array.isArray(item.item)) {
        // Folder -> recurse with tag
        const tag = item.name || 'Folder';
        this.extractItems(item.item, [...currentTags, tag], endpoints);
      } else if (item.request) {
        // Request Item
        const req = item.request;
        const method = (req.method || 'GET').toUpperCase() as HttpMethod;
        const rawUrl = typeof req.url === 'string' ? req.url : req.url?.raw || '';
        const path = this.normalizeUrlToPath(rawUrl);

        const fields: BlueprintField[] = [];

        // Query parameters
        if (typeof req.url === 'object' && req.url.query) {
          for (const q of req.url.query) {
            if (q.key && !q.disabled) {
              fields.push({
                name: q.key,
                location: 'query',
                type: 'string',
                isRequired: false,
                description: q.description,
                exampleValue: q.value,
                validations: [],
              });
            }
          }
        }

        // Header parameters
        if (req.header && Array.isArray(req.header)) {
          for (const h of req.header) {
            if (h.key && !h.disabled) {
              fields.push({
                name: h.key,
                location: 'header',
                type: 'string',
                isRequired: false,
                exampleValue: h.value,
                validations: [],
              });
            }
          }
        }

        // Body parameters
        if (req.body && req.body.mode === 'raw' && req.body.raw) {
          try {
            const parsedBody = JSON.parse(req.body.raw);
            if (parsedBody && typeof parsedBody === 'object') {
              for (const [key, value] of Object.entries(parsedBody)) {
                fields.push({
                  name: key,
                  location: 'body',
                  type: typeof value as any,
                  isRequired: true,
                  exampleValue: value,
                  validations: [{
                    type: 'required',
                    rule: 'required',
                    expectedError: `${key} is required`,
                  }],
                });
              }
            }
          } catch {
            // Raw text or non-json
          }
        }

        // Determine public/auth
        const auth = req.auth || (item.auth);
        const isPublic = !auth || auth.type === 'noauth';

        endpoints.push({
          id: createId('ep'),
          path,
          method,
          summary: item.name || `${method} ${path}`,
          description: req.description || '',
          tags: currentTags.length > 0 ? currentTags : ['Default'],
          isPublic,
          fields,
          expectedResponses: (item.response || []).map((r: any) => ({
            statusCode: r.code || 200,
            description: r.name || '',
          })),
        });
      }
    }
  }

  private normalizeUrlToPath(rawUrl: string): string {
    try {
      if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
        const urlObj = new URL(rawUrl);
        return urlObj.pathname;
      }
      // Handle postman variable URLs like {{baseUrl}}/api/v1/users
      const cleaned = rawUrl.replace(/^\{\{[^}]+\}\}/, '');
      return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
    } catch {
      return rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
    }
  }
}

