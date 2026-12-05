// Fetch-then-check helpers. A mutation may only proceed once EVERY resource it touches has been fetched and
// found to carry a permitted tag. Missing/unexpected response shapes fail closed.
import { path } from "./do-api.js";
import { ToolError } from "./errors.js";
import { assertMutationAllowed } from "./tag-guard.js";
import type { ToolContext } from "./tools/types.js";

type Tagged = { tags?: string[] | null };

function unwrap<T extends Tagged>(resp: unknown, key: string, desc: string): T {
  const inner = (resp as Record<string, unknown> | null | undefined)?.[key];
  if (inner === null || typeof inner !== "object") throw new ToolError(`Unexpected API response while checking ${desc}`);
  return inner as T;
}

export async function requireDroplet(ctx: ToolContext, id: number): Promise<void> {
  const resp = await ctx.api.get(path`/droplets/${id}`);
  assertMutationAllowed(unwrap(resp, "droplet", `Droplet ${id}`).tags, ctx.config.mutationAllowedTags, `Droplet ${id}`);
}

export async function requireVolume(ctx: ToolContext, id: string): Promise<{ region?: string }> {
  const resp = await ctx.api.get(path`/volumes/${id}`);
  const volume = unwrap<Tagged & { region?: { slug?: string } }>(resp, "volume", `Volume ${id}`);
  assertMutationAllowed(volume.tags, ctx.config.mutationAllowedTags, `Volume ${id}`);
  return { region: typeof volume.region?.slug === "string" ? volume.region.slug : undefined };
}

export async function requireSnapshot(ctx: ToolContext, id: string): Promise<void> {
  const resp = await ctx.api.get(path`/snapshots/${id}`);
  assertMutationAllowed(unwrap(resp, "snapshot", `Snapshot ${id}`).tags, ctx.config.mutationAllowedTags, `Snapshot ${id}`);
}

export async function requireImage(ctx: ToolContext, id: number): Promise<void> {
  const resp = await ctx.api.get(path`/images/${id}`);
  assertMutationAllowed(unwrap(resp, "image", `Image ${id}`).tags, ctx.config.mutationAllowedTags, `Image ${id}`);
}
