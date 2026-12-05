import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import type { ToolContext, ToolResult } from "./types.js";

import * as account from "./account.js";
import * as droplets from "./droplets.js";
import * as volumes from "./volumes.js";
import * as snapshots from "./snapshots.js";
import * as loadBalancers from "./load-balancers.js";
import * as kubernetes from "./kubernetes.js";
import * as databases from "./databases.js";
import * as firewalls from "./firewalls.js";
import * as domains from "./domains.js";
import * as sshKeys from "./ssh-keys.js";
import * as vpcs from "./vpcs.js";
import * as reservedIps from "./reserved-ips.js";
import * as projects from "./projects.js";

const modules = [
  account,
  droplets,
  volumes,
  snapshots,
  loadBalancers,
  kubernetes,
  databases,
  firewalls,
  domains,
  sshKeys,
  vpcs,
  reservedIps,
  projects,
];

export const allTools: Tool[] = modules.flatMap(m => m.tools);

export async function dispatch(name: string, args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult> {
  for (const mod of modules) {
    const result = await mod.handle(name, args, ctx);
    if (result !== null) return result;
  }
  return {
    content: [{ type: "text", text: `Unknown tool: ${name}` }],
    isError: true,
  };
}
