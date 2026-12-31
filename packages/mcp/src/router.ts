import type { QawireApiClient } from '@qawire/sdk';
import { QAWIRE_TOOLS } from './tools.js';
import { handleFullTool } from './full-handler.js';
import { CODE_MODE_TOOLS, CODE_MODE_TOOL_NAMES, handleCodeModeTool } from './code-mode/tools-code-mode.js';
import { UNIFIED_DOMAIN_TOOLS, UNIFIED_DOMAIN_TOOL_NAMES, handleUnifiedDomainTool } from './unified-tools.js';

export type QawireMcpMode = 'full' | 'unified' | 'code';

export function resolveMcpMode(raw?: string): QawireMcpMode {
  const normalized = String(raw ?? process.env.QAWIRE_MCP_MODE ?? 'full')
    .trim()
    .toLowerCase();
  if (normalized === 'full' || normalized === 'unified' || normalized === 'code') {
    return normalized;
  }
  console.error(`[QawireMCP] Invalid QAWIRE_MCP_MODE="${raw}", falling back to "full".`);
  return 'full';
}

export function getToolsForMode(mode: QawireMcpMode): readonly any[] {
  if (mode === 'code') return CODE_MODE_TOOLS;
  if (mode === 'unified') return [...UNIFIED_DOMAIN_TOOLS, ...CODE_MODE_TOOLS];
  return QAWIRE_TOOLS;
}

export async function dispatchToolCall(
  name: string,
  args: Record<string, any> = {},
  client: QawireApiClient,
  mode: QawireMcpMode = resolveMcpMode()
) {
  try {
    if (CODE_MODE_TOOL_NAMES.has(name)) {
      if (mode === 'full') {
        throw new Error(`Tool "${name}" is only available in QAWIRE_MCP_MODE=unified or code.`);
      }
      return await handleCodeModeTool(name, args, client);
    }

    if (UNIFIED_DOMAIN_TOOL_NAMES.has(name)) {
      if (mode !== 'unified') {
        throw new Error(`Unified tool "${name}" is only available in QAWIRE_MCP_MODE=unified.`);
      }
      return await handleUnifiedDomainTool(name, args, client);
    }

    return await handleFullTool(name, args, client);
  } catch (err: any) {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `Error executing ${name}: ${err?.message || String(err)}`,
        },
      ],
    };
  }
}
