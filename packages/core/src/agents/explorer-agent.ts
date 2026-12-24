import { BlueprintEndpoint, createId } from '@qawire/shared';
import { LLMClient } from './llm-client.js';
import { z } from 'zod';

export interface ResourceGroup {
  name: string;
  endpoints: BlueprintEndpoint[];
  entityIdParam?: string;
  isAuthResource?: boolean;
}

const ExplorerOutputSchema = z.object({
  groups: z.array(z.object({
    name: z.string(),
    endpointPaths: z.array(z.string()),
    entityIdParam: z.string().optional(),
    isAuthResource: z.boolean().optional(),
  })),
});

export class ExplorerAgent {
  private llm: LLMClient;

  constructor(llm: LLMClient) {
    this.llm = llm;
  }

  /**
   * Discovers and clusters endpoints into domain resources.
   * When options.useAi is false, skips LLM calls and groups deterministically via heuristics.
   */
  async explore(
    endpoints: BlueprintEndpoint[],
    options: { useAi?: boolean } = {}
  ): Promise<ResourceGroup[]> {
    const raw =
      options.useAi === false
        ? this.heuristicGroup(endpoints)
        : await this.llm.generateStructured({
            system:
              'You are Qawire Explorer Agent. Group the provided API endpoints into logical domain resources (e.g. Auth, Products, Users, Cart, Orders). Identify primary entity ID path parameters.',
            prompt: `Analyze these endpoints:\n${JSON.stringify(
              endpoints.map((e) => ({ path: e.path, method: e.method, summary: e.summary })),
              null,
              2
            )}`,
            schema: ExplorerOutputSchema,
            cacheKey: `explore_${endpoints.length}`,
            heuristicFallback: () => this.heuristicGroup(endpoints),
          });

    // Re-map to full BlueprintEndpoint objects
    return raw.groups.map((g) => ({
      name: g.name,
      entityIdParam: g.entityIdParam,
      isAuthResource: g.isAuthResource,
      endpoints: endpoints.filter((e) => g.endpointPaths.includes(e.path)),
    }));
  }

  private heuristicGroup(endpoints: BlueprintEndpoint[]): { groups: Array<{ name: string; endpointPaths: string[]; entityIdParam?: string; isAuthResource?: boolean }> } {
    const groupMap = new Map<string, { paths: Set<string>; entityIdParam?: string; isAuth?: boolean }>();

    for (const ep of endpoints) {
      const segments = ep.path.split('/').filter(Boolean);
      let resource = 'General';

      if (segments.length > 0) {
        // Skip prefix like 'api', 'v1', 'v2'
        const candidate = segments.find((s) => !['api', 'v1', 'v2', 'v3', 'rest'].includes(s.toLowerCase()));
        if (candidate) {
          // Normalize (e.g. "products" -> "Products", "{id}" -> skip)
          if (!candidate.startsWith('{')) {
            resource = candidate.charAt(0).toUpperCase() + candidate.slice(1);
          }
        }
      }

      const isAuth = resource.toLowerCase().includes('auth') || 
                     ep.path.includes('/login') || 
                     ep.path.includes('/register') || 
                     ep.path.includes('/token');

      // Detect entity id parameter like {id}, {productId}, {userId}
      const match = ep.path.match(/\{([^}]+)\}/);
      const entityIdParam = match ? match[1] : undefined;

      if (!groupMap.has(resource)) {
        groupMap.set(resource, { paths: new Set(), entityIdParam, isAuth });
      }
      groupMap.get(resource)!.paths.add(ep.path);
      if (entityIdParam && !groupMap.get(resource)!.entityIdParam) {
        groupMap.get(resource)!.entityIdParam = entityIdParam;
      }
      if (isAuth) {
        groupMap.get(resource)!.isAuth = true;
      }
    }

    return {
      groups: Array.from(groupMap.entries()).map(([name, data]) => ({
        name,
        endpointPaths: Array.from(data.paths),
        entityIdParam: data.entityIdParam,
        isAuthResource: data.isAuth,
      })),
    };
  }
}

