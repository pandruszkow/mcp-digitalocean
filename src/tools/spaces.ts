import { z } from "zod";
import { ToolError } from "../errors.js";
import { assertBucketPermitted } from "../policy.js";
import { BUCKET_RE, SPACES_REGION_RE } from "../schemas.js";
import { MAX_PUT_BYTES, SpacesApi, validKey } from "../spaces.js";
import { defineTool, type ToolContext } from "./types.js";

// Spaces (object storage). Buckets can't be tagged, so a bucket is permitted if its name starts with a permitted
// prefix or it is listed in DO_MCP_SPACES_BUCKETS. Listing buckets and object names is free, like every other read.
// Object CONTENTS are not metadata: production buckets hold backups and secrets, and an agent that can read them and
// also start a Droplet with user_data could ship them anywhere. So reading an object is gated like a write.

const bucket = z.string().regex(BUCKET_RE, "3 to 63 lowercase letters, digits and '-'").describe("Bucket name");
const key = z.string().refine(validKey, "1 to 1024 bytes, no control characters, and no empty, '.' or '..' path segments").describe("Object key, e.g. reports/2026/summary.txt");
const region = z.string().regex(SPACES_REGION_RE, "a Spaces region such as nyc3 or ams3").optional().describe("Spaces region, e.g. nyc3. Defaults to the server's DO_MCP_SPACES_REGION.");
const GATE = "The bucket must be permitted: its name starts with a permitted prefix, or it is in DO_MCP_SPACES_BUCKETS (see get_mutation_policy).";

/** The Spaces client and the region for this call, or a clear reason why there isn't one. */
function spaces(ctx: ToolContext, requested?: string): { api: SpacesApi; region: string } {
  const { spacesKey, spacesSecret, spacesRegion } = ctx.config;
  if (!spacesKey || !spacesSecret) throw new ToolError("Spaces isn't configured on this server (DO_MCP_SPACES_KEY and DO_MCP_SPACES_SECRET)");
  const r = requested ?? spacesRegion;
  if (!r) throw new ToolError("Give a region: this server has no default (DO_MCP_SPACES_REGION)");
  return { api: new SpacesApi(spacesKey, spacesSecret), region: r };
}

export const tools = [
  defineTool({
    name: "list_buckets",
    readOnly: true,
    description: "List Spaces buckets. Their contents can only be read or changed in permitted buckets (see get_mutation_policy).",
    schema: z.strictObject({ region }),
    run: (a, ctx) => {
      const { api, region } = spaces(ctx, a.region);
      return api.listBuckets(region);
    },
  }),

  defineTool({
    name: "list_objects",
    readOnly: true,
    description:
      "List object keys, sizes and dates in a bucket. With delimiter '/', keys are grouped into folders. Pass next_cursor back as cursor for the next page.",
    schema: z.strictObject({
      bucket,
      region,
      prefix: z.string().max(1024).optional().describe("Only keys starting with this"),
      delimiter: z.literal("/").optional().describe("'/' to list one folder level at a time"),
      cursor: z.string().max(4096).optional().describe("next_cursor from the previous page"),
      max_keys: z.number().int().min(1).max(1000).default(100),
    }),
    run: ({ bucket, region: r, ...query }, ctx) => {
      const { api, region } = spaces(ctx, r);
      return api.listObjects(region, bucket, query);
    },
  }),

  defineTool({
    name: "get_object",
    readOnly: true,
    description: `Read an object as text (up to 256 KiB; larger or binary objects are described, not returned). ${GATE}`,
    schema: z.strictObject({ bucket, key, region }),
    run: (a, ctx) => {
      assertBucketPermitted(ctx.config, a.bucket);
      const { api, region } = spaces(ctx, a.region);
      return api.getObject(region, a.bucket, a.key);
    },
  }),

  defineTool({
    name: "put_object",
    description: `Write a text object (up to 1 MiB), replacing any object with the same key. Objects are always private. ${GATE}`,
    schema: z.strictObject({
      bucket,
      key,
      region,
      content: z.string().refine(c => Buffer.byteLength(c) <= MAX_PUT_BYTES, `at most ${MAX_PUT_BYTES} bytes`).describe("The object's text content"),
      content_type: z.string().regex(/^[\w.+-]+\/[\w.+-]+(?:; ?charset=[\w-]+)?$/, "a MIME type such as text/plain").default("text/plain; charset=utf-8"),
    }),
    run: (a, ctx) => {
      assertBucketPermitted(ctx.config, a.bucket);
      const { api, region } = spaces(ctx, a.region);
      return api.putObject(region, a.bucket, a.key, a.content, a.content_type);
    },
  }),

  defineTool({
    name: "delete_object",
    description: `Delete an object. ${GATE}`,
    schema: z.strictObject({ bucket, key, region }),
    run: (a, ctx) => {
      assertBucketPermitted(ctx.config, a.bucket);
      const { api, region } = spaces(ctx, a.region);
      return api.deleteObject(region, a.bucket, a.key);
    },
  }),

  defineTool({
    name: "create_bucket",
    description: `Create a private bucket. Its name must start with a permitted prefix or be in DO_MCP_SPACES_BUCKETS, so it is yours afterwards. Bucket names are global across Spaces.`,
    schema: z.strictObject({ bucket, region }),
    run: (a, ctx) => {
      assertBucketPermitted(ctx.config, a.bucket);
      const { api, region } = spaces(ctx, a.region);
      return api.createBucket(region, a.bucket);
    },
  }),

  defineTool({
    name: "delete_bucket",
    description: `Delete a bucket. It must be empty: delete its objects first. ${GATE}`,
    schema: z.strictObject({ bucket, region }),
    run: (a, ctx) => {
      assertBucketPermitted(ctx.config, a.bucket);
      const { api, region } = spaces(ctx, a.region);
      return api.deleteBucket(region, a.bucket);
    },
  }),
];
