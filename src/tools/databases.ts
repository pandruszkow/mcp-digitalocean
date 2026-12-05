import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";
import { validateCreateTags, assertMutationAllowed } from "../tag-guard.js";
import { sanitize } from "../sanitize.js";

export const tools: Tool[] = [
  {
    name: "list_databases",
    description: "List all managed database clusters. Credentials are redacted from responses.",
    inputSchema: {
      type: "object",
      properties: {
        engine: { type: "string", enum: ["pg", "mysql", "redis", "mongodb", "kafka", "opensearch"], description: "Filter by engine" },
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_database",
    description: "Get details for a managed database cluster. Credentials are redacted.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Database cluster ID (UUID)" },
      },
      required: ["id"],
    },
  },
  {
    name: "list_database_users",
    description: "List users for a database cluster. Passwords are redacted.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Database cluster ID (UUID)" },
      },
      required: ["id"],
    },
  },
  {
    name: "list_databases_in_cluster",
    description: "List logical databases within a database cluster",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Database cluster ID (UUID)" },
      },
      required: ["id"],
    },
  },
  {
    name: "create_database",
    description: "Create a managed database cluster. The tags array must include at least one permitted mutation tag. Credentials are redacted in the response.",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string" },
        engine: { type: "string", enum: ["pg", "mysql", "redis", "mongodb", "kafka", "opensearch"] },
        version: { type: "string", description: "Engine version, e.g. '16' for PostgreSQL 16" },
        region: { type: "string", description: "Region slug" },
        size: { type: "string", description: "Size slug, e.g. db-s-1vcpu-1gb" },
        num_nodes: { type: "integer", description: "1 (single), 2 (primary+standby), or 3+ (cluster)" },
        tags: { type: "array", items: { type: "string" }, description: "Must include at least one permitted mutation tag" },
        vpc_uuid: { type: "string" },
      },
      required: ["name", "engine", "version", "region", "size", "num_nodes", "tags"],
    },
  },
  {
    name: "delete_database",
    description: "Delete a managed database cluster. It must carry at least one permitted mutation tag.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Database cluster ID (UUID)" },
      },
      required: ["id"],
    },
  },
];

type DbResp = { database: { tags: string[] } };

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_databases": {
        const params: Record<string, string | number> = {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        };
        if (args.engine) params.engine = args.engine as string;
        return ok(sanitize(await ctx.api.get("/databases", params)));
      }

      case "get_database":
        return ok(sanitize(await ctx.api.get(`/databases/${args.id}`)));

      case "list_database_users":
        return ok(sanitize(await ctx.api.get(`/databases/${args.id}/users`)));

      case "list_databases_in_cluster":
        return ok(await ctx.api.get(`/databases/${args.id}/dbs`));

      case "create_database":
        validateCreateTags(args.tags as string[], ctx.config.mutationAllowedTags);
        return ok(sanitize(await ctx.api.post("/databases", args)));

      case "delete_database": {
        const { database } = await ctx.api.get<DbResp>(`/databases/${args.id}`);
        assertMutationAllowed(database.tags ?? [], ctx.config.mutationAllowedTags, `Database ${args.id}`);
        await ctx.api.delete(`/databases/${args.id}`);
        return ok({ deleted: true, id: args.id });
      }

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
