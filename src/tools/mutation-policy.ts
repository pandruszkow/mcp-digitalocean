import { z } from "zod";
import { defineTool } from "./types.js";

export const tools = [
  defineTool({
    name: "get_mutation_policy",
    description:
      "Show what this server will let you change, before you try. mutation_tags and mutation_name_prefixes are two separate allow-lists: an existing resource " +
      "may be changed if it carries a listed tag (exact, case-sensitive) OR its name starts with a listed prefix (case-insensitive). protected_tags win over both: " +
      "a resource carrying one is never changed. A new resource needs a listed tag or a prefixed name, and every tag you give it must be listed. A firewall is " +
      "judged by the Droplets it applies to; only an empty one counts as yours by its name. DNS records may be changed only in dns_domains. allowed_droplet_sizes and max_volume_gb are null when unrestricted.",
    readOnly: true,
    schema: z.strictObject({}),
    run: async (_args, ctx) => ({
      mutation_tags: ctx.config.mutationAllowedTags,
      mutation_name_prefixes: ctx.config.mutationAllowedNamePrefixes,
      dns_domains: ctx.config.dnsDomains,
      protected_tags: ctx.config.protectedTags,
      allowed_droplet_sizes: ctx.config.allowedSizes.length > 0 ? ctx.config.allowedSizes : null,
      max_volume_gb: ctx.config.maxVolumeGb ?? null,
      user_data_allowed: ctx.config.allowUserData,
      read_only: ctx.readOnly,
    }),
  }),
];
