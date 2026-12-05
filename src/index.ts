#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { loadConfig } from "./config.js";
import { DoApi } from "./do-api.js";
import { allTools, dispatch } from "./tools/index.js";

const config = loadConfig();
const api = new DoApi(config.token);
const ctx = { api, config };

const server = new Server(
  { name: "mcp-digitalocean", version: "0.1.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: allTools }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  // Cast needed: SDK 1.12+ unions CallToolResult with a task-based variant that has
  // `task` as a required field; our result satisfies the CallToolResult branch at runtime.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return dispatch(name, (args ?? {}) as Record<string, unknown>, ctx) as any;
});

const transport = new StdioServerTransport();
await server.connect(transport);
