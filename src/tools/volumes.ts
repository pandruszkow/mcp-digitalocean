import { z } from "zod";
import { path } from "../do-api.js";
import { ToolError } from "../errors.js";
import { assertAllPermitted, assertCreateAllowed } from "../policy.js";
import { requireDroplet, requireSnapshot, requireVolume } from "../guards.js";
import * as s from "../schemas.js";
import { defineTool } from "./types.js";

const volumeId = s.uuid("Volume ID (UUID)");
const byId = z.strictObject({ id: volumeId });

function volumeAction(name: string, description: string, type: "attach" | "detach") {
  return defineTool({
    name,
    description: `${description} BOTH the volume and the Droplet must be permitted (a permitted tag or name prefix, and no protected tag).`,
    schema: z.strictObject({ id: volumeId, droplet_id: s.intId("Droplet ID") }),
    async run({ id, droplet_id }, ctx) {
      // Check both sides before touching anything; the region is taken from the volume, not from the caller.
      const volume = await requireVolume(ctx, id);
      await requireDroplet(ctx, droplet_id);
      return ctx.api.post(path`/volumes/${id}/actions`, { type, droplet_id, ...(volume.region ? { region: volume.region } : {}) });
    },
  });
}

export const tools = [
  defineTool({
    name: "list_volumes",
    readOnly: true,
    description: "List block storage volumes",
    schema: z.strictObject({
      region: s.regionSlug.optional().describe("Filter by region slug"),
      name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).optional().describe("Filter by volume name"),
      ...s.paging,
    }),
    run: (a, ctx) =>
      ctx.api.get("/volumes", {
        page: a.page,
        per_page: a.per_page,
        ...(a.region ? { region: a.region } : {}),
        ...(a.name ? { name: a.name } : {}),
      }),
  }),

  defineTool({
    name: "get_volume",
    readOnly: true,
    description: "Get details for a specific block storage volume",
    schema: byId,
    run: ({ id }, ctx) => ctx.api.get(path`/volumes/${id}`),
  }),

  defineTool({
    name: "create_volume",
    description:
      "Create a block storage volume. It needs at least one permitted tag, or (if the operator allows name prefixes) a name starting with a permitted prefix. Every tag in `tags` must be permitted. " +
      "A `snapshot_id` (restore from snapshot) must itself be permitted.",
    schema: z.strictObject({
      name: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "lowercase letters, digits and '-' only"),
      region: s.regionSlug,
      size_gigabytes: z.number().int().min(1).max(16_000).describe("Size in GiB"),
      tags: s.tagList.optional().describe("Every tag must be a permitted mutation tag"),
      description: z.string().max(1000).optional(),
      filesystem_type: z.enum(["ext4", "xfs"]).optional(),
      snapshot_id: s.uuid("Volume snapshot to restore from (must be permitted)").optional(),
    }),
    async run(a, ctx) {
      assertCreateAllowed(a, ctx.config);
      if (ctx.config.maxVolumeGb !== undefined && a.size_gigabytes > ctx.config.maxVolumeGb) {
        throw new ToolError(`Mutation rejected: ${a.size_gigabytes} GiB is over this server's limit of ${ctx.config.maxVolumeGb} GiB per volume`);
      }
      if (a.snapshot_id) await requireSnapshot(ctx, a.snapshot_id);
      return ctx.api.post("/volumes", {
        name: a.name,
        region: a.region,
        size_gigabytes: a.size_gigabytes,
        ...(a.tags ? { tags: a.tags } : {}),
        ...(a.description !== undefined ? { description: a.description } : {}),
        ...(a.filesystem_type ? { filesystem_type: a.filesystem_type } : {}),
        ...(a.snapshot_id ? { snapshot_id: a.snapshot_id } : {}),
      });
    },
  }),

  defineTool({
    name: "delete_volume",
    description: "Delete a block storage volume. The volume must be permitted (a permitted tag or name prefix, and no protected tag).",
    schema: byId,
    async run({ id }, ctx) {
      await requireVolume(ctx, id);
      await ctx.api.delete(path`/volumes/${id}`);
      return { deleted: true, id };
    },
  }),

  defineTool({
    name: "snapshot_volume",
    description:
      "Take a snapshot of a block storage volume. The volume must be permitted (a permitted tag or name prefix, and no protected tag). " +
      "The snapshot is yours for as long as this volume exists and is permitted; give it a permitted tag (or a prefixed name) to keep it after that. " +
      "Every tag in `tags` must be permitted.",
    schema: z.strictObject({ id: volumeId, name: s.snapshotName, tags: s.tagList.optional().describe("Every tag must be a permitted mutation tag") }),
    async run(a, ctx) {
      await requireVolume(ctx, a.id);
      assertAllPermitted(a.tags ?? [], ctx.config.mutationAllowedTags, "the new snapshot");
      return ctx.api.post(path`/volumes/${a.id}/snapshots`, { name: a.name, ...(a.tags ? { tags: a.tags } : {}) });
    },
  }),

  defineTool({
    name: "resize_volume",
    description:
      "Grow a block storage volume to size_gigabytes. Volumes can only grow. The volume must be permitted, and the size must be within this server's limit " +
      "(max_volume_gb in get_mutation_policy). Returns an action; the filesystem inside still has to be grown on the Droplet.",
    schema: z.strictObject({ id: volumeId, size_gigabytes: z.number().int().min(1).max(16_000).describe("New size in GiB") }),
    async run({ id, size_gigabytes }, ctx) {
      const volume = await requireVolume(ctx, id);
      if (ctx.config.maxVolumeGb !== undefined && size_gigabytes > ctx.config.maxVolumeGb) {
        throw new ToolError(`Mutation rejected: ${size_gigabytes} GiB is over this server's limit of ${ctx.config.maxVolumeGb} GiB per volume`);
      }
      return ctx.api.post(path`/volumes/${id}/actions`, { type: "resize", size_gigabytes, ...(volume.region ? { region: volume.region } : {}) });
    },
  }),

  volumeAction("attach_volume", "Attach a volume to a Droplet.", "attach"),
  volumeAction("detach_volume", "Detach a volume from a Droplet.", "detach"),
];
