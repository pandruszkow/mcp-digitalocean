import { z } from "zod";
import { path } from "../do-api.js";
import * as s from "../schemas.js";
import { defineTool } from "./types.js";

export const tools = [
  defineTool({
    name: "get_action",
    readOnly: true,
    description: "Get the status of an action returned by a power, snapshot, rebuild, attach or detach call: in-progress, completed or errored.",
    schema: z.strictObject({ id: s.intId("Action ID") }),
    run: ({ id }, ctx) => ctx.api.get(path`/actions/${id}`),
  }),
];
