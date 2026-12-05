// Strip credential fields from DO API responses.
// - `password` is removed everywhere (database users, connection objects)
// - `uri` is removed only from objects that also carry `password`, since those
//   connection-string URIs embed the password in plain text
export function sanitize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitize);
  if (value !== null && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const hasPassword = "password" in obj;
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(obj)) {
      if (key === "password") continue;
      if (key === "uri" && hasPassword) continue;
      result[key] = sanitize(val);
    }
    return result;
  }
  return value;
}
