import { ToolError } from "./errors.js";

// Pure tag-policy helpers. "Permitted" = listed in DO_MCP_MUTATION_TAGS.

/** Existing resource: it must carry at least one permitted tag. */
export function carriesPermittedTag(tags: readonly string[] | null | undefined, allowed: readonly string[]): boolean {
  return Array.isArray(tags) && tags.some(t => allowed.includes(t));
}

export function assertMutationAllowed(tags: readonly string[] | null | undefined, allowed: readonly string[], desc: string): void {
  if (!carriesPermittedTag(tags, allowed)) {
    throw new ToolError(`Mutation rejected: ${desc} has no permitted tags. Permitted: ${allowed.join(", ")}`);
  }
}

/**
 * Tags that a request would attach or select. Tags are selectors in DigitalOcean (firewalls, load balancers and
 * trusted sources match on them), so one permitted tag plus a foreign one would pull the new resource into
 * somebody else's group. Therefore EVERY tag must be permitted.
 */
export function assertAllPermitted(tags: readonly string[], allowed: readonly string[], what: string): void {
  const bad = tags.filter(t => !allowed.includes(t));
  if (bad.length > 0) {
    throw new ToolError(`Mutation rejected: ${what} uses tags that are not permitted: [${bad.join(", ")}]. Permitted: ${allowed.join(", ")}`);
  }
}

export function assertCreateTags(tags: readonly string[], allowed: readonly string[]): void {
  if (tags.length === 0) {
    throw new ToolError(`Mutation rejected: resource must be created with at least one permitted tag. Permitted: ${allowed.join(", ")}`);
  }
  assertAllPermitted(tags, allowed, "the new resource");
}
