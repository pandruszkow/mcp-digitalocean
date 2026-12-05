#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { loadConfig } from "./config.js";
import { DoApi } from "./do-api.js";
import { allTools, dispatch } from "./tools/index.js";

let config;
try {
  config = loadConfig();
} catch (e) {
  console.error(`mcp-digitalocean: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
if (!config.vpcUuid) {
  console.error("mcp-digitalocean: warning: DO_VPC_UUID is not set; new Droplets go into the region's default VPC, which may be shared with other workloads.");
}
const ctx = { api: new DoApi(config.token), config };

const server = new Server(
  { name: "mcp-digitalocean", version: "0.2.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: allTools }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  // Cast needed: SDK 1.12+ unions CallToolResult with a task-based variant that has
  // `task` as a required field; our result satisfies the CallToolResult branch at runtime.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return dispatch(name, args ?? {}, ctx) as any;
});

await server.connect(new StdioServerTransport());
