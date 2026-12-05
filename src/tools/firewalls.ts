import { z } from "zod";
import { path } from "../do-api.js";
import { ToolError } from "../errors.js";
import { assertAllPermitted } from "../tag-guard.js";
import { requireDroplet } from "../guards.js";
import * as s from "../schemas.js";
import { defineTool, type ToolContext } from "./types.js";

// In DigitalOcean a firewall is NOT a taggable resource: its `tags` and `droplet_ids` select the Droplets it
// applies to. So "who does this firewall affect?" is the only meaningful gate, for create and for delete alike:
// it must select at least one thing, and everything it selects must be permitted.

const MAX_SELECTED_DROPLETS = 50;

const target = z
  .strictObject({
    addresses: z.array(s.addressOrCidr).max(100).optional(),
    droplet_ids: z.array(s.intId("Droplet ID")).max(100).optional(),
    tags: z.array(s.tagName).max(100).optional(),
  })
  .refine(t => (t.addresses?.length ?? 0) + (t.droplet_ids?.length ?? 0) + (t.tags?.length ?? 0) > 0, "must list at least one address, droplet_id or tag");

const ports = z
  .string()
  .regex(/^(?:\d{1,5}(?:-\d{1,5})?)$/, "a port, a range like 8000-9000, or '0' for all ports")
  .describe("Port, range (e.g. 8000-9000) or '0' for all ports");
const base = {
  protocol: z.enum(["tcp", "udp", "icmp"]),
  ports: ports.optional(),
  action: z.enum(["allow", "deny"]).optional(),
};
const inboundRule = z.strictObject({ ...base, sources: target });
const outboundRule = z.strictObject({ ...base, destinations: target });

async function assertSelectionPermitted(ctx: ToolContext, tags: readonly string[], dropletIds: readonly number[], desc: string) {
  if (tags.length + dropletIds.length === 0) {
    throw new ToolError(`Mutation rejected: ${desc} selects no Droplets by tag or ID, so its scope cannot be verified`);
  }
  if (dropletIds.length > MAX_SELECTED_DROPLETS) throw new ToolError(`Mutation rejected: ${desc} selects more than ${MAX_SELECTED_DROPLETS} Droplets by ID`);
  assertAllPermitted(tags, ctx.config.mutationAllowedTags, desc);
  for (const id of dropletIds) await requireDroplet(ctx, id);
}

export const tools = [
  defineTool({
    name: "list_firewalls",
    readOnly: true,
    description: "List all firewalls",
    schema: z.strictObject({ ...s.paging }),
    run: (a, ctx) => ctx.api.get("/firewalls", { page: a.page, per_page: a.per_page }),
  }),

  defineTool({
    name: "get_firewall",
    readOnly: true,
    description: "Get details for a specific firewall",
    schema: z.strictObject({ id: s.uuid("Firewall ID (UUID)") }),
    run: ({ id }, ctx) => ctx.api.get(path`/firewalls/${id}`),
  }),

  defineTool({
    name: "create_firewall",
    description:
      "Create a firewall. In DigitalOcean a firewall applies to the Droplets selected by `tags` and `droplet_ids`, so it may only select " +
      "permitted tags and Droplets that themselves carry a permitted tag. At least one selector and at least one rule are required.",
    schema: z
      .strictObject({
        name: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,254}$/, "letters, digits, '.' and '-' only"),
        inbound_rules: z.array(inboundRule).max(50).optional(),
        outbound_rules: z.array(outboundRule).max(50).optional(),
        tags: z.array(s.tagName).max(20).optional().describe("Apply to Droplets carrying these tags; each must be a permitted mutation tag"),
        droplet_ids: z.array(s.intId("Droplet ID")).max(MAX_SELECTED_DROPLETS).optional().describe("Apply to these Droplets; each must carry a permitted tag"),
      })
      .refine(a => (a.inbound_rules?.length ?? 0) + (a.outbound_rules?.length ?? 0) > 0, "at least one inbound or outbound rule is required"),
    async run(a, ctx) {
      await assertSelectionPermitted(ctx, a.tags ?? [], a.droplet_ids ?? [], "the new firewall");
      return ctx.api.post("/firewalls", {
        name: a.name,
        ...(a.inbound_rules ? { inbound_rules: a.inbound_rules } : {}),
        ...(a.outbound_rules ? { outbound_rules: a.outbound_rules } : {}),
        ...(a.tags ? { tags: a.tags } : {}),
        ...(a.droplet_ids ? { droplet_ids: a.droplet_ids } : {}),
      });
    },
  }),

  defineTool({
    name: "delete_firewall",
    description: "Delete a firewall. Every tag and Droplet it applies to must be permitted, otherwise deleting it would expose resources outside the sandbox.",
    schema: z.strictObject({ id: s.uuid("Firewall ID (UUID)") }),
    async run({ id }, ctx) {
      const resp = (await ctx.api.get<{ firewall?: { tags?: string[] | null; droplet_ids?: number[] | null } }>(path`/firewalls/${id}`)).firewall;
      if (!resp || typeof resp !== "object") throw new ToolError(`Unexpected API response while checking Firewall ${id}`);
      await assertSelectionPermitted(ctx, resp.tags ?? [], resp.droplet_ids ?? [], `Firewall ${id}`);
      await ctx.api.delete(path`/firewalls/${id}`);
      return { deleted: true, id };
    },
  }),
];
