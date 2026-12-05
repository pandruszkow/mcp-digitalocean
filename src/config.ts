export interface Config {
  /** Tags that grant mutation rights. Every tag listed here authorises changes on its own. */
  mutationAllowedTags: string[];
  /** Names starting with one of these count as permitted too, for resources that can't be tagged from the web console. */
  mutationAllowedNamePrefixes: string[];
  /** If set, every created Droplet is placed in this VPC; the model cannot choose one. */
  vpcUuid?: string;
  /** Whether create_droplet may pass cloud-init `user_data`. Default true; set DO_MCP_ALLOW_USER_DATA=false to forbid it. */
  allowUserData: boolean;
  /** Read-only mode (--read-only or DO_MCP_READ_ONLY): write tools are neither listed nor callable. */
  readOnly: boolean;
}

const TAG_RE = /^[A-Za-z0-9:_-]{1,255}$/;
/** 3 to 63 characters, so a one-letter slip cannot match most of an account. */
const PREFIX_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{2,62}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * "Relaxed" boolean, as GitHub's MCP server parses its read-only switch: empty, false, 0, no, off, n and f are
 * false, ANYTHING ELSE is true. Used for DO_MCP_READ_ONLY so that a typo fails towards read-only.
 */
export function relaxedBool(raw: string | undefined): boolean {
  if (raw === undefined) return false;
  return !["", "false", "0", "no", "off", "n", "f"].includes(raw.trim().toLowerCase());
}

function strictBool(name: string, raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === "") return fallback;
  const v = raw.trim().toLowerCase();
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  throw new Error(`${name} must be "true" or "false"`);
}

/** A DigitalOcean token must be usable as an HTTP header value; this also rejects pasted multi-line junk. */
export function parseToken(raw: string | undefined): string {
  const token = raw?.trim();
  if (!token) throw new Error("DO_MCP_API_TOKEN is required");
  if (!/^[\x21-\x7e]+$/.test(token)) throw new Error("DO_MCP_API_TOKEN contains whitespace or non-printable characters");
  return token;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const readOnly = relaxedBool(env.DO_MCP_READ_ONLY);

  const list = (raw: string | undefined) => [...new Set((raw ?? "").split(",").map(t => t.trim()).filter(Boolean))];
  const mutationAllowedTags = list(env.DO_MCP_MUTATION_TAGS);
  for (const t of mutationAllowedTags) {
    if (!TAG_RE.test(t)) throw new Error(`DO_MCP_MUTATION_TAGS: invalid tag "${t}" (letters, digits, ':', '_' and '-' only)`);
  }
  // Prefixes match case-insensitively, so "MCP-" and "mcp-" are the same prefix.
  const mutationAllowedNamePrefixes = list(env.DO_MCP_MUTATION_NAME_PREFIXES).filter((p, i, all) => all.findIndex(q => q.toLowerCase() === p.toLowerCase()) === i);
  for (const p of mutationAllowedNamePrefixes) {
    if (!PREFIX_RE.test(p)) throw new Error(`DO_MCP_MUTATION_NAME_PREFIXES: invalid prefix "${p}" (3 to 63 characters: letters, digits, '.', '_' and '-', starting with a letter or digit)`);
  }
  if (mutationAllowedTags.length === 0 && mutationAllowedNamePrefixes.length === 0 && !readOnly) {
    throw new Error("DO_MCP_MUTATION_TAGS and/or DO_MCP_MUTATION_NAME_PREFIXES is required (comma-separated lists), unless read-only");
  }

  const vpcUuid = env.DO_MCP_VPC_UUID?.trim() || undefined;
  if (vpcUuid !== undefined && !UUID_RE.test(vpcUuid)) throw new Error("DO_MCP_VPC_UUID must be a UUID");

  return { mutationAllowedTags, mutationAllowedNamePrefixes, vpcUuid, allowUserData: strictBool("DO_MCP_ALLOW_USER_DATA", env.DO_MCP_ALLOW_USER_DATA, true), readOnly };
}
