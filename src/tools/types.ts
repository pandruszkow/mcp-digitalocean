import { z } from "zod";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { DoApi } from "../do-api.js";
import type { Config } from "../config.js";
import { ToolError } from "../errors.js";

export interface ToolContext {
  api: DoApi;
  config: Config;
  /** Read-only mode: write tools are neither listed nor callable. */
  readOnly: boolean;
}

export interface ToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
}

export interface ToolDef {
  name: string;
  description: string;
  /** MCP `readOnlyHint`. Defaults to false: a tool nobody annotated is treated as a write tool and hidden in read-only mode. */
  readOnly: boolean;
  inputSchema: Tool["inputSchema"];
  call(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult>;
}

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: "text", text: t }], ...(isError ? { isError } : {}) });
export const ok = (data: unknown): ToolResult => text(JSON.stringify(data, null, 2));
export const err = (message: string): ToolResult => text(message, true);

function describeIssues(error: z.ZodError): string {
  return error.issues.map(i => `${i.path.join(".") || "(arguments)"}: ${i.message}`).join("; ");
}

/**
 * The single place where tool arguments enter the program. The zod schema is the source of truth: it validates
 * (strictly: unknown keys are rejected) and it generates the JSON Schema advertised to clients.
 */
export function defineTool<S extends z.ZodObject>(spec: {
  name: string;
  description: string;
  readOnly?: boolean;
  schema: S;
  run: (args: z.output<S>, ctx: ToolContext) => Promise<unknown>;
}): ToolDef {
  const { $schema: _ignored, ...inputSchema } = z.toJSONSchema(spec.schema, { target: "draft-7", io: "input" }) as Record<string, unknown>;
  return {
    name: spec.name,
    description: spec.description,
    readOnly: spec.readOnly ?? false,
    inputSchema: inputSchema as Tool["inputSchema"],
    async call(rawArgs, ctx) {
      // The one choke point: whatever route a call takes, a write tool never runs in read-only mode.
      if (ctx.readOnly && !(spec.readOnly ?? false)) return err(`Unknown tool: ${spec.name} (not available in read-only mode)`);
      const parsed = spec.schema.safeParse(rawArgs ?? {});
      if (!parsed.success) return err(`Invalid arguments: ${describeIssues(parsed.error)}`);
      try {
        return ok(await spec.run(parsed.data, ctx));
      } catch (e) {
        if (e instanceof ToolError) return err(e.message);
        console.error(`[${spec.name}] internal error:`, e); // stderr only; never shown to the model
        return err("Internal error (details are in the server log)");
      }
    },
  };
}
