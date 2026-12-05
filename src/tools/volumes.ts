import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";
import { validateCreateTags, assertMutationAllowed } from "../tag-guard.js";

export const tools: Tool[] = [
  {
    name: "list_volumes",
    description: "List all block storage volumes",
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", description: "Filter by region slug" },
        name: { type: "string", description: "Filter by volume name" },
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_volume",
    description: "Get details for a specific block storage volume",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Volume ID (UUID)" },
      },
      required: ["id"],
    },
  },
  {
    name: "create_volume",
    description: "Create a block storage volume. The tags array must include at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        region: { type: "string", description: "Region slug" },
        size_gigabytes: { type: "integer", description: "Size in GiB" },
        tags: { type: "array", items: { type: "string" }, description: "Must include at least one permitted mutation tag" },
        description: { type: "string" },
        filesystem_type: { type: "string", enum: ["ext4", "xfs"] },
      },
      required: ["name", "region", "size_gigabytes", "tags"],
    },
  },
  {
    name: "delete_volume",
    description: "Delete a block storage volume. The volume must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Volume ID (UUID)" },
      },
      required: ["id"],
    },
  },
  {
    name: "attach_volume",
    description: "Attach a volume to a Droplet. The volume must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Volume ID (UUID)" },
        droplet_id: { type: "integer", description: "Droplet ID to attach to" },
        region: { type: "string", description: "Region slug" },
      },
      required: ["id", "droplet_id", "region"],
    },
  },
  {
    name: "detach_volume",
    description: "Detach a volume from a Droplet. The volume must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Volume ID (UUID)" },
        droplet_id: { type: "integer", description: "Droplet ID to detach from" },
        region: { type: "string", description: "Region slug" },
      },
      required: ["id", "droplet_id", "region"],
    },
  },
];

type VolumeResp = { volume: { tags: string[] } };

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_volumes": {
        const params: Record<string, string | number> = {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        };
        if (args.region) params.region = args.region as string;
        if (args.name) params.name = args.name as string;
        return ok(await ctx.api.get("/volumes", params));
      }

      case "get_volume":
        return ok(await ctx.api.get(`/volumes/${args.id}`));

      case "create_volume":
        validateCreateTags(args.tags as string[], ctx.config.mutationAllowedTags);
        return ok(await ctx.api.post("/volumes", args));

      case "delete_volume": {
        const { volume } = await ctx.api.get<VolumeResp>(`/volumes/${args.id}`);
        assertMutationAllowed(volume.tags, ctx.config.mutationAllowedTags, `Volume ${args.id}`);
        await ctx.api.delete(`/volumes/${args.id}`);
        return ok({ deleted: true, id: args.id });
      }

      case "attach_volume":
      case "detach_volume": {
        const { volume } = await ctx.api.get<VolumeResp>(`/volumes/${args.id}`);
        assertMutationAllowed(volume.tags, ctx.config.mutationAllowedTags, `Volume ${args.id}`);
        return ok(await ctx.api.post(`/volumes/${args.id}/actions`, {
          type: name === "attach_volume" ? "attach" : "detach",
          droplet_id: args.droplet_id,
          region: args.region,
        }));
      }

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
