export function hasAllowedTag(resourceTags: string[], allowedTags: string[]): boolean {
  return resourceTags.some(tag => allowedTags.includes(tag));
}

export function validateCreateTags(requestTags: string[] | undefined, allowedTags: string[]): void {
  if (!requestTags || requestTags.length === 0) {
    throw new Error(
      `Mutation rejected: resource must be created with at least one permitted tag. Permitted: ${allowedTags.join(", ")}`
    );
  }
  if (!hasAllowedTag(requestTags, allowedTags)) {
    throw new Error(
      `Mutation rejected: none of [${requestTags.join(", ")}] are permitted. Permitted: ${allowedTags.join(", ")}`
    );
  }
}

export function assertMutationAllowed(
  resourceTags: string[],
  allowedTags: string[],
  resourceDesc: string
): void {
  if (!hasAllowedTag(resourceTags, allowedTags)) {
    throw new Error(
      `Mutation rejected: ${resourceDesc} has no permitted tags. Permitted: ${allowedTags.join(", ")}`
    );
  }
}
