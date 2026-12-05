import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";

// Reserved IPs have no tag support in DO, so mutations are not exposed.

export const tools: Tool[] = [
  {
    name: "list_reserved_ips",
    description: "List all reserved (floating) IPs",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_reserved_ip",
    description: "Get details for a specific reserved IP",
    inputSchema: {
      type: "object",
      properties: {
        ip: { type: "string", description: "The reserved IP address" },
      },
      required: ["ip"],
    },
  },
];

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_reserved_ips":
        return ok(await ctx.api.get("/reserved_ips", {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        }));

      case "get_reserved_ip":
        return ok(await ctx.api.get(`/reserved_ips/${args.ip}`));

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
