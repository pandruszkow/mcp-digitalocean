#!/usr/bin/env node
import { parseArgs } from "node:util";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { loadConfig, parseToken } from "./config.js";
import { DoApi } from "./do-api.js";
import { dispatch, toolsFor } from "./tools/index.js";

const USAGE = `Usage: mcp-digitalocean [--read-only]

  --read-only   Do not list or run any tool that changes anything (same as DO_MCP_READ_ONLY=true).

Environment: DO_MCP_API_TOKEN, DO_MCP_MUTATION_TAGS (not needed with --read-only), DO_MCP_VPC_UUID, DO_MCP_ALLOW_USER_DATA, DO_MCP_READ_ONLY.
`;

let args;
try {
  args = parseArgs({ options: { "read-only": { type: "boolean" }, help: { type: "boolean", short: "h" } }, strict: true }).values;
} catch (e) {
  console.error(`mcp-digitalocean: ${e instanceof Error ? e.message : String(e)}\n\n${USAGE}`);
  process.exit(1);
}
if (args.help) {
  console.error(USAGE);
  process.exit(0);
}

let config, token;
try {
  config = loadConfig(args["read-only"] ? { ...process.env, DO_MCP_READ_ONLY: "true" } : process.env);
  token = parseToken(process.env.DO_MCP_API_TOKEN);
} catch (e) {
  console.error(`mcp-digitalocean: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
if (config.readOnly) {
  console.error("mcp-digitalocean: read-only mode: write tools are not exposed.");
} else if (!config.vpcUuid) {
  console.error("mcp-digitalocean: warning: DO_MCP_VPC_UUID is not set; new Droplets go into the region's default VPC, which may be shared with other workloads.");
}
const ctx = { api: new DoApi(token), config, readOnly: config.readOnly };

const server = new Server(
  { name: "mcp-digitalocean", version: "0.3.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolsFor(ctx.readOnly) }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: toolArgs } = request.params;
  // Cast needed: SDK 1.12+ unions CallToolResult with a task-based variant that has
  // `task` as a required field; our result satisfies the CallToolResult branch at runtime.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return dispatch(name, toolArgs ?? {}, ctx) as any;
});

await server.connect(new StdioServerTransport());
