import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";

// VPCs have no tag support in DO, so mutations are not exposed.

export const tools: Tool[] = [
  {
    name: "list_vpcs",
    description: "List all VPCs in the account",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_vpc",
    description: "Get details for a specific VPC",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "VPC ID (UUID)" },
      },
      required: ["id"],
    },
  },
  {
    name: "list_vpc_members",
    description: "List resources that are members of a VPC",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "VPC ID (UUID)" },
        resource_type: { type: "string", description: "Filter by resource type, e.g. droplet, kubernetes, load_balancer" },
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
      required: ["id"],
    },
  },
];

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_vpcs":
        return ok(await ctx.api.get("/vpcs", {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        }));

      case "get_vpc":
        return ok(await ctx.api.get(`/vpcs/${args.id}`));

      case "list_vpc_members": {
        const params: Record<string, string | number> = {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        };
        if (args.resource_type) params.resource_type = args.resource_type as string;
        return ok(await ctx.api.get(`/vpcs/${args.id}/members`, params));
      }

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
