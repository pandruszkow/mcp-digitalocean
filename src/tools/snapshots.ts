import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";
import { assertMutationAllowed } from "../tag-guard.js";

export const tools: Tool[] = [
  {
    name: "list_snapshots",
    description: "List all snapshots. Optionally filter by resource type.",
    inputSchema: {
      type: "object",
      properties: {
        resource_type: { type: "string", enum: ["droplet", "volume"], description: "Filter by snapshot source type" },
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_snapshot",
    description: "Get details for a specific snapshot",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Snapshot ID" },
      },
      required: ["id"],
    },
  },
  {
    name: "delete_snapshot",
    description: "Delete a snapshot. The snapshot must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Snapshot ID" },
      },
      required: ["id"],
    },
  },
];

type SnapshotResp = { snapshot: { tags: string[] } };

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_snapshots": {
        const params: Record<string, string | number> = {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        };
        if (args.resource_type) params.resource_type = args.resource_type as string;
        return ok(await ctx.api.get("/snapshots", params));
      }

      case "get_snapshot":
        return ok(await ctx.api.get(`/snapshots/${args.id}`));

      case "delete_snapshot": {
        const { snapshot } = await ctx.api.get<SnapshotResp>(`/snapshots/${args.id}`);
        assertMutationAllowed(snapshot.tags ?? [], ctx.config.mutationAllowedTags, `Snapshot ${args.id}`);
        await ctx.api.delete(`/snapshots/${args.id}`);
        return ok({ deleted: true, id: args.id });
      }

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
