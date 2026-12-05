import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";
import { validateCreateTags, assertMutationAllowed } from "../tag-guard.js";

export const tools: Tool[] = [
  {
    name: "list_droplets",
    description: "List all Droplets in the account",
    inputSchema: {
      type: "object",
      properties: {
        tag_name: { type: "string", description: "Filter by tag" },
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_droplet",
    description: "Get details for a specific Droplet by ID",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", description: "Droplet ID" },
      },
      required: ["id"],
    },
  },
  {
    name: "create_droplet",
    description: "Create a new Droplet. The tags array must include at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Droplet hostname" },
        region: { type: "string", description: "Region slug, e.g. nyc3" },
        size: { type: "string", description: "Size slug, e.g. s-1vcpu-1gb" },
        image: { type: ["string", "integer"], description: "Image slug or ID" },
        tags: { type: "array", items: { type: "string" }, description: "Tags — must include at least one permitted mutation tag" },
        ssh_keys: { type: "array", items: { type: ["string", "integer"] }, description: "SSH key IDs or fingerprints" },
        backups: { type: "boolean", default: false },
        ipv6: { type: "boolean", default: false },
        monitoring: { type: "boolean", default: false },
        user_data: { type: "string", description: "Cloud-init user data" },
        vpc_uuid: { type: "string", description: "VPC UUID to place the Droplet in" },
      },
      required: ["name", "region", "size", "image", "tags"],
    },
  },
  {
    name: "delete_droplet",
    description: "Delete a Droplet. The Droplet must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", description: "Droplet ID" },
      },
      required: ["id"],
    },
  },
  {
    name: "reboot_droplet",
    description: "Reboot a Droplet. The Droplet must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", description: "Droplet ID" },
      },
      required: ["id"],
    },
  },
  {
    name: "power_on_droplet",
    description: "Power on a Droplet. The Droplet must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", description: "Droplet ID" },
      },
      required: ["id"],
    },
  },
  {
    name: "power_off_droplet",
    description: "Power off a Droplet (hard shutdown). The Droplet must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", description: "Droplet ID" },
      },
      required: ["id"],
    },
  },
  {
    name: "shutdown_droplet",
    description: "Gracefully shut down a Droplet. The Droplet must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "integer", description: "Droplet ID" },
      },
      required: ["id"],
    },
  },
];

type DropletResp = { droplet: { tags: string[] } };

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_droplets": {
        const params: Record<string, string | number> = {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        };
        if (args.tag_name) params.tag_name = args.tag_name as string;
        return ok(await ctx.api.get("/droplets", params));
      }

      case "get_droplet":
        return ok(await ctx.api.get(`/droplets/${args.id}`));

      case "create_droplet":
        validateCreateTags(args.tags as string[], ctx.config.mutationAllowedTags);
        return ok(await ctx.api.post("/droplets", args));

      case "delete_droplet": {
        const { droplet } = await ctx.api.get<DropletResp>(`/droplets/${args.id}`);
        assertMutationAllowed(droplet.tags, ctx.config.mutationAllowedTags, `Droplet ${args.id}`);
        await ctx.api.delete(`/droplets/${args.id}`);
        return ok({ deleted: true, id: args.id });
      }

      case "reboot_droplet":
      case "power_on_droplet":
      case "power_off_droplet":
      case "shutdown_droplet": {
        const { droplet } = await ctx.api.get<DropletResp>(`/droplets/${args.id}`);
        assertMutationAllowed(droplet.tags, ctx.config.mutationAllowedTags, `Droplet ${args.id}`);
        const actionType = {
          reboot_droplet: "reboot",
          power_on_droplet: "power_on",
          power_off_droplet: "power_off",
          shutdown_droplet: "shutdown",
        }[name]!;
        return ok(await ctx.api.post(`/droplets/${args.id}/actions`, { type: actionType }));
      }

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
