import { z } from "zod";
import { path } from "../do-api.js";
import * as s from "../schemas.js";
import { defineTool } from "./types.js";

// SSH keys have no tag support in DO, so mutations are not exposed.

export const tools = [
  defineTool({
    name: "list_ssh_keys",
    readOnly: true,
    description: "List all SSH keys on the account",
    schema: z.strictObject({ ...s.paging }),
    run: (a, ctx) => ctx.api.get("/account/keys", { page: a.page, per_page: a.per_page }),
  }),
  defineTool({
    name: "get_ssh_key",
    readOnly: true,
    description: "Get details for a specific SSH key",
    schema: z.strictObject({ id: z.union([s.intId("SSH key ID"), s.sshFingerprint]).describe("SSH key ID or MD5 fingerprint") }),
    run: ({ id }, ctx) => ctx.api.get(path`/account/keys/${id}`),
  }),
];
