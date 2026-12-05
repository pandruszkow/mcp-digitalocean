import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { ok, err, type ToolContext, type ToolResult } from "./types.js";

// Domains and DNS records have no tag support in DO, so mutations are not exposed.

export const tools: Tool[] = [
  {
    name: "list_domains",
    description: "List all domains managed in the account",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
    },
  },
  {
    name: "get_domain",
    description: "Get details for a specific domain",
    inputSchema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Domain name, e.g. example.com" },
      },
      required: ["name"],
    },
  },
  {
    name: "list_domain_records",
    description: "List DNS records for a domain",
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Domain name, e.g. example.com" },
        type: { type: "string", description: "Filter by record type, e.g. A, AAAA, CNAME, MX, TXT" },
        page: { type: "integer", default: 1 },
        per_page: { type: "integer", default: 50, maximum: 200 },
      },
      required: ["domain"],
    },
  },
  {
    name: "get_domain_record",
    description: "Get a specific DNS record",
    inputSchema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "Domain name" },
        record_id: { type: "integer", description: "DNS record ID" },
      },
      required: ["domain", "record_id"],
    },
  },
];

export async function handle(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult | null> {
  try {
    switch (name) {
      case "list_domains":
        return ok(await ctx.api.get("/domains", {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        }));

      case "get_domain":
        return ok(await ctx.api.get(`/domains/${args.name}`));

      case "list_domain_records": {
        const params: Record<string, string | number> = {
          page: (args.page as number) ?? 1,
          per_page: (args.per_page as number) ?? 50,
        };
        if (args.type) params.type = args.type as string;
        return ok(await ctx.api.get(`/domains/${args.domain}/records`, params));
      }

      case "get_domain_record":
        return ok(await ctx.api.get(`/domains/${args.domain}/records/${args.record_id}`));

      default:
        return null;
    }
  } catch (e) {
    return err(String(e));
  }
}
