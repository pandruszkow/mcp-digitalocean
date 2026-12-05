import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";

// Projects themselves have no `tags` field in DO, so mutations are not exposed.

export const tools: Tool[] = [
  {
    name: "list_projects",
    description: "List all projects in the account",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_project",
    description: "Get details for a specific project",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Project ID (UUID), or 'default' for the default project" },
      },
      required: ["id"],
    },
  },
  {
    name: "list_project_resources",
    description: "List resources assigned to a project",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Project ID (UUID), or 'default'" },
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
      case "list_projects":
        return ok(await ctx.api.get("/projects", {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        }));

      case "get_project":
        return ok(await ctx.api.get(
          args.id === "default" ? "/projects/default" : `/projects/${args.id}`
        ));

      case "list_project_resources": {
        const path = args.id === "default" ? "/projects/default/resources" : `/projects/${args.id}/resources`;
        return ok(await ctx.api.get(path, {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        }));
      }

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
