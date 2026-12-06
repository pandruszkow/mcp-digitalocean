// Fetch-then-check helpers. A mutation may only proceed once EVERY resource it touches has been fetched and
// found to be permitted (a permitted tag, or a name with a permitted prefix). Missing/unexpected response shapes fail closed.
import { path } from "./do-api.js";
import { ToolError } from "./errors.js";
import { assertMayMutate, protectedTagOf } from "./policy.js";
import type { ToolContext } from "./tools/types.js";

type Tagged = { tags?: string[] | null; name?: unknown };

function unwrap<T extends Tagged>(resp: unknown, key: string, desc: string): T {
  const inner = (resp as Record<string, unknown> | null | undefined)?.[key];
  if (inner === null || typeof inner !== "object") throw new ToolError(`Unexpected API response while checking ${desc}`);
  return inner as T;
}

export async function requireDroplet(ctx: ToolContext, id: number): Promise<void> {
  const resp = await ctx.api.get(path`/droplets/${id}`);
  assertMayMutate(unwrap(resp, "droplet", `Droplet ${id}`), ctx.config, `Droplet ${id}`);
}

export async function requireVolume(ctx: ToolContext, id: string): Promise<{ region?: string }> {
  const resp = await ctx.api.get(path`/volumes/${id}`);
  const volume = unwrap<Tagged & { region?: { slug?: string } }>(resp, "volume", `Volume ${id}`);
  assertMayMutate(volume, ctx.config, `Volume ${id}`);
  return { region: typeof volume.region?.slug === "string" ? volume.region.slug : undefined };
}

export async function requireSnapshot(ctx: ToolContext, id: string): Promise<void> {
  const resp = await ctx.api.get(path`/snapshots/${id}`);
  assertMayMutate(unwrap(resp, "snapshot", `Snapshot ${id}`), ctx.config, `Snapshot ${id}`);
}

/**
 * A firewall applied by tag reaches every Droplet carrying that tag, now and later. If any of them is protected, the
 * firewall must not be touched. Only runs when protected tags are configured; fails closed past MAX_PAGES.
 */
const PAGE = 200;
const MAX_PAGES = 20;
export async function assertNoProtectedDropletsWithTag(ctx: ToolContext, tag: string, desc: string): Promise<void> {
  if (ctx.config.protectedTags.length === 0) return;
  for (let page = 1; page <= MAX_PAGES; page++) {
    const resp = await ctx.api.get<{ droplets?: Array<{ id?: unknown; tags?: string[] | null }> }>("/droplets", { tag_name: tag, page, per_page: PAGE });
    const droplets = resp?.droplets;
    if (!Array.isArray(droplets)) throw new ToolError(`Unexpected API response while listing Droplets tagged ${tag}`);
    for (const d of droplets) {
      const prot = protectedTagOf(d.tags, ctx.config);
      if (prot !== undefined) throw new ToolError(`Mutation rejected: ${desc} would reach Droplet ${String(d.id)} through the tag "${tag}", and that Droplet is protected by the tag "${prot}"`);
    }
    if (droplets.length < PAGE) return;
  }
  throw new ToolError(`Mutation rejected: too many Droplets carry the tag "${tag}" to check them all for protected tags`);
}

export async function requireImage(ctx: ToolContext, id: number): Promise<void> {
  const resp = await ctx.api.get(path`/images/${id}`);
  assertMayMutate(unwrap(resp, "image", `Image ${id}`), ctx.config, `Image ${id}`);
}
