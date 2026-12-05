export interface Config {
  token: string;
  mutationAllowedTags: string[];
}

export function loadConfig(): Config {
  const token = process.env.DO_API_TOKEN;
  if (!token) throw new Error("DO_API_TOKEN environment variable is required");

  const tagsEnv = process.env.DO_MUTATION_TAGS;
  if (!tagsEnv) throw new Error("DO_MUTATION_TAGS environment variable is required (comma-separated list of tags)");

  const mutationAllowedTags = tagsEnv.split(",").map(t => t.trim()).filter(Boolean);
  if (mutationAllowedTags.length === 0) throw new Error("DO_MUTATION_TAGS must contain at least one tag");

  return { token, mutationAllowedTags };
}
