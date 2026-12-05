import { z } from "zod";
import { path } from "../do-api.js";
import * as s from "../schemas.js";
import { defineTool } from "./types.js";

// Reserved IPs have no tag support in DO, so mutations are not exposed.

export const tools = [
  defineTool({
    name: "list_reserved_ips",
    readOnly: true,
    description: "List all reserved (floating) IPs",
    schema: z.strictObject({ ...s.paging }),
    run: (a, ctx) => ctx.api.get("/reserved_ips", { page: a.page, per_page: a.per_page }),
  }),
  defineTool({
    name: "get_reserved_ip",
    readOnly: true,
    description: "Get details for a specific reserved IP",
    schema: z.strictObject({ ip: s.ipAddress.describe("The reserved IP address") }),
    run: ({ ip }, ctx) => ctx.api.get(path`/reserved_ips/${ip}`),
  }),
];
