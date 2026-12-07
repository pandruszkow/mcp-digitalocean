import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { err, type ToolContext, type ToolDef, type ToolResult } from "./types.js";

import { tools as account } from "./account.js";
import { tools as mutationPolicy } from "./mutation-policy.js";
import { tools as actions } from "./actions.js";
import { tools as catalog } from "./catalog.js";
import { tools as droplets } from "./droplets.js";
import { tools as volumes } from "./volumes.js";
import { tools as snapshots } from "./snapshots.js";
import { tools as firewalls } from "./firewalls.js";
import { tools as domains } from "./domains.js";
import { tools as sshKeys } from "./ssh-keys.js";
import { tools as reservedIps } from "./reserved-ips.js";
import { tools as projects } from "./projects.js";

const defs: ToolDef[] = [account, mutationPolicy, actions, catalog, droplets, volumes, snapshots, firewalls, domains, sshKeys, reservedIps, projects].flat();

const byName = new Map<string, ToolDef>();
for (const d of defs) {
  if (byName.has(d.name)) throw new Error(`duplicate tool name: ${d.name}`);
  byName.set(d.name, d);
}

const toTool = (d: ToolDef): Tool => ({ name: d.name, description: d.description, inputSchema: d.inputSchema, annotations: { readOnlyHint: d.readOnly } });

/** In read-only mode the write tools are not listed at all. */
export const toolsFor = (readOnly: boolean): Tool[] => defs.filter(d => !readOnly || d.readOnly).map(toTool);
export const allTools: Tool[] = toolsFor(false);

export async function dispatch(name: string, args: unknown, ctx: ToolContext): Promise<ToolResult> {
  const def = byName.get(name);
  return def ? def.call(args, ctx) : err(`Unknown tool: ${name}`);
}
