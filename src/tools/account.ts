import { z } from "zod";
import { defineTool } from "./types.js";

export const tools = [
  defineTool({
    name: "get_account",
    readOnly: true,
    description: "Get information about the DigitalOcean account (email, status, droplet limit, etc.)",
    schema: z.strictObject({}),
    run: (_args, ctx) => ctx.api.get("/account"),
  }),
];
