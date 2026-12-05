export interface Config {
  token: string;
  /** Tags that grant mutation rights. Every tag listed here authorises changes on its own. */
  mutationAllowedTags: string[];
  /** If set, every created Droplet is placed in this VPC; the model cannot choose one. */
  vpcUuid?: string;
  /** Whether create_droplet may pass cloud-init `user_data`. Default true; set DO_ALLOW_USER_DATA=false to forbid it. */
  allowUserData: boolean;
}

const TAG_RE = /^[A-Za-z0-9:_-]{1,255}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseBool(name: string, raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === "") return fallback;
  const v = raw.trim().toLowerCase();
  if (v === "true" || v === "1") return true;
  if (v === "false" || v === "0") return false;
  throw new Error(`${name} must be "true" or "false"`);
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const token = env.DO_API_TOKEN?.trim();
  if (!token) throw new Error("DO_API_TOKEN environment variable is required");
  // Must be usable as an HTTP header value; also rejects pasted multi-line junk.
  if (!/^[\x21-\x7e]+$/.test(token)) throw new Error("DO_API_TOKEN contains whitespace or non-printable characters");

  const tagsEnv = env.DO_MUTATION_TAGS;
  if (!tagsEnv) throw new Error("DO_MUTATION_TAGS environment variable is required (comma-separated list of tags)");
  const mutationAllowedTags = [...new Set(tagsEnv.split(",").map(t => t.trim()).filter(Boolean))];
  if (mutationAllowedTags.length === 0) throw new Error("DO_MUTATION_TAGS must contain at least one tag");
  for (const t of mutationAllowedTags) {
    if (!TAG_RE.test(t)) throw new Error(`DO_MUTATION_TAGS: invalid tag "${t}" (letters, digits, ':', '_' and '-' only)`);
  }

  const vpcUuid = env.DO_VPC_UUID?.trim() || undefined;
  if (vpcUuid !== undefined && !UUID_RE.test(vpcUuid)) throw new Error("DO_VPC_UUID must be a UUID");

  return { token, mutationAllowedTags, vpcUuid, allowUserData: parseBool("DO_ALLOW_USER_DATA", env.DO_ALLOW_USER_DATA, true) };
}
