// Shared argument validators. Every value that reaches a URL path or request body is constrained here,
// so the shapes below (integers, UUIDs, hostnames, ...) are what make path injection impossible.
import { z } from "zod";
import { isIP } from "node:net";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const intId = (what: string) => z.number().int().positive().max(Number.MAX_SAFE_INTEGER).describe(what);
export const uuid = (what: string) => z.string().regex(UUID_RE, "must be a UUID").describe(what);

export const regionSlug = z.string().regex(/^[a-z0-9]{2,10}$/, "must be a region slug such as nyc3").describe("Region slug, e.g. nyc3");
export const sizeSlug = z.string().regex(/^[a-z0-9][a-z0-9.-]{0,63}$/, "must be a size slug").describe("Size slug, e.g. s-1vcpu-1gb");
export const imageSlug = z.string().regex(/^[a-z0-9][a-z0-9.-]{0,63}$/, "must be an image slug").describe("Public image slug, e.g. ubuntu-24-04-x64");

export const tagName = z.string().regex(/^[A-Za-z0-9:_-]{1,255}$/, "tag names may only contain letters, digits, ':', '_' and '-'");
const unique = (a: readonly unknown[]) => new Set(a).size === a.length;
export const tagList = z.array(tagName).min(1).max(20).refine(unique, "tags must not repeat");

export const hostname = z
  .string()
  .max(253)
  .regex(/^(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+[a-z0-9-]{2,63}$/i, "must be a domain name");

export const sshFingerprint = z.string().regex(/^(?:[0-9a-f]{2}:){15}[0-9a-f]{2}$/i, "must be an MD5 fingerprint (aa:bb:...)");

export const ipAddress = z.string().max(45).refine(s => isIP(s) !== 0, "must be an IPv4 or IPv6 address");

export const addressOrCidr = z
  .string()
  .max(64)
  .refine(s => {
    const [addr, prefix, ...rest] = s.split("/");
    if (rest.length > 0 || addr === undefined) return false;
    const v = isIP(addr);
    if (v === 0) return false;
    if (prefix === undefined) return true;
    return /^\d{1,3}$/.test(prefix) && Number(prefix) <= (v === 4 ? 32 : 128);
  }, "must be an IPv4/IPv6 address or CIDR");

export const paging = {
  page: z.number().int().min(1).max(10_000).default(1),
  per_page: z.number().int().min(1).max(200).default(50),
};
