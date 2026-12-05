import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";
import { validateCreateTags, assertMutationAllowed } from "../tag-guard.js";

export const tools: Tool[] = [
  {
    name: "list_load_balancers",
    description: "List all load balancers",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_load_balancer",
    description: "Get details for a specific load balancer",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Load balancer ID (UUID)" },
      },
      required: ["id"],
    },
  },
  {
    name: "create_load_balancer",
    description: "Create a load balancer. The tags array must include at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        region: { type: "string", description: "Region slug" },
        forwarding_rules: {
          type: "array",
          items: {
            type: "object",
            properties: {
              entry_protocol: { type: "string", enum: ["http", "https", "http2", "tcp"] },
              entry_port: { type: "integer" },
              target_protocol: { type: "string", enum: ["http", "https", "http2", "tcp"] },
              target_port: { type: "integer" },
            },
          },
          description: "Forwarding rules",
        },
        tags: { type: "array", items: { type: "string" }, description: "Must include at least one permitted mutation tag" },
        droplet_ids: { type: "array", items: { type: "integer" }, description: "Droplet IDs to attach" },
        vpc_uuid: { type: "string" },
        algorithm: { type: "string", enum: ["round_robin", "least_connections"] },
      },
      required: ["name", "region", "forwarding_rules", "tags"],
    },
  },
  {
    name: "delete_load_balancer",
    description: "Delete a load balancer. It must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Load balancer ID (UUID)" },
      },
      required: ["id"],
    },
  },
];

type LBResp = { load_balancer: { tag: string; tags?: string[] } };

function lbTags(lb: { tag: string; tags?: string[] }): string[] {
  // LBs expose a single `tag` for Droplet membership and an optional `tags` array
  const all = lb.tags ? [...lb.tags] : [];
  if (lb.tag) all.push(lb.tag);
  return all;
}

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_load_balancers":
        return ok(await ctx.api.get("/load_balancers", {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        }));

      case "get_load_balancer":
        return ok(await ctx.api.get(`/load_balancers/${args.id}`));

      case "create_load_balancer":
        validateCreateTags(args.tags as string[], ctx.config.mutationAllowedTags);
        return ok(await ctx.api.post("/load_balancers", args));

      case "delete_load_balancer": {
        const { load_balancer } = await ctx.api.get<LBResp>(`/load_balancers/${args.id}`);
        assertMutationAllowed(lbTags(load_balancer), ctx.config.mutationAllowedTags, `Load balancer ${args.id}`);
        await ctx.api.delete(`/load_balancers/${args.id}`);
        return ok({ deleted: true, id: args.id });
      }

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
