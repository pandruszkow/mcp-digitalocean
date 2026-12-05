// Fetch-then-check helpers. A mutation may only proceed once EVERY resource it touches has been fetched and
// found to be permitted (a permitted tag, or a name with a permitted prefix). Missing/unexpected response shapes fail closed.
import { path } from "./do-api.js";
import { ToolError } from "./errors.js";
import { assertMayMutate } from "./policy.js";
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

export async function requireImage(ctx: ToolContext, id: number): Promise<void> {
  const resp = await ctx.api.get(path`/images/${id}`);
  assertMayMutate(unwrap(resp, "image", `Image ${id}`), ctx.config, `Image ${id}`);
}
