import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { QawireApiClient } from '@qawire/sdk';
import { dispatchToolCall, getToolsForMode, resolveMcpMode } from './router.js';

const client = new QawireApiClient();
const mcpMode = resolveMcpMode();

const QAWIRE_MCP_INSTRUCTIONS = `Qawire is an autonomous API Quality & Security Testing Platform with 47 Agent-Native Zero-LLM tools (active mode: ${mcpMode}).
Qawire MCP NEVER makes hidden external LLM/AI API calls — YOU (the calling AI Agent) are the intelligence layer with direct access to the codebase, DTOs, and domain rules.

Modes (QAWIRE_MCP_MODE):
- full (default): 47 individual tools for maximum compatibility.
- unified: 14 tools (11 strictly cohesive domain tools + 3 QuickJS-WASM Code Mode tools).
- code: 3 Code Mode tools (qawire_sdk_docs, qawire_execute_readonly, qawire_execute) for single-turn loops, polling & try/finally cleanup.`;

const server = new Server(
  {
    name: 'qawire-mcp',
    version: '1.2.0',
  },
  {
    capabilities: {
      tools: {},
    },
    instructions: QAWIRE_MCP_INSTRUCTIONS,
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [...getToolsForMode(mcpMode)],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  return dispatchToolCall(name, args as Record<string, any>, client, mcpMode);
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`🔱 Qawire MCP Server running on stdio (mode=${mcpMode})`);
}

main().catch((err) => {
  console.error('Fatal Qawire MCP Server error:', err);
  process.exit(1);
});
