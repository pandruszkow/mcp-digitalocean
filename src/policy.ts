import { ToolError } from "./errors.js";
import type { Config } from "./config.js";

// Pure policy helpers. Tags and name prefixes are two independent allow-lists, and a resource is "permitted" if EITHER
// matches. Tags: exact, case-sensitive string comparison. Name prefixes: case-insensitive (ASCII), anchored at the
// start, for things that can't be tagged from the web console.

type Rules = Pick<Config, "mutationAllowedTags" | "mutationAllowedNamePrefixes">;
type Named = { tags?: readonly string[] | null; name?: unknown };

/** ASCII-only lowercasing: prefixes are ASCII, and this keeps Unicode case-folding quirks out of the comparison. */
const lower = (s: string) => s.replace(/[A-Z]/g, c => String.fromCharCode(c.charCodeAt(0) + 32));
const hasPrefix = (name: unknown, prefixes: readonly string[]) => typeof name === "string" && prefixes.some(p => lower(name).startsWith(lower(p)));
const carriesPermittedTag = (tags: Named["tags"], allowed: readonly string[]) => Array.isArray(tags) && tags.some(t => allowed.includes(t));

const permitted = (r: Rules) =>
  r.mutationAllowedNamePrefixes.length > 0
    ? `Permitted tags: ${r.mutationAllowedTags.join(", ") || "(none)"}. Permitted name prefixes: ${r.mutationAllowedNamePrefixes.join(", ")}`
    : `Permitted: ${r.mutationAllowedTags.join(", ")}`;

/** Existing resource: it must carry a permitted tag, or have a name starting with a permitted prefix. */
export function assertMayMutate(resource: Named, rules: Rules, desc: string): void {
  if (carriesPermittedTag(resource.tags, rules.mutationAllowedTags) || hasPrefix(resource.name, rules.mutationAllowedNamePrefixes)) return;
  const prefixes = rules.mutationAllowedNamePrefixes.length > 0 ? " and its name does not start with a permitted prefix" : "";
  throw new ToolError(`Mutation rejected: ${desc} has no permitted tags${prefixes}. ${permitted(rules)}`);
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

/**
 * New resource: every tag it asks for must be permitted (a matching name never excuses a foreign tag), and it needs
 * either at least one permitted tag or a name that starts with a permitted prefix.
 */
export function assertCreateAllowed(req: { name?: string; tags?: readonly string[] }, rules: Rules, what = "the new resource"): void {
  const tags = req.tags ?? [];
  assertAllPermitted(tags, rules.mutationAllowedTags, what);
  if (tags.length === 0 && !hasPrefix(req.name, rules.mutationAllowedNamePrefixes)) {
    const orName = rules.mutationAllowedNamePrefixes.length > 0 ? " or a name starting with a permitted prefix" : "";
    throw new ToolError(`Mutation rejected: resource must be created with at least one permitted tag${orName}. ${permitted(rules)}`);
  }
}
