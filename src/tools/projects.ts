import { z } from "zod";
import { path } from "../do-api.js";
import * as s from "../schemas.js";
import { defineTool } from "./types.js";

// Projects themselves have no `tags` field in DO, so mutations are not exposed.

const projectId = z.union([s.uuid("Project ID (UUID)"), z.literal("default")]).describe("Project ID (UUID), or 'default' for the default project");

export const tools = [
  defineTool({
    name: "list_projects",
    readOnly: true,
    description: "List all projects in the account",
    schema: z.strictObject({ ...s.paging }),
    run: (a, ctx) => ctx.api.get("/projects", { page: a.page, per_page: a.per_page }),
  }),
  defineTool({
    name: "get_project",
    readOnly: true,
    description: "Get details for a specific project",
    schema: z.strictObject({ id: projectId }),
    run: ({ id }, ctx) => ctx.api.get(path`/projects/${id}`),
  }),
  defineTool({
    name: "list_project_resources",
    readOnly: true,
    description: "List resources assigned to a project",
    schema: z.strictObject({ id: projectId, ...s.paging }),
    run: (a, ctx) => ctx.api.get(path`/projects/${a.id}/resources`, { page: a.page, per_page: a.per_page }),
  }),
];
