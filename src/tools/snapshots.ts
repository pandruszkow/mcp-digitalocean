import { z } from "zod";
import { path } from "../do-api.js";
import { requireSnapshot } from "../guards.js";
import * as s from "../schemas.js";
import { defineTool } from "./types.js";

// Volume snapshots have UUID ids; Droplet snapshots have numeric ids.
const snapshotId = z
  .string()
  .regex(/^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{1,20})$/i, "must be a snapshot UUID or numeric ID")
  .describe("Snapshot ID");
const byId = z.strictObject({ id: snapshotId });

export const tools = [
  defineTool({
    name: "list_snapshots",
    readOnly: true,
    description: "List snapshots. Optionally filter by resource type.",
    schema: z.strictObject({ resource_type: z.enum(["droplet", "volume"]).optional().describe("Filter by snapshot source type"), ...s.paging }),
    run: (a, ctx) =>
      ctx.api.get("/snapshots", { page: a.page, per_page: a.per_page, ...(a.resource_type ? { resource_type: a.resource_type } : {}) }),
  }),

  defineTool({
    name: "get_snapshot",
    readOnly: true,
    description: "Get details for a specific snapshot",
    schema: byId,
    run: ({ id }, ctx) => ctx.api.get(path`/snapshots/${id}`),
  }),

  defineTool({
    name: "delete_snapshot",
    description: "Delete a snapshot. The snapshot must be permitted (a permitted tag or name prefix, and no protected tag).",
    schema: byId,
    async run({ id }, ctx) {
      await requireSnapshot(ctx, id);
      await ctx.api.delete(path`/snapshots/${id}`);
      return { deleted: true, id };
    },
  }),
];
