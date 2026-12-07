import { z } from "zod";
import * as s from "../schemas.js";
import { defineTool } from "./types.js";

// What there is to build with. Read-only, and useful for picking valid slugs before a create.

export const tools = [
  defineTool({
    name: "list_sizes",
    readOnly: true,
    description: "List Droplet sizes: slug, vCPUs, memory, disk, hourly and monthly price, and the regions each is available in. get_mutation_policy says if this server only allows some of them.",
    schema: z.strictObject({ ...s.paging }),
    run: (a, ctx) => ctx.api.get("/sizes", { page: a.page, per_page: a.per_page }),
  }),
  defineTool({
    name: "list_regions",
    readOnly: true,
    description: "List regions: slug, whether it is available, and the sizes and features it offers",
    schema: z.strictObject({ ...s.paging }),
    run: (a, ctx) => ctx.api.get("/regions", { page: a.page, per_page: a.per_page }),
  }),
  defineTool({
    name: "list_images",
    readOnly: true,
    description:
      "List images. Public distribution and application images have a slug you can pass to create_droplet or rebuild_droplet. " +
      "Your own snapshots and custom images (private: true) are used by numeric ID, and only if they are permitted.",
    schema: z.strictObject({
      type: z.enum(["distribution", "application"]).optional().describe("Only public images of this kind"),
      private: z.boolean().optional().describe("true: only your own snapshots and custom images"),
      tag_name: s.tagName.optional().describe("Only images carrying this tag"),
      ...s.paging,
    }),
    run: (a, ctx) =>
      ctx.api.get("/images", {
        page: a.page,
        per_page: a.per_page,
        ...(a.type ? { type: a.type } : {}),
        ...(a.private ? { private: "true" } : {}),
        ...(a.tag_name ? { tag_name: a.tag_name } : {}),
      }),
  }),
];
