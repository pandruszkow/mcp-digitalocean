import { z } from "zod";
import { path } from "../do-api.js";
import { ToolError } from "../errors.js";
import { assertCreateAllowed } from "../policy.js";
import { requireDroplet, requireImage } from "../guards.js";
import * as s from "../schemas.js";
import { defineTool } from "./types.js";

const dropletId = s.intId("Droplet ID");
const byId = z.strictObject({ id: dropletId });

const GATE = "The Droplet must carry a permitted tag or have a permitted name prefix, and must not carry a protected tag.";

function action(name: string, verb: string, type: string) {
  return defineTool({
    name,
    description: `${verb} ${GATE}`,
    schema: byId,
    async run({ id }, ctx) {
      await requireDroplet(ctx, id);
      return ctx.api.post(path`/droplets/${id}/actions`, { type });
    },
  });
}

export const tools = [
  defineTool({
    name: "list_droplets",
    readOnly: true,
    description: "List Droplets in the account",
    schema: z.strictObject({ tag_name: s.tagName.optional().describe("Filter by tag"), ...s.paging }),
    run: (a, ctx) =>
      ctx.api.get("/droplets", { page: a.page, per_page: a.per_page, ...(a.tag_name ? { tag_name: a.tag_name } : {}) }),
  }),

  defineTool({
    name: "get_droplet",
    readOnly: true,
    description: "Get details for a specific Droplet by ID",
    schema: byId,
    run: ({ id }, ctx) => ctx.api.get(path`/droplets/${id}`),
  }),

  defineTool({
    name: "create_droplet",
    description:
      "Create a new Droplet. It needs at least one permitted tag, or (if the operator allows name prefixes) a name starting with a permitted prefix. Every tag in `tags` must be permitted: tags select firewalls and load balancers, so foreign tags are refused. " +
      "A numeric `image` (a snapshot or custom image) must itself be permitted; use a public slug otherwise. " +
      "The VPC is chosen by the server, not by the caller. `user_data` (cloud-init) is accepted unless the operator disabled it.",
    schema: z.strictObject({
      name: z.string().regex(/^[a-zA-Z0-9.-]{1,253}$/, "must be a valid hostname").describe("Droplet hostname"),
      region: s.regionSlug,
      size: s.sizeSlug,
      image: z.union([s.imageSlug, s.intId("Image or snapshot ID (must be permitted)")]),
      tags: s.tagList.optional().describe("Tags to apply; every one must be a permitted mutation tag"),
      ssh_keys: z.array(z.union([s.intId("SSH key ID"), s.sshFingerprint])).max(10).optional().describe("Account SSH key IDs or fingerprints"),
      backups: z.boolean().optional(),
      ipv6: z.boolean().optional(),
      monitoring: z.boolean().optional(),
      user_data: z.string().max(65_536).optional().describe("Cloud-init user data (rejected only if the operator set DO_MCP_ALLOW_USER_DATA=false)"),
    }),
    async run(a, ctx) {
      assertCreateAllowed(a, ctx.config);
      if (ctx.config.allowedSizes.length > 0 && !ctx.config.allowedSizes.includes(a.size)) {
        throw new ToolError(`Mutation rejected: size ${a.size} is not allowed here. Allowed sizes: ${ctx.config.allowedSizes.join(", ")}`);
      }
      if (a.user_data !== undefined && !ctx.config.allowUserData) {
        throw new ToolError("user_data is disabled on this server (DO_MCP_ALLOW_USER_DATA=false)");
      }
      if (typeof a.image === "number") await requireImage(ctx, a.image);
      return ctx.api.post("/droplets", {
        name: a.name,
        region: a.region,
        size: a.size,
        image: a.image,
        ...(a.tags ? { tags: a.tags } : {}),
        ...(a.ssh_keys ? { ssh_keys: a.ssh_keys } : {}),
        ...(a.backups !== undefined ? { backups: a.backups } : {}),
        ...(a.ipv6 !== undefined ? { ipv6: a.ipv6 } : {}),
        ...(a.monitoring !== undefined ? { monitoring: a.monitoring } : {}),
        ...(a.user_data !== undefined ? { user_data: a.user_data } : {}),
        ...(ctx.config.vpcUuid ? { vpc_uuid: ctx.config.vpcUuid } : {}),
      });
    },
  }),

  defineTool({
    name: "delete_droplet",
    description: `Delete a Droplet. ${GATE}`,
    schema: byId,
    async run({ id }, ctx) {
      await requireDroplet(ctx, id);
      await ctx.api.delete(path`/droplets/${id}`);
      return { deleted: true, id };
    },
  }),

  defineTool({
    name: "snapshot_droplet",
    description:
      `Take a snapshot of a Droplet. ${GATE} The snapshot is yours for as long as this Droplet exists and is permitted. ` +
      "To keep it after deleting the Droplet, give it a name with a permitted prefix, or tag it with tag_snapshot once it has finished. " +
      "Returns an action; poll it with get_action.",
    schema: z.strictObject({ id: dropletId, name: s.snapshotName }),
    async run({ id, name }, ctx) {
      await requireDroplet(ctx, id);
      return ctx.api.post(path`/droplets/${id}/actions`, { type: "snapshot", name });
    },
  }),

  defineTool({
    name: "rebuild_droplet",
    description:
      `Rebuild a Droplet from an image or snapshot: this ERASES the Droplet's disk and replaces it with the image. ${GATE} ` +
      "A numeric `image` (a snapshot or custom image) must itself be permitted, so a snapshot of something outside the sandbox can't be restored into it. " +
      "Returns an action; poll it with get_action.",
    schema: z.strictObject({ id: dropletId, image: z.union([s.imageSlug, s.intId("Image or snapshot ID (must be permitted)")]) }),
    async run({ id, image }, ctx) {
      await requireDroplet(ctx, id);
      if (typeof image === "number") await requireImage(ctx, image);
      return ctx.api.post(path`/droplets/${id}/actions`, { type: "rebuild", image });
    },
  }),

  defineTool({
    name: "resize_droplet",
    description:
      `Change a Droplet's size (CPU and memory). ${GATE} The new size must be one this server allows (see get_mutation_policy and list_sizes). ` +
      "DigitalOcean only resizes a powered-off Droplet: shut it down first and wait for that action with get_action. " +
      "disk: true also grows the disk, which is permanent: a disk can never shrink, so you could not resize down again afterwards. Returns an action.",
    schema: z.strictObject({ id: dropletId, size: s.sizeSlug, disk: z.boolean().optional().describe("Also grow the disk (permanent). Default false.") }),
    async run({ id, size, disk }, ctx) {
      const droplet = await requireDroplet(ctx, id);
      if (ctx.config.allowedSizes.length > 0 && !ctx.config.allowedSizes.includes(size)) {
        throw new ToolError(`Mutation rejected: size ${size} is not allowed here. Allowed sizes: ${ctx.config.allowedSizes.join(", ")}`);
      }
      if (droplet.status !== "off") {
        throw new ToolError(
          `Droplet ${id} is ${typeof droplet.status === "string" ? droplet.status : "not off"}, and DigitalOcean only resizes a powered-off Droplet. ` +
            "Shut it down with shutdown_droplet (or power_off_droplet), wait for that action to complete with get_action, then resize.",
        );
      }
      return ctx.api.post(path`/droplets/${id}/actions`, { type: "resize", size, disk: disk ?? false });
    },
  }),

  action("reboot_droplet", "Reboot a Droplet.", "reboot"),
  action("power_on_droplet", "Power on a Droplet.", "power_on"),
  action("power_off_droplet", "Power off a Droplet (hard shutdown).", "power_off"),
  action("shutdown_droplet", "Gracefully shut down a Droplet.", "shutdown"),
];
