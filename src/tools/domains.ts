import { z } from "zod";
import { path } from "../do-api.js";
import * as s from "../schemas.js";
import { defineTool } from "./types.js";

// Domains and DNS records have no tag support in DO, so mutations are not exposed.

export const tools = [
  defineTool({
    name: "list_domains",
    readOnly: true,
    description: "List all domains managed in the account",
    schema: z.strictObject({ ...s.paging }),
    run: (a, ctx) => ctx.api.get("/domains", { page: a.page, per_page: a.per_page }),
  }),
  defineTool({
    name: "get_domain",
    readOnly: true,
    description: "Get details for a specific domain",
    schema: z.strictObject({ name: s.hostname.describe("Domain name, e.g. example.com") }),
    run: ({ name }, ctx) => ctx.api.get(path`/domains/${name}`),
  }),
  defineTool({
    name: "list_domain_records",
    readOnly: true,
    description: "List DNS records for a domain",
    schema: z.strictObject({
      domain: s.hostname.describe("Domain name, e.g. example.com"),
      type: z.enum(["A", "AAAA", "CAA", "CNAME", "MX", "NS", "SOA", "SRV", "TXT"]).optional().describe("Filter by record type"),
      ...s.paging,
    }),
    run: (a, ctx) =>
      ctx.api.get(path`/domains/${a.domain}/records`, { page: a.page, per_page: a.per_page, ...(a.type ? { type: a.type } : {}) }),
  }),
  defineTool({
    name: "get_domain_record",
    readOnly: true,
    description: "Get a specific DNS record",
    schema: z.strictObject({ domain: s.hostname.describe("Domain name"), record_id: s.intId("DNS record ID") }),
    run: ({ domain, record_id }, ctx) => ctx.api.get(path`/domains/${domain}/records/${record_id}`),
  }),
];
