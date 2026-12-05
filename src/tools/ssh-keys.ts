import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";

// SSH keys have no tag support in DO, so mutations are not exposed.

export const tools: Tool[] = [
  {
    name: "list_ssh_keys",
    description: "List all SSH keys on the account",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_ssh_key",
    description: "Get details for a specific SSH key",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: ["integer", "string"], description: "SSH key ID or fingerprint" },
      },
      required: ["id"],
    },
  },
];

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_ssh_keys":
        return ok(await ctx.api.get("/account/keys", {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        }));

      case "get_ssh_key":
        return ok(await ctx.api.get(`/account/keys/${args.id}`));

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
