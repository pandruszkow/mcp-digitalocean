import { z } from "zod";
import { path } from "../do-api.js";
import { ToolError } from "../errors.js";
import { assertAllPermitted, hasPermittedPrefix } from "../policy.js";
import { assertNoProtectedDropletsWithTag, requireDroplet } from "../guards.js";
import * as s from "../schemas.js";
import { defineTool, type ToolContext } from "./types.js";

// A firewall is not a taggable resource in DigitalOcean: its `tags` and `droplet_ids` choose the Droplets it applies
// to (DigitalOcean's docs: its rules apply to every Droplet with one of its tags, including Droplets tagged later).
// Any change to a firewall changes the network exposure of everything it applies to, so one invariant covers every
// operation below:
//   everything the firewall applies to, before AND after the change, must be permitted (and not protected);
//   a firewall that applies to nothing can only be yours by name, i.e. a permitted name prefix.
// The firewall's own name never lets it reach a Droplet that isn't permitted.

// DigitalOcean's documented limits per firewall.
const MAX_DROPLETS = 10;
const MAX_TAGS = 5;
const MAX_RULES = 50;
// Verifying a firewall someone else built: bounded, and above DigitalOcean's own limit.
const MAX_VERIFY = 50;

const firewallId = s.uuid("Firewall ID (UUID)");
const dropletIds = z.array(s.intId("Droplet ID")).min(1).max(MAX_DROPLETS);
const selectorTags = z.array(s.tagName).min(1).max(MAX_TAGS);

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
const ruleLists = {
  inbound_rules: z.array(inboundRule).max(MAX_RULES).optional(),
  outbound_rules: z.array(outboundRule).max(MAX_RULES).optional(),
};
const hasRules = (a: { inbound_rules?: unknown[]; outbound_rules?: unknown[] }) => (a.inbound_rules?.length ?? 0) + (a.outbound_rules?.length ?? 0) > 0;
const ruleBody = (a: { inbound_rules?: unknown[]; outbound_rules?: unknown[] }) => ({
  ...(a.inbound_rules ? { inbound_rules: a.inbound_rules } : {}),
  ...(a.outbound_rules ? { outbound_rules: a.outbound_rules } : {}),
});

type Selection = { name: string; tags: string[]; droplet_ids: number[] };

async function getFirewall(ctx: ToolContext, id: string): Promise<Selection> {
  const resp = await ctx.api.get<{ firewall?: { name?: unknown; tags?: unknown; droplet_ids?: unknown } }>(path`/firewalls/${id}`);
  const fw = resp?.firewall;
  if (!fw || typeof fw !== "object") throw new ToolError(`Unexpected API response while checking Firewall ${id}`);
  return {
    name: typeof fw.name === "string" ? fw.name : "",
    tags: Array.isArray(fw.tags) ? (fw.tags as string[]) : [],
    droplet_ids: Array.isArray(fw.droplet_ids) ? (fw.droplet_ids as number[]) : [],
  };
}

/**
 * The invariant. `fw` is the firewall as it is or would be; `check` is the part of it that still needs verifying:
 * all of it by default, or only the additions when the rest was verified a moment ago.
 */
async function assertFirewallState(ctx: ToolContext, fw: Selection, desc: string, check: Pick<Selection, "tags" | "droplet_ids"> = fw): Promise<void> {
  if (fw.tags.length + fw.droplet_ids.length === 0 && !hasPermittedPrefix(fw.name, ctx.config)) {
    throw new ToolError(
      `Mutation rejected: ${desc} selects no Droplets by tag or ID, so its scope cannot be verified. Only a firewall whose name starts with a permitted prefix may apply to nothing.`,
    );
  }
  const ids = [...new Set(check.droplet_ids)];
  if (ids.length > MAX_VERIFY) throw new ToolError(`Mutation rejected: ${desc} selects more than ${MAX_VERIFY} Droplets by ID`);
  assertAllPermitted(check.tags, ctx.config.mutationAllowedTags, desc);
  for (const tag of new Set(check.tags)) await assertNoProtectedDropletsWithTag(ctx, tag, desc);
  for (const id of ids) await requireDroplet(ctx, id);
}

const INVARIANT =
  "Everything the firewall applies to, before and after the change, must be permitted: every tag it selects must be a permitted tag, " +
  "and every Droplet it selects must carry a permitted tag or have a permitted name prefix. A firewall that applies to nothing must have a permitted name prefix.";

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
    schema: z.strictObject({ id: firewallId }),
    run: ({ id }, ctx) => ctx.api.get(path`/firewalls/${id}`),
  }),

  defineTool({
    name: "create_firewall",
    description:
      "Create a firewall. In DigitalOcean a firewall applies to the Droplets selected by `tags` and `droplet_ids` (at most 5 tags and 10 Droplets). " +
      INVARIANT +
      " So you can create an empty firewall with a prefixed name and attach Droplets later. At least one rule is required.",
    schema: z
      .strictObject({
        name: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,254}$/, "letters, digits, '.' and '-' only"),
        ...ruleLists,
        tags: selectorTags.optional().describe("Apply to Droplets carrying these tags; each must be a permitted mutation tag"),
        droplet_ids: dropletIds.optional().describe("Apply to these Droplets; each must be permitted"),
      })
      .refine(hasRules, "at least one inbound or outbound rule is required"),
    async run(a, ctx) {
      await assertFirewallState(ctx, { name: a.name, tags: a.tags ?? [], droplet_ids: a.droplet_ids ?? [] }, "the new firewall");
      return ctx.api.post("/firewalls", {
        name: a.name,
        ...ruleBody(a),
        ...(a.tags ? { tags: a.tags } : {}),
        ...(a.droplet_ids ? { droplet_ids: a.droplet_ids } : {}),
      });
    },
  }),

  defineTool({
    name: "delete_firewall",
    description: "Delete a firewall. " + INVARIANT,
    schema: z.strictObject({ id: firewallId }),
    async run({ id }, ctx) {
      await assertFirewallState(ctx, await getFirewall(ctx, id), `Firewall ${id}`);
      await ctx.api.delete(path`/firewalls/${id}`);
      return { deleted: true, id };
    },
  }),

  defineTool({
    name: "add_firewall_rules",
    description: "Add inbound and/or outbound rules to a firewall. " + INVARIANT,
    schema: z.strictObject({ id: firewallId, ...ruleLists }).refine(hasRules, "give at least one inbound or outbound rule"),
    async run(a, ctx) {
      await assertFirewallState(ctx, await getFirewall(ctx, a.id), `Firewall ${a.id}`);
      await ctx.api.post(path`/firewalls/${a.id}/rules`, ruleBody(a));
      return { id: a.id, added: { inbound_rules: a.inbound_rules?.length ?? 0, outbound_rules: a.outbound_rules?.length ?? 0 } };
    },
  }),

  defineTool({
    name: "remove_firewall_rules",
    description: "Remove inbound and/or outbound rules from a firewall. Each rule must match an existing rule exactly. " + INVARIANT,
    schema: z.strictObject({ id: firewallId, ...ruleLists }).refine(hasRules, "give at least one inbound or outbound rule"),
    async run(a, ctx) {
      await assertFirewallState(ctx, await getFirewall(ctx, a.id), `Firewall ${a.id}`);
      await ctx.api.delete(path`/firewalls/${a.id}/rules`, ruleBody(a));
      return { id: a.id, removed: { inbound_rules: a.inbound_rules?.length ?? 0, outbound_rules: a.outbound_rules?.length ?? 0 } };
    },
  }),

  defineTool({
    name: "add_firewall_targets",
    description: "Apply a firewall to more Droplets, by ID and/or by tag. " + INVARIANT,
    schema: z
      .strictObject({ id: firewallId, droplet_ids: dropletIds.optional(), tags: selectorTags.optional() })
      .refine(a => (a.droplet_ids?.length ?? 0) + (a.tags?.length ?? 0) > 0, "give droplet_ids and/or tags"),
    async run(a, ctx) {
      const before = await getFirewall(ctx, a.id);
      await assertFirewallState(ctx, before, `Firewall ${a.id}`);
      const newIds = (a.droplet_ids ?? []).filter(d => !before.droplet_ids.includes(d));
      const newTags = (a.tags ?? []).filter(t => !before.tags.includes(t));
      const after = { name: before.name, droplet_ids: [...before.droplet_ids, ...newIds], tags: [...before.tags, ...newTags] };
      await assertFirewallState(ctx, after, `Firewall ${a.id} after this change`, { droplet_ids: newIds, tags: newTags });
      if (a.droplet_ids) await ctx.api.post(path`/firewalls/${a.id}/droplets`, { droplet_ids: a.droplet_ids });
      if (a.tags) {
        try {
          await ctx.api.post(path`/firewalls/${a.id}/tags`, { tags: a.tags });
        } catch (e) {
          if (a.droplet_ids && e instanceof ToolError) throw new ToolError(`The Droplets were added, but adding the tags then failed: ${e.message}`);
          throw e;
        }
      }
      return { id: a.id, added: { droplet_ids: a.droplet_ids ?? [], tags: a.tags ?? [] } };
    },
  }),

  defineTool({
    name: "remove_firewall_targets",
    description: "Stop applying a firewall to some Droplets, by ID and/or by tag. " + INVARIANT,
    schema: z
      .strictObject({ id: firewallId, droplet_ids: dropletIds.optional(), tags: selectorTags.optional() })
      .refine(a => (a.droplet_ids?.length ?? 0) + (a.tags?.length ?? 0) > 0, "give droplet_ids and/or tags"),
    async run(a, ctx) {
      const before = await getFirewall(ctx, a.id);
      await assertFirewallState(ctx, before, `Firewall ${a.id}`);
      const after = {
        name: before.name,
        droplet_ids: before.droplet_ids.filter(d => !(a.droplet_ids ?? []).includes(d)),
        tags: before.tags.filter(t => !(a.tags ?? []).includes(t)),
      };
      // Removing can only shrink what was just verified; the one thing left to check is that it still applies to something, or is ours by name.
      await assertFirewallState(ctx, after, `Firewall ${a.id} after this change`, { droplet_ids: [], tags: [] });
      if (a.droplet_ids) await ctx.api.delete(path`/firewalls/${a.id}/droplets`, { droplet_ids: a.droplet_ids });
      if (a.tags) {
        try {
          await ctx.api.delete(path`/firewalls/${a.id}/tags`, { tags: a.tags });
        } catch (e) {
          if (a.droplet_ids && e instanceof ToolError) throw new ToolError(`The Droplets were removed, but removing the tags then failed: ${e.message}`);
          throw e;
        }
      }
      return { id: a.id, removed: { droplet_ids: a.droplet_ids ?? [], tags: a.tags ?? [] } };
    },
  }),
];
