import { z } from "zod";
import { defineTool } from "./types.js";

export const tools = [
  defineTool({
    name: "get_mutation_policy",
    description:
      "Show what this server will let you change: the permitted tags and the permitted name prefixes, as two separate lists, and whether it is read-only. " +
      "An existing resource may be changed if it carries any listed tag (exact, case-sensitive match) OR its name starts with any listed prefix (case-insensitive). " +
      "A new resource needs a listed tag or a name with a listed prefix, and every tag you give it must be listed. " +
      "A firewall is judged by the Droplets it applies to, not by its own name.",
    readOnly: true,
    schema: z.strictObject({}),
    run: async (_args, ctx) => ({
      mutation_tags: ctx.config.mutationAllowedTags,
      mutation_name_prefixes: ctx.config.mutationAllowedNamePrefixes,
      read_only: ctx.readOnly,
    }),
  }),
];
