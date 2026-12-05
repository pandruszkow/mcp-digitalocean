import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";

export const tools: Tool[] = [
  {
    name: "get_account",
    description: "Get information about the DigitalOcean account (email, status, droplet limit, etc.)",
    inputSchema: { type: "object", properties: {} },
  },
];

export async function handle(name: string, _args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  if (name !== "get_account") return null;
  try {
    const data = await ctx.api.get("/account");
    return ok(data);
  } catch (e) {
    return err(String(e));
  }
}
