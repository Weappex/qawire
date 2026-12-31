import { getSdkDocs, type QawireApiClient } from '@qawire/sdk';
import { executeInQuickJSSandbox } from './sandbox.js';

export const CODE_MODE_TOOLS = [
  {
    name: 'qawire_sdk_docs',
    description:
      'Returns compact TypeScript signatures (<2.8 KB) for the 11 cohesive `qawire.*` SDK namespaces (47/47 tools + loop helpers) used in `qawire_execute_readonly` and `qawire_execute`.',
    inputSchema: {
      type: 'object',
      properties: {
        namespace: {
          type: 'string',
          description:
            'Optional namespace filter (projects, discovery, scenarios, runs, flows, protocols, load, guide, http, webhooks, platform)',
        },
      },
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_execute_readonly',
    description:
      'Executes async JavaScript inside a hardened QuickJS-WASM sandbox with read-only `qawire.*` SDK methods ONLY (no mutations, no http/webhooks, no fs/fetch/process/require). Use `return ...;` to return data.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'Async JavaScript body using `await qawire.<ns>.<method>(...)`.',
        },
        timeoutMs: {
          type: 'number',
          description: 'Optional timeout in ms (max 60000).',
        },
        maxCalls: {
          type: 'number',
          description: 'Optional SDK call budget (max 200).',
        },
      },
      required: ['code'],
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'qawire_execute',
    description:
      'Executes async JavaScript inside a hardened QuickJS-WASM sandbox with full `qawire.*` SDK access (all 11 namespaces, 47/47 tools, `try/finally` cleanup, loops, polling; no fs/fetch/process/require). Use `return ...;` to return data.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'Async JavaScript body using `await qawire.<ns>.<method>(...)`.',
        },
        timeoutMs: {
          type: 'number',
          description: 'Optional timeout in ms (max 60000).',
        },
        maxCalls: {
          type: 'number',
          description: 'Optional SDK call budget (max 200).',
        },
      },
      required: ['code'],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
] as const;

export const CODE_MODE_TOOL_NAMES = new Set<string>(CODE_MODE_TOOLS.map((t) => t.name));

export async function handleCodeModeTool(
  name: string,
  args: Record<string, any> | undefined,
  client: QawireApiClient
) {
  if (name === 'qawire_sdk_docs') {
    const docs = getSdkDocs(typeof args?.namespace === 'string' ? args.namespace : undefined);
    return {
      content: [{ type: 'text', text: docs }],
    };
  }

  if (name === 'qawire_execute_readonly' || name === 'qawire_execute') {
    const code = String(args?.code ?? '');
    if (!code.trim()) {
      return {
        isError: true,
        content: [{ type: 'text', text: `${name} requires a non-empty \`code\` string.` }],
      };
    }

    const mode = name === 'qawire_execute_readonly' ? 'readonly' : 'readwrite';
    const res = await executeInQuickJSSandbox(client, {
      code,
      mode,
      timeoutMs: typeof args?.timeoutMs === 'number' ? args.timeoutMs : undefined,
      maxCalls: typeof args?.maxCalls === 'number' ? args.maxCalls : undefined,
    });

    return {
      isError: !res.ok,
      content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
    };
  }

  throw new Error(`Unknown Code Mode tool: ${name}`);
}
