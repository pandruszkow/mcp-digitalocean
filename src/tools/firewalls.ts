import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";
import { validateCreateTags, assertMutationAllowed } from "../tag-guard.js";

export const tools: Tool[] = [
  {
    name: "list_firewalls",
    description: "List all firewalls",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_firewall",
    description: "Get details for a specific firewall",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Firewall ID (UUID)" },
      },
      required: ["id"],
    },
  },
  {
    name: "create_firewall",
    description: "Create a firewall. The tags array must include at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        inbound_rules: {
          type: "array",
          items: {
            type: "object",
            properties: {
              protocol: { type: "string", enum: ["tcp", "udp", "icmp"] },
              ports: { type: "string", description: "Port or range, e.g. '80' or '8000-9000'" },
              sources: { type: "object", description: "Source addresses, droplet IDs, or tags" },
            },
          },
        },
        outbound_rules: {
          type: "array",
          items: {
            type: "object",
            properties: {
              protocol: { type: "string", enum: ["tcp", "udp", "icmp"] },
              ports: { type: "string" },
              destinations: { type: "object" },
            },
          },
        },
        droplet_ids: { type: "array", items: { type: "integer" } },
        tags: { type: "array", items: { type: "string" }, description: "Must include at least one permitted mutation tag" },
      },
      required: ["name", "tags"],
    },
  },
  {
    name: "delete_firewall",
    description: "Delete a firewall. It must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Firewall ID (UUID)" },
      },
      required: ["id"],
    },
  },
];

type FirewallResp = { firewall: { tags: string[] } };

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_firewalls":
        return ok(await ctx.api.get("/firewalls", {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        }));

      case "get_firewall":
        return ok(await ctx.api.get(`/firewalls/${args.id}`));

      case "create_firewall":
        validateCreateTags(args.tags as string[], ctx.config.mutationAllowedTags);
        return ok(await ctx.api.post("/firewalls", args));

      case "delete_firewall": {
        const { firewall } = await ctx.api.get<FirewallResp>(`/firewalls/${args.id}`);
        assertMutationAllowed(firewall.tags ?? [], ctx.config.mutationAllowedTags, `Firewall ${args.id}`);
        await ctx.api.delete(`/firewalls/${args.id}`);
        return ok({ deleted: true, id: args.id });
      }

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
